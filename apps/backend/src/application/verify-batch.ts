import { payloadHash, unchunk, verifyHash } from '@cop/crypto';
import { Product, overallResult, type CheckResult, type VerifyResult } from '@cop/shared';
import { DomainError } from '../domain/errors';
import { batchIdHash } from './batches';
import { verifyCertificates } from './certificates';
import type { Deps } from './deps';

const check = (
  name: string, layer: CheckResult['layer'], state: CheckResult['state'], reasonCode: CheckResult['reasonCode'], detail: string,
): CheckResult => ({ name, layer, state, reasonCode, detail });

/**
 * Flow 13.6: what a buyer sees after scanning the QR code. Public, no login.
 * Everything is re-checked live from the chains, so a revocation after publishing shows up now.
 */
export async function verifyBatch(deps: Deps, batchId: string): Promise<VerifyResult> {
  // 1. The public batch certificate on Cardano, signed by a registered exporter.
  const freshRecords = await deps.ports.registry.fetchFresh(['batch', 'exp.reg', 'iss.reg', 'iss.st', 'cert.fp', 'cert.st']);
  const records = freshRecords.filter((r) => r.record.t === 'batch' && r.record.bid === batchId);
  const latest = records.at(-1);
  if (!latest) throw new DomainError('CARDANO_RECORD_MISSING', `No public record for batch ${batchId}`); // A16
  const rec = latest.record;
  const checks: CheckResult[] = [];

  const exporterReg = freshRecords.filter((r) => r.record.t === 'exp.reg')
    .filter((r) => r.signer === 'admin' && r.record.id === rec.exp).at(-1);
  const { sig, ...unsigned } = rec;
  const sigOk = latest.signer === 'exporter' && !!exporterReg &&
    (await verifyHash(unchunk(sig as string[]), payloadHash(unsigned), String(exporterReg.record.pk)));

  // 2. The Midnight record: its existence means the createBatch proof was accepted.
  const midnight = await deps.ports.origin.readBatch(batchIdHash(batchId));

  if (!sigOk) {
    checks.push(check('Public batch record', 'batch', 'failed', 'CARDANO_RECORD_MISMATCH', 'Not signed by a registered exporter')); // A15
  } else if (!midnight) {
    checks.push(check('Public batch record', 'batch', 'failed', 'MIDNIGHT_RECORD_MISSING', 'No origin proof exists for this batch'));
  } else if (midnight.fingerprint !== rec.fp) {
    checks.push(check('Public batch record', 'batch', 'failed', 'FINGERPRINT_MISMATCH', 'Public record and origin proof disagree'));
  } else {
    checks.push(check('Public batch record', 'batch', 'valid', 'BATCH_OK', 'Signed by the exporter and matches the origin proof'));
  }

  // 3. Origin: the proof itself, then whether any producer behind it was revoked since.
  if (midnight) {
    checks.push(check('Origin proof', 'origin', 'valid', 'ORIGIN_OK',
      'Every gram traces to grower-confirmed deliveries within registered capacity; no delivery reused'));
  }
  const batch = await deps.store.findBatch(batchId);
  if (batch) {
    let revoked = false;
    for (const link of await deps.store.batchLinks(batchId)) {
      const d = await deps.store.findDelivery(link.deliveryId);
      const p = d ? await deps.store.findProducer(d.producerCode) : null;
      if (p?.revoked) revoked = true;
    }
    checks.push(revoked
      ? check('Producer registrations', 'origin', 'revoked', 'CREDENTIAL_REVOKED', 'A producer behind this batch was revoked after export')
      : check('Producer registrations', 'origin', 'valid', 'ORIGIN_OK', 'All producer registrations are still active'));

    // 4. Certificates: fresh rule-engine run against the latest Cardano status records.
    checks.push(...await verifyCertificates(deps, {
      certIds: await deps.store.batchCertificateIds(batchId), exporterId: batch.exporterId,
      product: Product.parse(batch.product), batchId,
    }, true));
  }

  const mn = rec.mn as { c: string; tx: string };
  return {
    batchId,
    checkedAt: new Date().toISOString(),
    overall: overallResult(checks),
    claims: {
      weightG: Number(rec.wg), districts: rec.dist as string[], producerCount: Number(rec.pc),
      smallholderShareBp: Number(rec.shp), giBacked: Boolean(rec.gi),
    },
    checks,
    cardanoTx: latest.txId,
    midnight: { contract: mn.c, tx: mn.tx },
  };
}
