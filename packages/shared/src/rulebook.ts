import { z } from 'zod';
import { BasisPoints, Product } from './primitives';

/** Circuit constant: deliveries per createBatch proof (design §7.2). */
export const MAX_DELIVERIES_PER_BATCH = 10;

export const CertificateType = z.enum(['gi-mark-licence', 'pcc-mark', 'slsi-inspection']);
export type CertificateType = z.infer<typeof CertificateType>;

export const CertificateRequirement = z.object({
  /** Any one of these types satisfies the requirement (e.g. GI licence OR PCC mark). */
  anyOf: z.array(CertificateType).min(1),
  scope: z.enum(['exporter', 'consignment']),
  issuerRole: z.enum(['edb', 'slsi']),
  /** Missing and required => insufficient_evidence (CERT_MISSING). */
  required: z.boolean(),
});
export type CertificateRequirement = z.infer<typeof CertificateRequirement>;

export const PublicClaimKind = z.enum([
  'weight',
  'districts',
  'producerCount',
  'smallholderShare',
  'giBacked',
]);
export type PublicClaimKind = z.infer<typeof PublicClaimKind>;

export const Rulebook = z.object({
  product: Product,
  version: z.number().int().positive(),
  unit: z.literal('g'),
  period: z.object({
    kind: z.enum(['calendar-year', 'season']),
    current: z.string(),
  }),
  producerIssuerRole: z.enum(['gi', 'dea']),
  credentialFields: z.array(z.string()),
  requiredCertificates: z.array(CertificateRequirement),
  lossAllowanceBp: BasisPoints,
  maxDeliveriesPerBatch: z.literal(MAX_DELIVERIES_PER_BATCH),
  /** id = bit position in the districts bitmask. */
  districts: z.array(z.object({ id: z.number().int().min(0).max(31), name: z.string() })).min(1),
  publicClaims: z.array(PublicClaimKind),
  /** Expected dried yield, kg per acre per year, per district. Used by the AI capacity check. */
  aiYieldRefKgPerAcre: z.array(
    z.object({ district: z.number().int(), low: z.number().positive(), high: z.number().positive() }),
  ),
  /** Optional harvest months (1 = January .. 12 = December) for seasonal AI checks. */
  harvestMonths: z.array(z.number().int().min(1).max(12)).optional(),
});
export type Rulebook = z.infer<typeof Rulebook>;
