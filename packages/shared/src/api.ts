import { z } from 'zod';
import { Grams, IsoDate, Product } from './primitives';
import { MAX_DELIVERIES_PER_BATCH } from './rulebook';
import { REASON_CODES, type ReasonCode } from './reason-codes';
import { PublicClaims } from './entities';

/** Request bodies and response shapes shared by backend (validation) and web (typed client). */

export const RegisterProducerRequest = z.object({
  producerCode: z.string().min(1),
  product: Product,
  districtId: z.number().int().min(0).max(31),
  landSizeAcres: z.number().positive().max(1000),
  claimedCapacityKg: z.number().positive(),
  growerPhone: z.string().min(7),
  giEligible: z.boolean(),
  /** Required when the AI capacity check flags the claim. */
  overrideReason: z.string().optional(),
});
export type RegisterProducerRequest = z.infer<typeof RegisterProducerRequest>;

export const ProposeDeliveryRequest = z.object({
  producerCode: z.string().min(1),
  grams: Grams.positive(),
  date: IsoDate,
});
export type ProposeDeliveryRequest = z.infer<typeof ProposeDeliveryRequest>;

export const BatchRequest = z.object({
  batchId: z.string().min(1),
  product: Product,
  weightG: Grams.positive(),
  destination: z.string().min(1),
  deliveryIds: z.array(z.string()).min(1).max(MAX_DELIVERIES_PER_BATCH),
  certificateIds: z.array(z.string()),
});
export type BatchRequest = z.infer<typeof BatchRequest>;

export const CheckState = z.enum([
  'valid',
  'expired',
  'revoked',
  'not_applicable',
  'insufficient_evidence',
  'failed',
]);
export type CheckState = z.infer<typeof CheckState>;

export const ReasonCodeSchema = z.enum(REASON_CODES as [ReasonCode, ...ReasonCode[]]);

export const CheckResult = z.object({
  name: z.string(),
  layer: z.enum(['origin', 'certification', 'batch']),
  state: CheckState,
  reasonCode: ReasonCodeSchema,
  detail: z.string(),
});
export type CheckResult = z.infer<typeof CheckResult>;

export const VerifyResult = z.object({
  batchId: z.string(),
  checkedAt: z.string(),
  overall: z.enum(['satisfied', 'not_satisfied', 'manual_review']),
  claims: PublicClaims,
  checks: z.array(CheckResult),
  cardanoTx: z.string(),
  midnight: z.object({ contract: z.string(), tx: z.string() }),
});
export type VerifyResult = z.infer<typeof VerifyResult>;

/** Overall result rule (design §9.4). */
export function overallResult(checks: CheckResult[]): VerifyResult['overall'] {
  const blocking: CheckState[] = ['failed', 'expired', 'revoked', 'not_applicable'];
  if (checks.some((c) => blocking.includes(c.state))) return 'not_satisfied';
  if (checks.some((c) => c.state === 'insufficient_evidence')) return 'manual_review';
  return 'satisfied';
}
