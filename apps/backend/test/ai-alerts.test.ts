import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Alert, ProposeDeliveryResponse } from '@cop/shared';
import { HttpAnomaly } from '../src/infrastructure/ai/http-anomaly';
import { buildPorts } from '../src/infrastructure/container';
import { loadConfig } from '../src/config';
import { createMemoryKeyStore } from '../src/infrastructure/keystore/key-store';
import { createTestApp } from './helpers';

describe('HttpAnomaly client (C-4)', () => {
  it('sends only whitelisted non-PII fields to /check-capacity and /score-delivery', async () => {
    const calls: { url: string; body: Record<string, unknown> }[] = [];
    const fakeFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      calls.push({ url, body });
      if (url.endsWith('/check-capacity')) {
        return new Response(JSON.stringify({ ok: true, expectedRangeKg: [300, 500], reasons: [] }), { status: 200 });
      }
      return new Response(
        JSON.stringify({ score: 0.75, flags: [{ type: 'spike', reason: '4.0x median' }] }),
        { status: 200 },
      );
    };

    const client = new HttpAnomaly('http://ai.local:8000/', 1000, fakeFetch);
    const leaked = {
      product: 'cinnamon',
      districtId: 0,
      landSizeAcres: 2,
      claimedCapacityKg: 400,
      growerName: 'Nimal Perera',
      growerPhone: '+94771234567',
      privateKey: 'deadbeef',
      deliverySecret: '001122',
    };
    const cap = await client.checkCapacity(leaked);
    expect(cap.ok).toBe(true);

    const score = await client.scoreDelivery({
      producerCode: 'GL-0001',
      districtId: 0,
      capacityKg: 400,
      deliveryKg: 200,
      date: '2026-12-03',
      collectorId: 'COL-1',
      priorDeliveries: [{ deliveryKg: 50, date: '2026-11-10' }],
    });
    expect(score).toEqual({ score: 0.75, flags: [{ type: 'spike', reason: '4.0x median' }] });

    expect(calls).toHaveLength(2);
    expect(calls[0]!.url).toBe('http://ai.local:8000/check-capacity');
    expect(Object.keys(calls[0]!.body).sort()).toEqual([
      'claimedCapacityKg', 'districtId', 'landSizeAcres', 'product',
    ]);
    expect(calls[1]!.url).toBe('http://ai.local:8000/score-delivery');
    expect(Object.keys(calls[1]!.body).sort()).toEqual([
      'capacityKg', 'collectorId', 'date', 'deliveryKg', 'districtId', 'priorDeliveries', 'producerCode',
    ]);
    const serialized = JSON.stringify(calls);
    expect(serialized).not.toMatch(/Nimal|94771234567|deadbeef|deliverySecret|credSalt|privateKey/i);
  });

  it('degrades gracefully on timeout and returns no flags with AI unavailable', async () => {
    const slowFetch: typeof fetch = (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      });

    const client = new HttpAnomaly('http://ai.local:8000', 25, slowFetch);
    const res = await client.scoreDelivery({
      producerCode: 'GL-0001',
      districtId: 0,
      capacityKg: 400,
      deliveryKg: 100,
      date: '2026-12-03',
      collectorId: 'COL-1',
      priorDeliveries: [],
    });
    expect(res).toEqual({ score: 0, flags: [], reason: 'AI unavailable' });

    const cap = await client.checkCapacity({
      product: 'cinnamon', districtId: 0, landSizeAcres: 2, claimedCapacityKg: 400,
    });
    expect(cap).toEqual({ ok: true, expectedRangeKg: [0, 0], reasons: ['AI unavailable'] });
  });

  it('selects MockAnomaly when AI_MODE=mock and HttpAnomaly when AI_MODE=real', async () => {
    const keyStore = await createMemoryKeyStore();
    const mockPorts = await buildPorts(loadConfig({ CHAIN_MODE: 'mock', AI_MODE: 'mock' }), keyStore);
    expect(mockPorts.anomaly.kind).toBe('mock');

    const realPorts = await buildPorts(loadConfig({ CHAIN_MODE: 'mock', AI_MODE: 'real', AI_URL: 'http://127.0.0.1:8000' }), keyStore);
    expect(realPorts.anomaly.kind).toBe('real');
    expect(realPorts.anomaly).toBeInstanceOf(HttpAnomaly);
  });
});

