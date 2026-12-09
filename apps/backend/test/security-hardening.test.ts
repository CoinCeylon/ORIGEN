import { afterAll, describe, expect, it } from 'vitest';
import { createTestApp } from './helpers';

const t = await createTestApp();
afterAll(t.close);

describe('Security hardening', () => {
  it('enforces rate limit on POST /sms/inbound', async () => {
    const first = await t.app.inject({
      method: 'POST',
      url: '/sms/inbound',
      payload: { phone: '+94771234567', body: '1' },
    });
    const limit = Number(first.headers['x-ratelimit-limit'] ?? 20);

    let lastStatus = first.statusCode;
    for (let i = 1; i <= limit + 2; i++) {
      const res = await t.app.inject({
        method: 'POST',
        url: '/sms/inbound',
        payload: { phone: '+94771234567', body: '1' },
      });
      lastStatus = res.statusCode;
      if (lastStatus === 429) break;
    }
    expect(lastStatus).toBe(429);
  });

  it('includes rate-limit headers on GET /verify/:batchId', async () => {
    const res = await t.app.inject({
      method: 'GET',
      url: '/verify/NONEXISTENT-BATCH',
    });
    expect(res.headers['x-ratelimit-limit']).toBeDefined();
  });

  it('rejects disallowed CORS origins', async () => {
    const res = await t.app.inject({
      method: 'OPTIONS',
      url: '/verify/NONEXISTENT-BATCH',
      headers: {
        origin: 'https://evil.example.com',
        'access-control-request-method': 'GET',
      },
    });
    expect(res.headers['access-control-allow-origin']).not.toBe('https://evil.example.com');
  });

  it('configures pino logger on the app instance', () => {
    expect(t.app.log).toBeDefined();
    expect(typeof t.app.log.info).toBe('function');
  });
});