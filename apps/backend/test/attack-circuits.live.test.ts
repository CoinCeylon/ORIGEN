import { afterAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { RULEBOOKS } from '@cop/shared';
import * as cm from '@cop/origin/commitments';
import { createMemoryKeyStore } from '../src/infrastructure/keystore/key-store';
import { loadConfig } from '../src/config';
import { OriginProofError, type MidnightBatchInput, type MidnightBatchSlotInput } from '../src/application/ports';
import { scanPublicData } from '../../../scripts/security/privacy-scan';

const runLive = process.env['MIDNIGHT_LIVE'] === '1';
const liveDescribe = runLive ? describe : describe.skip;

async function expectProofErrorCode(fn: () => Promise<unknown>, expectedCode: OriginProofError['code']) {
  let caught: unknown;
  try {
    await fn();
  } catch (err) {
    caught = err;
  }
  expect(caught).toBeInstanceOf(OriginProofError);
  expect((caught as OriginProofError).code).toBe(expectedCode);
}

function buildBatchRequest(opts: {
  batchLabel: string;
  exporterSecret: Uint8Array;
  slots: MidnightBatchSlotInput[];
  weightG: number;
  lossBp?: number;
  product?: 'cinnamon' | 'pepper';
}): MidnightBatchInput {
  const lossBp = opts.lossBp ?? 500;
  const product = opts.product ?? 'cinnamon';
  const batchIdHash = cm.batchIdHash(cm.encodeBatchId(`${opts.batchLabel}-${randomUUID()}`));
  const certResultsHash = cm.randomSalt();
  const usedNullifiers = opts.slots.map((s) => cm.nullifier(s.deliverySecret));
  const paddedNullifiers = [
    ...usedNullifiers,
    ...Array.from({ length: cm.BATCH_SLOTS - usedNullifiers.length }, () => new Uint8Array(32)),
  ];
  const distinctProducers = new Map<string, cm.CredentialFields>();
  let districtsMask = 0n;
  for (const s of opts.slots) {
    const pkHex = cm.toHex(cm.producerKey(s.credential.producerCode, s.credential.periodYear));
    distinctProducers.set(pkHex, s.credential);
    districtsMask |= 1n << s.credential.districtId;
  }
  const producerCount = BigInt(distinctProducers.size);
  const smallholderCount = BigInt([...distinctProducers.values()].filter((c) => c.smallholder).length);
  const claims: cm.BatchClaims = { producerCount, districtsMask, smallholderCount };
  const fingerprint = cm.batchFingerprint({
    batchIdHash,
    product: cm.PRODUCT_CODE[product],
    weightG: BigInt(opts.weightG),
    claims,
    certResultsHash,
    nullifiersRoot: cm.batchNullifierRoot(paddedNullifiers),
  });
  return {
    batchIdHash: cm.toHex(batchIdHash),
    product,
    weightG: opts.weightG,
    lossBp,
    fingerprint: cm.toHex(fingerprint),
    nullifiers: usedNullifiers.map(cm.toHex),
    producerCount: Number(producerCount),
    districtsMask: Number(districtsMask),
    smallholderCount: Number(smallholderCount),
    certResultsHash: cm.toHex(certResultsHash),
    exporterSecret: opts.exporterSecret,
    slots: opts.slots,
  };
}

/**
 * Card A-4: Attack cases A1–A6 (bypassing backend pre-checks, straight through MidnightAdapter
 * against the live local Midnight network) plus live A17 scan of the Midnight public inputs.
 */
liveDescribe('A-4 live circuit attack suite (A1–A6 and live A17)', () => {
  let closeAdapter: (() => Promise<void>) | undefined;

  afterAll(async () => { await closeAdapter?.(); });

  it('rejects A1–A6 directly in the live Midnight circuits with their reason codes and leaks zero PII (A17)', async () => {
    const { MidnightAdapter } = await import('../src/infrastructure/midnight/midnight-adapter');
    const config = loadConfig({ ...process.env, MIDNIGHT_MODE: 'real', MIDNIGHT_NETWORK: 'undeployed' });
    const adapter = await MidnightAdapter.fromConfig(config, await createMemoryKeyStore());
    closeAdapter = () => adapter.close();

    const periodYear = BigInt(RULEBOOKS['cinnamon']!.period.current);
    const dayNumber = cm.dayNumber(new Date().toISOString().slice(0, 10));
    const midnightPublicInputs: unknown[] = [];

    // --- A6: Unregistered issuer cannot issue credentials -------------------
    const fakeIssuerSecret = cm.randomSalt();
    const fakeGrowerSecret = cm.randomSalt();
    const fakeCred: cm.CredentialFields = {
      producerCode: cm.encodeProducerCode(`A6-FAKE-${randomUUID()}`),
      product: cm.PRODUCT_CODE.cinnamon,
      districtId: 0n,
      capacityG: 100_000n,
      giEligible: true,
      smallholder: true,
      periodYear,
      issuerKeyHash: cm.issuerKeyHash(fakeIssuerSecret),
      growerPk: cm.growerPk(fakeGrowerSecret),
    };
    const fakeCredSalt = cm.randomSalt();
    const fakeTotalSalt = cm.randomSalt();
    const fakeCredCommit = cm.credCommit(fakeCred, fakeCredSalt);
    const fakeProducerKey = cm.producerKey(fakeCred.producerCode, periodYear);
    const fakeInitTotal = cm.totalCommit(fakeProducerKey, 0n, fakeTotalSalt);

    await expectProofErrorCode(
      () => adapter.issueCredential({
        credCommit: cm.toHex(fakeCredCommit),
        producerKey: cm.toHex(fakeProducerKey),
        initTotalCommit: cm.toHex(fakeInitTotal),
        issuerSecret: fakeIssuerSecret,
        credential: fakeCred,
        credentialSalt: fakeCredSalt,
        totalSalt: fakeTotalSalt,
      }),
      'UNREGISTERED_ISSUER',
    );

    // --- Setup registered issuer, collector, exporter, and producer P1 ------
    const issuerSecret = cm.randomSalt();
    const collectorSecret = cm.randomSalt();
    const exporterSecret = cm.randomSalt();
    const collectorKeyHash = cm.collectorKeyHash(collectorSecret);
    await adapter.registerKey({ issuerSecret });

    const p1Code = `A4-P1-${randomUUID().slice(0, 8)}`;
    const p1Phone = '+94771112233';
    const p1GrowerSecret = cm.randomSalt();
    const p1Cred: cm.CredentialFields = {
      producerCode: cm.encodeProducerCode(p1Code),
      product: cm.PRODUCT_CODE.cinnamon,
      districtId: 0n,
      capacityG: 100_000n,
      giEligible: true,
      smallholder: true,
      periodYear,
      issuerKeyHash: cm.issuerKeyHash(issuerSecret),
      growerPk: cm.growerPk(p1GrowerSecret),
    };
    const p1CredSalt = cm.randomSalt();
    const p1TotalSalt0 = cm.randomSalt();
    const p1CredCommit = cm.credCommit(p1Cred, p1CredSalt);
    const p1Key = cm.producerKey(p1Cred.producerCode, periodYear);
    const p1InitTotal = cm.totalCommit(p1Key, 0n, p1TotalSalt0);

    const p1Issued = await adapter.issueCredential({
      credCommit: cm.toHex(p1CredCommit),
      producerKey: cm.toHex(p1Key),
      initTotalCommit: cm.toHex(p1InitTotal),
      issuerSecret,
      credential: p1Cred,
      credentialSalt: p1CredSalt,
      totalSalt: p1TotalSalt0,
    });
    midnightPublicInputs.push({
      circuit: 'issueCredential',
      credCommit: cm.toHex(p1CredCommit),
      producerKey: cm.toHex(p1Key),
      initTotalCommit: cm.toHex(p1InitTotal),
    });

    // Record valid 60,000 g delivery D1 (uses distinctive grams value for A17 privacy scan).
    const d1Grams = 61_234n;
    const d1Secret = cm.randomSalt();
    const p1TotalSalt1 = cm.randomSalt();
    const p1TotalCommit1 = cm.totalCommit(p1Key, d1Grams, p1TotalSalt1);
    const d1Commit = cm.deliveryCommit({
      deliverySecret: d1Secret, producerKey: p1Key, credCommit: p1CredCommit,
      grams: d1Grams, dayNumber, collectorKeyHash,
    });
    const d1Recorded = await adapter.recordDelivery({
      deliveryCommit: cm.toHex(d1Commit),
      producerKey: cm.toHex(p1Key),
      newTotalCommit: cm.toHex(p1TotalCommit1),
      collectorSecret,
      growerSecret: p1GrowerSecret,
      credential: p1Cred,
      credentialSalt: p1CredSalt,
      oldTotal: 0n,
      totalSalt: p1TotalSalt0,
      newTotalSalt: p1TotalSalt1,
      grams: d1Grams,
      dayNumber,
      deliverySecret: d1Secret,
    });
    midnightPublicInputs.push({
      circuit: 'recordDelivery',
      deliveryCommit: cm.toHex(d1Commit),
      producerKey: cm.toHex(p1Key),
      newTotalCommit: cm.toHex(p1TotalCommit1),
    });

    // --- A1: Over capacity (61,234 + 40,000 = 101,234 > 100,000) ------------
    const overGrams = 40_000n;
    const overSecret = cm.randomSalt();
    const overTotalSalt = cm.randomSalt();
    const overTotalCommit = cm.totalCommit(p1Key, d1Grams + overGrams, overTotalSalt);
    const overDeliveryCommit = cm.deliveryCommit({
      deliverySecret: overSecret, producerKey: p1Key, credCommit: p1CredCommit,
      grams: overGrams, dayNumber, collectorKeyHash,
    });
    await expectProofErrorCode(
      () => adapter.recordDelivery({
        deliveryCommit: cm.toHex(overDeliveryCommit),
        producerKey: cm.toHex(p1Key),
        newTotalCommit: cm.toHex(overTotalCommit),
        collectorSecret,
        growerSecret: p1GrowerSecret,
        credential: p1Cred,
        credentialSalt: p1CredSalt,
        oldTotal: d1Grams,
        totalSalt: p1TotalSalt1,
        newTotalSalt: overTotalSalt,
        grams: overGrams,
        dayNumber,
        deliverySecret: overSecret,
      }),
      'CAPACITY_EXCEEDED',
    );

    const slotD1: MidnightBatchSlotInput = {
      deliverySecret: d1Secret,
      grams: d1Grams,
      dayNumber,
      collectorKeyHash,
      deliveryLeafIndex: d1Recorded.leafIndex,
      credential: p1Cred,
      credentialSalt: p1CredSalt,
      credentialLeafIndex: p1Issued.leafIndex,
    };

    // --- A3: Duplicate delivery twice in one batch --------------------------
    const dupBatch = buildBatchRequest({
      batchLabel: 'A3-DUP',
      exporterSecret,
      slots: [slotD1, slotD1],
      weightG: 50_000,
    });
    await expectProofErrorCode(() => adapter.createBatch(dupBatch), 'DELIVERY_REUSED');

    // --- A4: Overweight batch (61,234 g * 0.95 = 58,172.3 g -> 58,173 g fails)
    const maxWeightG = Number((d1Grams * 9_500n) / 10_000n); // 58,172 g
    const overweightBatch = buildBatchRequest({
      batchLabel: 'A4-OVER',
      exporterSecret,
      slots: [slotD1],
      weightG: maxWeightG + 1,
    });
    await expectProofErrorCode(() => adapter.createBatch(overweightBatch), 'WEIGHT_IMBALANCE');

    // --- Valid createBatch (spends D1) -> enables A2 reuse check + live A17 --
    const validBatch = buildBatchRequest({
      batchLabel: 'A2-BASE',
      exporterSecret,
      slots: [slotD1],
      weightG: maxWeightG,
    });
    const batchTx = await adapter.createBatch(validBatch);
    expect(batchTx.txId).toBeTruthy();

    const onChainBatch = await adapter.readBatch(validBatch.batchIdHash);
    expect(onChainBatch?.fingerprint).toBe(validBatch.fingerprint);
    midnightPublicInputs.push(onChainBatch);

    // --- A2: Reused delivery in a second batch ------------------------------
    const reuseBatch = buildBatchRequest({
      batchLabel: 'A2-REUSE',
      exporterSecret,
      slots: [slotD1],
      weightG: maxWeightG,
    });
    await expectProofErrorCode(() => adapter.createBatch(reuseBatch), 'DELIVERY_REUSED');

    // --- A5: Revoked producer blocked in recordDelivery AND createBatch -----
    const p2Code = `A4-P2-${randomUUID().slice(0, 8)}`;
    const p2GrowerSecret = cm.randomSalt();
    const p2Cred: cm.CredentialFields = {
      producerCode: cm.encodeProducerCode(p2Code),
      product: cm.PRODUCT_CODE.cinnamon,
      districtId: 1n,
      capacityG: 100_000n,
      giEligible: true,
      smallholder: false,
      periodYear,
      issuerKeyHash: cm.issuerKeyHash(issuerSecret),
      growerPk: cm.growerPk(p2GrowerSecret),
    };
    const p2CredSalt = cm.randomSalt();
    const p2TotalSalt0 = cm.randomSalt();
    const p2CredCommit = cm.credCommit(p2Cred, p2CredSalt);
    const p2Key = cm.producerKey(p2Cred.producerCode, periodYear);
    const p2InitTotal = cm.totalCommit(p2Key, 0n, p2TotalSalt0);

    const p2Issued = await adapter.issueCredential({
      credCommit: cm.toHex(p2CredCommit),
      producerKey: cm.toHex(p2Key),
      initTotalCommit: cm.toHex(p2InitTotal),
      issuerSecret,
      credential: p2Cred,
      credentialSalt: p2CredSalt,
      totalSalt: p2TotalSalt0,
    });

    // Record one delivery D2 BEFORE revoking P2 so we can test A5 on createBatch too.
    const d2Grams = 43_210n;
    const d2Secret = cm.randomSalt();
    const p2TotalSalt1 = cm.randomSalt();
    const p2TotalCommit1 = cm.totalCommit(p2Key, d2Grams, p2TotalSalt1);
    const d2Commit = cm.deliveryCommit({
      deliverySecret: d2Secret, producerKey: p2Key, credCommit: p2CredCommit,
      grams: d2Grams, dayNumber, collectorKeyHash,
    });
    const d2Recorded = await adapter.recordDelivery({
      deliveryCommit: cm.toHex(d2Commit),
      producerKey: cm.toHex(p2Key),
      newTotalCommit: cm.toHex(p2TotalCommit1),
      collectorSecret,
      growerSecret: p2GrowerSecret,
      credential: p2Cred,
      credentialSalt: p2CredSalt,
      oldTotal: 0n,
      totalSalt: p2TotalSalt0,
      newTotalSalt: p2TotalSalt1,
      grams: d2Grams,
      dayNumber,
      deliverySecret: d2Secret,
    });

    // Now revoke P2 on Midnight.
    const revCode = cm.revocationCode(p2CredCommit);
    await adapter.revokeCredential({
      revocationCode: cm.toHex(revCode),
      issuerSecret,
      credential: p2Cred,
      credentialSalt: p2CredSalt,
    });
    midnightPublicInputs.push({ circuit: 'revokeCredential', revocationCode: cm.toHex(revCode) });

    // A5a: recordDelivery after revocation -> CREDENTIAL_REVOKED
    const d3Grams = 10_000n;
    const d3Secret = cm.randomSalt();
    const p2TotalSalt2 = cm.randomSalt();
    const p2TotalCommit2 = cm.totalCommit(p2Key, d2Grams + d3Grams, p2TotalSalt2);
    const d3Commit = cm.deliveryCommit({
      deliverySecret: d3Secret, producerKey: p2Key, credCommit: p2CredCommit,
      grams: d3Grams, dayNumber, collectorKeyHash,
    });
    await expectProofErrorCode(
      () => adapter.recordDelivery({
        deliveryCommit: cm.toHex(d3Commit),
        producerKey: cm.toHex(p2Key),
        newTotalCommit: cm.toHex(p2TotalCommit2),
        collectorSecret,
        growerSecret: p2GrowerSecret,
        credential: p2Cred,
        credentialSalt: p2CredSalt,
        oldTotal: d2Grams,
        totalSalt: p2TotalSalt1,
        newTotalSalt: p2TotalSalt2,
        grams: d3Grams,
        dayNumber,
        deliverySecret: d3Secret,
      }),
      'CREDENTIAL_REVOKED',
    );

    // A5b: createBatch with pre-revocation delivery D2 -> CREDENTIAL_REVOKED
    const slotD2: MidnightBatchSlotInput = {
      deliverySecret: d2Secret,
      grams: d2Grams,
      dayNumber,
      collectorKeyHash,
      deliveryLeafIndex: d2Recorded.leafIndex,
      credential: p2Cred,
      credentialSalt: p2CredSalt,
      credentialLeafIndex: p2Issued.leafIndex,
    };
    const revokedBatch = buildBatchRequest({
      batchLabel: 'A5-REVOKED',
      exporterSecret,
      slots: [slotD2],
      weightG: 40_000,
    });
    await expectProofErrorCode(() => adapter.createBatch(revokedBatch), 'CREDENTIAL_REVOKED');

    // --- Live A17: verify zero producer codes, phones or per-delivery grams in live Midnight public inputs ---
    const findings = scanPublicData({
      producers: [{ producerCode: p1Code, growerPhone: p1Phone }, { producerCode: p2Code, growerPhone: '+94774445566' }],
      deliveries: [{ grams: Number(d1Grams) }, { grams: Number(d2Grams) }],
      cardanoRecords: [],
      midnightBatches: midnightPublicInputs,
    });
    expect(findings).toEqual([]);
  }, 20 * 60_000);
});
