// Off-chain mirror of the contract's hashes and commitments (design §6.2, ADR 0002, ADR 0003).
// Every function returns exactly the bytes the matching pure circuit in origin.compact returns;
// test/credentials.test.ts cross-checks them. Built only on @midnight-ntwrk/compact-runtime
// (persistentHash / persistentCommit) and node:crypto, so the backend can use it without the
// compiled contract. The backend imports it as `@cop/origin/commitments`.
import { createHash, randomBytes } from 'node:crypto';
import {
  CompactTypeBoolean,
  CompactTypeBytes,
  CompactTypeMerkleTreePath,
  CompactTypeUnsignedInteger,
  CompactTypeVector,
  persistentCommit,
  persistentHash,
  StateBoundedMerkleTree,
  type Alignment,
  type CompactType,
  type MerkleTreePath,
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
const uint32 = new CompactTypeUnsignedInteger(4294967295n, 4);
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
const dlvTuple = tuple<[Uint8Array, Uint8Array, Uint8Array, Uint8Array, bigint, bigint, Uint8Array]>(
  bytes32, bytes32, bytes32, bytes32, uint64, uint16, bytes32,
);
/** Same shape as the contract's BatchClaims struct. */
export type BatchClaims = { producerCount: bigint; districtsMask: bigint; smallholderCount: bigint };
const claimsType = product<BatchClaims>(
  ['producerCount', 'districtsMask', 'smallholderCount'],
  { producerCount: uint8, districtsMask: uint32, smallholderCount: uint8 },
);
const batchRootType = new CompactTypeVector(10, bytes32); // BATCH_SLOTS
const batchRootTuple = tuple<[Uint8Array, Uint8Array[]]>(bytes32, batchRootType as CompactType<Uint8Array[]>);
const claimsHashTuple = tuple<[Uint8Array, BatchClaims]>(bytes32, claimsType);
const batchFingerprintTuple = tuple<[Uint8Array, Uint8Array, bigint, bigint, Uint8Array, Uint8Array, Uint8Array]>(
  bytes32, bytes32, uint8, uint64, bytes32, bytes32, bytes32,
);

/** Tree heights of the contract's HistoricMerkleTrees (§7.1). */
export const CREDENTIALS_TREE_HEIGHT = 10;
export const DELIVERIES_TREE_HEIGHT = 12;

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

/** Hex <-> bytes, for values stored as char(64) hex in Postgres. */
export const toHex = (b: Uint8Array): string => Buffer.from(b).toString('hex');
export function fromHex(hex: string, name = 'value'): Uint8Array {
  if (!/^[0-9a-fA-F]{64}$/.test(hex)) throw new Error(`${name} must be 64 hex characters`);
  return new Uint8Array(Buffer.from(hex, 'hex'));
}

/** A fresh 32-byte salt from the OS CSPRNG. */
export const randomSalt = (): Uint8Array => new Uint8Array(randomBytes(32));

/** ADR 0002 D2: producerCode -> Bytes<32> = SHA-256(UTF-8("cop:pcode:" + producerCode)). */
export function encodeProducerCode(producerCode: string): Uint8Array {
  if (producerCode.length === 0) throw new Error('producerCode is empty');
  return new Uint8Array(createHash('sha256').update(`cop:pcode:${producerCode}`, 'utf8').digest());
}

/** SHA-256(UTF-8("cop:bid:" + batchId)): the batch ID as the Bytes<32> input of batchIdHash. */
export function encodeBatchId(batchId: string): Uint8Array {
  if (batchId.length === 0) throw new Error('batchId is empty');
  return new Uint8Array(createHash('sha256').update(`cop:bid:${batchId}`, 'utf8').digest());
}

/** H('cop:bid', batchIdCode); batchIdCode = encodeBatchId(batchId). Key of the batches map. */
export const batchIdHash = (batchIdCode: Uint8Array): Uint8Array =>
  persistentHash(vec2Bytes32, [tag('cop:bid'), check32('batchIdCode', batchIdCode)]);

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

/** H('cop:dlv', deliverySecret, producerKey, credCommit, grams, dayNumber, collectorKeyHash). */
export function deliveryCommit(input: {
  deliverySecret: Uint8Array;
  producerKey: Uint8Array;
  credCommit: Uint8Array;
  grams: bigint;
  dayNumber: bigint;
  collectorKeyHash: Uint8Array;
}): Uint8Array {
  return persistentHash(dlvTuple, [
    tag('cop:dlv'),
    check32('deliverySecret', input.deliverySecret),
    check32('producerKey', input.producerKey),
    check32('credCommit', input.credCommit),
    input.grams,
    input.dayNumber,
    check32('collectorKeyHash', input.collectorKeyHash),
  ]);
}

/** H('cop:nul', deliverySecret) (§6.2); spent in createBatch. Mirrors the nullifier circuit. */
export const nullifier = (deliverySecret: Uint8Array): Uint8Array =>
  persistentHash(vec2Bytes32, [tag('cop:nul'), check32('deliverySecret', deliverySecret)]);

/** Fixed slot count N of createBatch (§7.3). */
export const BATCH_SLOTS = 10;

/** H('cop:nroot', n0..n9): the ten nullifiers in slot order; unused slots are 32 zero bytes. */
export function batchNullifierRoot(nullifiers: readonly Uint8Array[]): Uint8Array {
  if (nullifiers.length !== BATCH_SLOTS) {
    throw new Error(`batch requires exactly ${BATCH_SLOTS} nullifier slots, got ${nullifiers.length}`);
  }
  return persistentHash(batchRootTuple, [tag('cop:nroot'), nullifiers.map((n) => check32('nullifier', n))]);
}

/** H('cop:claims', producerCount, districtsMask, smallholderCount). */
export const batchClaimsHash = (claims: BatchClaims): Uint8Array =>
  persistentHash(claimsHashTuple, [tag('cop:claims'), claims]);

/** H('cop:batch', batchIdHash, product, weightG, claimsHash, certResultsHash, nullifiersRoot) (§6.2). */
export function batchFingerprint(input: {
  batchIdHash: Uint8Array; product: bigint; weightG: bigint; claims: BatchClaims;
  certResultsHash: Uint8Array; nullifiersRoot: Uint8Array;
}): Uint8Array {
  return persistentHash(batchFingerprintTuple, [tag('cop:batch'), check32('batchIdHash', input.batchIdHash),
    input.product, input.weightG, batchClaimsHash(input.claims), check32('certResultsHash', input.certResultsHash),
    check32('nullifiersRoot', input.nullifiersRoot)]);
}

// ---- Day numbers (ADR 0003 D7) ----
const DAY_ZERO_MS = Date.UTC(2026, 0, 1);
const MS_PER_DAY = 86_400_000;

/** Days since 2026-01-01 (UTC) for an ISO calendar date 'YYYY-MM-DD'; fits the contract's Uint<16>. */
export function dayNumber(isoDate: string): bigint {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!m) throw new Error(`date must be YYYY-MM-DD, got ${isoDate}`);
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const ms = Date.UTC(y, mo - 1, d);
  const back = new Date(ms);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) {
    throw new Error(`not a calendar date: ${isoDate}`);
  }
  const days = (ms - DAY_ZERO_MS) / MS_PER_DAY;
  if (days < 0 || days > 65_535) throw new Error(`date out of range (2026-01-01 .. +65535 days): ${isoDate}`);
  return BigInt(days);
}

