import { z } from 'zod';
import { Grams, IsoDate, Product } from './primitives';
import { MAX_DELIVERIES_PER_BATCH } from './rulebook';
import { REASON_CODES, type ReasonCode } from './reason-codes';
import { AiFlag, DeliveryStatus, PublicClaims } from './entities';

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

export const ProposeDeliveryResponse = z.object({
  deliveryId: z.string().min(1),
  deliveryCode: z.string().min(1).optional(),
  status: DeliveryStatus,
  remainingPct: z.number().min(0).max(100),
  aiFlags: z.array(AiFlag),
});
export type ProposeDeliveryResponse = z.infer<typeof ProposeDeliveryResponse>;

export const PriorDelivery = z.object({
  deliveryKg: z.number().positive(),
  date: IsoDate,
}).strict();
export type PriorDelivery = z.infer<typeof PriorDelivery>;

export const ScoreDeliveryRequest = z.object({
  producerCode: z.string().min(1),
  districtId: z.number().int().min(0).max(31),
  capacityKg: z.number().positive(),
  deliveryKg: z.number().positive(),
  date: IsoDate,
  collectorId: z.string().min(1),
  priorDeliveries: z.array(PriorDelivery),
}).strict();
export type ScoreDeliveryRequest = z.infer<typeof ScoreDeliveryRequest>;

export const ScoreDeliveryResponse = z.object({
  score: z.number().min(0).max(1),
  flags: z.array(AiFlag),
});
export type ScoreDeliveryResponse = z.infer<typeof ScoreDeliveryResponse>;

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

export const CreateIssuerRequest = z.object({
  issuerId: z.string().regex(/^[A-Z0-9-]{3,32}$/),
  role: z.enum(['gi', 'edb', 'slsi', 'dea']),
  name: z.string().min(1).max(64),
  product: Product,
});
export type CreateIssuerRequest = z.infer<typeof CreateIssuerRequest>;

export const IssueCertificateRequest = z.object({
  type: z.enum(['gi-mark-licence', 'pcc-mark', 'slsi-inspection']),
  holderId: z.string().min(1),
  product: Product,
  scope: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('exporter') }),
    z.object({ kind: z.literal('consignment'), batchId: z.string().min(1) }),
  ]),
  validFrom: IsoDate,
  validUntil: IsoDate,
  /** The certificate PDF, base64-encoded (max ~5 MB). */
  documentBase64: z.string().min(1).max(7_000_000),
});
export type IssueCertificateRequest = z.infer<typeof IssueCertificateRequest>;

export const VerifyCertificatesRequest = z.object({
  certIds: z.array(z.string()).min(1),
  exporterId: z.string().min(1),
  product: Product,
  batchId: z.string().optional(),
});
export type VerifyCertificatesRequest = z.infer<typeof VerifyCertificatesRequest>;

/** GET /dashboard/:product (public). Aggregates only: no producer codes, names or per-delivery weights. */
export const DashboardIssuerActivity = z.object({
  issuerId: z.string(),
  name: z.string(),
  role: z.enum(['gi', 'edb', 'slsi', 'dea']),
  credentialCount: z.number().int().nonnegative(),
  revokedCount: z.number().int().nonnegative(),
});
export type DashboardIssuerActivity = z.infer<typeof DashboardIssuerActivity>;

export const Dashboard = z.object({
  product: Product,
  periodYear: z.number().int(),
  /** Registered capacity of non-revoked producers, integer grams. */
  capacityG: Grams,
  /** Weight of published batches, integer grams. */
  provenG: Grams,
  producerCount: z.number().int().nonnegative(),
  publishedBatchCount: z.number().int().nonnegative(),
  openAlertCount: z.number().int().nonnegative(),
  issuers: z.array(DashboardIssuerActivity),
});
export type Dashboard = z.infer<typeof Dashboard>;
