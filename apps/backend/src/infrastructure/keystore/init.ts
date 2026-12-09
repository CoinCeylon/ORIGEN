import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initialiseKeyStore, KeyStoreAlreadyExistsError } from './key-store';

const here = path.dirname(fileURLToPath(import.meta.url));
const backendDir = path.resolve(here, '../../..');
const required = (name: string) => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
};

try { process.loadEnvFile(path.resolve(backendDir, '.env')); } catch { /* environment can be supplied by the shell */ }
const resolveFromBackend = (value: string) => path.resolve(backendDir, value);
try {
  await initialiseKeyStore(
    resolveFromBackend(required('KEYSTORE_FILE')),
    required('KEYSTORE_PASSPHRASE'),
    resolveFromBackend(required('CARDANO_ADMIN_MNEMONIC_FILE')),
    resolveFromBackend(required('CARDANO_EXPORTER_MNEMONIC_FILE')),
  );
  process.stdout.write('Encrypted key store initialized. Keep the file and passphrase private.\n');
} catch (error) {
  if (!(error instanceof KeyStoreAlreadyExistsError)) throw error;
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
}
