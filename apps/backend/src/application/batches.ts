import { payloadHash, signHash } from '@cop/crypto';
import { Product, RULEBOOKS, overallResult, type BatchRequest, type CheckResult, type PublicClaims } from '@cop/shared';
import { assertTransition, computeClaims, originPreChecks, type BatchInput } from '../domain/batch-rules';
import { DomainError } from '../domain/errors';
import * as cm from '@cop/origin/commitments';
import { batchRecord } from '../infrastructure/cardano/records';
import { batchClaims, batchFingerprintHex, batchIdHashHex } from '../infrastructure/hashing';
import { verifyCertificates } from './certificates';
import { collectorSecret, exporterSecret, issuerSecret } from './compact-secrets';
import type { Deps } from './deps';
import { ensureExporter } from './exporters';
import { OriginProofError, type MidnightBatchSlotInput } from './ports';
import type { BatchRow, DeliveryRow, ProducerRow } from './store';
import { runChainWrite } from './chain-transactions';

/** Hex of H('cop:bid', encodeBatchId(batchId)): the batch's key on Midnight (ADR 0005). */
export const batchIdHash = (batchId: string): string => batchIdHashHex(batchId);

async function moveTo(deps: Deps, batch: BatchRow, to: BatchRow['status'], patch: Partial<BatchRow> = {}) {
  assertTransition(batch.status, to);
  await deps.store.updateBatch(batch.id, { ...patch, status: to });
  Object.assign(batch, patch, { status: to });
}

/** Flow 13.5 step 1: exporter creates a draft. */
export async function createBatchDraft(deps: Deps, exporterId: string, req: BatchRequest) {
  const rulebook = RULEBOOKS[req.product];
  if (!rulebook) throw new DomainError('NOT_FOUND', `No rulebook for ${req.product}`);
  if (await deps.store.findBatch(req.batchId)) throw new DomainError('DUPLICATE', `Batch ${req.batchId} exists`);
  if (new Set(req.deliveryIds).size !== req.deliveryIds.length) {
    throw new DomainError('DELIVERY_REUSED', 'The same delivery appears twice in this batch'); // A3
  }
  for (const id of req.deliveryIds) {
    if ((await deps.store.purchaser(id)) !== exporterId) throw new DomainError('DELIVERY_UNKNOWN', `Delivery ${id} is not yours`);
    if (await deps.store.batchOfDelivery(id)) throw new DomainError('DELIVERY_REUSED', `Delivery ${id} is already in a batch`); // A2
  }
  for (const id of req.certificateIds) {
    if (!(await deps.store.findCertificate(id))) throw new DomainError('NOT_FOUND', `Unknown certificate ${id}`);
  }
  await deps.store.insertBatch({
    id: req.batchId, exporterId, product: req.product, weightG: req.weightG, destination: req.destination,
    lossBp: rulebook.lossAllowanceBp, status: 'draft', claims: null, checks: null, certResultsHash: null,
    batchIdHash: batchIdHash(req.batchId), fingerprint: null, midnightTx: null, cardanoTx: null, failureCode: null,
  }, req.deliveryIds, req.certificateIds);
  return { batchId: req.batchId, status: 'draft' as const };
}

type LoadedBatchInput = BatchInput & { delivery: DeliveryRow; producer: ProducerRow };

/** Private view of each delivery in the batch, in slot order 0..k-1, for pre-checks, claims and circuit openings (ADR 0005 D5). */
async function loadInputs(deps: Deps, batch: BatchRow): Promise<LoadedBatchInput[]> {
  const out: LoadedBatchInput[] = [];
  for (const link of await deps.store.batchLinks(batch.id)) {
    const d = await deps.store.findDelivery(link.deliveryId);
    const p = d ? await deps.store.findProducer(d.producerCode) : null;
    if (!d || !p) throw new DomainError('DELIVERY_UNKNOWN', `Delivery ${link.deliveryId} missing`);
    out.push({
      deliveryId: d.id, ownedByExporter: (await deps.store.purchaser(d.id)) === batch.exporterId, status: d.status,
      usedInOtherBatch: (await deps.store.batchOfDelivery(d.id)) !== batch.id, grams: d.grams, product: p.product,
      producerKey: p.producerKey, districtId: p.districtId, giEligible: p.giEligible, smallholder: p.smallholder,
      revoked: p.revoked, delivery: d, producer: p,
    });
  }
  return out;
}

