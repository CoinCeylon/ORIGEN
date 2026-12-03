import type { BatchStatus, CheckResult, PublicClaims, ReasonCode, Rulebook } from '@cop/shared';
import { DomainError } from './errors';

/**
 * Batch rules (design §7.2 createBatch, §9.3). Pure functions.
 * The backend runs them as fast pre-checks; the Midnight circuit enforces the same
 * assertions in zero knowledge and remains the source of truth.
 */

/** Allowed state changes (design §9.3). Anything else is a bug. */
const TRANSITIONS: Record<BatchStatus, BatchStatus[]> = {
  draft: ['validating'],
  validating: ['proving', 'rejected'],
  rejected: [],
  proving: ['midnight_recorded', 'failed_proof'],
  failed_proof: [],
  midnight_recorded: ['publishing'],
  publishing: ['published', 'publish_retry'],
  publish_retry: ['published', 'failed_publish'],
  failed_publish: [],
  published: [],
};

export function assertTransition(from: BatchStatus, to: BatchStatus): void {
  if (!TRANSITIONS[from].includes(to)) throw new DomainError('BAD_STATE', `Batch cannot go from ${from} to ${to}`);
}

/** What the exporter's private records say about each delivery in the batch. */
export type BatchInput = {
  deliveryId: string;
  ownedByExporter: boolean;
  status: string;
  usedInOtherBatch: boolean;
  grams: number;
  product: string;
  producerKey: string;
  districtId: number;
  giEligible: boolean;
  smallholder: boolean;
  revoked: boolean;
};

const fail = (name: string, reasonCode: ReasonCode, detail: string): CheckResult =>
  ({ name, layer: 'origin', state: 'failed', reasonCode, detail });

/** Σgrams × (10000 − lossBp) ≥ weightG × 10000 — integer maths, exactly as in the circuit. */
export function weightBalances(inputGrams: number[], weightG: number, lossBp: number): boolean {
  const total = inputGrams.reduce((a, b) => a + b, 0);
  return total * (10_000 - lossBp) >= weightG * 10_000;
}

/** Origin pre-checks. Returns failures only; empty array = safe to prove. */
export function originPreChecks(product: string, weightG: number, lossBp: number, inputs: BatchInput[]): CheckResult[] {
  const out: CheckResult[] = [];
  if (inputs.length === 0) out.push(fail('Deliveries', 'DELIVERY_UNKNOWN', 'A batch needs at least one delivery'));
  for (const d of inputs) {
    const name = `Delivery ${d.deliveryId.slice(0, 8)}`;
    if (!d.ownedByExporter || !['recorded', 'transferred'].includes(d.status)) {
      out.push(fail(name, 'DELIVERY_UNKNOWN', 'Not a recorded delivery owned by this exporter'));
    } else if (d.usedInOtherBatch) out.push(fail(name, 'DELIVERY_REUSED', 'Already used in another batch'));
    else if (d.revoked) out.push(fail(name, 'CREDENTIAL_REVOKED', "Producer's registration is revoked"));
    else if (d.product !== product) out.push(fail(name, 'WRONG_PRODUCT', `Delivery is ${d.product}`));
    else if (!d.giEligible) out.push(fail(name, 'NOT_GI_ELIGIBLE', 'Producer is not GI-eligible'));
  }
  if (inputs.length > 0 && !weightBalances(inputs.map((d) => d.grams), weightG, lossBp)) {
    const maxKg = Math.floor((inputs.reduce((a, d) => a + d.grams, 0) * (10_000 - lossBp)) / 10_000) / 1000;
    out.push(fail('Weight balance', 'WEIGHT_IMBALANCE', `Inputs allow at most ${maxKg} kg after ${lossBp / 100}% loss`));
  }
  return out;
}

/** Public claims (design §5.2): computed from private inputs, revealing no individual. */
export function computeClaims(rulebook: Rulebook, weightG: number, inputs: BatchInput[]): PublicClaims {
  const producers = new Map(inputs.map((d) => [d.producerKey, d]));
  const districtIds = [...new Set(inputs.map((d) => d.districtId))].sort((a, b) => a - b);
  const smallholders = [...producers.values()].filter((p) => p.smallholder).length;
  return {
    weightG,
    districts: districtIds.map((id) => rulebook.districts.find((x) => x.id === id)?.name ?? `#${id}`),
    producerCount: producers.size,
    smallholderShareBp: producers.size ? Math.floor((smallholders * 10_000) / producers.size) : 0,
    giBacked: inputs.every((d) => d.giEligible),
  };
}
