import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config';
import { buildServer } from '../src/api/server';
import { MockAnomaly, MockOriginLedger, MockPublicRegistry } from '../src/infrastructure/mock/mock-ports';

process.env.NODE_ENV = 'test';
const config = loadConfig({ CHAIN_MODE: 'mock' });
const app = await buildServer(config, {
  origin: new MockOriginLedger(),
  registry: new MockPublicRegistry(),
  anomaly: new MockAnomaly(),
});

beforeAll(() => app.ready());
afterAll(() => app.close());

const login = async (role: string) =>
  (await app.inject({ method: 'POST', url: '/demo/login', payload: { role, partyId: 'P1' } })).json().token as string;

describe('backend skeleton', () => {
  it('GET /health reports mock chains', async () => {
    const res = await app.inject('/health');
    expect(res.json()).toEqual({ ok: true, chain: { midnight: 'mock', cardano: 'mock' } });
  });

  it('GET /rulebooks/cinnamon returns the rulebook', async () => {
    const res = await app.inject('/rulebooks/cinnamon');
    expect(res.statusCode).toBe(200);
    expect(res.json().districts).toHaveLength(5);
  });

  it('GET /rulebooks/tea is a validation error (unknown product)', async () => {
    expect((await app.inject('/rulebooks/tea')).statusCode).toBe(400);
  });

  it('login rejects an unknown role', async () => {
    const res = await app.inject({ method: 'POST', url: '/demo/login', payload: { role: 'hacker', partyId: 'x' } });
    expect(res.statusCode).toBe(400);
  });

  it('protected route: 401 without token, 200 with one', async () => {
    expect((await app.inject('/demo/me')).statusCode).toBe(401);
    const token = await login('collector');
    const res = await app.inject({ url: '/demo/me', headers: { authorization: `Bearer ${token}` } });
    expect(res.json()).toEqual({ role: 'collector', partyId: 'P1', iat: expect.any(Number), exp: expect.any(Number) });
  });
});

describe('mock AI capacity check', () => {
  const ai = new MockAnomaly();
  it('accepts a realistic claim', async () => {
    expect((await ai.checkCapacity({ product: 'cinnamon', districtId: 0, landSizeAcres: 2, claimedCapacityKg: 400 })).ok).toBe(true);
  });
  it('flags a claim 5x too high', async () => {
    const r = await ai.checkCapacity({ product: 'cinnamon', districtId: 0, landSizeAcres: 2, claimedCapacityKg: 3500 });
    expect(r.ok).toBe(false);
    expect(r.reasons[0]).toMatch(/outside/);
  });
});