/** Build the circuit slot openings from collector.deliveries + issuer.producers (ADR 0005 D5). */
function buildBatchSlots(deps: Deps, inputs: LoadedBatchInput[]): MidnightBatchSlotInput[] {
  return inputs.map(({ delivery: d, producer: p }) => {
    if (!d.deliverySecret) throw new DomainError('DELIVERY_UNKNOWN', `Delivery ${d.id} was never recorded`);
    const product = cm.PRODUCT_CODE[p.product as cm.ProductName];
    if (product === undefined) throw new OriginProofError('WRONG_PRODUCT', `Unsupported product ${p.product}`);
    const issuerSk = issuerSecret(deps, p.issuerId);
    const collectorSk = collectorSecret(deps, d.collectorId);
    const credential: cm.CredentialFields = {
      producerCode: cm.encodeProducerCode(p.producerCode),
      product,
      districtId: BigInt(p.districtId),
      capacityG: BigInt(p.capacityG),
      giEligible: p.giEligible,
      smallholder: p.smallholder,
      periodYear: BigInt(p.periodYear),
      issuerKeyHash: cm.issuerKeyHash(issuerSk),
      growerPk: cm.fromHex(p.growerPk, 'growerPk'),
    };
    return {
      deliverySecret: cm.fromHex(d.deliverySecret, 'deliverySecret'),
      grams: BigInt(d.grams),
      dayNumber: cm.dayNumber(d.deliveryDate),
      collectorKeyHash: cm.collectorKeyHash(collectorSk),
      deliveryLeafIndex: d.leafIndex,
      credential,
      credentialSalt: cm.fromHex(p.credSalt, 'credSalt'),
      credentialLeafIndex: p.leafIndex,
    };
  });
}

/** Flow 13.5 step 2: validate (fast, readable errors), then hand over to the proving job. */
export async function submitBatch(deps: Deps, exporterId: string, batchId: string) {
  const batch = await deps.store.findBatch(batchId);
  if (!batch || batch.exporterId !== exporterId) throw new DomainError('NOT_FOUND', `Unknown batch ${batchId}`);
  await moveTo(deps, batch, 'validating');

  const rulebook = RULEBOOKS[batch.product]!;
  const inputs = await loadInputs(deps, batch);
  const originFailures = originPreChecks(batch.product, batch.weightG, batch.lossBp, inputs);
  const certChecks = await verifyCertificates(deps, {
    certIds: await deps.store.batchCertificateIds(batch.id), exporterId, product: Product.parse(batch.product), batchId,
  });
  const checks: CheckResult[] = [...originFailures, ...certChecks];

  if (overallResult(checks) === 'not_satisfied') {
    const first = checks.find((c) => c.state !== 'valid' && c.state !== 'insufficient_evidence')!;
    await moveTo(deps, batch, 'rejected', { checks, failureCode: first.reasonCode });
    await deps.store.releaseDeliveries(batch.id);
    return { batchId, status: batch.status, failureCode: first.reasonCode, checks };
  }

  const claims = computeClaims(rulebook, batch.weightG, inputs);
  await moveTo(deps, batch, 'proving', { checks: certChecks, claims, certResultsHash: payloadHash(certChecks) });
  deps.schedule('proveAndPublish', () => proveAndPublish(deps, batchId));
  return { batchId, status: batch.status };
}

