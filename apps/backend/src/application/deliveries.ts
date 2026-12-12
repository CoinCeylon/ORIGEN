import { ProposeDeliveryResponse, RULEBOOKS, type ProposeDeliveryRequest } from '@cop/shared';
import { DomainError } from '../domain/errors';
import { assertWithinCapacity, remainingBp } from '../domain/capacity';
import * as cm from '@cop/origin/commitments';
import { randomHex32 } from '../infrastructure/hashing';
import { collectorSecret, growerSecretName, issuerSecret } from './compact-secrets';
import type { Deps } from './deps';
import { runChainWrite } from './chain-transactions';

/** Minimum AI delivery anomaly score that raises an ops.alerts row (lowest rule severity is 0.55). */
export const DELIVERY_ALERT_THRESHOLD = 0.5;

/** Flow 13.3 step 1–2: collector proposes a delivery; grower gets an SMS. */
export async function proposeDelivery(deps: Deps, collectorId: string, req: ProposeDeliveryRequest) {
  const producer = await deps.store.findProducer(req.producerCode);
  if (!producer) throw new DomainError('NOT_FOUND', `Unknown producer ${req.producerCode}`);
  if (producer.revoked) throw new DomainError('CREDENTIAL_REVOKED', 'Producer registration is revoked');
  const year = Number(RULEBOOKS[producer.product]?.period.current);
  if (producer.periodYear !== year) throw new DomainError('CREDENTIAL_REVOKED', 'Credential is for another period');

  // Fast pre-check against the private DB. The circuit re-checks this later.
  const used = await deps.store.openGrams(producer.producerCode);
  assertWithinCapacity(used, req.grams, producer.capacityG);

  // Score the delivery with non-PII fields only. AI timeouts or errors never block a delivery.
  const priorDeliveries = (await deps.store.listProducerDeliveries(producer.producerCode)).map((d) => ({
    deliveryKg: d.grams / 1000,
    date: d.deliveryDate,
  }));
  const aiResult = await deps.ports.anomaly.scoreDelivery({
    producerCode: producer.producerCode,
    districtId: producer.districtId,
    capacityKg: producer.capacityG / 1000,
    deliveryKg: req.grams / 1000,
    date: req.date,
    collectorId,
    priorDeliveries,
  }).catch(() => ({ score: 0, flags: [], reason: 'AI unavailable' }));

  const delivery = await deps.store.insertDelivery({
    deliveryCode: `D-${randomHex32().slice(0, 8).toUpperCase()}`,
    producerCode: producer.producerCode, collectorId, grams: req.grams, deliveryDate: req.date,
    status: 'pending', deliverySecret: null, deliveryCommit: null, leafIndex: null,
    midnightTx: null, failureCode: null, aiScore: aiResult.score, aiFlags: aiResult.flags,
  });

  if (aiResult.score >= DELIVERY_ALERT_THRESHOLD) {
    await deps.store.insertAlert({
      type: aiResult.flags[0]?.type ?? 'delivery_anomaly',
      targetKind: 'delivery',
      targetId: delivery.id,
      score: aiResult.score,
      reason: aiResult.flags.map((f) => f.reason).join(' ') || `Delivery ${delivery.deliveryCode} flagged by AI`,
    });
  }

  await deps.store.insertSms({
    phone: producer.growerPhone, direction: 'out', deliveryId: delivery.id,
    body: `Delivery ${delivery.deliveryCode}: ${req.grams / 1000} kg to ${collectorId} on ${req.date}. ` +
      'Reply 1 to confirm, 2 to reject.',
  });

  return ProposeDeliveryResponse.parse({
    deliveryId: delivery.id,
    deliveryCode: delivery.deliveryCode,
    status: delivery.status,
    remainingPct: remainingBp(used + req.grams, producer.capacityG) / 100,
    aiFlags: aiResult.flags,
  });
}

/** Flow 13.3 step 3: grower replies "1" or "2" by (simulated) SMS. */
export async function handleSmsReply(deps: Deps, phone: string, body: string) {
  await deps.store.insertSms({ phone, direction: 'in', body, deliveryId: null });
  const reply = (text: string) => deps.store.insertSms({ phone, direction: 'out', body: text, deliveryId: null });

  const producer = await deps.store.findProducerByPhone(phone);
  if (!producer) return { handled: false as const };
  const delivery = await deps.store.latestPendingDelivery(producer.producerCode);
  if (!delivery) {
    await reply('No delivery is waiting for your confirmation.');
    return { handled: false as const };
  }

  const answer = body.trim();
  if (answer === '1') {
    await deps.store.updateDelivery(delivery.id, { status: 'confirmed' });
    await reply(`Thank you. ${delivery.deliveryCode} confirmed.`);
    deps.schedule('recordDelivery', () => recordDeliveryOnChain(deps, delivery.id));
    return { handled: true as const, deliveryId: delivery.id, status: 'confirmed' as const };
  }
  if (answer === '2') {
    await deps.store.updateDelivery(delivery.id, { status: 'rejected', failureCode: 'GROWER_NOT_CONFIRMED' });
    await deps.store.insertAlert({
      type: 'grower_rejected',
      targetKind: 'delivery',
      targetId: delivery.id,
      score: 1,
      reason: `Grower rejected delivery ${delivery.deliveryCode} via SMS.`,
    });
    await reply(`${delivery.deliveryCode} rejected. The collector has been notified.`);
    return { handled: true as const, deliveryId: delivery.id, status: 'rejected' as const };
  }
  await reply('Please reply 1 to confirm or 2 to reject.');
  return { handled: false as const };
}

