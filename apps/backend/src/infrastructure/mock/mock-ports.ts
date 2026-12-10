import { randomBytes } from 'node:crypto';
import { RULEBOOKS } from '@cop/shared';
import { OriginProofError } from '../../application/ports';
import type {
  AnomalyPort, ChainRecord, MidnightBatchInput, MidnightBatchRecord, DocumentStorePort, OriginLedgerPort, PublicRegistryPort, RegistryRecord, Signer,
} from '../../application/ports';

const fakeTx = (prefix: string) => `${prefix}_${randomBytes(16).toString('hex')}`;
const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** In-memory stand-in for the Midnight contract. Same interface as the real adapter. */
export class MockOriginLedger implements OriginLedgerPort {
  readonly kind = 'mock' as const;
  readonly contractAddress = 'mock-origin-contract';
  readonly credentials: string[] = [];
  readonly deliveries: string[] = [];
  readonly revoked = new Set<string>();
  readonly spent = new Set<string>();
  readonly batches = new Map<string, MidnightBatchRecord>();

  constructor(private readonly latencyMs = 0) {}

  async issueCredential(input: { credCommit: string }) {
    await delay(this.latencyMs);
    this.credentials.push(input.credCommit);
    return { txId: fakeTx('mn'), leafIndex: this.credentials.length - 1 };
  }

  async recordDelivery(input: { deliveryCommit: string }) {
    await delay(this.latencyMs);
    this.deliveries.push(input.deliveryCommit);
    return { txId: fakeTx('mn'), leafIndex: this.deliveries.length - 1 };
  }

  async revokeCredential(input: { revocationCode: string }) {
    await delay(this.latencyMs);
    this.revoked.add(input.revocationCode);
    return { txId: fakeTx('mn') };
  }

  async createBatch({ nullifiers, ...record }: MidnightBatchInput) {
    await delay(this.latencyMs * 3); // proving is the slow step
    if (new Set(nullifiers).size !== nullifiers.length || nullifiers.some((n) => this.spent.has(n))) {
      throw new OriginProofError('DELIVERY_REUSED', 'A delivery nullifier is already spent');
    }
    if (this.batches.has(record.batchIdHash)) throw new OriginProofError('PROOF_FAILED', 'Batch ID already used');
    nullifiers.forEach((n) => this.spent.add(n));
    const txId = fakeTx('mn');
    this.batches.set(record.batchIdHash, { ...record, txId });
    return { txId };
  }

  async readBatch(batchIdHash: string) {
    return this.batches.get(batchIdHash) ?? null;
  }
}

/** In-memory stand-in for Cardano metadata records under label 20261. */
export class MockPublicRegistry implements PublicRegistryPort {
  readonly kind = 'mock' as const;
  readonly records: ChainRecord[] = [];

  constructor(private readonly latencyMs = 0) {}

  async publish(record: RegistryRecord, signer: Signer) {
    await delay(this.latencyMs);
    const txId = fakeTx('ada');
    // structuredClone: what is on-chain can never change afterwards.
    this.records.push({ txId, signer, seq: this.records.length, record: structuredClone(record), blockTime: new Date().toISOString() });
    return { txId };
  }

  async list(t: string) {
    return this.records.filter((r) => r.record.t === t).map((r) => structuredClone(r));
  }
}

/** Rule-only stand-in for the AI service: capacity must fit land x district yield range. */
export class MockAnomaly implements AnomalyPort {
  async checkCapacity(input: {
    product: string;
    districtId: number;
    landSizeAcres: number;
    claimedCapacityKg: number;
  }) {
    const ref = RULEBOOKS[input.product]?.aiYieldRefKgPerAcre.find(
      (y) => y.district === input.districtId,
    );
    if (!ref) return { ok: false, expectedRangeKg: [0, 0] as [number, number], reasons: ['No yield reference for this district'] };
    const lo = Math.round(ref.low * input.landSizeAcres);
    const hi = Math.round(ref.high * input.landSizeAcres);
    const ok = input.claimedCapacityKg >= lo * 0.5 && input.claimedCapacityKg <= hi * 1.6;
    return {
      ok,
      expectedRangeKg: [lo, hi] as [number, number],
      reasons: ok ? [] : [`Claimed ${input.claimedCapacityKg} kg is far outside the expected ${lo}–${hi} kg for this land`],
    };
  }
}

/** In-memory document store for tests. */
export class MemoryDocumentStore implements DocumentStorePort {
  readonly files = new Map<string, Uint8Array>();
  async save(id: string, bytes: Uint8Array) { this.files.set(id, bytes); return `memory:${id}`; }
  async read(id: string) { return this.files.get(id) ?? null; }
}
