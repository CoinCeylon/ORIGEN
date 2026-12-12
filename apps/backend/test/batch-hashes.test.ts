import { describe, expect, it } from 'vitest';
import { pureCircuits } from '@cop/origin/contract';
import * as cm from '@cop/origin/commitments';
import { batchIdHash } from '../src/application/batches';
import { batchClaims, batchFingerprintHex, nullifierSlots } from '../src/infrastructure/hashing';

/** The backend's batch values must be the bytes createBatch recomputes (ADR 0005). */
const hexOf = (b: Uint8Array) => cm.toHex(b);
const randomHex = () => hexOf(cm.randomSalt());
const zero = new Uint8Array(32);

type Input = { producerKey: string; districtId: number; smallholder: boolean };

function circuitFingerprint(batchId: string, product: bigint, weightG: bigint, inputs: Input[], certResultsHash: string,
  nullifiers: string[]) {
  const producers = new Map(inputs.map((d) => [d.producerKey, d]));
  const claims = {
    producerCount: BigInt(producers.size),
    districtsMask: inputs.reduce((m, d) => m | pureCircuits.districtBit(BigInt(d.districtId)), 0n),
    smallholderCount: BigInt([...producers.values()].filter((p) => p.smallholder).length),
  };
  const slots = [...nullifiers.map((n) => cm.fromHex(n)), ...Array.from({ length: cm.BATCH_SLOTS - nullifiers.length }, () => zero)];
  return hexOf(pureCircuits.batchFingerprint(pureCircuits.batchIdHash(cm.encodeBatchId(batchId)), product, weightG, claims,
    cm.fromHex(certResultsHash), pureCircuits.batchNullifierRoot(slots)));
}

describe('batch hashes match the compiled contract', () => {
  it('batchIdHash equals pureCircuits.batchIdHash', () => {
    for (const id of ['EXP-2026-0001', 'b', 'batch with spaces / ünïcode']) {
      expect(batchIdHash(id)).toBe(hexOf(pureCircuits.batchIdHash(cm.encodeBatchId(id))));
    }
  });

  it('fingerprint equals pureCircuits.batchFingerprint for a 1-slot batch', () => {
    const inputs = [{ producerKey: randomHex(), districtId: 0, smallholder: true }];
    const nullifiers = [randomHex()];
    const certResultsHash = randomHex();
    const ours = batchFingerprintHex({ batchIdHash: batchIdHash('EXP-1'), product: 'cinnamon', weightG: 142_500,
      claims: batchClaims(inputs), certResultsHash, nullifiers });
    expect(ours).toBe(circuitFingerprint('EXP-1', cm.PRODUCT_CODE.cinnamon, 142_500n, inputs, certResultsHash, nullifiers));
  });

  it('fingerprint equals pureCircuits.batchFingerprint for 10 slots, repeated producers and district 31', () => {
    const [a, b, c] = [randomHex(), randomHex(), randomHex()];
    const inputs: Input[] = Array.from({ length: 10 }, (_, i) => [
      { producerKey: a, districtId: 0, smallholder: true },
      { producerKey: b, districtId: 31, smallholder: false },
      { producerKey: c, districtId: 7, smallholder: true },
    ][i % 3]!);
    const nullifiers = Array.from({ length: 10 }, randomHex);
    const certResultsHash = randomHex();
    const claims = batchClaims(inputs);
    expect(claims).toEqual({ producerCount: 3n, districtsMask: (1n << 31n) | (1n << 7n) | 1n, smallholderCount: 2n });
    const ours = batchFingerprintHex({ batchIdHash: batchIdHash('EXP-10'), product: 'pepper', weightG: 950_000,
      claims, certResultsHash, nullifiers });
    expect(ours).toBe(circuitFingerprint('EXP-10', cm.PRODUCT_CODE.pepper, 950_000n, inputs, certResultsHash, nullifiers));
  });

  it('keeps nullifiers in slot order: reordering changes the fingerprint', () => {
    const inputs = [{ producerKey: randomHex(), districtId: 2, smallholder: false }];
    const nullifiers = [randomHex(), randomHex()];
    const base = { batchIdHash: batchIdHash('EXP-ORDER'), product: 'cinnamon', weightG: 1_000, claims: batchClaims(inputs),
      certResultsHash: randomHex() };
    expect(batchFingerprintHex({ ...base, nullifiers })).not.toBe(batchFingerprintHex({ ...base, nullifiers: [...nullifiers].reverse() }));
    expect(nullifierSlots(nullifiers).slice(2).every((s) => s.every((x) => x === 0))).toBe(true);
  });

  it('rejects bad inputs instead of hashing them', () => {
    const base = { batchIdHash: batchIdHash('EXP-BAD'), product: 'cinnamon', weightG: 1_000,
      claims: batchClaims([{ producerKey: 'p', districtId: 0, smallholder: false }]), certResultsHash: randomHex(),
      nullifiers: [randomHex()] };
    expect(() => batchFingerprintHex({ ...base, nullifiers: Array.from({ length: 11 }, randomHex) })).toThrow(/1\.\.10/);
    expect(() => batchFingerprintHex({ ...base, nullifiers: [] })).toThrow(/1\.\.10/);
    expect(() => batchFingerprintHex({ ...base, product: 'tea' })).toThrow(/unknown product/);
    expect(() => batchFingerprintHex({ ...base, weightG: 1.5 })).toThrow(/integer/);
    expect(() => batchFingerprintHex({ ...base, certResultsHash: '' })).toThrow(/certResultsHash/);
    expect(() => batchClaims([{ producerKey: 'p', districtId: 32, smallholder: false }])).toThrow(/0\.\.31/);
  });
});
