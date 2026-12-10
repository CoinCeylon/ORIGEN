import { loadConfig } from './config';
import { buildPorts } from './infrastructure/container';
import { connectDb } from './infrastructure/db/client';
import { DrizzleStore } from './infrastructure/db/drizzle-store';
import { buildServer } from './api/server';
import { EncryptedFileKeyStore } from './infrastructure/keystore/key-store';

const config = loadConfig();
const keyStore = await EncryptedFileKeyStore.open(config.KEYSTORE_FILE, config.KEYSTORE_PASSPHRASE);
const { db } = await connectDb(config.DATABASE_URL, keyStore); // imports/encrypts legacy secrets, then migrates

const app = await buildServer(config, {
  store: new DrizzleStore(db, keyStore.dataKey),
  ports: await buildPorts(config, keyStore),
  keyStore,
  // In-process background jobs for now; pg-boss replaces this (design §9.3).
  schedule: (name, job) => {
    job().catch((err) => app.log.error({ err, job: name }, 'background job failed'));
  },
});
await app.listen({ port: config.PORT, host: '0.0.0.0' });
