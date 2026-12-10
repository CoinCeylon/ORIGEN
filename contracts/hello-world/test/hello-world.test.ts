// Adapted from midnightntwrk/example-hello-world (branch chore/bump-midnight-js-6), Apache-2.0.
// Task 1 "Hello World passes": deploy the contract on the local network and store a message.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { WebSocket } from 'ws';
import { deployContract, submitCallTx } from '@midnightntwrk/midnight-js-contracts';
import { ContractState, type ContractAddress } from '@midnightntwrk/midnight-js-protocol/v9/compact-runtime';
import pino from 'pino';
import { getConfig, LOCAL_GENESIS_SEED } from '../src/config.js';
import { buildWallet, syncWallet, toEnvironment, type MidnightWalletProvider } from '../src/wallet.js';
import { buildProviders, type HelloWorldProviders } from '../src/providers.js';
import { CompiledHelloWorldContract, ledger, zkConfigPath } from '../src/contract.js';

// GraphQL subscriptions in Node need a global WebSocket.
(globalThis as { WebSocket?: unknown }).WebSocket = WebSocket;

const PRIVATE_STATE_ID = 'helloWorldPrivateState';
const logger = pino({ level: process.env['LOG_LEVEL'] ?? 'info', transport: { target: 'pino-pretty' } });

describe('Hello World contract on the local Midnight network', () => {
  const config = getConfig();
  let wallet: MidnightWalletProvider;
  let providers: HelloWorldProviders;
  let contractAddress: ContractAddress;

  async function readMessage(): Promise<string> {
    const read = await providers.publicDataProvider.queryContractState(contractAddress);
    expect(read).not.toBeNull();
    return ledger(read!.contractState.deserialize({ v9: ContractState }).data).message;
  }

  beforeAll(async () => {
    wallet = await buildWallet(logger, toEnvironment(config), LOCAL_GENESIS_SEED);
    await wallet.start(false);
    await syncWallet(logger, wallet.wallet, 10 * 60_000);
    providers = buildProviders(wallet, zkConfigPath, config);
  });

  afterAll(async () => {
    await wallet?.stop();
  });

  it('deploys the contract with an empty message', async () => {
    const deployed = await deployContract(providers, {
      compiledContract: CompiledHelloWorldContract,
      privateStateId: PRIVATE_STATE_ID,
      initialPrivateState: {},
    });
    contractAddress = deployed.deployTxData.public.contractAddress;
    logger.info(`Contract deployed at: ${contractAddress}`);
    expect(contractAddress.length).toBeGreaterThan(0);
    expect(await readMessage()).toEqual('');
  });

  it('stores "Hello World!" on chain', async () => {
    await submitCallTx(providers, {
      compiledContract: CompiledHelloWorldContract,
      contractAddress,
      privateStateId: PRIVATE_STATE_ID,
      circuitId: 'storeMessage',
      args: ['Hello World!'],
    });
    expect(await readMessage()).toEqual('Hello World!');
  });
});
