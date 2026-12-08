// Adapted from midnightntwrk/example-hello-world (branch chore/bump-midnight-js-6), Apache-2.0.
import type { MidnightProviders } from '@midnightntwrk/midnight-js-types';
import { indexerPublicDataProvider } from '@midnightntwrk/midnight-js-indexer-public-data-provider';
import { httpClientProofProvider } from '@midnightntwrk/midnight-js-http-client-proof-provider';
import { NodeZkConfigProvider } from '@midnightntwrk/midnight-js-node-zk-config-provider';
import { levelPrivateStateProvider } from '@midnightntwrk/midnight-js-level-private-state-provider';
import type { MidnightWalletProvider } from './wallet.js';
import type { NetworkConfig } from './config.js';

export type HelloWorldCircuits = 'storeMessage';
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- as in the official example
export type HelloWorldProviders = MidnightProviders<any>;

export function buildProviders(
  wallet: MidnightWalletProvider,
  zkConfigPath: string,
  config: NetworkConfig,
): HelloWorldProviders {
  const zkConfigProvider = new NodeZkConfigProvider<HelloWorldCircuits>(zkConfigPath);
  return {
    privateStateProvider: levelPrivateStateProvider({
      privateStateStoreName: `hello-world-${Date.now()}`,
      // Throwaway local store for a contract with no private state.
      privateStoragePasswordProvider: () => 'Hello-World-Local-Only',
      accountId: wallet.getCoinPublicKey(),
    }),
    publicDataProvider: indexerPublicDataProvider(config.indexer, config.indexerWS),
    zkConfigProvider,
    proofProvider: httpClientProofProvider(config.proofServer, zkConfigProvider),
    walletProvider: wallet,
    config: { networkId: config.networkId, ttlSeconds: 3600 },
    midnightProvider: wallet,
  };
}
