import { afterEach, describe, expect, it } from 'vitest';
import { createTestApp } from './helpers';
import { syncChainRecords } from '../src/infrastructure/cardano/chain-reader';
import { buildRegistrySnapshot, buildRegistrySnapshotFromCache } from '../src/application/registry-snapshot';

function buildMultipart(fields: Record<string, string>, file?: { name: string; content: string }) {
  const boundary = '----CopTestBoundary7MA4YWxkTrZu0gW';
  const chunks: string[] = [];

  for (const [key, value] of Object.entries(fields)) {
    chunks.push(
      `--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`,
    );
  }
  if (file) {
    chunks.push(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${file.name}"\r\nContent-Type: application/pdf\r\n\r\n${file.content}\r\n`,
    );
  }
  chunks.push(`--${boundary}--\r\n`);

  return {
    payload: Buffer.from(chunks.join(''), 'utf8'),
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
  };
}

describe('chain_records cache & multipart certificate upload', () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;

  afterEach(async () => {
    await ctx?.close();
  });

  it('syncs records to chain_records and builds matching snapshot', async () => {
    ctx = await createTestApp();
    const adminHeaders = await ctx.login('admin', 'ADMIN');
    await ctx.app.inject({
      method: 'POST',
      url: '/issuers',
      headers: adminHeaders,
      payload: { issuerId: 'EDB-01', role: 'edb', name: 'EDB', product: 'cinnamon' },
    });

    await syncChainRecords(ctx.registry, ctx.store.db);

    const mockSnap = await buildRegistrySnapshot(ctx.registry);
    const cacheSnap = await buildRegistrySnapshotFromCache(ctx.store.db);

    expect(Array.from(cacheSnap.issuers.entries())).toEqual(Array.from(mockSnap.issuers.entries()));
    expect(Array.from(cacheSnap.fingerprints.entries())).toEqual(Array.from(mockSnap.fingerprints.entries()));
    expect(Array.from(cacheSnap.certStatus.entries())).toEqual(Array.from(mockSnap.certStatus.entries()));
  }, 15_000);

  it('accepts multipart PDF upload and rejects missing file with 400', async () => {
    ctx = await createTestApp();
    const adminHeaders = await ctx.login('admin', 'ADMIN');
    await ctx.app.inject({
      method: 'POST',
      url: '/issuers',
      headers: adminHeaders,
      payload: { issuerId: 'EDB-01', role: 'edb', name: 'EDB', product: 'cinnamon' },
    });

    const issuerHeaders = await ctx.login('cert_issuer', 'EDB-01');
    const fields = {
      type: 'pcc-mark',
      holderId: 'EXP-01',
      product: 'cinnamon',
      scope: JSON.stringify({ kind: 'exporter' }),
      validFrom: '2026-01-01',
      validUntil: '2027-12-31',
    };

    const bad = buildMultipart(fields);
    const badRes = await ctx.app.inject({
      method: 'POST',
      url: '/certificates',
      headers: { ...issuerHeaders, ...bad.headers },
      payload: bad.payload,
    });
    expect(badRes.statusCode, JSON.stringify(badRes.json())).toBe(400);

    const ok = buildMultipart(fields, { name: 'cert.pdf', content: '%PDF-1.4 test' });
    const okRes = await ctx.app.inject({
      method: 'POST',
      url: '/certificates',
      headers: { ...issuerHeaders, ...ok.headers },
      payload: ok.payload,
    });
    expect(okRes.statusCode).toBe(201);
  }, 15_000);
});