describe('Delivery AI flags and ops.alerts API (mock mode)', () => {
  let t: Awaited<ReturnType<typeof createTestApp>>;
  beforeAll(async () => { t = await createTestApp(); }, 60_000);
  afterAll(async () => { await t.close(); });

  it('scores deliveries, persists aiScore/aiFlags, creates alerts on spike and SMS reject, and supports review', async () => {
    const gi = await t.login('gi_issuer', 'GI-SIM');
    const admin = await t.login('admin', 'ADMIN');
    const collector = await t.login('collector', 'COL-SOUTH-01');
    const exporter = await t.login('exporter', 'EXP-SIM-01');

    const reg = await t.app.inject({
      method: 'POST',
      url: '/credentials',
      headers: gi,
      payload: {
        producerCode: 'GL-AI-1',
        product: 'cinnamon',
        districtId: 0,
        landSizeAcres: 2,
        claimedCapacityKg: 400,
        growerPhone: '+94779990001',
        giEligible: true,
      },
    });
    expect(reg.statusCode).toBe(201);

    // 1. Honest delivery in harvest season (December) -> no flags, no alert.
    const honest = await t.app.inject({
      method: 'POST',
      url: '/deliveries',
      headers: collector,
      payload: { producerCode: 'GL-AI-1', grams: 50_000, date: '2026-12-01' },
    });
    expect(honest.statusCode).toBe(201);
    const honestBody = ProposeDeliveryResponse.parse(honest.json());
    expect(honestBody.aiFlags).toEqual([]);

    expect((await t.app.inject({ method: 'GET', url: '/alerts', headers: gi })).json()).toEqual([]);

    // 2. Spiky delivery (200 kg = 4x prior 50 kg median) -> spike flag + stored on delivery + alert created.
    const spiky = await t.app.inject({
      method: 'POST',
      url: '/deliveries',
      headers: collector,
      payload: { producerCode: 'GL-AI-1', grams: 200_000, date: '2026-12-05' },
    });
    expect(spiky.statusCode).toBe(201);
    const spikyBody = ProposeDeliveryResponse.parse(spiky.json());
    expect(spikyBody.aiFlags.some((f) => f.type === 'spike')).toBe(true);

    const listedDeliveries = (await t.app.inject({ method: 'GET', url: '/deliveries', headers: collector })).json();
    const storedSpiky = listedDeliveries.find((d: { id: string }) => d.id === spikyBody.deliveryId);
    expect(storedSpiky.aiScore).toBeGreaterThanOrEqual(0.75);
    expect(storedSpiky.aiFlags.some((f: { type: string }) => f.type === 'spike')).toBe(true);

    // 3. Grower replies '2' via SMS -> creates a grower_rejected alert with no phone number leaked.
    const smsRes = await t.app.inject({
      method: 'POST',
      url: '/sms/inbound',
      payload: { phone: '+94779990001', body: '2' },
    });
    expect(smsRes.statusCode).toBe(200);
    expect(smsRes.json().status).toBe('rejected');

    // 4. GET /alerts returns both alerts for gi_issuer and admin, rejects collector/exporter.
    expect((await t.app.inject({ method: 'GET', url: '/alerts', headers: collector })).statusCode).toBe(403);
    expect((await t.app.inject({ method: 'GET', url: '/alerts', headers: exporter })).statusCode).toBe(403);
    expect((await t.app.inject({ method: 'GET', url: '/alerts' })).statusCode).toBe(401);

    const alertsRes = await t.app.inject({ method: 'GET', url: '/alerts', headers: gi });
    expect(alertsRes.statusCode).toBe(200);
    const alerts = (alertsRes.json() as unknown[]).map((a) => Alert.parse(a));
    expect(alerts).toHaveLength(2);
    expect(alerts.map((a) => a.type).sort()).toEqual(['grower_rejected', 'spike']);
    expect(JSON.stringify(alerts)).not.toContain('+94779990001');

    // 5. POST /alerts/:id/review marks one reviewed; filtering ?reviewed=false excludes it.
    const target = alerts[0]!;
    expect((await t.app.inject({ method: 'POST', url: `/alerts/${target.id}/review`, headers: collector })).statusCode).toBe(403);
    const reviewedRes = await t.app.inject({ method: 'POST', url: `/alerts/${target.id}/review`, headers: admin });
    expect(reviewedRes.statusCode).toBe(200);
    expect(Alert.parse(reviewedRes.json())).toMatchObject({ id: target.id, reviewed: true });

    const remaining = (await t.app.inject({ method: 'GET', url: '/alerts?reviewed=false', headers: admin })).json();
    expect(remaining).toHaveLength(1);

    // 6. Failure paths: unknown UUID -> 404, malformed UUID -> 400.
    const missing = await t.app.inject({
      method: 'POST',
      url: '/alerts/00000000-0000-0000-0000-000000000000/review',
      headers: gi,
    });
    expect(missing.statusCode).toBe(404);

    const badId = await t.app.inject({
      method: 'POST',
      url: '/alerts/not-a-uuid/review',
      headers: gi,
    });
    expect(badId.statusCode).toBe(400);
  });
});

describe('Backend never blocks delivery when HttpAnomaly times out and leaks zero PII', () => {
  const capturedBodies: string[] = [];
  const timeoutFetch: typeof fetch = async (url, init) => {
    capturedBodies.push(`${String(url)} ${String(init?.body ?? '')}`);
    return new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
    });
  };
  let t: Awaited<ReturnType<typeof createTestApp>>;
  beforeAll(async () => {
    t = await createTestApp({ anomaly: new HttpAnomaly('http://ai.local:8000', 25, timeoutFetch) });
  }, 60_000);
  afterAll(async () => { await t.close(); });

  it('registers producer and records delivery even when AI times out, sending no phone/secret/key', async () => {
    const gi = await t.login('gi_issuer', 'GI-SIM');
    const collector = await t.login('collector', 'COL-SOUTH-01');

    const reg = await t.app.inject({
      method: 'POST',
      url: '/credentials',
      headers: gi,
      payload: {
        producerCode: 'GL-TO-1',
        product: 'cinnamon',
        districtId: 0,
        landSizeAcres: 2,
        claimedCapacityKg: 400,
        growerPhone: '+94778887766',
        giEligible: true,
      },
    });
    expect(reg.statusCode).toBe(201);

    const del = await t.app.inject({
      method: 'POST',
      url: '/deliveries',
      headers: collector,
      payload: { producerCode: 'GL-TO-1', grams: 120_000, date: '2026-12-03' },
    });
    expect(del.statusCode).toBe(201);
    const body = ProposeDeliveryResponse.parse(del.json());
    expect(body.aiFlags).toEqual([]);

    expect(capturedBodies).toHaveLength(2);
    const allOutbound = capturedBodies.join('\n');
    expect(allOutbound).not.toContain('+94778887766');
    expect(allOutbound).not.toMatch(/growerPhone|growerSecret|credSalt|deliverySecret|privateKey/i);
  });
});
