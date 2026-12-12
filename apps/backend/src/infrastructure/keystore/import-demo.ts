import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadDemoSecret } from '@cop/origin/demo-secrets';
import { importDemoCompactSecrets } from './demo-import';
import { EncryptedFileKeyStore } from './key-store';

/**
 * pnpm keys:import-demo: copies the demo collector and exporter secrets created by
 * `pnpm contract:deploy` into the encrypted key store (compact.collector, compact.exporter), so the
 * backend acts as the registered demo parties. Run after every redeploy that created new secrets.
 * Prints key names and public key hashes only.
 */
const here = path.dirname(fileURLToPath(import.meta.url));
const backendDir = path.resolve(here, '../../..');
const required = (name: string) => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
};

try { process.loadEnvFile(path.resolve(backendDir, '.env')); } catch { /* environment can be supplied by the shell */ }
const keyStore = await EncryptedFileKeyStore.open(path.resolve(backendDir, required('KEYSTORE_FILE')), required('KEYSTORE_PASSPHRASE'));
const hashes = await importDemoCompactSecrets(keyStore, {
  collector: await loadDemoSecret('collector'),
  exporter: await loadDemoSecret('exporter'),
});
for (const [name, keyHash] of Object.entries(hashes)) process.stdout.write(`${name} set; key hash ${keyHash}\n`);
