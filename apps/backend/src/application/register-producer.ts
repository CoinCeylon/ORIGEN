import { RULEBOOKS, type RegisterProducerRequest } from '@cop/shared';
import { DomainError } from '../domain/errors';
import { isSmallholder } from '../domain/capacity';
import { randomHex32 } from '../infrastructure/hashing';
import { chunk64, payloadHash, signHash } from '@cop/crypto';
import * as cm from '@cop/origin/commitments';
import { growerSecretName, issuerSecret } from './compact-secrets';
import type { Deps } from './deps';
import { runChainWrite } from './chain-transactions';

/** Flow 13.2: GI issuer registers a producer. */
export async function registerProducer(deps: Deps, issuerId: string, req: RegisterProducerRequest) {
  const rulebook = RULEBOOKS[req.product];
  if (!rulebook) throw new DomainError('NOT_FOUND', `No rulebook for ${req.product}`);
  if (!rulebook.districts.some((d) => d.id === req.districtId)) {
    throw new DomainError('NOT_GI_ELIGIBLE', 'District is not in the GI area for this product');
  }
  if (await deps.store.findProducer(req.producerCode)) {
    throw new DomainError('DUPLICATE', `Producer ${req.producerCode} already exists`);
  }

  // 1. AI sanity check on claimed capacity (strict non-PII fields only). Flagged claims need a written override.
  const aiCheck = await deps.ports.anomaly.checkCapacity({
    product: req.product,
    districtId: req.districtId,
    landSizeAcres: req.landSizeAcres,
    claimedCapacityKg: req.claimedCapacityKg,
  });
  if (!aiCheck.ok && !req.overrideReason) {
    throw new DomainError('AI_REVIEW_REQUIRED', aiCheck.reasons.join('; '));
  }

  // 2. Secrets and commitments (design §6.2), computed exactly as the contract does
  //    (contracts/origin/src/commitments.ts). Only commitments go on-chain.
  const product = cm.PRODUCT_CODE[req.product as cm.ProductName];
  if (product === undefined) throw new DomainError('NOT_FOUND', `No product code for ${req.product}`);
  const periodYear = Number(rulebook.period.current);
  const capacityG = Math.round(req.claimedCapacityKg * 1000);
  const smallholder = isSmallholder(req.landSizeAcres);
  const growerSecret = cm.randomSalt();
  const growerPk = cm.growerPk(growerSecret);
  await deps.keyStore.set(growerSecretName(req.producerCode), cm.toHex(growerSecret));
  const credSalt = cm.randomSalt();
  const issuerSk = issuerSecret(deps, issuerId);
  const fields: cm.CredentialFields = {
    producerCode: cm.encodeProducerCode(req.producerCode), product, districtId: BigInt(req.districtId),
    capacityG: BigInt(capacityG), giEligible: req.giEligible, smallholder, periodYear: BigInt(periodYear),
    issuerKeyHash: cm.issuerKeyHash(issuerSk), growerPk,
  };
  const credCommit = cm.toHex(cm.credCommit(fields, credSalt));
  const pk = cm.producerKey(fields.producerCode, fields.periodYear);
  const producerKey = cm.toHex(pk);
  const totalSalt = cm.randomSalt();
  const totalCommit = cm.toHex(cm.totalCommit(pk, 0n, totalSalt));

  // 3. Midnight: issueCredential (mock today).
  const tx = await runChainWrite(deps, {
    chain: 'midnight', kind: 'issueCredential', idempotencyKey: `producer:${req.producerCode}:credential:midnight`,
  }, () => deps.ports.origin.issueCredential({
    credCommit, producerKey, initTotalCommit: totalCommit,
    issuerSecret: issuerSk, credential: fields, credentialSalt: credSalt, totalSalt,
  }));

  // 4. Private records: issuer register + collector's running total starting at 0.
  await deps.store.insertProducer({
    producerCode: req.producerCode, product: req.product, districtId: req.districtId,
    landSizeAcres: req.landSizeAcres, capacityG, giEligible: req.giEligible, smallholder, periodYear,
    growerPhone: req.growerPhone, growerPk: cm.toHex(growerPk), credSalt: cm.toHex(credSalt), credCommit, producerKey,
    leafIndex: tx.leafIndex, issuerId, revoked: false,
    aiCheck: { ...aiCheck, overrideReason: req.overrideReason ?? null }, midnightTx: tx.txId,
  });
  await deps.store.saveTotal({ producerCode: req.producerCode, totalG: 0, totalSalt: cm.toHex(totalSalt), totalCommit });

  return {
    producerCode: req.producerCode,
    credCommit,
    capacityKg: capacityG / 1000,
    qrPayload: JSON.stringify({ p: req.producerCode, n: randomHex32().slice(0, 16) }),
    aiCheck,
    midnightTx: tx.txId,
  };
}

/** GI issuer revokes a producer: Midnight revoked set + public cred.rev record (design §8.3). */
export async function revokeProducer(deps: Deps, issuerId: string, producerCode: string) {
  const p = await deps.store.findProducer(producerCode);
  if (!p || p.issuerId !== issuerId) throw new DomainError('NOT_FOUND', `Unknown producer ${producerCode}`);
  if (p.revoked) throw new DomainError('BAD_STATE', 'Already revoked');
  const issuerSk = issuerSecret(deps, issuerId);
  const product = cm.PRODUCT_CODE[p.product as cm.ProductName];
  if (product === undefined) throw new DomainError('BAD_STATE', `Unsupported product ${p.product}`);
  const credential: cm.CredentialFields = {
    producerCode: cm.encodeProducerCode(p.producerCode), product, districtId: BigInt(p.districtId),
    capacityG: BigInt(p.capacityG), giEligible: p.giEligible, smallholder: p.smallholder,
    periodYear: BigInt(p.periodYear), issuerKeyHash: cm.issuerKeyHash(issuerSk),
    growerPk: cm.fromHex(p.growerPk, 'growerPk'),
  };
  const credentialSalt = cm.fromHex(p.credSalt, 'credentialSalt');
  const revocationCode = cm.toHex(cm.revocationCode(cm.fromHex(p.credCommit, 'credCommit')));
  const mn = await runChainWrite(deps, {
    chain: 'midnight', kind: 'revokeCredential', idempotencyKey: `producer:${producerCode}:revoke:midnight`,
  }, () => deps.ports.origin.revokeCredential({ revocationCode, issuerSecret: issuerSk, credential, credentialSalt }));
  const d = new Date().toISOString().slice(0, 10);
  const issuerKeyName = `ed25519.issuer.${issuerId}.private`;
  const signingKey = deps.keyStore.has(issuerKeyName)
    ? deps.keyStore.get(issuerKeyName)
    : deps.keyStore.get('ed25519.issuer.gi.private');
  const signature = await signHash(payloadHash({ rc: revocationCode, iss: issuerId, d }),
    signingKey);
  const ada = await runChainWrite(deps, {
    chain: 'cardano', kind: 'revokeProducer', idempotencyKey: `producer:${producerCode}:revoke:cardano`,
  }, (onSubmitted) => deps.ports.registry.publish(
    { v: 1, t: 'cred.rev', sim: true, rc: revocationCode, iss: issuerId, d, sig: chunk64(signature) },
    'backend', onSubmitted,
  ));
  await deps.store.updateProducer(producerCode, { revoked: true });
  return { midnightTx: mn.txId, cardanoTx: ada.txId };
}
