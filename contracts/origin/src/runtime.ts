// Backend runtime for the existing Origin contract. This stays in the contract package so the
// backend consumes the pinned Midnight.js dependency set without duplicating SDK versions.
import { WebSocket } from 'ws';
import pino from 'pino';
import { submitCallTx } from '@midnightntwrk/midnight-js-contracts';
import { ContractState, type ContractAddress } from '@midnightntwrk/midnight-js-protocol/v9/compact-runtime';
import { buildProviders, type OriginCircuits } from './providers.js';
import { buildWallet, syncWallet, toEnvironment } from './wallet.js';
import { getConfig, LOCAL_DEV_ADMIN_SECRET, LOCAL_DEV_STATE_PASSWORD, LOCAL_GENESIS_SEED, type NetworkConfig } from './config.js';
import { CompiledOriginContract, ledger, zkConfigPath } from './contract.js';
import { emptyPrivateState, type OriginPrivateState } from './witnesses.js';

// Midnight's GraphQL subscriptions use the global WebSocket in Node.
(globalThis as { WebSocket?: unknown }).WebSocket ??= WebSocket;

const PRIVATE_STATE_ID = 'originBackend';
const quietLogger = pino({ level: 'silent' });
export type OriginProgress = { stage: 'proving' | 'submitted' | 'finalized'; circuit: OriginCircuits; txId?: string };

export type OriginRuntime = {
  readonly contractAddress: string;
  readLedger(): Promise<ReturnType<typeof ledger>>;
  call(circuitId: OriginCircuits, privateState: OriginPrivateState, args: readonly unknown[]): Promise<string>;
  onProgress(listener: (event: OriginProgress) => void): () => void;
  close(): Promise<void>;
};

export type OriginRuntimeOptions = {
  config?: NetworkConfig;
  contractAddress: string;
  walletSeed?: string;
  privateStatePassword?: string;
};

/** Start one local Midnight wallet/provider session and attach it to the already deployed contract. */
export async function connectOriginRuntime(options: OriginRuntimeOptions): Promise<OriginRuntime> {
  const config = options.config ?? getConfig();
  if (!options.walletSeed && config.networkId !== 'undeployed') {
    throw new Error('MIDNIGHT_WALLET_SEED is required outside the local undeployed network');
  }
  const wallet = await buildWallet(
    quietLogger,
    toEnvironment(config),
    options.walletSeed ?? (config.networkId === 'undeployed' ? LOCAL_GENESIS_SEED : ''),
  );
  try {
    await wallet.start(false);
    await syncWallet(quietLogger, wallet.wallet, 10 * 60_000);
    const providers = buildProviders(
      wallet,
      zkConfigPath,
      config,
      options.privateStatePassword ?? LOCAL_DEV_STATE_PASSWORD,
    );
    const listeners = new Set<(event: OriginProgress) => void>();
    const emit = (event: OriginProgress) => {
      for (const listener of listeners) {
        try { listener(event); } catch { /* progress observers must not affect chain writes */ }
      }
    };
    let activeCircuit: OriginCircuits | undefined;
    const proofProvider = new Proxy(providers.proofProvider, {
      get(target, property, receiver) {
        const method: unknown = Reflect.get(target, property, receiver);
        if (property !== 'proveTx' || typeof method !== 'function') return method;
        return async (...args: unknown[]) => {
          if (activeCircuit) emit({ stage: 'proving', circuit: activeCircuit });
          return method.apply(target, args);
        };
      },
    });
    const midnightProvider = new Proxy(providers.midnightProvider, {
      get(target, property, receiver) {
        const method: unknown = Reflect.get(target, property, receiver);
        if (property !== 'submitTx' || typeof method !== 'function') return method;
        return async (...args: unknown[]) => {
          const txId = await method.apply(target, args) as string;
          if (activeCircuit) emit({ stage: 'submitted', circuit: activeCircuit, txId });
          return txId;
        };
      },
    });
    const observedProviders = { ...providers, proofProvider, midnightProvider };
    const contractAddress = options.contractAddress as ContractAddress;
    const stateStore = providers.privateStateProvider.forContract(contractAddress);

    const readLedger = async () => {
      const state = await providers.publicDataProvider.queryContractState(contractAddress);
      if (state === null) throw new Error('Midnight contract is not indexed at the configured address');
      return ledger(state.contractState.deserialize({ v9: ContractState }).data);
    };

    // Contract deployment and indexer publication are separate steps. Retry briefly so a fresh
    // redeployment is usable even when the wallet sync finishes before the indexer catches up.
    const deadline = Date.now() + 120_000;
    let indexed = false;
    while (Date.now() < deadline) {
      try {
        await readLedger();
        indexed = true;
        break;
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    }
    if (!indexed) {
      throw new Error('Midnight contract is not indexed at the configured address');
    }

    return {
      contractAddress: options.contractAddress,
      readLedger,
      onProgress(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      async call(circuitId, privateState, args) {
        activeCircuit = circuitId;
        try {
          await stateStore.set(PRIVATE_STATE_ID, privateState);
          const result = await submitCallTx(observedProviders, {
            compiledContract: CompiledOriginContract,
            contractAddress,
            privateStateId: PRIVATE_STATE_ID,
            circuitId,
            args: args as never,
          });
          emit({ stage: 'finalized', circuit: circuitId, txId: result.public.txId });
          return result.public.txId;
        } finally {
          // Openings and secrets are ephemeral, even if proving or submission fails.
          try {
            await stateStore.set(PRIVATE_STATE_ID, emptyPrivateState);
          } finally {
            activeCircuit = undefined;
          }
        }
      },
      async close() {
        await wallet.stop();
      },
    };
  } catch (error) {
    await wallet.stop().catch(() => undefined);
    throw error;
  }
}

export function localAdminSecret(network = getConfig().networkId): Uint8Array {
  if (network !== 'undeployed') throw new Error('Local admin key cannot be used outside undeployed');
  return new Uint8Array(Buffer.from(LOCAL_DEV_ADMIN_SECRET, 'hex'));
}
