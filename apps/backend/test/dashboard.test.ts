import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp } from './helpers';

/** GET /dashboard/:product: public aggregates for capacity vs proven exports (design §12.1). */
const t = await createTestApp();
afterAll(t.close);

type H = Record<string, string>;
let dea: H, collector: H, exporter: H;

const post = (url: string, headers: H, payload: Record<string, unknown>) =>
  t.app.inject({ method: 'POST', url, headers, payload });

async function delivered(code: string, phone: string, kg: number) {
  const res = await post('/deliveries', collector, { producerCode: code, grams: kg * 1000, date: '2026-12-01' });
  expect(res.statusCode).toBe(201);
  await post('/sms/inbound', {}, { phone, body: '1' });
  await t.flush();
  return res.json().deliveryId as string;
}

beforeAll(async () => {
  const admin = await t.login('admin', 'ADMIN');
  dea = await t.login('gi_issuer', 'DEA-SIM');
  collector = await t.login('collector', 'COL-1');
  exporter = await t.login('exporter', 'EXP-SIM-01');
  await post('/issuers', admin, { issuerId: 'DEA-SIM', role: 'dea', name: 'DEA (simulated)', product: 'pepper' });

  for (const [code, kg, phone] of [['MT-D1', 500, '+94770000201'], ['KY-D2', 300, '+94770000202']] as const) {
    const r = await post('/credentials', dea, {
      producerCode: code, product: 'pepper', districtId: 1, landSizeAcres: 2, claimedCapacityKg: kg, growerPhone: phone, giEligible: true,
    });
    expect(r.statusCode).toBe(201);
  }
  const d1 = await delivered('MT-D1', '+94770000201', 200);
  await post('/deliveries/transfer', collector, { deliveryIds: [d1], exporterId: 'EXP-SIM-01' });
  await post('/batches', exporter, { batchId: 'PP-DASH-001', product: 'pepper', weightG: 190_000, destination: 'NL', deliveryIds: [d1], certificateIds: [] });
  await post('/batches/PP-DASH-001/submit', exporter, {});
  await t.flush();
  await post('/credentials/KY-D2/revoke', dea, {});
  await t.flush();
});

describe('GET /dashboard/:product', () => {
  it('pepper: capacity of non-revoked producers vs published batch weight, per-issuer activity', async () => {
    const res = await t.app.inject({ url: '/dashboard/pepper' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      product: 'pepper', periodYear: 2026,
      capacityG: 500_000, provenG: 190_000, producerCount: 1, publishedBatchCount: 1,
      issuers: [{ issuerId: 'DEA-SIM', name: 'DEA (simulated)', role: 'dea', credentialCount: 2, revokedCount: 1 }],
    });
  });

  it('cinnamon: empty totals, not pepper data', async () => {
    const res = await t.app.inject({ url: '/dashboard/cinnamon' });
    expect(res.json()).toMatchObject({ product: 'cinnamon', capacityG: 0, provenG: 0, producerCount: 0, issuers: [] });
  });

  it('unknown product -> 400', async () => {
    expect((await t.app.inject({ url: '/dashboard/tea' })).statusCode).toBe(400);
  });

  it('never exposes producer codes or phone numbers', async () => {
    const body = (await t.app.inject({ url: '/dashboard/pepper' })).body;
    for (const secret of ['MT-D1', 'KY-D2', '+9477']) expect(body).not.toContain(secret);
  });
});
