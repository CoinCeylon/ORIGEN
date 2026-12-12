import { chunk64, payloadHash, sha256Hex, signHash } from '@cop/crypto';
import {
  RULEBOOKS, type Certificate, type CheckResult, type IssueCertificateRequest, type VerifyCertificatesRequest,
} from '@cop/shared';
import {
  certificatePayloadHash, evaluateRequirements, type CertificatePayload, type HeldCertificate,
} from '../domain/certificate-rules';
import { DomainError } from '../domain/errors';
import type { CertificateRow } from './store';
import type { Deps } from './deps';
import { buildFreshRegistrySnapshot, buildRegistrySnapshot, buildRegistrySnapshotFromCache } from './registry-snapshot';
import { runChainWrite } from './chain-transactions';

const today = () => new Date().toISOString().slice(0, 10);

/** Which issuer role may issue which certificate type. */
const ROLE_FOR_TYPE = { 'gi-mark-licence': 'edb', 'pcc-mark': 'edb', 'slsi-inspection': 'slsi' } as const;
const PREFIX = { 'gi-mark-licence': 'GIL', 'pcc-mark': 'PCC', 'slsi-inspection': 'SLSI' } as const;

const toPayload = (c: CertificateRow): CertificatePayload => ({
  certId: c.certId, type: c.type, issuerId: c.issuerId, holderId: c.holderId, product: c.product,
  scope: c.scopeKind === 'consignment' ? { kind: 'consignment', batchId: c.scopeBatchId ?? '' } : { kind: 'exporter' },
  validFrom: c.validFrom, validUntil: c.validUntil, documentSha256: c.documentSha256,
});

export const toCertificate = (c: CertificateRow): Certificate & { status: string; cardanoTx: string | null } => ({
  ...toPayload(c), payloadSha256: c.payloadSha256, signature: c.signature, status: c.status, cardanoTx: c.cardanoTx,
} as Certificate & { status: string; cardanoTx: string | null });

/** Flow 13.4: an issuer uploads a PDF; we fingerprint, sign and publish cert.fp on Cardano. */
export async function issueCertificate(deps: Deps, issuerId: string, req: IssueCertificateRequest) {
  const issuer = await deps.store.findIssuer(issuerId);
  if (!issuer) throw new DomainError('ISSUER_UNKNOWN', `Unknown issuer ${issuerId}`);
  if (issuer.status !== 'active') throw new DomainError('ISSUER_SUSPENDED', `Issuer ${issuerId} is suspended`);
  if (issuer.role !== ROLE_FOR_TYPE[req.type]) {
    throw new DomainError('ISSUER_UNKNOWN', `A ${issuer.role} issuer cannot issue ${req.type}`);
  }
  if (req.validUntil < req.validFrom) throw new DomainError('BAD_STATE', 'validUntil is before validFrom');

  const bytes = new Uint8Array(Buffer.from(req.documentBase64, 'base64'));
  const n = (await deps.store.countCertificates()) + 1;
  const certId = `${PREFIX[req.type]}-SIM-${String(n).padStart(4, '0')}`;

  const payload: CertificatePayload = {
    certId, type: req.type, issuerId, holderId: req.holderId, product: req.product, scope: req.scope,
    validFrom: req.validFrom, validUntil: req.validUntil, documentSha256: sha256Hex(bytes),
  };
  const payloadSha256 = certificatePayloadHash(payload);
  const signingKey = deps.keyStore.get(`ed25519.issuer.${issuerId}.private`);
  const signature = await signHash(payloadSha256, signingKey);

  const documentPath = await deps.ports.documents.save(certId, bytes);
  const tx = await runChainWrite(deps, {
    chain: 'cardano', kind: 'publishCertificate', idempotencyKey: `certificate:${certId}:cardano`,
  }, (onSubmitted) => deps.ports.registry.publish({
    v: 1, t: 'cert.fp', sim: true, cid: certId, typ: req.type, iss: issuerId, holder: req.holderId,
    prod: req.product, scope: req.scope.kind === 'consignment' ? `consignment:${req.scope.batchId}` : 'exporter',
    from: req.validFrom, to: req.validUntil, dfp: payload.documentSha256, pfp: payloadSha256, sig: chunk64(signature),
  }, 'backend', onSubmitted));

  const row: CertificateRow = {
    certId, type: req.type, issuerId, holderId: req.holderId, product: req.product, scopeKind: req.scope.kind,
    scopeBatchId: req.scope.kind === 'consignment' ? req.scope.batchId : null, validFrom: req.validFrom,
    validUntil: req.validUntil, documentPath, documentSha256: payload.documentSha256,
    payloadSha256, signature, status: 'active', cardanoTx: tx.txId,
  };
  await deps.store.insertCertificate(row);
  return toCertificate(row);
}

/** Issuer revokes / suspends / reactivates its own certificate (cert.st, signed by the issuer). */
export async function setCertificateStatus(
  deps: Deps, issuerId: string, certId: string, status: 'active' | 'revoked' | 'suspended',
) {
  const cert = await deps.store.findCertificate(certId);
  if (!cert || cert.issuerId !== issuerId) throw new DomainError('NOT_FOUND', `Unknown certificate ${certId}`);
  const issuer = await deps.store.findIssuer(issuerId);
  if (!issuer) throw new DomainError('ISSUER_UNKNOWN', `Unknown issuer ${issuerId}`);
  const d = today();
  const signingKey = deps.keyStore.get(`ed25519.issuer.${issuerId}.private`);
  const sig = await signHash(payloadHash({ cid: certId, st: status, d }), signingKey);
  const tx = await runChainWrite(deps, {
    chain: 'cardano', kind: 'setCertificateStatus', idempotencyKey: `certificate:${certId}:status:${status}:${d}:cardano`,
  }, (onSubmitted) => deps.ports.registry.publish(
    // Design §8.3: no issuer field; readers check the signature against the issuer of the cert.fp.
    { v: 1, t: 'cert.st', sim: true, cid: certId, st: status, d, sig: chunk64(sig) }, 'backend', onSubmitted,
  ));
  await deps.store.updateCertificate(certId, { status });
  return { cardanoTx: tx.txId };
}

/** Run the rule engine for a set of certificates against one exporter / product / batch. */
export async function verifyCertificates(deps: Deps, req: VerifyCertificatesRequest, fresh = false): Promise<CheckResult[]> {
  const rulebook = RULEBOOKS[req.product];
  if (!rulebook) throw new DomainError('NOT_FOUND', `No rulebook for ${req.product}`);

  const held: HeldCertificate[] = [];
  for (const id of req.certIds) {
    const c = await deps.store.findCertificate(id);
    if (!c) continue; // unknown IDs count as not attached -> CERT_MISSING if required
    const file = await deps.ports.documents.read(id);
    held.push({ payload: toPayload(c), signature: c.signature, actualDocumentSha256: file ? sha256Hex(file) : null });
  }

  // Standalone certificate checks use the cache in real mode; buyer batch verification opts into a fresh read.
  const snapshot = fresh
    ? await buildFreshRegistrySnapshot(deps.ports.registry)
    : deps.ports.registry.kind === 'real'
      ? await buildRegistrySnapshotFromCache(deps.store)
      : await buildRegistrySnapshot(deps.ports.registry);

  return evaluateRequirements(rulebook, held, snapshot, {
    exporterId: req.exporterId, product: req.product, batchId: req.batchId, today: today(),
  });
}
