import { afterAll, describe, expect, it } from 'vitest';
import { createTestApp } from './helpers';
import { scanPublicData } from '../../../scripts/security/privacy-scan';

const t = await createTestApp();
afterAll(t.close);

describe('A17 privacy scanner', () => {
  it('finds no private data in Cardano or Midnight public records after full flow', async () => {
    const admin = await t.login('admin', 'ADMIN');
    const gi = await t.login('gi_issuer', 'GI-SIM');
    const collector = await t.login('collector', 'COL-1');
    const exporter = await t.login('exporter', 'EXP-SIM-01');

    const post = (url: string, headers: Record<string, string>, payload: Record<string, unknown>) =>
      t.app.inject({ method: 'POST', url, headers, payload });

    await post('/issuers', admin, { issuerId: 'EDB-SIM', role: 'edb', name: 'EDB-SIM', product: 'cinnamon' });
    await post('/credentials', gi, {
      producerCode: 'GL-99',
      product: 'cinnamon',
      districtId: 0,
      landSizeAcres: 2,
      claimedCapacityKg: 400,
      growerPhone: '+94771234567',
      giEligible: true,
    });

    const deliv = await post('/deliveries', collector, { producerCode: 'GL-99', grams: 123456, date: '2026-12-01' });
    await post('/sms/inbound', {}, { phone: '+94771234567', body: '1' });
    await t.flush();
    const deliveryId = deliv.json().deliveryId as string;

    await post('/deliveries/transfer', collector, { deliveryIds: [deliveryId], exporterId: 'EXP-SIM-01' });
    await post('/batches', exporter, {
      batchId: 'CC-2026-A17',
      product: 'cinnamon',
      weightG: 110000,
      destination: 'DE',
      deliveryIds: [deliveryId],
      certificateIds: [],
    });
    await post('/batches/CC-2026-A17/submit', exporter, {});
    await t.flush();

    const findings = scanPublicData({
      producers: [{ producerCode: 'GL-99', growerPhone: '+94771234567' }],
      deliveries: [{ grams: 123456 }],
      cardanoRecords: t.registry.records,
      midnightBatches: Array.from(t.origin.batches.values()),
    });

    expect(findings).toEqual([]);
  });

  it('catches a planted phone number in a public record', () => {
    const findings = scanPublicData({
      producers: [{ producerCode: 'GL-99', growerPhone: '+94771234567' }],
      deliveries: [],
      cardanoRecords: [{ txId: 'ada_fake', record: { note: '+94771234567' } }],
      midnightBatches: [],
    });

    expect(findings.length).toBeGreaterThan(0);
    expect(findings[0]).toMatchObject({ target: 'cardano', kind: 'phone_number' });
  });
});