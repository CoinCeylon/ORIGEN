import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createTestApp } from './helpers';

/**
 * Flows 13.5 + 13.6 and attacks A2–A5, A15, A16 on mock chains.
 * Growers: Nimal (Galle, 2 ac, smallholder), Saman (Matara, 8 ac), Kamal (Kalutara, 3 ac).
 */
const t = await createTestApp();
afterAll(t.close);

type H = Record<string, string>;
let admin: H, gi: H, edb: H, slsi: H, collector: H, exporter: H;
const ids: Record<string, string> = {};
const certs: Record<string, string> = {};

const post = (url: string, headers: H, payload: Record<string, unknown>) =>
  t.app.inject({ method: 'POST', url, headers, payload });

async function delivered(code: string, phone: string, kg: number) {
  const res = await post('/deliveries', collector, { producerCode: code, grams: kg * 1000, date: '2026-12-01' });
  expect(res.statusCode).toBe(201);
  await post('/sms/inbound', {}, { phone, body: '1' });
  await t.flush();
  return res.json().deliveryId as string;
}

async function batch(batchId: string, deliveryIds: string[], weightKg: number, certificateIds: string[]) {
  const res = await post('/batches', exporter, { batchId, product: 'cinnamon', weightG: weightKg * 1000, destination: 'DE', deliveryIds, certificateIds });
  if (res.statusCode !== 201) return res;
  const sub = await post(`/batches/${batchId}/submit`, exporter, {});
  await t.flush();
  return sub;
}

const status = async (id: string) => (await t.app.inject({ url: `/batches/${id}`, headers: exporter })).json();
const verify = async (id: string) => t.app.inject({ url: `/verify/${id}` });

beforeAll(async () => {
  admin = (await t.login('admin', 'ADMIN'));
  gi = await t.login('gi_issuer', 'GI-SIM');
  edb = await t.login('cert_issuer', 'EDB-SIM');
  slsi = await t.login('cert_issuer', 'SLSI-SIM');
  collector = await t.login('collector', 'COL-1');
  exporter = await t.login('exporter', 'EXP-SIM-01');

  for (const [issuerId, role] of [['EDB-SIM', 'edb'], ['SLSI-SIM', 'slsi']]) {
    await post('/issuers', admin, { issuerId, role, name: issuerId, product: 'cinnamon' });
  }
  const growers = [
    ['GL-1', 0, 2, 400, '+94770000001'], ['MT-1', 1, 8, 1600, '+94770000002'], ['KT-1', 2, 3, 600, '+94770000003'],
  ] as const;
  for (const [code, districtId, landSizeAcres, claimedCapacityKg, growerPhone] of growers) {
    const r = await post('/credentials', gi, { producerCode: code, product: 'cinnamon', districtId, landSizeAcres, claimedCapacityKg, growerPhone, giEligible: true });
    expect(r.statusCode).toBe(201);
  }
  ids.nimal = await delivered('GL-1', '+94770000001', 300);
  ids.saman1 = await delivered('MT-1', '+94770000002', 400);
  ids.saman2 = await delivered('MT-1', '+94770000002', 300);
  ids.kamal1 = await delivered('KT-1', '+94770000003', 200);
  ids.kamal2 = await delivered('KT-1', '+94770000003', 200);
  const tr = await post('/deliveries/transfer', collector, { deliveryIds: Object.values(ids), exporterId: 'EXP-SIM-01' });
  expect(tr.json()).toEqual({ count: 5 });

  const base = { holderId: 'EXP-SIM-01', product: 'cinnamon', validFrom: '2026-01-01', validUntil: '2027-12-31' };
  certs.pcc = (await t.issueCertificate(edb, { ...base, type: 'pcc-mark', scope: { kind: 'exporter' } })).json().certId;
  certs.slsi = (await t.issueCertificate(slsi, { ...base, type: 'slsi-inspection', scope: { kind: 'consignment', batchId: 'CC-2026-001' } })).json().certId;
});

