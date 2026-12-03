import { randomBytes } from 'node:crypto';
import { RULEBOOKS } from '@cop/shared';
import type { AnomalyPort, OriginLedgerPort, PublicRegistryPort } from '../../application/ports';

const fakeTx = (prefix: string) => `${prefix}_${randomBytes(16).toString('hex')}`;
const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** In-memory stand-in for the Midnight contract. Same interface as the real adapter. */
export class MockOriginLedger implements OriginLedgerPort {
  readonly kind = 'mock' as const;
  readonly credentials: string[] = [];
  readonly deliveries: string[] = [];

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
}

/** In-memory stand-in for Cardano metadata records under label 20261. */
export class MockPublicRegistry implements PublicRegistryPort {
  readonly kind = 'mock' as const;
  readonly records: { txId: string; record: { t: string } }[] = [];

  constructor(private readonly latencyMs = 0) {}

  async publish(record: { t: string; [field: string]: unknown }) {
    await delay(this.latencyMs);
    const txId = fakeTx('ada');
    this.records.push({ txId, record });
    return { txId };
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