/** Flow 13.5 steps 3–6: background job. Proof on Midnight, then the signed batch certificate on Cardano. */
export async function proveAndPublish(deps: Deps, batchId: string) {
  const batch = (await deps.store.findBatch(batchId))!;
  if (['published', 'failed_proof', 'failed_publish', 'rejected'].includes(batch.status)) return;
  const inputs = await loadInputs(deps, batch);
  const claims = batch.claims as PublicClaims;

  // --- Midnight: createBatch -------------------------------------------------
  // Nullifiers in slot order (batchLinks is ordered by slot); the root pads them to BATCH_SLOTS.
  const nullifiers = inputs.map(({ delivery: d }) => {
    if (!d.deliverySecret) throw new DomainError('DELIVERY_UNKNOWN', `Delivery ${d.id} was never recorded`);
    return cm.toHex(cm.nullifier(cm.fromHex(d.deliverySecret, 'deliverySecret')));
  });
  let midnightTx: string;
  let fingerprint: string;
  try {
    if (!batch.certResultsHash) throw new Error('Batch reached proving without a certResultsHash');
    const slots = buildBatchSlots(deps, inputs);
    const circuitClaims = batchClaims(inputs);
    fingerprint = batchFingerprintHex({
      batchIdHash: batch.batchIdHash, product: batch.product, weightG: batch.weightG, claims: circuitClaims,
      certResultsHash: batch.certResultsHash, nullifiers,
    });
    ({ txId: midnightTx } = await runChainWrite(deps, {
      chain: 'midnight', kind: 'createBatch', idempotencyKey: `batch:${batch.id}:midnight`,
    }, () => deps.ports.origin.createBatch({
      batchIdHash: batch.batchIdHash, product: batch.product, weightG: batch.weightG, lossBp: batch.lossBp,
      fingerprint, nullifiers,
      producerCount: Number(circuitClaims.producerCount), districtsMask: Number(circuitClaims.districtsMask),
      smallholderCount: Number(circuitClaims.smallholderCount), certResultsHash: batch.certResultsHash ?? '',
      exporterSecret: exporterSecret(deps, batch.exporterId), slots,
    })));
  } catch (err) {
    const code = err instanceof OriginProofError ? err.code : 'PROOF_FAILED';
    await moveTo(deps, batch, 'failed_proof', { failureCode: code });
    await deps.store.releaseDeliveries(batch.id);
    return;
  }
  for (const [i, d] of inputs.entries()) await deps.store.setNullifier(batch.id, d.deliveryId, nullifiers[i]!);
  if (batch.status === 'proving') await moveTo(deps, batch, 'midnight_recorded', { midnightTx, fingerprint });

  // --- Cardano: exporter-signed batch certificate (design §8.3 "batch") -------
  if (batch.status === 'midnight_recorded') await moveTo(deps, batch, 'publishing');
  await ensureExporter(deps, batch.exporterId);
  const certChecks = (batch.checks as CheckResult[]) ?? [];
  const certIds = await deps.store.batchCertificateIds(batch.id);
  const fields = {
    bid: batch.id, prod: batch.product, wg: batch.weightG,
    dist: claims.districts, pc: claims.producerCount, shp: claims.smallholderShareBp, gi: claims.giBacked,
    fp: fingerprint, mn: { c: deps.ports.origin.contractAddress, tx: midnightTx },
    certs: await Promise.all(certIds.map(async (cid) => ({
      typ: (await deps.store.findCertificate(cid))!.type,
      cid,
      res: certChecks.find((c) => c.name.includes(cid))?.state ?? 'unused',
    }))),
    exp: batch.exporterId,
  };
  // Signed over the unchunked record, which is what readers see after decoding.
  const signature = await signHash(
    payloadHash({ v: 1, t: 'batch', sim: true, ...fields }),
    deps.keyStore.get(`ed25519.exporter.${batch.exporterId}.private`),
  );

  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const { txId } = await runChainWrite(deps, {
        chain: 'cardano', kind: 'publishBatch', idempotencyKey: `batch:${batch.id}:cardano`,
      }, (onSubmitted) => deps.ports.registry.publish(batchRecord({ ...fields, sig: signature }), 'exporter', onSubmitted));
      await moveTo(deps, batch, 'published', { cardanoTx: txId });
      return;
    } catch {
      if (batch.status === 'publishing') await moveTo(deps, batch, 'publish_retry');
    }
  }
  await moveTo(deps, batch, 'failed_publish', { failureCode: 'CARDANO_RECORD_MISSING' });
}

export async function getBatch(deps: Deps, exporterId: string, batchId: string, webOrigin: string) {
  const b = await deps.store.findBatch(batchId);
  if (!b || b.exporterId !== exporterId) throw new DomainError('NOT_FOUND', `Unknown batch ${batchId}`);
  return {
    batchId: b.id, status: b.status, product: b.product, weightKg: b.weightG / 1000, destination: b.destination,
    claims: b.claims, checks: b.checks, failureCode: b.failureCode, midnightTx: b.midnightTx, cardanoTx: b.cardanoTx,
    deliveries: (await deps.store.batchLinks(b.id)).length,
    verifyUrl: b.status === 'published' ? `${webOrigin}/verify/${encodeURIComponent(b.id)}` : null,
  };
}
