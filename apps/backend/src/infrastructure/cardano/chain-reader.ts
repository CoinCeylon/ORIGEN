import type { FastifyBaseLogger } from 'fastify';
import type { PublicRegistryPort } from '../../application/ports';
import type { Store } from '../../application/store';
import { syncChainRecords } from '../../application/registry-snapshot';

export const CHAIN_READER_INTERVAL_MS = 20_000;

/**
 * Keeps public.chain_records in step with Cardano (real mode only). A plain interval for now; N6 moves
 * it to pg-boss. A sync that is still running when the next tick fires is not started twice.
 */
export function startChainReader(
  registry: PublicRegistryPort, store: Store, log: FastifyBaseLogger, intervalMs = CHAIN_READER_INTERVAL_MS,
): () => void {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    const started = Date.now();
    try {
      const count = await syncChainRecords(registry, store);
      log.info({ records: count, ms: Date.now() - started }, 'chain-reader: cache synced');
    } catch (err) {
      log.warn({ err }, 'chain-reader: sync failed');
    } finally {
      running = false;
    }
  };

  void tick();
  const timer = setInterval(() => void tick(), intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
