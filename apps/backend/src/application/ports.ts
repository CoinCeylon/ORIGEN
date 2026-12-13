/**
 * Ports = what the application needs from the outside world, as interfaces.
 * Infrastructure provides two implementations of each: mock (now) and real (M1/M2/M3 later).
 * Use cases only ever see these interfaces, so swapping mock -> real changes no use-case code.
 */

export type TxRef = { txId: string };
export type OriginProgressStage = 'proving' | 'submitted' | 'finalized';
export type OriginProgress = { stage: OriginProgressStage; circuit: string; txId?: string };

import type { CredentialFields } from '@cop/origin/commitments';
import type { ScoreDeliveryRequest, ScoreDeliveryResponse } from '@cop/shared';

/** Midnight: private origin proofs (M1). */
export interface OriginLedgerPort {
  readonly kind: 'mock' | 'real';
  close?(): Promise<void>;
  onProgress?(listener: (event: OriginProgress) => void): () => void;
  /** Register a GI issuer secret's public key hash using the contract admin key. Null means already registered. */
  registerKey(input: { issuerSecret: Uint8Array }): Promise<TxRef | null>;
  issueCredential(input: {
    credCommit: string; producerKey: string; initTotalCommit: string;
    issuerSecret: Uint8Array; credential: CredentialFields; credentialSalt: Uint8Array; totalSalt: Uint8Array;
  }): Promise<TxRef & { leafIndex: number }>;
  recordDelivery(input: {
    deliveryCommit: string; producerKey: string; newTotalCommit: string;
    collectorSecret: Uint8Array; growerSecret: Uint8Array; credential: CredentialFields;
    credentialSalt: Uint8Array; oldTotal: bigint; totalSalt: Uint8Array;
    newTotalSalt: Uint8Array; grams: bigint; dayNumber: bigint; deliverySecret: Uint8Array;
  }): Promise<TxRef & { leafIndex: number }>;
  revokeCredential(input: {
    revocationCode: string; issuerSecret: Uint8Array; credential: CredentialFields; credentialSalt: Uint8Array;
  }): Promise<TxRef>;
  /** Fails (throws OriginProofError) if a nullifier was already spent — the circuit's reuse guard. */
  createBatch(input: MidnightBatchInput): Promise<TxRef>;
  readBatch(batchIdHash: string): Promise<MidnightBatchRecord | null>;
  readonly contractAddress: string;
}

export type MidnightBatchSlotInput = {
  deliverySecret: Uint8Array;
  grams: bigint;
  dayNumber: bigint;
  collectorKeyHash: Uint8Array;
  deliveryLeafIndex: number | null;
  credential: CredentialFields;
  credentialSalt: Uint8Array;
  credentialLeafIndex: number | null;
};

export type MidnightBatchInput = {
  batchIdHash: string;
  product: string;
  weightG: number;
  lossBp: number;
  fingerprint: string;
  nullifiers: string[];
  producerCount: number;
  districtsMask: number;
  smallholderCount: number;
  certResultsHash: string;
  exporterSecret: Uint8Array;
  slots: MidnightBatchSlotInput[];
};

export type MidnightBatchRecord = {
  batchIdHash: string;
  product: string;
  weightG: number;
  fingerprint: string;
  producerCount: number;
  districtsMask: number;
  smallholderCount: number;
  certResultsHash: string;
  txId?: string;
};

/** Circuit failure reason codes mapped by ADR 0002, ADR 0003 and ADR 0005 D7. */
export type OriginProofErrorCode =
  | 'CAPACITY_EXCEEDED'
  | 'DELIVERY_REUSED'
  | 'WEIGHT_IMBALANCE'
  | 'WRONG_PRODUCT'
  | 'CREDENTIAL_REVOKED'
  | 'NOT_GI_ELIGIBLE'
  | 'DELIVERY_UNKNOWN'
  | 'UNREGISTERED_ISSUER'
  | 'GROWER_NOT_CONFIRMED'
  | 'PROOF_FAILED';

export class OriginProofError extends Error {
  constructor(public readonly code: OriginProofErrorCode, message: string) {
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
  publish(record: RegistryRecord, signer: Signer, onSubmitted?: (txId: string) => Promise<void>): Promise<TxRef>;
  /** Wait for a submitted transaction to become visible to the provider. */
  waitForConfirmation(txId: string): Promise<void>;
  /** All records of one type, oldest first (seq = chain order). */
  list(t: string): Promise<ChainRecord[]>;
  /** Read the requested record types from the provider, bypassing any registry snapshot cache. */
  fetchFresh(types: string[]): Promise<ChainRecord[]>;
}

/** Where certificate PDFs live (./storage locally). */
export interface DocumentStorePort {
  /** Returns the path the file was stored at (kept in issuer.certificates.document_path). */
  save(id: string, bytes: Uint8Array): Promise<string>;
  read(id: string): Promise<Uint8Array | null>;
}

export type CheckCapacityInput = {
  product: string;
  districtId: number;
  landSizeAcres: number;
  claimedCapacityKg: number;
};

export type CheckCapacityResult = {
  ok: boolean;
  expectedRangeKg: [number, number];
  reasons: string[];
};

export type ScoreDeliveryResult = ScoreDeliveryResponse & {
  /** Present when the AI service could not be reached (e.g. 'AI unavailable'). */
  reason?: string;
};

/** AI service: flags with reasons, never decides validity (M3). */
export interface AnomalyPort {
  readonly kind: 'mock' | 'real';
  checkCapacity(input: CheckCapacityInput): Promise<CheckCapacityResult>;
  scoreDelivery(input: ScoreDeliveryRequest): Promise<ScoreDeliveryResult>;
}

export interface Ports {
  origin: OriginLedgerPort;
  registry: PublicRegistryPort;
  anomaly: AnomalyPort;
  documents: DocumentStorePort;
}
