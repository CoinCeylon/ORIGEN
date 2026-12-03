/**
 * Off-chain cryptography (design §6.3). Owner: M2.
 * Used for certificates and Cardano records. Never mixed with in-circuit (Compact) hashes.
 */
import * as ed from '@noble/ed25519';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import canonicalize from 'canonicalize';

export { bytesToHex, hexToBytes };

/** RFC 8785 (JCS): one byte-exact JSON string for any object, independent of key order. */
export function canonicalJson(value: unknown): string {
  const out = canonicalize(value);
  if (out === undefined) throw new Error('value cannot be canonicalised');
  return out;
}

/** SHA-256 as 64 lowercase hex chars, of raw bytes or a UTF-8 string. */
export function sha256Hex(data: Uint8Array | string): string {
  return bytesToHex(sha256(typeof data === 'string' ? utf8ToBytes(data) : data));
}

/** SHA-256 of the canonical JSON of an object (e.g. a certificate without its signature). */
export function payloadHash(value: unknown): string {
  return sha256Hex(canonicalJson(value));
}

export type Ed25519KeyPair = { privateKey: string; publicKey: string };

export async function generateKeyPair(): Promise<Ed25519KeyPair> {
  const sk = ed.utils.randomSecretKey();
  return { privateKey: bytesToHex(sk), publicKey: bytesToHex(await ed.getPublicKeyAsync(sk)) };
}

/** Signs a 32-byte hash given as hex. Returns a 128-hex-char signature. */
export async function signHash(hashHex: string, privateKeyHex: string): Promise<string> {
  return bytesToHex(await ed.signAsync(hexToBytes(hashHex), hexToBytes(privateKeyHex)));
}

/** Never throws: malformed input simply fails verification. */
export async function verifyHash(signatureHex: string, hashHex: string, publicKeyHex: string): Promise<boolean> {
  try {
    return await ed.verifyAsync(hexToBytes(signatureHex), hexToBytes(hashHex), hexToBytes(publicKeyHex));
  } catch {
    return false;
  }
}

/** Cardano metadata strings are limited to 64 bytes: split long hex into chunks. */
export const chunk64 = (s: string): string[] => s.match(/.{1,64}/g) ?? [];
export const unchunk = (parts: string[]): string => parts.join('');
