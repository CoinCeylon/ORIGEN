import { createHash, randomBytes } from 'node:crypto';

/**
 * PLACEHOLDER hashing for mock mode.
 * Real mode: M2's packages/crypto (off-chain) and Compact's persistent hash (in-circuit, M1)
 * replace this. The tags ("cop:cred", "cop:dlv", ...) are the same as design §6.2.
 */
export function h(tag: string, ...parts: (string | number | boolean)[]): string {
  return createHash('sha256').update([tag, ...parts.map(String)].join('|')).digest('hex');
}

export const randomHex32 = () => randomBytes(32).toString('hex');
