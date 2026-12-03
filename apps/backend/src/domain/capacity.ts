import { DomainError } from './errors';

/**
 * The core origin rule (design §7.2 recordDelivery): a producer can never sell
 * more than their registered land can grow in the period.
 * Pure function — the Midnight circuit enforces the same rule in zero knowledge.
 */
export function assertWithinCapacity(alreadyG: number, newG: number, capacityG: number): void {
  if (!Number.isInteger(newG) || newG <= 0) {
    throw new DomainError('CAPACITY_EXCEEDED', 'Delivery weight must be a positive whole number of grams');
  }
  if (alreadyG + newG > capacityG) {
    const leftKg = Math.max(0, capacityG - alreadyG) / 1000;
    throw new DomainError('CAPACITY_EXCEEDED', `Only ${leftKg} kg of capacity left for this producer`);
  }
}

/** Percentage of capacity still free, in basis points (10000 = 100%). */
export function remainingBp(usedG: number, capacityG: number): number {
  return Math.max(0, Math.floor(((capacityG - usedG) * 10_000) / capacityG));
}

/** Rulebook smallholder threshold (design §11.2): land ≤ 5 acres. */
export const isSmallholder = (landSizeAcres: number) => landSizeAcres <= 5;
