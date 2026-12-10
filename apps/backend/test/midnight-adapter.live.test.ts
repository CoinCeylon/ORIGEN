import { afterAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { RULEBOOKS } from '@cop/shared';
import * as cm from '@cop/origin/commitments';
import { createMemoryKeyStore } from '../src/infrastructure/keystore/key-store';
import { loadConfig } from '../src/config';

const runLive = process.env['MIDNIGHT_LIVE'] === '1';
const liveDescribe = runLive ? describe : describe.skip;

liveDescribe('Midnight local live adapter', () => {
  let closeAdapter: (() => Promise<void>) | undefined;

  afterAll(async () => { await closeAdapter?.(); });

  it('registers an issuer, issues a credential, records a delivery and reads both leaves', async () => {
    const { MidnightAdapter } = await import('../src/infrastructure/midnight/midnight-adapter');
    const config = loadConfig({ ...process.env, MIDNIGHT_MODE: 'real', MIDNIGHT_NETWORK: 'undeployed' });
    const adapter = await MidnightAdapter.fromConfig(config, await createMemoryKeyStore());
    closeAdapter = () => adapter.close();

    const issuerSecret = cm.randomSalt();
    await adapter.registerKey({ issuerSecret });
    const growerSecret = cm.randomSalt();
    const fields: cm.CredentialFields = {
      producerCode: cm.encodeProducerCode(`K1-${randomUUID()}`),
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
    const deliveryCommit = cm.deliveryCommit({
      deliverySecret, producerKey, credCommit, grams, dayNumber,
      collectorKeyHash: cm.collectorKeyHash(collectorSecret),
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
  }, 15 * 60_000);
});
