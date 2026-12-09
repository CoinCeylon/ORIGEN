import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp } from './helpers';
import { payloadHash, unchunk, verifyHash } from '@cop/crypto';
import * as cm from '@cop/origin/commitments';
import { fromHex, revocationCode, toHex } from '@cop/origin/commitments';

/**
 * Flows 13.2 + 13.3 end to end on mock chains:
 * register Nimal (2 acres, 400 kg/yr) -> deliver 150 kg -> SMS "1" -> recorded on "Midnight".
 */
const t = await createTestApp();
afterAll(t.close);

const NIMAL = {
  producerCode: 'GL-0001', product: 'cinnamon', districtId: 0, landSizeAcres: 2,
  claimedCapacityKg: 400, growerPhone: '+94771234567', giEligible: true,
};

let issuer: Record<string, string>;
let collector: Record<string, string>;

beforeAll(async () => {
  issuer = await t.login('gi_issuer', 'GI-SIM-01');
  collector = await t.login('collector', 'COL-SOUTH-01');
});

const deliver = (kg: number) =>
  t.app.inject({ method: 'POST', url: '/deliveries', headers: collector,
    payload: { producerCode: NIMAL.producerCode, grams: kg * 1000, date: '2026-12-03' } });
const sms = (body: string) =>
  t.app.inject({ method: 'POST', url: '/sms/inbound', payload: { phone: NIMAL.growerPhone, body } });

describe('register a producer (13.2)', () => {
  it('rejects a capacity the AI flags, unless overridden', async () => {
    const res = await t.app.inject({ method: 'POST', url: '/credentials', headers: issuer,
      payload: { ...NIMAL, producerCode: 'GL-FAKE', growerPhone: '+94770000000', claimedCapacityKg: 4000 } });
    expect(res.statusCode).toBe(422);
    expect(res.json().error).toBe('AI_REVIEW_REQUIRED');
  });

  it('registers Nimal and records the credential on Midnight', async () => {
    const res = await t.app.inject({ method: 'POST', url: '/credentials', headers: issuer, payload: NIMAL });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ producerCode: 'GL-0001', capacityKg: 400, aiCheck: { ok: true } });
    expect(t.origin.credentials).toHaveLength(1);
  });

  it('a collector cannot register producers', async () => {
    const res = await t.app.inject({ method: 'POST', url: '/credentials', headers: collector, payload: NIMAL });
    expect(res.statusCode).toBe(403);
  });

  it('the issuer list never exposes secrets', async () => {
    const res = await t.app.inject({ url: '/credentials', headers: issuer });
    expect(JSON.stringify(res.json())).not.toMatch(/growerSecret|credSalt/);
  });
});

describe('record and confirm a delivery (13.3)', () => {
  it('150 kg -> pending, grower gets an SMS', async () => {
    const res = await deliver(150);
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ status: 'pending', remainingPct: 62.5 });
    const inbox = (await t.app.inject(`/sms/${encodeURIComponent(NIMAL.growerPhone)}`)).json();
    expect(inbox.at(-1).body).toMatch(/150 kg.*Reply 1 to confirm/);
  });

  it('grower replies "1" -> confirmed -> recorded on Midnight', async () => {
    expect((await sms('1')).json().status).toBe('confirmed');
    await t.flush();
    const [d] = (await t.app.inject({ url: '/deliveries', headers: collector })).json();
    expect(d).toMatchObject({ status: 'recorded', grams: 150_000 });
    expect(d.midnightTx).toMatch(/^mn_/);
    expect(d.deliverySecret).toBeUndefined();
    expect(t.origin.deliveries).toHaveLength(1);
  });

  it('stores exactly the commitments the contract recomputes (§6.2, ADR 0003)', async () => {
    const p = (await t.store.findProducer(NIMAL.producerCode))!;
    const [d] = await t.store.listDeliveries('COL-SOUTH-01');
    const total = (await t.store.getTotal(NIMAL.producerCode))!;
    const pk = fromHex(p.producerKey);
    const fields: cm.CredentialFields = {
      producerCode: cm.encodeProducerCode(NIMAL.producerCode), product: cm.PRODUCT_CODE.cinnamon,
      districtId: 0n, capacityG: 400_000n, giEligible: true, smallholder: true, periodYear: BigInt(p.periodYear),
      issuerKeyHash: cm.issuerKeyHash(fromHex(t.keyStore.get('compact.issuer.gi'))),
      growerPk: cm.growerPk(fromHex(t.keyStore.get(`compact.grower.${NIMAL.producerCode}`))),
    };
    expect(p.credCommit).toBe(toHex(cm.credCommit(fields, fromHex(p.credSalt))));
    expect(p.producerKey).toBe(toHex(cm.producerKey(fields.producerCode, fields.periodYear)));
    expect(d!.deliveryCommit).toBe(toHex(cm.deliveryCommit({
      deliverySecret: fromHex(d!.deliverySecret!), producerKey: pk, credCommit: fromHex(p.credCommit),
      grams: 150_000n, dayNumber: cm.dayNumber('2026-12-03'),
      collectorKeyHash: cm.collectorKeyHash(fromHex(t.keyStore.get('compact.collector'))),
    })));
    expect(total.totalG).toBe(150_000);
    expect(total.totalCommit).toBe(toHex(cm.totalCommit(pk, 150_000n, fromHex(total.totalSalt))));
  });

  it('grower replies "2" -> rejected, nothing goes on-chain', async () => {
    await deliver(50);
    expect((await sms('2')).json().status).toBe('rejected');
    await t.flush();
    expect(t.origin.deliveries).toHaveLength(1);
  });

  it('attack A1: 150 recorded + 200 + 100 more > 400 kg capacity -> CAPACITY_EXCEEDED', async () => {
    expect((await deliver(200)).statusCode).toBe(201); // 350 kg used, pending
    const res = await deliver(100); // would be 450 kg
    expect(res.statusCode).toBe(422);
    expect(res.json()).toMatchObject({ error: 'CAPACITY_EXCEEDED', message: 'Only 50 kg of capacity left for this producer' });
  });

  it('unknown producer -> 404', async () => {
    const res = await t.app.inject({ method: 'POST', url: '/deliveries', headers: collector,
      payload: { producerCode: 'NOPE', grams: 1000, date: '2026-12-03' } });
    expect(res.statusCode).toBe(404);
  });

  it('publishes a cred.rev signed by the GI issuer key', async () => {
    const producer = await t.store.findProducer(NIMAL.producerCode);
    expect(producer).not.toBeNull();
    const response = await t.app.inject({ method: 'POST', url: `/credentials/${NIMAL.producerCode}/revoke`, headers: issuer, payload: {} });
    expect(response.statusCode).toBe(200);
    const published = t.registry.records.findLast((entry) => entry.record.t === 'cred.rev')!;
    const record = published.record;
    const rc = toHex(revocationCode(fromHex(producer!.credCommit)));
    expect(record.rc).toBe(rc);
    expect(await verifyHash(
      unchunk(record.sig as string[]), payloadHash({ rc, iss: record.iss, d: record.d }),
      t.keyStore.get('ed25519.issuer.gi.public'),
    )).toBe(true);
  });
});
