import { randomBytes } from 'node:crypto';
import {
  BATCH_SLOTS, PRODUCT_CODE, batchFingerprint, batchIdHash, batchNullifierRoot, encodeBatchId, fromHex, toHex,
  type BatchClaims, type ProductName,
} from '@cop/origin/commitments';

/**
 * Batch values for createBatch (design §6.2, ADR 0005), computed with @cop/origin/commitments so
 * they are the bytes the circuit recomputes. The database keeps hex strings and integer grams;
 * these helpers convert at the boundary.
 */

export const randomHex32 = () => randomBytes(32).toString('hex');

/** H('cop:bid', encodeBatchId(batchId)) as hex: the key of the contract's batches map. */
export const batchIdHashHex = (batchId: string): string => toHex(batchIdHash(encodeBatchId(batchId)));

/** The claims the circuit recounts (§7.3): distinct producers, districts bitmask, distinct smallholders. */
export function batchClaims(inputs: readonly { producerKey: string; districtId: number; smallholder: boolean }[]): BatchClaims {
  const producers = new Map(inputs.map((d) => [d.producerKey, d]));
  let districtsMask = 0n;
  for (const d of inputs) {
    if (!Number.isInteger(d.districtId) || d.districtId < 0 || d.districtId > 31) {
      throw new Error(`districtId must be an integer 0..31, got ${d.districtId}`);
    }
    districtsMask |= 1n << BigInt(d.districtId);
  }
  const smallholderCount = [...producers.values()].filter((p) => p.smallholder).length;
  return { producerCount: BigInt(producers.size), districtsMask, smallholderCount: BigInt(smallholderCount) };
}

/** The used nullifiers in slot order, padded with 32 zero bytes to BATCH_SLOTS. Never sorted. */
export function nullifierSlots(nullifiersHex: readonly string[]): Uint8Array[] {
  if (nullifiersHex.length === 0 || nullifiersHex.length > BATCH_SLOTS) {
    throw new Error(`a batch needs 1..${BATCH_SLOTS} deliveries, got ${nullifiersHex.length}`);
  }
  return [
    ...nullifiersHex.map((n) => fromHex(n, 'nullifier')),
    ...Array.from({ length: BATCH_SLOTS - nullifiersHex.length }, () => new Uint8Array(32)),
  ];
}

/** H('cop:batch', batchIdHash, product, weightG, claimsHash, certResultsHash, nullifiersRoot) as hex. */
export function batchFingerprintHex(input: {
  batchIdHash: string; product: string; weightG: number; claims: BatchClaims;
  certResultsHash: string; nullifiers: readonly string[];
}): string {
  if (!Object.hasOwn(PRODUCT_CODE, input.product)) throw new Error(`unknown product: ${input.product}`);
  if (!Number.isSafeInteger(input.weightG) || input.weightG <= 0) {
    throw new Error(`weightG must be a positive integer number of grams, got ${input.weightG}`);
  }
  return toHex(batchFingerprint({
    batchIdHash: fromHex(input.batchIdHash, 'batchIdHash'),
    product: PRODUCT_CODE[input.product as ProductName],
    weightG: BigInt(input.weightG),
    claims: input.claims,
    certResultsHash: fromHex(input.certResultsHash, 'certResultsHash'),
    nullifiersRoot: batchNullifierRoot(nullifierSlots(input.nullifiers)),
  }));
}
