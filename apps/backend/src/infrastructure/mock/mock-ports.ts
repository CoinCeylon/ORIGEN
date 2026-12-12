import { randomBytes } from 'node:crypto';
import { RULEBOOKS } from '@cop/shared';
import { OriginProofError } from '../../application/ports';
import type {
  AnomalyPort, ChainRecord, MidnightBatchInput, MidnightBatchRecord, DocumentStorePort, OriginLedgerPort, PublicRegistryPort, RegistryRecord, Signer,
} from '../../application/ports';
import type { OriginProgress } from '../../application/ports';

const fakeTx = (prefix: string) => `${prefix}_${randomBytes(16).toString('hex')}`;
const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** In-memory stand-in for the Midnight contract. Same interface as the real adapter. */
export class MockOriginLedger implements OriginLedgerPort {
  readonly kind = 'mock' as const;
  readonly contractAddress = 'mock-origin-contract';
  readonly credentials: string[] = [];
  readonly deliveries: string[] = [];
  readonly revoked = new Set<string>();
  readonly issuerKeys = new Set<string>();
  readonly collectorKeys = new Set<string>();
  readonly spent = new Set<string>();
  readonly batches = new Map<string, MidnightBatchRecord>();
  private readonly progressListeners = new Set<(event: OriginProgress) => void>();

  constructor(private readonly latencyMs = 0) {}

  onProgress(listener: (event: OriginProgress) => void) {
    this.progressListeners.add(listener);
    return () => this.progressListeners.delete(listener);
  }

  private async transaction<T extends { txId: string }>(circuit: string, latency: number, action: () => T): Promise<T> {
    this.emitProgress({ stage: 'proving', circuit });
    await delay(latency);
    const result = action();
    this.emitProgress({ stage: 'submitted', circuit, txId: result.txId });
    this.emitProgress({ stage: 'finalized', circuit, txId: result.txId });
    return result;
  }

  private emitProgress(event: OriginProgress) {
    for (const listener of this.progressListeners) {
      try { listener(event); } catch { /* progress observers must not affect mock writes */ }
    }
  }

  async registerKey(input: { issuerSecret: Uint8Array }) {
    const key = Buffer.from(input.issuerSecret).toString('hex');
    if (this.issuerKeys.has(key)) return null;
    return this.transaction('registerIssuer', this.latencyMs, () => {
      this.issuerKeys.add(key);
      return { txId: fakeTx('mn') };
    });
  }

  async issueCredential(input: { credCommit: string }) {
    return this.transaction('issueCredential', this.latencyMs, () => {
      this.credentials.push(input.credCommit);
      return { txId: fakeTx('mn'), leafIndex: this.credentials.length - 1 };
    });
  }

  async recordDelivery(input: { deliveryCommit: string }) {
    return this.transaction('recordDelivery', this.latencyMs, () => {
      this.deliveries.push(input.deliveryCommit);
      return { txId: fakeTx('mn'), leafIndex: this.deliveries.length - 1 };
    });
  }

  async revokeCredential(input: { revocationCode: string }) {
    return this.transaction('revokeCredential', this.latencyMs, () => {
      this.revoked.add(input.revocationCode);
      return { txId: fakeTx('mn') };
    });
  }

  async createBatch({ nullifiers, ...record }: MidnightBatchInput) {
    if (new Set(nullifiers).size !== nullifiers.length || nullifiers.some((n) => this.spent.has(n))) {
      throw new OriginProofError('DELIVERY_REUSED', 'A delivery nullifier is already spent');
    }
    if (this.batches.has(record.batchIdHash)) throw new OriginProofError('PROOF_FAILED', 'Batch ID already used');
    return this.transaction('createBatch', this.latencyMs * 3, () => {
      nullifiers.forEach((n) => this.spent.add(n));
      const txId = fakeTx('mn');
      this.batches.set(record.batchIdHash, { ...record, txId });
      return { txId };
    });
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

  async publish(record: RegistryRecord, signer: Signer, onSubmitted?: (txId: string) => Promise<void>) {
    await delay(this.latencyMs);
    const txId = fakeTx('ada');
    await onSubmitted?.(txId);
    // structuredClone: what is on-chain can never change afterwards.
    this.records.push({ txId, signer, seq: this.records.length, record: structuredClone(record), blockTime: new Date().toISOString() });
    return { txId };
  }

  async waitForConfirmation(_txId: string) {}

  async list(t: string) {
    return this.records.filter((r) => r.record.t === t).map((r) => structuredClone(r));
  }

  async fetchFresh(types: string[]) {
    const included = new Set(types);
    return this.records.filter((r) => included.has(String(r.record.t))).map((r) => structuredClone(r));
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
