import { describe, expect, it } from 'vitest';
import { canonicalJson, chunk64, generateKeyPair, payloadHash, sha256Hex, signHash, unchunk, verifyHash } from '../src';

describe('canonical JSON', () => {
  it('ignores key order', () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: 3 } })).toBe('{"a":{"c":3,"d":2},"b":1}');
    expect(payloadHash({ x: 1, y: 2 })).toBe(payloadHash({ y: 2, x: 1 }));
  });
});

describe('sha256', () => {
  it('matches the known vector for "abc"', () => {
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});

describe('ed25519', () => {
  it('signs and verifies; any change breaks it', async () => {
    const k = await generateKeyPair();
    const hash = payloadHash({ holder: 'EXP-01' });
    const sig = await signHash(hash, k.privateKey);
    expect(sig).toMatch(/^[0-9a-f]{128}$/);
    expect(await verifyHash(sig, hash, k.publicKey)).toBe(true);
    expect(await verifyHash(sig, payloadHash({ holder: 'EXP-02' }), k.publicKey)).toBe(false);
    const other = await generateKeyPair();
    expect(await verifyHash(sig, hash, other.publicKey)).toBe(false);
    expect(await verifyHash('zz', hash, k.publicKey)).toBe(false);
  });
});

describe('metadata chunks', () => {
  it('splits a 128-char signature into two 64-char parts and back', () => {
    const s = 'a'.repeat(128);
    expect(chunk64(s)).toHaveLength(2);
    expect(unchunk(chunk64(s))).toBe(s);
  });
});
