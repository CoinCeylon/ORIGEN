// N-1 createBatch simulator coverage: successful batches and the circuit-level rejection cases.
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
    return [...slots, ...Array.from({ length: 10 - slots.length }, () => ({ ...slots[0]!, used: false }))];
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
    const nullifiers = slots.map((s) => s.used ? cm.nullifier(s.deliverySecret) : zero);
    const nullifiersRoot = cm.batchNullifierRoot(nullifiers);
    const batchIdHash = overrides.batchIdHash ?? cm.randomSalt();
    const certResultsHash = overrides.certResultsHash ?? cm.randomSalt();
    const weightG = overrides.weightG ?? used.reduce((sum, s) => sum + s.grams, 0n) * 95n / 100n;
    const lossBp = overrides.lossBp ?? 500n;
    const fingerprint = cm.batchFingerprint({ batchIdHash, product, weightG, claims, certResultsHash, nullifiersRoot });
    return {
      ps: { exporterSecret: overrides.exporterSecret ?? exporter, batchSlots: padded(slots) } satisfies OriginPrivateState,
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
    const nullifiers = Array.from({ length: 10 }, (_, i) => i % 3 === 0 ? cm.randomSalt() : zero);
    const claims = { producerCount: 3n, districtsMask: 0b10101n, smallholderCount: 2n };
    const batchIdHash = cm.randomSalt();
    const certResultsHash = cm.randomSalt();
    const root = cm.batchNullifierRoot(nullifiers);
    expect(hex(root)).toBe(hex(pureCircuits.batchNullifierRoot(nullifiers)));
    expect(hex(cm.batchClaimsHash(claims))).toBe(hex(pureCircuits.batchClaimsHash(claims)));
    expect(hex(cm.batchFingerprint({ batchIdHash, product: cm.PRODUCT_CODE.cinnamon, weightG: 10_000n,
      claims, certResultsHash, nullifiersRoot: root }))).toBe(hex(pureCircuits.batchFingerprint(
      batchIdHash, cm.PRODUCT_CODE.cinnamon, 10_000n, claims, certResultsHash, root)));
  });

  it('proves one delivery and stores its batch record and nullifier', async () => {
    const p = await issue();
    const r = await record(p, 150n * KG);
    const b = publicBatch([r.slot]);
    await submit(b);
    expect(sim.ledger.batches.member(b.batchIdHash)).toBe(true);
    expect(sim.ledger.spent.member(cm.nullifier(r.slot.deliverySecret))).toBe(true);
  });

  it('proves three deliveries and counts distinct producers and districts', async () => {
    const slots: BatchSlot[] = [];
    for (let i = 0; i < 3; i += 1) slots.push((await record(await issue(), 100n * KG)).slot);
    const b = publicBatch(slots);
    await submit(b);
    expect(sim.ledger.spent.size()).toBe(3n);
    expect(sim.ledger.batches.member(b.batchIdHash)).toBe(true);
  });

  it('rejects a nullifier already spent by another batch (A2)', async () => {
    const r = await record(await issue(), 100n * KG);
    await submit(publicBatch([r.slot]));
    await expect(submit(publicBatch([r.slot]))).rejects.toThrow(/DELIVERY_REUSED/);
  });

  it('rejects duplicate delivery slots (A3)', async () => {
    const r = await record(await issue(), 100n * KG);
    await expect(submit(publicBatch([r.slot, r.slot]))).rejects.toThrow(/DELIVERY_REUSED/);
  });

  it('rejects a batch above the processed input weight (A4)', async () => {
    const r = await record(await issue(), 100n * KG);
    await expect(submit(publicBatch([r.slot], { weightG: 1_200n * KG }))).rejects.toThrow(/WEIGHT_IMBALANCE/);
  });

  it('rejects a delivery with a revoked credential (A5)', async () => {
    const p = await issue();
    const r = await record(p, 100n * KG);
    await sim.call('revokeCredential', { issuerSecret: issuer, credential: p.fields, credentialSalt: p.salt },
      cm.revocationCode(p.cc));
    await expect(submit(publicBatch([r.slot]))).rejects.toThrow(/CREDENTIAL_REVOKED/);
  });

  it('rejects wrong product, non-GI credentials, and an unregistered exporter', async () => {
    const cinnamon = await record(await issue(), 100n * KG);
    await expect(submit(publicBatch([cinnamon.slot], { product: cm.PRODUCT_CODE.pepper }))).rejects.toThrow(/wrong product/);
    const notGi = await record(await issue({ giEligible: false }), 100n * KG);
    await expect(submit(publicBatch([notGi.slot]))).rejects.toThrow(/not GI-eligible/);
    await expect(submit(publicBatch([cinnamon.slot], { exporterSecret: cm.randomSalt() }))).rejects.toThrow(/UNREGISTERED_EXPORTER/);
  });

  it('rejects reused batch IDs and batches with no used slots', async () => {
    const r = await record(await issue(), 100n * KG);
    const first = publicBatch([r.slot]);
    await submit(first);
    const reused = publicBatch([r.slot], { batchIdHash: first.batchIdHash });
    await expect(submit(reused)).rejects.toThrow(/batch already exists/);
    const empty = publicBatch([r.slot]);
    const emptyPrivateState = { ...empty.ps, batchSlots: empty.ps.batchSlots!.map((slot) => ({ ...slot, used: false })) };
    await expect(sim.call('createBatch', emptyPrivateState, ...empty.args)).rejects.toThrow(/empty batch/);
  });
});
