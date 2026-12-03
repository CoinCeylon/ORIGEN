/**
 * Stable failure codes (design §5.3). UI, tests and logs all use these.
 * Never add a code inside a feature PR — change this file in its own PR.
 */
export const ORIGIN_CODES = [
  'ORIGIN_OK',
  'CAPACITY_EXCEEDED',
  'DELIVERY_UNKNOWN',
  'DELIVERY_REUSED',
  'CREDENTIAL_REVOKED',
  'WRONG_PRODUCT',
  'NOT_GI_ELIGIBLE',
  'WEIGHT_IMBALANCE',
  'UNREGISTERED_ISSUER',
  'GROWER_NOT_CONFIRMED',
  'PROOF_FAILED',
] as const;

export const CERTIFICATION_CODES = [
  'CERT_OK',
  'CERT_TAMPERED',
  'CERT_SIG_INVALID',
  'ISSUER_UNKNOWN',
  'ISSUER_SUSPENDED',
  'CERT_EXPIRED',
  'CERT_NOT_YET_VALID',
  'CERT_REVOKED',
  'SCOPE_HOLDER_MISMATCH',
  'SCOPE_PRODUCT_MISMATCH',
  'SCOPE_BATCH_MISMATCH',
  'CERT_MISSING',
] as const;

export const BATCH_CODES = [
  'BATCH_OK',
  'CARDANO_RECORD_MISSING',
  'CARDANO_RECORD_MISMATCH',
  'MIDNIGHT_RECORD_MISSING',
  'FINGERPRINT_MISMATCH',
] as const;

export type OriginCode = (typeof ORIGIN_CODES)[number];
export type CertificationCode = (typeof CERTIFICATION_CODES)[number];
export type BatchCode = (typeof BATCH_CODES)[number];
export type ReasonCode = OriginCode | CertificationCode | BatchCode;

export const REASON_CODES: readonly ReasonCode[] = [
  ...ORIGIN_CODES,
  ...CERTIFICATION_CODES,
  ...BATCH_CODES,
];

/** Plain-language text for each code. The buyer portal shows these. */
export const REASON_TEXT: Record<ReasonCode, string> = {
  ORIGIN_OK: 'Every gram traces to confirmed deliveries from eligible producers.',
  CAPACITY_EXCEEDED: "A producer's deliveries are more than their registered land can grow.",
  DELIVERY_UNKNOWN: 'A delivery in this batch was never recorded.',
  DELIVERY_REUSED: 'A delivery in this batch was already used in another batch.',
  CREDENTIAL_REVOKED: "A producer's registration has been revoked.",
  WRONG_PRODUCT: 'A delivery is for a different product.',
  NOT_GI_ELIGIBLE: 'A producer is not eligible for the geographical indication.',
  WEIGHT_IMBALANCE: 'The batch weighs more than its deliveries allow, even after processing loss.',
  UNREGISTERED_ISSUER: 'A credential was issued by an unregistered issuer.',
  GROWER_NOT_CONFIRMED: 'The grower did not confirm a delivery.',
  PROOF_FAILED: 'The origin proof could not be created.',
  CERT_OK: 'Certificate is genuine, current and applies to this batch.',
  CERT_TAMPERED: 'The certificate file or its details were changed after issue.',
  CERT_SIG_INVALID: "The certificate's signature does not match its issuer.",
  ISSUER_UNKNOWN: 'The certificate issuer is not in the public registry.',
  ISSUER_SUSPENDED: 'The certificate issuer is suspended.',
  CERT_EXPIRED: 'The certificate has expired.',
  CERT_NOT_YET_VALID: 'The certificate is not valid yet.',
  CERT_REVOKED: 'The certificate has been revoked.',
  SCOPE_HOLDER_MISMATCH: 'The certificate belongs to a different exporter.',
  SCOPE_PRODUCT_MISMATCH: 'The certificate is for a different product.',
  SCOPE_BATCH_MISMATCH: 'The inspection certificate is for a different consignment.',
  CERT_MISSING: 'A required certificate was not provided.',
  BATCH_OK: 'Public batch record matches the private proof.',
  CARDANO_RECORD_MISSING: 'No public record exists for this batch.',
  CARDANO_RECORD_MISMATCH: 'The public batch record was not signed by the exporter.',
  MIDNIGHT_RECORD_MISSING: 'No origin proof exists for this batch.',
  FINGERPRINT_MISMATCH: 'The public record does not match the origin proof.',
};
