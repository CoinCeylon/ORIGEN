import { loadConfig } from './config';
import { buildPorts } from './infrastructure/container';
import { connectDb } from './infrastructure/db/client';
import { DrizzleStore } from './infrastructure/db/drizzle-store';
import { buildServer } from './api/server';

const config = loadConfig();
const { db } = await connectDb(config.DATABASE_URL); // also applies pending migrations

const app = await buildServer(config, {
  store: new DrizzleStore(db),
  ports: buildPorts(config),
  // In-process background jobs for now; pg-boss replaces this (design §9.3).
  schedule: (name, job) => {
    job().catch((err) => app.log.error({ err, job: name }, 'background job failed'));
  },
});
await app.listen({ port: config.PORT, host: '0.0.0.0' });
