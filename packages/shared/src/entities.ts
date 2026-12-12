import { z } from 'zod';
import { BasisPoints, Grams, Hex32, IsoDate, Product } from './primitives';
import { CertificateType } from './rulebook';

/** Private: the opening of credCommit. Never leaves the backend. (design §5.1, §6.2) */
export const ProducerCredential = z.object({
  producerCode: z.string().min(1),
  product: Product,
  districtId: z.number().int().min(0).max(31),
  capacityG: Grams.positive(),
  giEligible: z.boolean(),
  smallholder: z.boolean(),
  periodYear: z.number().int(),
  issuerId: z.string(),
  growerPk: Hex32,
  salt: Hex32,
});
export type ProducerCredential = z.infer<typeof ProducerCredential>;

export const CertificateScope = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('exporter') }),
  z.object({ kind: z.literal('consignment'), batchId: z.string() }),
]);
export type CertificateScope = z.infer<typeof CertificateScope>;

export const Certificate = z.object({
  certId: z.string(),
  type: CertificateType,
  issuerId: z.string(),
  holderId: z.string(),
  product: Product,
  scope: CertificateScope,
  validFrom: IsoDate,
  validUntil: IsoDate,
  /** SHA-256 of the uploaded PDF. */
  documentSha256: Hex32,
  /** SHA-256 of the canonical JSON of this object without `signature`. */
  payloadSha256: Hex32,
  /** Ed25519 signature by the issuer, 128 hex chars. */
  signature: z.string().regex(/^[0-9a-f]{128}$/),
});
export type Certificate = z.infer<typeof Certificate>;

export const DeliveryStatus = z.enum(['pending', 'confirmed', 'rejected', 'recorded', 'transferred']);
export type DeliveryStatus = z.infer<typeof DeliveryStatus>;

export const Delivery = z.object({
  deliveryId: z.string(),
  producerCode: z.string(),
  collectorId: z.string(),
  grams: Grams.positive(),
  date: IsoDate,
  status: DeliveryStatus,
});
export type Delivery = z.infer<typeof Delivery>;

export const BatchStatus = z.enum([
  'draft',
  'validating',
  'rejected',
  'proving',
  'failed_proof',
  'midnight_recorded',
  'publishing',
  'publish_retry',
  'failed_publish',
  'published',
]);
export type BatchStatus = z.infer<typeof BatchStatus>;

/** What a buyer is allowed to learn about a batch. Nothing per-producer. */
export const PublicClaims = z.object({
  weightG: Grams,
  districts: z.array(z.string()),
  producerCount: z.number().int().nonnegative(),
  smallholderShareBp: BasisPoints,
  giBacked: z.boolean(),
});
export type PublicClaims = z.infer<typeof PublicClaims>;

export const AiFlag = z.object({
  type: z.string().min(1),
  reason: z.string().min(1),
});
export type AiFlag = z.infer<typeof AiFlag>;

export const Alert = z.object({
  id: z.string().min(1),
  type: z.string().min(1),
  targetKind: z.string().min(1),
  targetId: z.string().min(1),
  score: z.number().min(0).max(1),
  reason: z.string().min(1),
  reviewed: z.boolean(),
  createdAt: z.string(),
});
export type Alert = z.infer<typeof Alert>;
