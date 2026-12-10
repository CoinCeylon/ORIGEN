// Adapted from midnightntwrk/example-hello-world (branch chore/bump-midnight-js-6), Apache-2.0.
// Blocks until the genesis wallet has a spendable DUST coin: on a fresh chain it has none for a
// few seconds, and the first transaction would fail with InsufficientFunds.
import pino from 'pino';
import { firstValueFrom, throwError } from 'rxjs';
import { filter, take, tap, timeout } from 'rxjs/operators';
import { getConfig, LOCAL_GENESIS_SEED } from '../src/config.js';
import { buildWallet, syncWallet, toEnvironment } from '../src/wallet.js';

const logger = pino({ level: process.env['LOG_LEVEL'] ?? 'info', transport: { target: 'pino-pretty' } });
const timeoutMs = Number(process.env['WAIT_FOR_DUST_TIMEOUT_MS'] ?? 180_000);

const wallet = await buildWallet(logger, toEnvironment(getConfig()), LOCAL_GENESIS_SEED);
await wallet.start(false);
try {
  await syncWallet(logger, wallet.wallet, timeoutMs);
  await firstValueFrom(
    wallet.wallet.state().pipe(
      tap((s) => logger.info(`dust: ${s.dust.availableCoins.length} coin(s)`)),
      filter((s) => s.dust.availableCoins.length >= 1),
      take(1),
      timeout({ each: timeoutMs, with: () => throwError(() => new Error(`No DUST within ${timeoutMs}ms`)) }),
    ),
  );
  logger.info('DUST ready');
} catch (err) {
  logger.error(`wait-for-dust failed: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
  process.exitCode = 1;
} finally {
  await Promise.race([
    wallet.stop().catch((err: unknown) => logger.warn(`stop() failed: ${String(err)}`)),
    new Promise((resolve) => setTimeout(resolve, 10_000)),
  ]);
  // The wallet's sockets keep the event loop alive when the network is unreachable; exit explicitly.
  process.exit(process.exitCode ?? 0);
}
