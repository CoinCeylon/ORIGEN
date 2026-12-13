import { afterAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { RULEBOOKS } from '@cop/shared';
import * as cm from '@cop/origin/commitments';
import { createMemoryKeyStore } from '../src/infrastructure/keystore/key-store';
import { loadConfig } from '../src/config';
import { OriginProofError } from '../src/application/ports';

const runLive = process.env['MIDNIGHT_LIVE'] === '1';
const liveDescribe = runLive ? describe : describe.skip;

liveDescribe('Midnight local live adapter', () => {
  let closeAdapter: (() => Promise<void>) | undefined;

  afterAll(async () => { await closeAdapter?.(); });

  it('issues a credential, records a delivery, proves createBatch, reads it back, and rejects delivery reuse', async () => {
    const { MidnightAdapter } = await import('../src/infrastructure/midnight/midnight-adapter');
    const config = loadConfig({ ...process.env, MIDNIGHT_MODE: 'real', MIDNIGHT_NETWORK: 'undeployed' });
    const adapter = await MidnightAdapter.fromConfig(config, await createMemoryKeyStore());
    closeAdapter = () => adapter.close();
    adapter.onProgress((event) => {
      console.log(`Midnight ${event.stage}: ${event.circuit}${event.txId ? ` ${event.txId}` : ''}`);
    });

    const issuerSecret = cm.randomSalt();
    await adapter.registerKey({ issuerSecret });
    const growerSecret = cm.randomSalt();
    const fields: cm.CredentialFields = {
      producerCode: cm.encodeProducerCode(`A2-${randomUUID()}`),
      product: cm.PRODUCT_CODE.cinnamon,
      districtId: 0n,
      capacityG: 100_000n,
      giEligible: true,
      smallholder: true,
      periodYear: BigInt(RULEBOOKS['cinnamon']!.period.current),
      issuerKeyHash: cm.issuerKeyHash(issuerSecret),
      growerPk: cm.growerPk(growerSecret),
    };
    const credentialSalt = cm.randomSalt();
    const totalSalt = cm.randomSalt();
    const credCommit = cm.credCommit(fields, credentialSalt);
    const producerKey = cm.producerKey(fields.producerCode, fields.periodYear);
    const initTotalCommit = cm.totalCommit(producerKey, 0n, totalSalt);
    const issued = await adapter.issueCredential({
      credCommit: cm.toHex(credCommit), producerKey: cm.toHex(producerKey),
      initTotalCommit: cm.toHex(initTotalCommit), issuerSecret, credential: fields,
      credentialSalt, totalSalt,
    });

    const collectorSecret = cm.randomSalt();
    const deliverySecret = cm.randomSalt();
    const grams = 1_000n;
    const dayNumber = cm.dayNumber(new Date().toISOString().slice(0, 10));
    const newTotalSalt = cm.randomSalt();
    const newTotalCommit = cm.totalCommit(producerKey, grams, newTotalSalt);
    const collectorKeyHash = cm.collectorKeyHash(collectorSecret);
    const deliveryCommit = cm.deliveryCommit({
      deliverySecret, producerKey, credCommit, grams, dayNumber, collectorKeyHash,
    });
    const delivery = await adapter.recordDelivery({
      deliveryCommit: cm.toHex(deliveryCommit), producerKey: cm.toHex(producerKey),
      newTotalCommit: cm.toHex(newTotalCommit), collectorSecret, growerSecret,
      credential: fields, credentialSalt, oldTotal: 0n, totalSalt,
      newTotalSalt, grams, dayNumber, deliverySecret,
    });

    const ledger = await adapter.readLedger();
    expect(issued.leafIndex).toBeGreaterThanOrEqual(0);
    expect(delivery.leafIndex).toBeGreaterThanOrEqual(0);
    expect(ledger.credentials.findPathForLeaf(credCommit)).toBeDefined();
    expect(ledger.deliveries.findPathForLeaf(deliveryCommit)).toBeDefined();
    expect(ledger.producerTotals.lookup(producerKey)).toEqual(newTotalCommit);

    // Build and prove a 1-slot batch using the recorded delivery.
    const exporterSecret = cm.randomSalt();
    const batchIdHash = cm.batchIdHash(cm.encodeBatchId(`A2-LIVE-${randomUUID()}`));
    const batchIdHashHex = cm.toHex(batchIdHash);
    const certResultsHash = cm.randomSalt();
    const lossBp = 500;
    const weightG = 950;
    const nullifierBytes = cm.nullifier(deliverySecret);
    const paddedNullifiers = [
      nullifierBytes,
      ...Array.from({ length: cm.BATCH_SLOTS - 1 }, () => new Uint8Array(32)),
    ];
    const claims: cm.BatchClaims = { producerCount: 1n, districtsMask: 1n, smallholderCount: 1n };
    const fingerprint = cm.batchFingerprint({
      batchIdHash,
      product: cm.PRODUCT_CODE.cinnamon,
      weightG: BigInt(weightG),
      claims,
      certResultsHash,
      nullifiersRoot: cm.batchNullifierRoot(paddedNullifiers),
    });

    const slot = {
      deliverySecret,
      grams,
      dayNumber,
      collectorKeyHash,
      deliveryLeafIndex: delivery.leafIndex,
      credential: fields,
      credentialSalt,
      credentialLeafIndex: issued.leafIndex,
    };

    const batchTx = await adapter.createBatch({
      batchIdHash: batchIdHashHex,
      product: 'cinnamon',
      weightG,
      lossBp,
      fingerprint: cm.toHex(fingerprint),
      nullifiers: [cm.toHex(nullifierBytes)],
      producerCount: 1,
      districtsMask: 1,
      smallholderCount: 1,
      certResultsHash: cm.toHex(certResultsHash),
      exporterSecret,
      slots: [slot],
    });
    expect(batchTx.txId).toBeTruthy();

    const onChain = await adapter.readBatch(batchIdHashHex);
    expect(onChain).toEqual({
      batchIdHash: batchIdHashHex,
      product: 'cinnamon',
      weightG,
      fingerprint: cm.toHex(fingerprint),
      producerCount: 1,
      districtsMask: 1,
      smallholderCount: 1,
      certResultsHash: cm.toHex(certResultsHash),
    });

    // Reusing the same delivery in a second batch must fail with DELIVERY_REUSED from the circuit.
    const reuseBatchIdHash = cm.batchIdHash(cm.encodeBatchId(`A2-REUSE-${randomUUID()}`));
    const reuseFingerprint = cm.batchFingerprint({
      batchIdHash: reuseBatchIdHash,
      product: cm.PRODUCT_CODE.cinnamon,
      weightG: BigInt(weightG),
      claims,
      certResultsHash,
      nullifiersRoot: cm.batchNullifierRoot(paddedNullifiers),
    });
    let reuseErr: unknown;
    try {
      await adapter.createBatch({
        batchIdHash: cm.toHex(reuseBatchIdHash),
        product: 'cinnamon',
        weightG,
        lossBp,
        fingerprint: cm.toHex(reuseFingerprint),
        nullifiers: [cm.toHex(nullifierBytes)],
        producerCount: 1,
        districtsMask: 1,
        smallholderCount: 1,
        certResultsHash: cm.toHex(certResultsHash),
        exporterSecret,
        slots: [slot],
      });
    } catch (err) {
      reuseErr = err;
    }
    expect(reuseErr).toBeInstanceOf(OriginProofError);
    expect((reuseErr as OriginProofError).code).toBe('DELIVERY_REUSED');
  }, 15 * 60_000);
});
