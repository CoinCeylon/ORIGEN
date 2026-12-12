// createBatch simulator coverage (§7.2, §14 A2–A5): successful batches and every circuit-level rejection.
import { beforeEach, describe, expect, it } from 'vitest';
import { pureCircuits, type BatchSlot } from '../managed/origin/contract/index.js';
import * as cm from '../src/commitments.js';
import type { OriginPrivateState } from '../src/witnesses.js';
import { OriginSimulator } from './simulator.js';

const YEAR = 2026n;
const KG = 1_000n;
const ADMIN_SECRET = cm.randomSalt();
const ADMIN = { adminSecret: ADMIN_SECRET };
const zero = new Uint8Array(32);
const hex = (b: Uint8Array) => Buffer.from(b).toString('hex');

type Producer = {
  fields: cm.CredentialFields; salt: Uint8Array; cc: Uint8Array; pk: Uint8Array;
  growerSecret: Uint8Array; totalG: bigint; totalSalt: Uint8Array;
};
type Recorded = { producer: Producer; slot: BatchSlot };

describe('createBatch (simulator)', () => {
  let sim: OriginSimulator;
  let issuer: Uint8Array;
  let collector: Uint8Array;
  let exporter: Uint8Array;
  let credentials: Uint8Array[];
  let deliveries: Uint8Array[];

  async function issue(overrides: Partial<cm.CredentialFields> = {}): Promise<Producer> {
    const growerSecret = cm.randomSalt();
    const fields: cm.CredentialFields = {
      producerCode: cm.encodeProducerCode(`BATCH-${credentials.length}`),
      product: cm.PRODUCT_CODE.cinnamon, districtId: BigInt(credentials.length % 5),
      capacityG: 500n * KG, giEligible: true, smallholder: credentials.length % 2 === 0,
      periodYear: YEAR, issuerKeyHash: cm.issuerKeyHash(issuer), growerPk: cm.growerPk(growerSecret),
      ...overrides,
    };
    const salt = cm.randomSalt();
    const totalSalt = cm.randomSalt();
    const cc = cm.credCommit(fields, salt);
    const pk = cm.producerKey(fields.producerCode, fields.periodYear);
    await sim.call('issueCredential', { issuerSecret: issuer, credential: fields, credentialSalt: salt, totalSalt },
      cc, pk, cm.totalCommit(pk, 0n, totalSalt));
    credentials.push(cc);
    return { fields, salt, cc, pk, growerSecret, totalG: 0n, totalSalt };
  }

  async function record(producer: Producer, grams: bigint): Promise<Recorded> {
    const deliverySecret = cm.randomSalt();
    const day = cm.dayNumber('2026-12-10');
    const collectorKeyHash = cm.collectorKeyHash(collector);
    const dc = cm.deliveryCommit({ deliverySecret, producerKey: producer.pk, credCommit: producer.cc,
      grams, dayNumber: day, collectorKeyHash });
    const nextSalt = cm.randomSalt();
    const credentialPath = cm.credentialPath(credentials, credentials.findIndex((x) => hex(x) === hex(producer.cc)));
    await sim.call('recordDelivery', {
      collectorSecret: collector, growerSecret: producer.growerSecret,
      credential: producer.fields, credentialSalt: producer.salt, credentialPath,
      oldTotal: producer.totalG, totalSalt: producer.totalSalt, newTotalSalt: nextSalt,
      grams, dayNumber: day, deliverySecret,
    }, dc, producer.pk, cm.totalCommit(producer.pk, producer.totalG + grams, nextSalt));
    const index = deliveries.length;
    deliveries.push(dc);
    producer.totalG += grams;
    producer.totalSalt = nextSalt;
    return { producer, slot: {
      used: true, deliverySecret, grams, day, collectorKeyHash,
      deliveryPath: cm.deliveryPath(deliveries, index),
      credential: producer.fields, credentialSalt: producer.salt, credentialPath,
    } };
  }

  function padded(slots: readonly BatchSlot[]): BatchSlot[] {
    if (slots.length === 0) throw new Error('use a real slot as the padding template');
    return [...slots, ...Array.from({ length: cm.BATCH_SLOTS - slots.length }, () => ({ ...slots[0]!, used: false }))];
  }

  function publicBatch(slots: readonly BatchSlot[], overrides: {
    product?: bigint; weightG?: bigint; lossBp?: bigint; batchIdHash?: Uint8Array;
    claims?: cm.BatchClaims; exporterSecret?: Uint8Array; certResultsHash?: Uint8Array;
  } = {}) {
    const product = overrides.product ?? cm.PRODUCT_CODE.cinnamon;
    const used = slots.filter((s) => s.used);
    const producers = new Set(used.map((s) => hex(cm.producerKey(s.credential.producerCode, s.credential.periodYear))));
    const districtsMask = used.reduce((m, s) => m | (1n << s.credential.districtId), 0n);
    const smallholders = new Set(used.filter((s) => s.credential.smallholder)
      .map((s) => hex(cm.producerKey(s.credential.producerCode, s.credential.periodYear))));
    const claims = overrides.claims ?? { producerCount: BigInt(producers.size), districtsMask,
      smallholderCount: BigInt(smallholders.size) };
    const batchSlots = padded(slots);
    const nullifiers = batchSlots.map((s) => s.used ? cm.nullifier(s.deliverySecret) : zero);
    const nullifiersRoot = cm.batchNullifierRoot(nullifiers);
    const batchIdHash = overrides.batchIdHash ?? cm.randomSalt();
    const certResultsHash = overrides.certResultsHash ?? cm.randomSalt();
    const weightG = overrides.weightG ?? used.reduce((sum, s) => sum + s.grams, 0n) * 95n / 100n;
    const lossBp = overrides.lossBp ?? 500n;
    const fingerprint = cm.batchFingerprint({ batchIdHash, product, weightG, claims, certResultsHash, nullifiersRoot });
    return {
      ps: { exporterSecret: overrides.exporterSecret ?? exporter, batchSlots } satisfies OriginPrivateState,
      args: [batchIdHash, product, weightG, lossBp, claims, certResultsHash, fingerprint] as const,
      batchIdHash,
    };
  }

  const submit = (b: ReturnType<typeof publicBatch>) => sim.call('createBatch', b.ps, ...b.args);

  beforeEach(async () => {
    sim = await OriginSimulator.deploy(cm.adminKeyHash(ADMIN_SECRET));
    await sim.call('setYear', ADMIN, YEAR);
    issuer = cm.randomSalt(); collector = cm.randomSalt(); exporter = cm.randomSalt();
    credentials = []; deliveries = [];
    await sim.call('registerIssuer', ADMIN, cm.issuerKeyHash(issuer));
    await sim.call('registerCollector', ADMIN, cm.collectorKeyHash(collector));
    await sim.call('registerExporter', ADMIN, cm.exporterKeyHash(exporter));
  });

  it('keeps off-chain batch hashes byte-for-byte aligned with the Compact pure circuits', () => {
    const secret = cm.randomSalt();
    expect(hex(cm.nullifier(secret))).toBe(hex(pureCircuits.nullifier(secret)));
    const code = cm.encodeBatchId('EXP-2026-0001');
    expect(hex(cm.batchIdHash(code))).toBe(hex(pureCircuits.batchIdHash(code)));
    const nullifiers = Array.from({ length: cm.BATCH_SLOTS }, (_, i) => i % 3 === 0 ? cm.randomSalt() : zero);
    const claims = { producerCount: 3n, districtsMask: 0b10101n, smallholderCount: 2n };
    const batchIdHash = cm.randomSalt();
    const certResultsHash = cm.randomSalt();
    const root = cm.batchNullifierRoot(nullifiers);
    expect(hex(root)).toBe(hex(pureCircuits.batchNullifierRoot(nullifiers)));
    expect(hex(cm.batchClaimsHash(claims))).toBe(hex(pureCircuits.batchClaimsHash(claims)));
    expect(hex(cm.batchFingerprint({ batchIdHash, product: cm.PRODUCT_CODE.cinnamon, weightG: 10_000n,
      claims, certResultsHash, nullifiersRoot: root }))).toBe(hex(pureCircuits.batchFingerprint(
      batchIdHash, cm.PRODUCT_CODE.cinnamon, 10_000n, claims, certResultsHash, root)));
    for (const d of [0n, 1n, 5n, 31n]) expect(pureCircuits.districtBit(d)).toBe(1n << d);
  });

  it('proves one delivery and stores its batch record and nullifier', async () => {
    const p = await issue();
    const r = await record(p, 150n * KG);
    const b = publicBatch([r.slot]);
    await submit(b);
    expect(sim.ledger.spent.member(cm.nullifier(r.slot.deliverySecret))).toBe(true);
    const rec = sim.ledger.batches.lookup(b.batchIdHash);
    expect(hex(rec.fingerprint)).toBe(hex(b.args[6]));
    expect(rec.weightG).toBe(b.args[2]);
    expect(rec).toMatchObject({ producerCount: 1n, districtsMask: 1n << p.fields.districtId, smallholderCount: 1n });
    expect(hex(rec.exporterKeyHash)).toBe(hex(cm.exporterKeyHash(exporter)));
    expect(hex(rec.certResultsHash)).toBe(hex(b.args[5]));
  });

  it('proves three deliveries and counts distinct producers, districts and smallholders', async () => {
    const slots: BatchSlot[] = [];
    for (let i = 0; i < 3; i += 1) slots.push((await record(await issue(), 100n * KG)).slot);
    const b = publicBatch(slots);
    await submit(b);
    expect(sim.ledger.spent.size()).toBe(3n);
    // issue(): districts 0, 1, 2; smallholder for credentials 0 and 2.
    expect(sim.ledger.batches.lookup(b.batchIdHash)).toMatchObject(
      { producerCount: 3n, districtsMask: 0b111n, smallholderCount: 2n });
  });

  it('counts a producer with several deliveries once', async () => {
    const p = await issue();
    const other = await issue();
    const slots = [(await record(p, 50n * KG)).slot, (await record(other, 50n * KG)).slot, (await record(p, 50n * KG)).slot];
    const b = publicBatch(slots);
    expect(b.args[4]).toEqual({ producerCount: 2n, districtsMask: 0b11n, smallholderCount: 1n });
    await submit(b);
    expect(sim.ledger.spent.size()).toBe(3n);
  });

  it('rejects claims that do not match the slots', async () => {
    const r = await record(await issue(), 100n * KG);
    const inflated = { producerCount: 1n, districtsMask: 1n, smallholderCount: 0n };
    await expect(submit(publicBatch([r.slot], { claims: { ...inflated, producerCount: 2n } }))).rejects.toThrow(/claims mismatch/);
    await expect(submit(publicBatch([r.slot], { claims: { ...inflated, districtsMask: 0b11n } }))).rejects.toThrow(/claims mismatch/);
    await expect(submit(publicBatch([r.slot], { claims: inflated }))).rejects.toThrow(/claims mismatch/); // is a smallholder
  });

  it('rejects a fingerprint that does not recompute', async () => {
    const r = await record(await issue(), 100n * KG);
    const b = publicBatch([r.slot]);
    const [id, product, weightG, lossBp, claims, certResultsHash] = b.args;
    await expect(sim.call('createBatch', b.ps, id, product, weightG, lossBp, claims, certResultsHash, cm.randomSalt()))
      .rejects.toThrow(/fingerprint mismatch/);
  });

  it('rejects a nullifier already spent by another batch (A2)', async () => {
    const r = await record(await issue(), 100n * KG);
    await submit(publicBatch([r.slot]));
    await expect(submit(publicBatch([r.slot]))).rejects.toThrow(/DELIVERY_REUSED/);
  });

  it('rejects the same delivery twice in one batch (A3)', async () => {
    const r = await record(await issue(), 100n * KG);
    await expect(submit(publicBatch([r.slot, r.slot]))).rejects.toThrow(/DELIVERY_REUSED/);
    const other = await record(await issue(), 100n * KG);
    await expect(submit(publicBatch([r.slot, other.slot, r.slot]))).rejects.toThrow(/DELIVERY_REUSED/);
  });

  it('rejects a 1,200 kg batch from 1,000 kg of inputs (A4)', async () => {
    const r = await record(await issue({ capacityG: 2_000n * KG }), 1_000n * KG);
    await expect(submit(publicBatch([r.slot], { weightG: 1_200n * KG, lossBp: 0n }))).rejects.toThrow(/WEIGHT_IMBALANCE/);
  });

  it('accepts weight exactly at the loss allowance and rejects one gram more', async () => {
    const r = await record(await issue(), 100n * KG);
    // 100 kg in, 5% loss: at most 95 kg out.
    await expect(submit(publicBatch([r.slot], { weightG: 95n * KG + 1n, lossBp: 500n }))).rejects.toThrow(/WEIGHT_IMBALANCE/);
    await submit(publicBatch([r.slot], { weightG: 95n * KG, lossBp: 500n }));
  });

  it('rejects a loss allowance above 100%', async () => {
    const r = await record(await issue(), 100n * KG);
    await expect(submit(publicBatch([r.slot], { lossBp: 10_001n }))).rejects.toThrow(/invalid loss allowance/);
  });

  it('rejects a delivery whose credential was revoked (A5)', async () => {
    const p = await issue();
    const r = await record(p, 100n * KG);
    await sim.call('revokeCredential', { issuerSecret: issuer, credential: p.fields, credentialSalt: p.salt },
      cm.revocationCode(p.cc));
    await expect(submit(publicBatch([r.slot]))).rejects.toThrow(/CREDENTIAL_REVOKED/);
  });

  it('rejects a delivery for a different product', async () => {
    const cinnamon = await record(await issue(), 100n * KG);
    await expect(submit(publicBatch([cinnamon.slot], { product: cm.PRODUCT_CODE.pepper }))).rejects.toThrow(/WRONG_PRODUCT/);
    await expect(submit(publicBatch([cinnamon.slot], { product: 7n }))).rejects.toThrow(/WRONG_PRODUCT/);
  });

  it('rejects a delivery from a producer who is not GI-eligible', async () => {
    const notGi = await record(await issue({ giEligible: false }), 100n * KG);
    await expect(submit(publicBatch([notGi.slot]))).rejects.toThrow(/NOT_GI_ELIGIBLE/);
  });

  it('rejects an unregistered exporter', async () => {
    const r = await record(await issue(), 100n * KG);
    await expect(submit(publicBatch([r.slot], { exporterSecret: cm.randomSalt() }))).rejects.toThrow(/exporter not registered/);
  });

  it('rejects a delivery that is not in the deliveries tree', async () => {
    const r = await record(await issue(), 100n * KG);
    const forged = { ...r.slot, grams: r.slot.grams + 1n, deliveryPath: { ...r.slot.deliveryPath, leaf: cm.deliveryCommit({
      deliverySecret: r.slot.deliverySecret, producerKey: r.producer.pk, credCommit: r.producer.cc,
      grams: r.slot.grams + 1n, dayNumber: r.slot.day, collectorKeyHash: r.slot.collectorKeyHash }) } };
    await expect(submit(publicBatch([forged]))).rejects.toThrow(/DELIVERY_UNKNOWN/);
  });

  it('rejects a reused batch ID', async () => {
    const r1 = await record(await issue(), 100n * KG);
    const r2 = await record(await issue(), 100n * KG);
    const first = publicBatch([r1.slot]);
    await submit(first);
    await expect(submit(publicBatch([r2.slot], { batchIdHash: first.batchIdHash }))).rejects.toThrow(/batch already exists/);
  });

  it('rejects a batch with no used slots', async () => {
    const r = await record(await issue(), 100n * KG);
    const empty = publicBatch([r.slot]);
    const ps = { ...empty.ps, batchSlots: empty.ps.batchSlots.map((slot) => ({ ...slot, used: false })) };
    await expect(sim.call('createBatch', ps, ...empty.args)).rejects.toThrow(/empty batch/);
  });
});
