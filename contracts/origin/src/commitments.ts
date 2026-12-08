// Off-chain mirror of the contract's hashes and commitments (design §6.2, ADR 0002).
// Every function returns exactly the bytes the matching pure circuit in origin.compact returns;
// test/credentials.test.ts cross-checks them. Built only on @midnight-ntwrk/compact-runtime
// (persistentHash / persistentCommit) and node:crypto, so the backend can use it without the
// compiled contract.
import { createHash, randomBytes } from 'node:crypto';
import {
  CompactTypeBoolean,
  CompactTypeBytes,
  CompactTypeUnsignedInteger,
  CompactTypeVector,
  persistentCommit,
  persistentHash,
  type Alignment,
  type CompactType,
  type Value,
} from '@midnight-ntwrk/compact-runtime';

/** The committed credential fields, same shape as the contract's CredentialFields struct. */
export type CredentialFields = {
  producerCode: Uint8Array; // encodeProducerCode(code)
  product: bigint; // PRODUCT_CODE
  districtId: bigint; // 0..31
  capacityG: bigint; // integer grams
  giEligible: boolean;
  smallholder: boolean;
  periodYear: bigint;
  issuerKeyHash: Uint8Array;
  growerPk: Uint8Array;
};

/** ADR 0002 D2: product is a small number. Never reorder; append new products only. */
export const PRODUCT_CODE = { cinnamon: 0n, pepper: 1n } as const;
export type ProductName = keyof typeof PRODUCT_CODE;

// ---- Compact type descriptors (same as the compiler's generated ones) ----
const bytes32 = new CompactTypeBytes(32);
const uint8 = new CompactTypeUnsignedInteger(255n, 1);
const uint16 = new CompactTypeUnsignedInteger(65535n, 2);
const uint64 = new CompactTypeUnsignedInteger(18446744073709551615n, 8);
const vec2Bytes32 = new CompactTypeVector(2, bytes32);

type Field<S> = { [K in keyof S]: CompactType<S[K]> };

/** A Compact tuple / struct: field encodings concatenated in declaration order. */
function product<S extends Record<string | number, unknown>>(keys: (keyof S)[], fields: Field<S>): CompactType<S> {
  return {
    alignment: (): Alignment => keys.flatMap((k) => fields[k].alignment()),
    toValue: (v: S): Value => keys.flatMap((k) => fields[k].toValue(v[k])),
    fromValue: (value: Value): S => {
      const out = {} as S;
      for (const k of keys) out[k] = fields[k].fromValue(value) as S[typeof k];
      return out;
    },
  };
}

const credentialFieldsType = product<CredentialFields>(
  ['producerCode', 'product', 'districtId', 'capacityG', 'giEligible', 'smallholder', 'periodYear', 'issuerKeyHash', 'growerPk'],
  {
    producerCode: bytes32,
    product: uint8,
    districtId: uint8,
    capacityG: uint64,
    giEligible: CompactTypeBoolean,
    smallholder: CompactTypeBoolean,
    periodYear: uint16,
    issuerKeyHash: bytes32,
    growerPk: bytes32,
  },
);

/** Tuples as arrays: [tag, CredentialFields], [tag, Bytes<32>, Uint<16>], [tag, Bytes<32>, Uint<64>]. */
function tuple<T extends unknown[]>(...types: { [K in keyof T]: CompactType<T[K]> }): CompactType<T> {
  return {
    alignment: () => types.flatMap((t) => t.alignment()),
    toValue: (v: T) => types.flatMap((t, i) => t.toValue(v[i])),
    fromValue: (value: Value) => types.map((t) => t.fromValue(value)) as T,
  };
}

const credTuple = tuple<[Uint8Array, CredentialFields]>(bytes32, credentialFieldsType);
const pkeyTuple = tuple<[Uint8Array, Uint8Array, bigint]>(bytes32, bytes32, uint16);
const totTuple = tuple<[Uint8Array, Uint8Array, bigint]>(bytes32, bytes32, uint64);

// ---- Helpers ----
/** Compact pad(32, s): UTF-8 bytes of s, zero-padded to 32. */
export function tag(s: string): Uint8Array {
  const b = new TextEncoder().encode(s);
  if (b.length > 32) throw new Error(`tag too long: ${s}`);
  const out = new Uint8Array(32);
  out.set(b);
  return out;
}

function check32(name: string, b: Uint8Array): Uint8Array {
  if (b.length !== 32) throw new Error(`${name} must be 32 bytes, got ${b.length}`);
  return b;
}

const keyHash = (t: string, secret: Uint8Array): Uint8Array =>
  persistentHash(vec2Bytes32, [tag(t), check32('secret', secret)]);

/** A fresh 32-byte salt from the OS CSPRNG. */
export const randomSalt = (): Uint8Array => new Uint8Array(randomBytes(32));

/** ADR 0002 D2: producerCode -> Bytes<32> = SHA-256(UTF-8("cop:pcode:" + producerCode)). */
export function encodeProducerCode(producerCode: string): Uint8Array {
  if (producerCode.length === 0) throw new Error('producerCode is empty');
  return new Uint8Array(createHash('sha256').update(`cop:pcode:${producerCode}`, 'utf8').digest());
}

// ---- §6.2 values ----
export const adminKeyHash = (adminSecret: Uint8Array): Uint8Array => keyHash('cop:admin', adminSecret);
export const issuerKeyHash = (issuerSecret: Uint8Array): Uint8Array => keyHash('cop:issuer', issuerSecret);
export const collectorKeyHash = (collectorSecret: Uint8Array): Uint8Array => keyHash('cop:collector', collectorSecret);
export const exporterKeyHash = (exporterSecret: Uint8Array): Uint8Array => keyHash('cop:exporter', exporterSecret);
export const growerPk = (growerSecret: Uint8Array): Uint8Array => keyHash('cop:grower', growerSecret);

/** Commit('cop:cred', fields...; salt). */
export function credCommit(fields: CredentialFields, salt: Uint8Array): Uint8Array {
  return persistentCommit(credTuple, [tag('cop:cred'), fields], check32('salt', salt));
}

/** H('cop:pkey', producerCode, periodYear); producerCode already encoded (encodeProducerCode). */
export function producerKey(producerCode: Uint8Array, periodYear: bigint): Uint8Array {
  return persistentHash(pkeyTuple, [tag('cop:pkey'), check32('producerCode', producerCode), periodYear]);
}

/** Commit('cop:tot', producerKey, totalG; salt_t). */
export function totalCommit(pk: Uint8Array, totalG: bigint, salt: Uint8Array): Uint8Array {
  return persistentCommit(totTuple, [tag('cop:tot'), check32('producerKey', pk), totalG], check32('salt', salt));
}

/** H('cop:rev', credCommit). */
export const revocationCode = (cc: Uint8Array): Uint8Array =>
  persistentHash(vec2Bytes32, [tag('cop:rev'), check32('credCommit', cc)]);
