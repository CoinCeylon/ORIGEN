import { createHash, randomBytes } from 'node:crypto';

/**
 * PLACEHOLDER hashing, only for the batch values that have no Compact encoding yet:
 * batchIdHash ('cop:bid'), the nullifiers root and the batch fingerprint ('cop:batch').
 * createBatch (task N4) defines them in contracts/origin/src/commitments.ts and replaces this.
 * Every other §6.2 value comes from @cop/origin/commitments (same bytes as the contract).
 */
export function h(tag: string, ...parts: (string | number | boolean)[]): string {
  return createHash('sha256').update([tag, ...parts.map(String)].join('|')).digest('hex');
}

export const randomHex32 = () => randomBytes(32).toString('hex');
