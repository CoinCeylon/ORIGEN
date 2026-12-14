/**
 * Runs the Playwright e2e suite against an already-running real stack
 * (local Midnight + Cardano Preprod backend on :4000 and web on :3000).
 *
 * Usage:
 *   pnpm e2e:real [extra playwright args...]
 *
 * Environment overrides:
 *   E2E_BASE_URL (default: http://localhost:3000)
 *   E2E_API_URL  (default: http://localhost:4000)
 */
import { spawn } from 'node:child_process';

const baseURL = process.env.E2E_BASE_URL ?? 'http://localhost:3000';
const apiURL = process.env.E2E_API_URL ?? 'http://localhost:4000';

async function checkReachable(label, url) {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res;
  } catch (err) {
    console.error(`[e2e:real] ${label} is not reachable at ${url}: ${err instanceof Error ? err.message : String(err)}`);
    console.error('[e2e:real] Start the real stack first (pnpm chain:up, CHAIN_MODE=real backend, and apps/web).');
    process.exit(1);
  }
}

const healthRes = await checkReachable('Backend', `${apiURL}/health`);
const health = await healthRes.json().catch(() => null);
await checkReachable('Web app', baseURL);

console.log(
  `[e2e:real] Connected to ${apiURL} (midnight=${health?.chain?.midnight ?? 'unknown'}, cardano=${health?.chain?.cardano ?? 'unknown'}) and ${baseURL}`,
);

const args = ['exec', 'playwright', 'test', ...process.argv.slice(2)];
const child = spawn('pnpm', args, {
  stdio: 'inherit',
  shell: process.platform === 'win32',
  env: {
    ...process.env,
    E2E_MODE: 'real',
    E2E_BASE_URL: baseURL,
    E2E_API_URL: apiURL,
  },
});

child.on('exit', (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  process.exit(code ?? 1);
});