describe('build, prove and publish a batch (13.5)', () => {
  it('1,000 kg in, 950 kg out (5% loss) -> published on Midnight and Cardano', async () => {
    const res = await batch('CC-2026-001', [ids.nimal!, ids.saman1!, ids.saman2!], 950, [certs.pcc!, certs.slsi!]);
    expect(res.json().status).toBe('proving');
    const b = await status('CC-2026-001');
    expect(b).toMatchObject({ status: 'published', deliveries: 3 });
    expect(b.verifyUrl).toBe('http://localhost:3000/verify/CC-2026-001');
    expect(t.origin.spent.size).toBe(3);
  });

  it('A2: a delivery already exported cannot go into another batch', async () => {
    const res = await batch('CC-2026-009', [ids.nimal!], 100, []);
    expect(res.statusCode).toBe(422);
    expect(res.json().error).toBe('DELIVERY_REUSED');
  });

  it('A3: the same delivery twice in one batch', async () => {
    const res = await batch('CC-2026-008', [ids.kamal1!, ids.kamal1!], 100, []);
    expect(res.json().error).toBe('DELIVERY_REUSED');
  });

  it('A4: 191 kg from 200 kg of inputs (max 190) -> rejected WEIGHT_IMBALANCE, delivery released', async () => {
    const res = await batch('CC-2026-002', [ids.kamal1!], 191, []);
    expect(res.json()).toMatchObject({ status: 'rejected', failureCode: 'WEIGHT_IMBALANCE' });
    const available = (await t.app.inject({ url: '/exporter/deliveries', headers: exporter })).json();
    expect(available.map((d: { deliveryId: string }) => d.deliveryId)).toContain(ids.kamal1);
  });

  it('no certificates attached -> published, but the buyer sees manual_review', async () => {
    await batch('CC-2026-003', [ids.kamal1!], 190, []);
    expect((await status('CC-2026-003')).status).toBe('published');
    const v = (await verify('CC-2026-003')).json();
    expect(v.overall).toBe('manual_review');
  });

  it('three Cardano publish failures end in failed_publish and are tracked under one key', async () => {
    const originalPublish = t.registry.publish.bind(t.registry);
    const publish = vi.spyOn(t.registry, 'publish');
    publish.mockImplementation(async (record, signer) => {
      if (record.t === 'batch') throw new Error('simulated provider failure');
      return originalPublish(record, signer);
    });
    try {
      const retryDelivery = await delivered('MT-1', '+94770000002', 100);
      await post('/deliveries/transfer', collector, { deliveryIds: [retryDelivery], exporterId: 'EXP-SIM-01' });
      await batch('CC-2026-005', [retryDelivery], 95, []);
      expect((await status('CC-2026-005')).status).toBe('failed_publish');
      expect(publish.mock.calls.filter(([record]) => record.t === 'batch')).toHaveLength(3);
      expect(await t.store.findChainTx('batch:CC-2026-005:cardano')).toMatchObject({
        status: 'failed', attempts: 3, lastError: 'Error: simulated provider failure',
      });
    } finally {
      publish.mockRestore();
    }
  });

  it('A5: producer revoked, then batched -> rejected CREDENTIAL_REVOKED', async () => {
    await post('/credentials/KT-1/revoke', gi, {});
    const res = await batch('CC-2026-004', [ids.kamal2!], 150, []);
    expect(res.json()).toMatchObject({ status: 'rejected', failureCode: 'CREDENTIAL_REVOKED' });
  });
});

describe('buyer verification (13.6)', () => {
  it('shows every check, the public claims, and nothing private', async () => {
    const res = await verify('CC-2026-001');
    expect(res.statusCode).toBe(200);
    const v = res.json();
    expect(v.overall).toBe('satisfied');
    expect(v.claims).toEqual({
      weightG: 950_000, districts: ['Galle', 'Matara'], producerCount: 2, smallholderShareBp: 5000, giBacked: true,
    });
    expect(v.checks.map((c: { reasonCode: string }) => c.reasonCode))
      .toEqual(['BATCH_OK', 'ORIGIN_OK', 'ORIGIN_OK', 'CERT_OK', 'CERT_OK']);
    // A17 (spot check): no producer codes, phones or per-delivery weights leak.
    expect(JSON.stringify(v)).not.toMatch(/GL-1|MT-1|\+9477|300000|400000/);
  });

  it('A16: unknown batch -> 404 CARDANO_RECORD_MISSING', async () => {
    const res = await verify('CC-NOPE');
    expect(res.statusCode).toBe(404);
    expect(res.json().error).toBe('CARDANO_RECORD_MISSING');
  });

  it('A15: batch record written by someone other than the exporter -> CARDANO_RECORD_MISMATCH', async () => {
    const real = t.registry.records.find((r) => r.record.t === 'batch' && r.record.bid === 'CC-2026-001')!;
    await t.registry.publish({ ...real.record, bid: 'CC-FAKE-1' }, 'backend');
    const v = (await verify('CC-FAKE-1')).json();
    expect(v.overall).toBe('not_satisfied');
    expect(v.checks[0].reasonCode).toBe('CARDANO_RECORD_MISMATCH');
  });

  it('certificate revoked after publishing -> shows revoked now', async () => {
    // Exercise real-mode /verify while keeping the provider in memory. The cache is intentionally stale.
    Object.defineProperty(t.registry, 'kind', { value: 'real' });
    await post(`/certificates/${certs.slsi}/status`, slsi, { status: 'revoked' });
    const v = (await verify('CC-2026-001')).json();
    expect(v.overall).toBe('not_satisfied');
    const revoked = v.checks.find((c: { reasonCode: string; name: string }) => c.reasonCode === 'CERT_REVOKED' && c.name.includes(certs.slsi!));
    expect(revoked).toBeDefined();
    expect(revoked.detail).toMatch(/on \d{4}-\d{2}-\d{2}; valid from 2026-01-01 through 2027-12-31/);
  });

  it('producer revoked after publishing -> registrations check shows revoked', async () => {
    await post('/credentials/GL-1/revoke', gi, {});
    const v = (await verify('CC-2026-001')).json();
    expect(v.checks.find((c: { name: string }) => c.name === 'Producer registrations').state).toBe('revoked');
  });
});
