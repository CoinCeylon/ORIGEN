import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp } from './helpers';

/**
 * Second rulebook (design §5.2): pepper runs through the same contract and API with only a new rulebook file.
 * DEA issuer registers growers; the pepper rulebook requires no certificates.
 */
const t = await createTestApp();
afterAll(t.close);

type H = Record<string, string>;
let admin: H, gi: H, dea: H, collector: H, exporter: H;
const ids: Record<string, string> = {};

const post = (url: string, headers: H, payload: Record<string, unknown>) =>
  t.app.inject({ method: 'POST', url, headers, payload });

async function delivered(code: string, phone: string, kg: number) {
  const res = await post('/deliveries', collector, { producerCode: code, grams: kg * 1000, date: '2026-12-01' });
  expect(res.statusCode).toBe(201);
  await post('/sms/inbound', {}, { phone, body: '1' });
  await t.flush();
  return res.json().deliveryId as string;
}

async function pepperBatch(batchId: string, deliveryIds: string[], weightKg: number) {
  const res = await post('/batches', exporter, { batchId, product: 'pepper', weightG: weightKg * 1000, destination: 'NL', deliveryIds, certificateIds: [] });
  if (res.statusCode !== 201) return res;
  const sub = await post(`/batches/${batchId}/submit`, exporter, {});
  await t.flush();
  return sub;
}

beforeAll(async () => {
  admin = await t.login('admin', 'ADMIN');
  gi = await t.login('gi_issuer', 'GI-SIM');
  dea = await t.login('gi_issuer', 'DEA-SIM');
  collector = await t.login('collector', 'COL-1');
  exporter = await t.login('exporter', 'EXP-SIM-01');

  const issuer = await post('/issuers', admin, { issuerId: 'DEA-SIM', role: 'dea', name: 'DEA (simulated)', product: 'pepper' });
  expect(issuer.statusCode).toBe(201);

  const pepperGrower = await post('/credentials', dea, {
    producerCode: 'MT-P1', product: 'pepper', districtId: 0, landSizeAcres: 2, claimedCapacityKg: 500, growerPhone: '+94770000101', giEligible: true,
  });
  expect(pepperGrower.statusCode).toBe(201);
  const cinnamonGrower = await post('/credentials', gi, {
    producerCode: 'GL-C1', product: 'cinnamon', districtId: 0, landSizeAcres: 2, claimedCapacityKg: 400, growerPhone: '+94770000102', giEligible: true,
  });
  expect(cinnamonGrower.statusCode).toBe(201);

  ids.pepper1 = await delivered('MT-P1', '+94770000101', 200);
  ids.pepper2 = await delivered('MT-P1', '+94770000101', 200);
  ids.cinnamon = await delivered('GL-C1', '+94770000102', 100);
  const tr = await post('/deliveries/transfer', collector, { deliveryIds: Object.values(ids), exporterId: 'EXP-SIM-01' });
  expect(tr.json()).toEqual({ count: 3 });
});

describe('pepper rulebook (second product)', () => {
  it('GET /rulebooks/pepper serves the DEA, season, no-certificate rulebook', async () => {
    const res = await t.app.inject({ url: '/rulebooks/pepper' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ product: 'pepper', producerIssuerRole: 'dea', requiredCertificates: [] });
  });

  it('400 kg in, 388 kg out (3% loss), no certificates -> published and satisfied', async () => {
    const res = await pepperBatch('PP-2026-001', [ids.pepper1!, ids.pepper2!], 388);
    expect(res.json().status).toBe('proving');
    const b = (await t.app.inject({ url: '/batches/PP-2026-001', headers: exporter })).json();
    expect(b).toMatchObject({ status: 'published', deliveries: 2 });
    const v = (await t.app.inject({ url: '/verify/PP-2026-001' })).json();
    expect(v.overall).toBe('satisfied');
    expect(v.claims).toMatchObject({ weightG: 388_000, producerCount: 1 });
  });

  it('a cinnamon delivery in a pepper batch -> rejected WRONG_PRODUCT', async () => {
    const res = await pepperBatch('PP-2026-002', [ids.cinnamon!], 90);
    expect(res.json()).toMatchObject({ status: 'rejected', failureCode: 'WRONG_PRODUCT' });
  });
});
