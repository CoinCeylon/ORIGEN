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

process.env.NODE_ENV = 'test';

/**
 * A full backend on an in-memory Postgres (PGlite) with real migrations and mock chains.
 * No Docker needed. `flush()` waits for background jobs, like proofs.
 */
export async function createTestApp() {
  const pg = new PGlite();
  const db = drizzle(pg, { schema });
  await migrate(db, { migrationsFolder: MIGRATIONS_DIR });

  const jobs: Promise<void>[] = [];
  const origin = new MockOriginLedger();
  const registry = new MockPublicRegistry();
  const documents = new MemoryDocumentStore();
  const keyStore = await createMemoryKeyStore();
  const store = new DrizzleStore(db as unknown as Db, keyStore.dataKey);
  const app = await buildServer(loadConfig({ CHAIN_MODE: 'mock' }), {
    store,
    ports: { origin, registry, anomaly: new MockAnomaly(), documents }, keyStore,
    schedule: (_name, job) => { jobs.push(job()); },
  });
  await app.ready();

  const login = async (role: string, partyId: string) => {
    const res = await app.inject({ method: 'POST', url: '/demo/login', payload: { role, partyId } });
    return { authorization: `Bearer ${res.json().token}` };
  };
  const flush = async () => { await Promise.all(jobs.splice(0)); };
  const close = async () => { await app.close(); await pg.close(); };

  return { app, origin, registry, documents, store, keyStore, login, flush, close };
}
