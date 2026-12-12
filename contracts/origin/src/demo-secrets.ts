// Demo role secrets for the local network (ADR 0002 D6, ADR 0003, ADR 0005). Each lives in a git-ignored
// file under secrets/ (mode 0600) and is never logged; only key hashes leave this module's callers.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomSalt } from './commitments.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

export const DEMO_SECRET_FILES = {
  giIssuer: path.join(repoRoot, 'secrets', 'demo-gi-issuer.hex'),
  collector: path.join(repoRoot, 'secrets', 'demo-collector.hex'),
  exporter: path.join(repoRoot, 'secrets', 'demo-exporter.hex'),
} as const;
export type DemoRole = keyof typeof DEMO_SECRET_FILES;

export function parseSecret(hexValue: string, name: string): Uint8Array {
  if (!/^[0-9a-fA-F]{64}$/.test(hexValue)) throw new Error(`${name} must be 64 hex characters`);
  return new Uint8Array(Buffer.from(hexValue, 'hex'));
}

/** Reads a demo secret; fails if it does not exist yet (run pnpm contract:deploy first). */
export async function loadDemoSecret(role: DemoRole): Promise<Uint8Array> {
  return parseSecret((await readFile(DEMO_SECRET_FILES[role], 'utf8')).trim(), `demo ${role} secret`);
}

/** Reads a demo secret, generating it on first use. Returns whether it was created. Never logs the value. */
export async function loadOrCreateDemoSecret(role: DemoRole): Promise<{ secret: Uint8Array; created: boolean; file: string }> {
  const file = DEMO_SECRET_FILES[role];
  try {
    return { secret: await loadDemoSecret(role), created: false, file: path.relative(repoRoot, file) };
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
  }
  const secret = randomSalt();
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, `${Buffer.from(secret).toString('hex')}\n`, { mode: 0o600, flag: 'wx' });
  return { secret, created: true, file: path.relative(repoRoot, file) };
}