// ---- Merkle paths ----
/**
 * Path of leaves[index] in a fresh tree of the given height holding `leaves` at indices 0..n-1 in
 * insertion order, i.e. the tree the contract builds with insert(). Uses the same onchain-runtime
 * tree and path encoding as the compiled contract's ledger pathForLeaf. Historic roots stay valid
 * in the contract, so a path computed from any prefix of the leaves that includes the leaf works.
 */
export function merklePath(height: number, leaves: readonly Uint8Array[], index: number): MerkleTreePath<Uint8Array> {
  if (!Number.isInteger(index) || index < 0 || index >= leaves.length) {
    throw new Error(`leaf index ${index} out of range (0..${leaves.length - 1})`);
  }
  if (leaves.length > 2 ** height) throw new Error(`${leaves.length} leaves do not fit a tree of height ${height}`);
  const aligned = (leaf: Uint8Array) => ({ value: bytes32.toValue(check32('leaf', leaf)), alignment: bytes32.alignment() });
  let tree = new StateBoundedMerkleTree(height);
  leaves.forEach((leaf, i) => {
    tree = tree.update(BigInt(i), aligned(leaf));
  });
  const path = tree.rehash().pathForLeaf(BigInt(index), aligned(leaves[index]!));
  return new CompactTypeMerkleTreePath(height, bytes32).fromValue(path.value);
}

/** Path of credential leaves[index] in the credentials tree (height 10). */
export const credentialPath = (leaves: readonly Uint8Array[], index: number): MerkleTreePath<Uint8Array> =>
  merklePath(CREDENTIALS_TREE_HEIGHT, leaves, index);

/** Path of delivery leaves[index] in the deliveries tree (height 12); for createBatch. */
export const deliveryPath = (leaves: readonly Uint8Array[], index: number): MerkleTreePath<Uint8Array> =>
  merklePath(DELIVERIES_TREE_HEIGHT, leaves, index);
