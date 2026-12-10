/**
 * Ports = what the application needs from the outside world, as interfaces.
 * Infrastructure provides two implementations of each: mock (now) and real (M1/M2/M3 later).
 * Use cases only ever see these interfaces, so swapping mock -> real changes no use-case code.
 */

export type TxRef = { txId: string };

/** Midnight: private origin proofs (M1). Methods grow as S3–S5 need them. */
export interface OriginLedgerPort {
  readonly kind: 'mock' | 'real';
  issueCredential(input: { credCommit: string; producerKey: string }): Promise<TxRef & { leafIndex: number }>;
  recordDelivery(input: { deliveryCommit: string; producerKey: string; newTotalCommit: string }): Promise<TxRef & { leafIndex: number }>;
  revokeCredential(input: { revocationCode: string }): Promise<TxRef>;
  /** Fails (throws OriginProofError) if a nullifier was already spent — the circuit's reuse guard. */
  createBatch(input: MidnightBatchInput): Promise<TxRef>;
  readBatch(batchIdHash: string): Promise<MidnightBatchRecord | null>;
  readonly contractAddress: string;
}

export type MidnightBatchInput = {
  batchIdHash: string; product: string; weightG: number; fingerprint: string;
  nullifiers: string[]; producerCount: number; districtsMask: number; smallholderCount: number;
  certResultsHash: string;
};
export type MidnightBatchRecord = Omit<MidnightBatchInput, 'nullifiers'> & { txId: string };

export class OriginProofError extends Error {
  constructor(public readonly code: 'DELIVERY_REUSED' | 'PROOF_FAILED', message: string) {
    super(message);
  }
}

/** Which wallet signed a Cardano transaction. Readers trust registry records only from 'admin'. */
export type Signer = 'admin' | 'exporter' | 'backend' | 'other';

export type RegistryRecord = { t: string; [field: string]: unknown };
/** seq = position in chain order across all label-20261 records; blockTime = ISO time of the block, when known. */
export type ChainRecord = { txId: string; signer: Signer; seq: number; record: RegistryRecord; blockTime?: string | null };

/** Cardano: public registry, certificate fingerprints, batch certificates (M2). Metadata label 20261. */
export interface PublicRegistryPort {
  readonly kind: 'mock' | 'real';
  publish(record: RegistryRecord, signer: Signer): Promise<TxRef>;
  /** All records of one type, oldest first (seq = chain order). */
  list(t: string): Promise<ChainRecord[]>;
}

/** Where certificate PDFs live (./storage locally). */
export interface DocumentStorePort {
  /** Returns the path the file was stored at (kept in issuer.certificates.document_path). */
  save(id: string, bytes: Uint8Array): Promise<string>;
  read(id: string): Promise<Uint8Array | null>;
}

/** AI service: flags with reasons, never decides validity (M3). */
export interface AnomalyPort {
  checkCapacity(input: {
    product: string;
    districtId: number;
    landSizeAcres: number;
    claimedCapacityKg: number;
  }): Promise<{ ok: boolean; expectedRangeKg: [number, number]; reasons: string[] }>;
}

export interface Ports {
  origin: OriginLedgerPort;
  registry: PublicRegistryPort;
  anomaly: AnomalyPort;
  documents: DocumentStorePort;
}
