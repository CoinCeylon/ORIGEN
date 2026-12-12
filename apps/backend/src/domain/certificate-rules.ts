import { payloadHash, verifyHash } from '@cop/crypto';
import type {
  CertificateRequirement, CertificateScope, CertificateType, CheckResult, Rulebook,
} from '@cop/shared';

/**
 * Certificate rule engine (design §9.4). Pure: no database, no network.
 * Inputs are the certificate as we hold it, the hashes recomputed from our stored file,
 * and a snapshot of what Cardano says. Cardano is the source of truth, not our DB.
 */

/** The signed part of a certificate: everything except payloadSha256 and signature. */
export type CertificatePayload = {
  certId: string; type: CertificateType; issuerId: string; holderId: string; product: string;
  scope: CertificateScope; validFrom: string; validUntil: string; documentSha256: string;
};

export const certificatePayloadHash = (p: CertificatePayload) => payloadHash(p);

export type HeldCertificate = {
  payload: CertificatePayload;
  signature: string;
  /** SHA-256 recomputed from the stored PDF right now (null = file missing). */
  actualDocumentSha256: string | null;
};

/** What the public chain says (built from iss.reg / iss.st / cert.fp / cert.st records). */
export type RegistrySnapshot = {
  issuers: Map<string, { role: string; publicKey: string; status: 'active' | 'suspended' }>;
  fingerprints: Map<string, { dfp: string; pfp: string }>;
  certStatus: Map<string, 'active' | 'revoked' | 'suspended'>;
  certStatusDate?: Map<string, string>;
};

export type EvaluationContext = {
  exporterId: string;
  product: string;
  batchId?: string;
  /** ISO date used for validity checks. */
  today: string;
};

const result = (
  name: string, state: CheckResult['state'], reasonCode: CheckResult['reasonCode'], detail: string,
): CheckResult => ({ name, layer: 'certification', state, reasonCode, detail });

/** Runs the five checks on one certificate against one requirement. First failure wins. */
export async function evaluateCertificate(
  held: HeldCertificate, req: CertificateRequirement, reg: RegistrySnapshot, ctx: EvaluationContext,
): Promise<CheckResult> {
  const p = held.payload;
  const name = `${p.type} ${p.certId}`;

  // 1. Integrity: file and fields must match the fingerprints published on Cardano.
  const fp = reg.fingerprints.get(p.certId);
  if (!fp) return result(name, 'failed', 'CERT_TAMPERED', 'No public fingerprint exists for this certificate');
  if (held.actualDocumentSha256 !== fp.dfp || p.documentSha256 !== fp.dfp) {
    return result(name, 'failed', 'CERT_TAMPERED', 'The certificate file differs from the published fingerprint');
  }
  const pfp = certificatePayloadHash(p);
  if (pfp !== fp.pfp) {
    return result(name, 'failed', 'CERT_TAMPERED', 'Certificate details differ from the published fingerprint');
  }

  // 2. Issuer: registered with the right role, active, and its key signed these exact fields.
  const iss = reg.issuers.get(p.issuerId);
  if (!iss || iss.role !== req.issuerRole) {
    return result(name, 'failed', 'ISSUER_UNKNOWN', `Issuer ${p.issuerId} is not a registered ${req.issuerRole} issuer`);
  }
  if (iss.status === 'suspended') return result(name, 'failed', 'ISSUER_SUSPENDED', `Issuer ${p.issuerId} is suspended`);
  if (!(await verifyHash(held.signature, pfp, iss.publicKey))) {
    return result(name, 'failed', 'CERT_SIG_INVALID', 'Signature does not match the issuer key published on Cardano');
  }

  // 3. Status: a chain revocation remains visible even after the certificate's validity period ends.
  const st = reg.certStatus.get(p.certId) ?? 'active';
  if (st !== 'active') {
    const statusDate = reg.certStatusDate?.get(p.certId);
    const dateDetail = statusDate ? ` on ${statusDate}` : '';
    return result(name, 'revoked', 'CERT_REVOKED', `Certificate is ${st}${dateDetail}; valid from ${p.validFrom} through ${p.validUntil}`);
  }

  // 4. Validity dates.
  if (ctx.today < p.validFrom) return result(name, 'failed', 'CERT_NOT_YET_VALID', `Valid from ${p.validFrom}`);
  if (ctx.today > p.validUntil) return result(name, 'expired', 'CERT_EXPIRED', `Expired on ${p.validUntil}`);

  // 5. Scope: right exporter, right product, right kind of certificate.
  if (p.holderId !== ctx.exporterId) {
    return result(name, 'not_applicable', 'SCOPE_HOLDER_MISMATCH', `Issued to ${p.holderId}, not ${ctx.exporterId}`);
  }
  if (p.product !== ctx.product) {
    return result(name, 'not_applicable', 'SCOPE_PRODUCT_MISMATCH', `Issued for ${p.product}, not ${ctx.product}`);
  }
  if (p.scope.kind !== req.scope) {
    return result(name, 'not_applicable', 'SCOPE_BATCH_MISMATCH', `Expected a ${req.scope} certificate`);
  }

  // 6. Linkage: consignment certificates must name this batch.
  if (p.scope.kind === 'consignment' && p.scope.batchId !== ctx.batchId) {
    return result(name, 'not_applicable', 'SCOPE_BATCH_MISMATCH', `Issued for batch ${p.scope.batchId}`);
  }

  return result(name, 'valid', 'CERT_OK', `Valid until ${p.validUntil}`);
}

/** Most informative failure first, when no attached certificate passes. */
const FAILURE_RANK: CheckResult['state'][] = ['revoked', 'expired', 'failed', 'not_applicable', 'insufficient_evidence'];

/** One CheckResult per rulebook requirement (design §9.4 step 7). */
export async function evaluateRequirements(
  rulebook: Rulebook, held: HeldCertificate[], reg: RegistrySnapshot, ctx: EvaluationContext,
): Promise<CheckResult[]> {
  const out: CheckResult[] = [];
  for (const req of rulebook.requiredCertificates) {
    const name = `${req.anyOf.join(' or ')} (${req.scope})`;
    const candidates = held.filter((h) => req.anyOf.includes(h.payload.type));
    if (candidates.length === 0) {
      if (req.required) out.push(result(name, 'insufficient_evidence', 'CERT_MISSING', 'No certificate of this type was attached'));
      continue;
    }
    const results = await Promise.all(candidates.map((c) => evaluateCertificate(c, req, reg, ctx)));
    const best = results.find((r) => r.state === 'valid')
      ?? [...results].sort((a, b) => FAILURE_RANK.indexOf(a.state) - FAILURE_RANK.indexOf(b.state))[0]!;
    out.push({ ...best, name: `${name}: ${best.name}` });
  }
  return out;
}
