// Adapted from midnightntwrk/example-hello-world (branch chore/bump-midnight-js-6), Apache-2.0.
import type { WalletFacade, FacadeState } from '@midnightntwrk/wallet-sdk-facade';
import {
  type DustWalletOptions,
  type EnvironmentConfiguration,
  FluentWalletBuilder,
  MidnightWalletProvider,
  syncWallet as testkitSyncWallet,
  type WalletSeeds,
} from '@midnightntwrk/testkit-js';
import { LedgerParameters } from '@midnightntwrk/midnight-js-protocol/v9';
import type { UnshieldedKeystore } from '@midnightntwrk/wallet-sdk';
import type { Logger } from 'pino';
import type { NetworkConfig } from './config.js';

export { MidnightWalletProvider };

export function toEnvironment(config: NetworkConfig): EnvironmentConfiguration {
  return { walletNetworkId: config.networkId, faucet: '', ...config };
}

/** Builds testkit's ledger-9 wallet provider from a hex seed, without starting it. */
export async function buildWallet(
  logger: Logger,
  env: EnvironmentConfiguration,
  seed: string,
): Promise<MidnightWalletProvider> {
  const dustOptions: DustWalletOptions = {
    ledgerParams: LedgerParameters.initialParameters(),
    additionalFeeOverhead: 1_000n,
    feeBlocksMargin: 5,
  };
  const fluent = FluentWalletBuilder.forEnvironment(env);
  // Skip the ledger-8 dust history on a fresh start (as the official example does); testkit does not expose it.
  (fluent as unknown as { config: Record<string, unknown> }).config['skipLedgerV8DustHistory'] = true;
  const { wallet, seeds, keystore } = (await fluent
    .withDustOptions(dustOptions)
    .withSeed(seed)
    .buildWithoutStarting()) as {
    wallet: WalletFacade;
    seeds: WalletSeeds;
    keystore: UnshieldedKeystore;
  };
  logger.info('Wallet built');
  return MidnightWalletProvider.withWallet(logger, env, wallet, seeds, keystore);
}

export async function syncWallet(logger: Logger, wallet: WalletFacade, timeout = 300_000): Promise<FacadeState> {
  logger.info('Syncing wallet...');
  return testkitSyncWallet(wallet, 1_000, timeout);
}