/** Flow 13.3 step 4–5: background job — prove and record the delivery on Midnight. */
export async function recordDeliveryOnChain(deps: Deps, deliveryId: string) {
  const delivery = await deps.store.findDelivery(deliveryId);
  if (!delivery || delivery.status !== 'confirmed') return;
  const producer = await deps.store.findProducer(delivery.producerCode);
  const total = await deps.store.getTotal(delivery.producerCode);
  if (!producer || !total) throw new DomainError('NOT_FOUND', 'Producer or total missing');

  // Same rule the circuit asserts: old total + grams <= capacity.
  assertWithinCapacity(total.totalG, delivery.grams, producer.capacityG);

  // The grower secret is only read here, after the grower confirmed by SMS "1" (ADR 0003 D9).
  // The real MidnightAdapter will put it, with the openings below, into call-scoped private state.
  if (!deps.keyStore.has(growerSecretName(producer.producerCode))) {
    throw new DomainError('GROWER_NOT_CONFIRMED', 'No grower secret for this producer');
  }

  // Values the recordDelivery circuit recomputes (§6.2, contracts/origin/src/commitments.ts).
  const pk = cm.fromHex(producer.producerKey, 'producerKey');
  const deliverySecret = cm.randomSalt();
  const newTotalG = total.totalG + delivery.grams;
  const newSalt = cm.randomSalt();
  const newTotalCommit = cm.toHex(cm.totalCommit(pk, BigInt(newTotalG), newSalt));
  const collectorSk = collectorSecret(deps, delivery.collectorId);
  const growerSk = cm.fromHex(deps.keyStore.get(growerSecretName(producer.producerCode)), 'growerSecret');
  const credentialSalt = cm.fromHex(producer.credSalt, 'credentialSalt');
  const totalSalt = cm.fromHex(total.totalSalt, 'totalSalt');
  const issuerSk = issuerSecret(deps, producer.issuerId);
  const product = cm.PRODUCT_CODE[producer.product as cm.ProductName];
  if (product === undefined) throw new DomainError('BAD_STATE', `Unsupported product ${producer.product}`);
  const credential: cm.CredentialFields = {
    producerCode: cm.encodeProducerCode(producer.producerCode), product,
    districtId: BigInt(producer.districtId), capacityG: BigInt(producer.capacityG),
    giEligible: producer.giEligible, smallholder: producer.smallholder,
    periodYear: BigInt(producer.periodYear), issuerKeyHash: cm.issuerKeyHash(issuerSk),
    growerPk: cm.fromHex(producer.growerPk, 'growerPk'),
  };
  const deliveryDay = cm.dayNumber(delivery.deliveryDate);
  const deliveryCommit = cm.toHex(cm.deliveryCommit({
    deliverySecret,
    producerKey: pk,
    credCommit: cm.fromHex(producer.credCommit, 'credCommit'),
    grams: BigInt(delivery.grams),
    dayNumber: deliveryDay,
    collectorKeyHash: cm.collectorKeyHash(collectorSk),
  }));

  const tx = await runChainWrite(deps, {
    chain: 'midnight', kind: 'recordDelivery', idempotencyKey: `delivery:${delivery.id}:midnight`,
  }, () => deps.ports.origin.recordDelivery({
    deliveryCommit, producerKey: producer.producerKey, newTotalCommit,
    collectorSecret: collectorSk, growerSecret: growerSk, credential, credentialSalt,
    oldTotal: BigInt(total.totalG), totalSalt, newTotalSalt: newSalt,
    grams: BigInt(delivery.grams), dayNumber: deliveryDay, deliverySecret,
  }));

  await deps.store.saveTotal({
    producerCode: producer.producerCode, totalG: newTotalG, totalSalt: cm.toHex(newSalt), totalCommit: newTotalCommit,
  });
  await deps.store.updateDelivery(delivery.id, {
    status: 'recorded', deliverySecret: cm.toHex(deliverySecret), deliveryCommit, leafIndex: tx.leafIndex, midnightTx: tx.txId,
  });
}

/** Collector sells recorded deliveries to an exporter (design §9.5 step 5). */
export async function transferDeliveries(deps: Deps, collectorId: string, deliveryIds: string[], exporterId: string) {
  for (const id of deliveryIds) {
    const d = await deps.store.findDelivery(id);
    if (!d || d.collectorId !== collectorId) throw new DomainError('DELIVERY_UNKNOWN', `Unknown delivery ${id}`);
    if (d.status !== 'recorded') throw new DomainError('BAD_STATE', `Delivery ${d.deliveryCode} is ${d.status}, not recorded`);
  }
  for (const id of deliveryIds) {
    await deps.store.insertPurchase(id, exporterId);
    await deps.store.updateDelivery(id, { status: 'transferred' });
  }
  return { count: deliveryIds.length };
}
