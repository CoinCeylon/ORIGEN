/**
 * Backend on an in-memory Postgres (PGlite): no Docker needed. Data is lost on restart.
 * Handy for frontend work: pnpm --filter @cop/backend dev:memory
 */
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { loadConfig } from './config';
import { buildServer } from './api/server';
import { MIGRATIONS_DIR } from './infrastructure/db/client';
import { DrizzleStore, type Db } from './infrastructure/db/drizzle-store';
import * as schema from './infrastructure/db/schema';
import { buildPorts } from './infrastructure/container';
import { createMemoryKeyStore } from './infrastructure/keystore/key-store';
const keyStore = await createMemoryKeyStore();
const pg = new PGlite(); const db = drizzle(pg, { schema });
await migrate(db, { migrationsFolder: MIGRATIONS_DIR });
const config = loadConfig({ ...process.env, CHAIN_MODE: 'mock', CARDANO_MODE: 'mock' });
const app = await buildServer(config, { store: new DrizzleStore(db as unknown as Db, keyStore.dataKey), ports: await buildPorts(config, keyStore), keyStore,
  schedule: (n, j) => { j().catch((e) => console.error(n, e)); } });
await app.listen({ port: 4000, host: '0.0.0.0' });
