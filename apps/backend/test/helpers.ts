import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { loadConfig } from '../src/config';
import { buildServer } from '../src/api/server';
import { MIGRATIONS_DIR } from '../src/infrastructure/db/client';
import { DrizzleStore, type Db } from '../src/infrastructure/db/drizzle-store';
import * as schema from '../src/infrastructure/db/schema';
import { createMemoryKeyStore } from '../src/infrastructure/keystore/key-store';
import {
  MemoryDocumentStore, MockAnomaly, MockOriginLedger, MockPublicRegistry,
} from '../src/infrastructure/mock/mock-ports';
import type { AnomalyPort } from '../src/application/ports';

process.env.NODE_ENV = 'test';

/** A mock registry that reports kind 'real', so the app takes the real-Cardano path (chain_records cache). */
export class CachedMockRegistry extends MockPublicRegistry {
  override readonly kind = 'real' as never;
}

/** A multipart/form-data body, as the web app's FormData sends it. The file goes in the `file` part. */
export function multipart(fields: Record<string, string>, file?: { name: string; content: string | Buffer }) {
  const boundary = '----CopTestBoundary7MA4YWxkTrZu0gW';
  const parts: Buffer[] = Object.entries(fields).map(([key, value]) =>
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`));
  if (file) {
    parts.push(
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${file.name}"\r\nContent-Type: application/pdf\r\n\r\n`),
      Buffer.from(file.content), Buffer.from('\r\n'),
    );
  }
  parts.push(Buffer.from(`--${boundary}--\r\n`));
  return { payload: Buffer.concat(parts), headers: { 'content-type': `multipart/form-data; boundary=${boundary}` } };
}

/**
 * A full backend on an in-memory Postgres (PGlite) with real migrations and mock chains.
 * No Docker needed. `flush()` waits for background jobs, like proofs.
 * `cardano: 'cached'` reads certificates through public.chain_records, as real mode does.
 */
export async function createTestApp(opts: { cardano?: 'mock' | 'cached'; anomaly?: AnomalyPort } = {}) {
  const pg = new PGlite();
  const db = drizzle(pg, { schema });
  await migrate(db, { migrationsFolder: MIGRATIONS_DIR });

  const jobs: Promise<void>[] = [];
  const origin = new MockOriginLedger();
  const registry = opts.cardano === 'cached' ? new CachedMockRegistry() : new MockPublicRegistry();
  const anomaly = opts.anomaly ?? new MockAnomaly();
  const documents = new MemoryDocumentStore();
  const keyStore = await createMemoryKeyStore();
  const store = new DrizzleStore(db as unknown as Db, keyStore.dataKey);
  const app = await buildServer(loadConfig({ CHAIN_MODE: 'mock' }), {
    store,
    ports: { origin, registry, anomaly, documents }, keyStore,
    schedule: (_name, job) => { jobs.push(job()); },
  });
  await app.ready();

  const login = async (role: string, partyId: string) => {
    const res = await app.inject({ method: 'POST', url: '/demo/login', payload: { role, partyId } });
    return { authorization: `Bearer ${res.json().token}` };
  };
  /** POST /certificates as multipart; scope is sent as JSON like the web app does. */
  const issueCertificate = (headers: Record<string, string>, fields: Record<string, unknown>, pdf: string | Buffer | null = '%PDF-1.4 test') => {
    const { scope, ...rest } = fields;
    const mp = multipart({
      ...Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, String(v)])),
      ...(scope ? { scope: JSON.stringify(scope) } : {}),
    }, pdf === null ? undefined : { name: 'cert.pdf', content: pdf });
    return app.inject({ method: 'POST', url: '/certificates', headers: { ...headers, ...mp.headers }, payload: mp.payload });
  };
  const flush = async () => { await Promise.all(jobs.splice(0)); };
  const close = async () => { await app.close(); await pg.close(); };

  return { app, origin, registry, documents, store, keyStore, login, issueCertificate, flush, close };
}
