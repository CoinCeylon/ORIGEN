// Adapted from contracts/hello-world/src/providers.ts (midnightntwrk/example-hello-world, Apache-2.0).
import type { MidnightProviders } from '@midnightntwrk/midnight-js-types';
import { indexerPublicDataProvider } from '@midnightntwrk/midnight-js-indexer-public-data-provider';
import { httpClientProofProvider } from '@midnightntwrk/midnight-js-http-client-proof-provider';
import { NodeZkConfigProvider } from '@midnightntwrk/midnight-js-node-zk-config-provider';
import { levelPrivateStateProvider } from '@midnightntwrk/midnight-js-level-private-state-provider';
import type { MidnightWalletProvider } from './wallet.js';
import type { NetworkConfig } from './config.js';

export type OriginCircuits =
  | 'setYear'
  | 'registerIssuer'
  | 'registerCollector'
  | 'registerExporter'
  | 'issueCredential'
  | 'revokeCredential'
  | 'recordDelivery'
  | 'createBatch';
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- as in the official example
export type OriginProviders = MidnightProviders<any>;

export function buildProviders(
  wallet: MidnightWalletProvider,
  zkConfigPath: string,
  config: NetworkConfig,
  privateStatePassword: string,
): OriginProviders {
  const zkConfigProvider = new NodeZkConfigProvider<OriginCircuits>(zkConfigPath);
  return {
    privateStateProvider: levelPrivateStateProvider({
      privateStateStoreName: 'origin-private-state',
      privateStoragePasswordProvider: () => privateStatePassword,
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
