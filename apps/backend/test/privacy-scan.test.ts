import { afterAll, describe, expect, it } from 'vitest';
import type { OriginLedgerPort } from '../src/application/ports';
import { createTestApp } from './helpers';
import { scanPublicData } from '../../../scripts/security/privacy-scan';

const t = await createTestApp();
afterAll(t.close);

describe('A17 privacy scanner', () => {
  it('finds no private data in Cardano payloads, Midnight public inputs, or buyer /verify output after a full multi-producer flow', async () => {
    const admin = await t.login('admin', 'ADMIN');
    const gi = await t.login('gi_issuer', 'GI-SIM');
    const edb = await t.login('cert_issuer', 'EDB-SIM');
    const slsi = await t.login('cert_issuer', 'SLSI-SIM');
    const collector = await t.login('collector', 'COL-1');
    const exporter = await t.login('exporter', 'EXP-SIM-01');

    const post = (url: string, headers: Record<string, string>, payload: Record<string, unknown>) =>
      t.app.inject({ method: 'POST', url, headers, payload });

    // Capture the exact public inputs submitted to every Midnight circuit call.
    const midnightPublicInputs: unknown[] = [];
    const originPort: OriginLedgerPort = t.origin;
    const origIssue = originPort.issueCredential.bind(t.origin);
    originPort.issueCredential = async (input) => {
      midnightPublicInputs.push({
        circuit: 'issueCredential',
        credCommit: input.credCommit,
        producerKey: input.producerKey,
        initTotalCommit: input.initTotalCommit,
      });
      return origIssue(input);
    };
    const origRecord = originPort.recordDelivery.bind(t.origin);
    originPort.recordDelivery = async (input) => {
      midnightPublicInputs.push({
        circuit: 'recordDelivery',
        deliveryCommit: input.deliveryCommit,
        producerKey: input.producerKey,
        newTotalCommit: input.newTotalCommit,
      });
      return origRecord(input);
    };
    const origRevoke = originPort.revokeCredential.bind(t.origin);
    originPort.revokeCredential = async (input) => {
      midnightPublicInputs.push({ circuit: 'revokeCredential', revocationCode: input.revocationCode });
      return origRevoke(input);
    };
    const origBatch = originPort.createBatch.bind(t.origin);
    originPort.createBatch = async (input) => {
      midnightPublicInputs.push({
        circuit: 'createBatch',
        batchIdHash: input.batchIdHash,
        product: input.product,
        weightG: input.weightG,
        lossBp: input.lossBp,
        fingerprint: input.fingerprint,
        producerCount: input.producerCount,
        districtsMask: input.districtsMask,
        smallholderCount: input.smallholderCount,
        certResultsHash: input.certResultsHash,
      });
      return origBatch(input);
    };

    await post('/issuers', admin, { issuerId: 'EDB-SIM', role: 'edb', name: 'EDB-SIM', product: 'cinnamon' });
    await post('/issuers', admin, { issuerId: 'SLSI-SIM', role: 'slsi', name: 'SLSI-SIM', product: 'cinnamon' });

    const p1 = {
      producerCode: 'GL-99',
      product: 'cinnamon',
      districtId: 0,
      landSizeAcres: 2,
      claimedCapacityKg: 400,
      growerPhone: '+94771234567',
      giEligible: true,
    };
    const p2 = {
      producerCode: 'MT-88',
      product: 'cinnamon',
      districtId: 1,
      landSizeAcres: 3,
      claimedCapacityKg: 600,
      growerPhone: '+94777654321',
      giEligible: true,
    };
    expect((await post('/credentials', gi, p1)).statusCode).toBe(201);
    expect((await post('/credentials', gi, p2)).statusCode).toBe(201);

    const d1 = await post('/deliveries', collector, { producerCode: p1.producerCode, grams: 123456, date: '2026-12-01' });
    await post('/sms/inbound', {}, { phone: p1.growerPhone, body: '1' });
    await t.flush();
    const d2 = await post('/deliveries', collector, { producerCode: p2.producerCode, grams: 234567, date: '2026-12-02' });
    await post('/sms/inbound', {}, { phone: p2.growerPhone, body: '1' });
    await t.flush();

    const deliveryIds = [d1.json().deliveryId as string, d2.json().deliveryId as string];
    await post('/deliveries/transfer', collector, { deliveryIds, exporterId: 'EXP-SIM-01' });

    const baseCert = { holderId: 'EXP-SIM-01', product: 'cinnamon', validFrom: '2026-01-01', validUntil: '2027-12-31' };
    const pccId = (await t.issueCertificate(edb, { ...baseCert, type: 'pcc-mark', scope: { kind: 'exporter' } })).json().certId as string;
    const slsiId = (await t.issueCertificate(slsi, {
      ...baseCert, type: 'slsi-inspection', scope: { kind: 'consignment', batchId: 'CC-2026-A17' },
    })).json().certId as string;

    await post('/batches', exporter, {
      batchId: 'CC-2026-A17',
      product: 'cinnamon',
      weightG: 340000,
      destination: 'DE',
      deliveryIds,
      certificateIds: [pccId, slsiId],
    });
    await post('/batches/CC-2026-A17/submit', exporter, {});
    await t.flush();

    // Also publish a credential revocation record (cred.rev) and verify the public buyer endpoint.
    await post(`/credentials/${p2.producerCode}/revoke`, gi, {});
    const verifyRes = await t.app.inject({ url: '/verify/CC-2026-A17' });
    expect(verifyRes.statusCode).toBe(200);

    expect(t.registry.records.length).toBeGreaterThanOrEqual(6);
    expect(midnightPublicInputs.length).toBeGreaterThanOrEqual(6);

    const findings = scanPublicData({
      producers: [
        { producerCode: p1.producerCode, growerPhone: p1.growerPhone },
        { producerCode: p2.producerCode, growerPhone: p2.growerPhone },
      ],
      deliveries: [{ grams: 123456 }, { grams: 234567 }],
      cardanoRecords: [...t.registry.records, verifyRes.json()],
      midnightBatches: [
        ...midnightPublicInputs,
        ...Array.from(t.origin.batches.values()),
        { credentials: t.origin.credentials, deliveries: t.origin.deliveries, spent: [...t.origin.spent], revoked: [...t.origin.revoked] },
      ],
    });

    expect(findings).toEqual([]);
  });

  it('catches planted phone numbers, producer codes, and per-delivery grams in public records', () => {
    const findings = scanPublicData({
      producers: [{ producerCode: 'GL-99', growerPhone: '+94771234567' }],
      deliveries: [{ grams: 123456 }],
      cardanoRecords: [{ txId: 'ada_fake', record: { note: '+94771234567' } }],
      midnightBatches: [{ leakedCode: 'GL-99', leakedGrams: 123456 }],
    });

    expect(findings).toEqual(expect.arrayContaining([
      expect.objectContaining({ target: 'cardano', kind: 'phone_number', match: '+94771234567' }),
      expect.objectContaining({ target: 'midnight', kind: 'producer_code', match: 'GL-99' }),
      expect.objectContaining({ target: 'midnight', kind: 'delivery_grams', match: '123456' }),
    ]));
  });
});
