// Deploys contracts/origin to the local network (pnpm chain:up), sets currentYear = 2026 and writes
// deployments/<network>.json (design §13.1 step 2). Modelled on midnightntwrk/example-hello-world.
//
// Admin secret: COP_ADMIN_SECRET (64 hex chars). On the local `undeployed` network only, a fixed
// public dev secret is used when it is unset. The secret is never logged or written to disk here;
// it sits in call-scoped private state only for the admin calls and is cleared afterwards (§7.5).
//
// Demo GI issuer (ADR 0002 D6): the secret lives in the git-ignored secrets/demo-gi-issuer.hex
// (created with mode 0600 on first deploy, reused afterwards). It is never printed; only its
// public key hash is registered and written to the deployment record.
// Demo collector (ADR 0003): same pattern, secret in secrets/demo-collector.hex (src/demo-secrets.ts).
// Demo exporter (ADR 0005): same pattern, secret in secrets/demo-exporter.hex.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';
import pino from 'pino';
import { deployContract, submitCallTx } from '@midnightntwrk/midnight-js-contracts';
import { ContractState } from '@midnightntwrk/midnight-js-protocol/v9/compact-runtime';
import { getConfig, LOCAL_DEV_ADMIN_SECRET, LOCAL_DEV_STATE_PASSWORD, LOCAL_GENESIS_SEED } from '../src/config.js';
import { buildWallet, syncWallet, toEnvironment } from '../src/wallet.js';
import { buildProviders } from '../src/providers.js';
import { CompiledOriginContract, ledger, pureCircuits, zkConfigPath } from '../src/contract.js';
import { emptyPrivateState } from '../src/witnesses.js';
import { collectorKeyHash, exporterKeyHash, issuerKeyHash } from '../src/commitments.js';
import { loadOrCreateDemoSecret, parseSecret, type DemoRole } from '../src/demo-secrets.js';

// GraphQL subscriptions in Node need a global WebSocket.
(globalThis as { WebSocket?: unknown }).WebSocket = WebSocket;

const PRIVATE_STATE_ID = 'originAdmin';
const CURRENT_YEAR = 2026n;
// Public, local-only values (like LOCAL_GENESIS_SEED). Refused on any other network.
const logger = pino({ level: process.env['LOG_LEVEL'] ?? 'info', transport: { target: 'pino-pretty' } });
const config = getConfig();
const isLocal = config.networkId === 'undeployed';

function fromEnvOrLocal(name: string, localDefault: string): string {
  const value = process.env[name];
  if (value !== undefined && value !== '') return value;
  if (!isLocal) throw new Error(`${name} must be set when MIDNIGHT_NETWORK=${config.networkId}`);
  logger.warn(`${name} not set: using the public local-only dev value`);
  return localDefault;
}

/** Loads (or creates on first deploy) a demo role secret. Logs the file name only, never the value. */
async function demoSecret(role: DemoRole): Promise<Uint8Array> {
  const { secret, created, file } = await loadOrCreateDemoSecret(role);
  if (created) logger.info(`Generated demo ${role} secret in ${file}`);
  return secret;
}

const seconds = (start: number): string => `${((performance.now() - start) / 1000).toFixed(1)}s`;

const adminSecret = parseSecret(fromEnvOrLocal('COP_ADMIN_SECRET', LOCAL_DEV_ADMIN_SECRET), 'COP_ADMIN_SECRET');
const statePassword = fromEnvOrLocal('COP_PRIVATE_STATE_PASSWORD', LOCAL_DEV_STATE_PASSWORD);
const adminKeyHash = pureCircuits.adminKey(adminSecret);

const wallet = await buildWallet(logger, toEnvironment(config), process.env['MIDNIGHT_WALLET_SEED'] ?? LOCAL_GENESIS_SEED);
await wallet.start(false);
try {
  await syncWallet(logger, wallet.wallet, 10 * 60_000);
  const providers = buildProviders(wallet, zkConfigPath, config, statePassword);

  let t = performance.now();
  logger.info('Deploying origin contract (proving + submit)...');
  const deployed = await deployContract(providers, {
    compiledContract: CompiledOriginContract,
    privateStateId: PRIVATE_STATE_ID,
    initialPrivateState: { adminSecret },
    args: [adminKeyHash],
  });
  const contractAddress = deployed.deployTxData.public.contractAddress;
  logger.info(`Deployed in ${seconds(t)} at ${contractAddress}`);

  t = performance.now();
  logger.info(`Calling setYear(${CURRENT_YEAR}) (proving + submit)...`);
  await submitCallTx(providers, {
    compiledContract: CompiledOriginContract,
    contractAddress,
    privateStateId: PRIVATE_STATE_ID,
    circuitId: 'setYear',
    args: [CURRENT_YEAR],
  });
  logger.info(`setYear finalized in ${seconds(t)}`);

  const giIssuerKeyHash = issuerKeyHash(await demoSecret('giIssuer'));
  t = performance.now();
  logger.info('Registering the demo GI issuer (proving + submit)...');
  await submitCallTx(providers, {
    compiledContract: CompiledOriginContract,
    contractAddress,
    privateStateId: PRIVATE_STATE_ID,
    circuitId: 'registerIssuer',
    args: [giIssuerKeyHash],
  });
  logger.info(`registerIssuer finalized in ${seconds(t)}`);

  const demoCollectorKeyHash = collectorKeyHash(await demoSecret('collector'));
  t = performance.now();
  logger.info('Registering the demo collector (proving + submit)...');
  await submitCallTx(providers, {
    compiledContract: CompiledOriginContract,
    contractAddress,
    privateStateId: PRIVATE_STATE_ID,
    circuitId: 'registerCollector',
    args: [demoCollectorKeyHash],
  });
  logger.info(`registerCollector finalized in ${seconds(t)}`);

  const demoExporterKeyHash = exporterKeyHash(await demoSecret('exporter'));
  t = performance.now();
  logger.info('Registering the demo exporter (proving + submit)...');
  await submitCallTx(providers, {
    compiledContract: CompiledOriginContract,
    contractAddress,
    privateStateId: PRIVATE_STATE_ID,
    circuitId: 'registerExporter',
    args: [demoExporterKeyHash],
  });
  logger.info(`registerExporter finalized in ${seconds(t)}`);

  // Call-scoped private state: drop the admin secret now that the admin calls are done.
  await providers.privateStateProvider.forContract(contractAddress).set(PRIVATE_STATE_ID, emptyPrivateState);

  const read = await providers.publicDataProvider.queryContractState(contractAddress);
  if (read === null) throw new Error('contract state not found on the indexer');
  const state = ledger(read.contractState.deserialize({ v9: ContractState }).data);
  if (state.currentYear !== CURRENT_YEAR) throw new Error(`currentYear is ${state.currentYear}, expected ${CURRENT_YEAR}`);
  if (Buffer.compare(state.adminKeyHash, adminKeyHash) !== 0) throw new Error('adminKeyHash on chain does not match');
  if (!state.issuerKeys.member(giIssuerKeyHash)) throw new Error('demo GI issuer is not registered on chain');
  if (!state.collectorKeys.member(demoCollectorKeyHash)) throw new Error('demo collector is not registered on chain');
  if (!state.exporterKeys.member(demoExporterKeyHash)) throw new Error('demo exporter is not registered on chain');
  logger.info('Confirmed on chain: demo exporter is in exporterKeys');

  const outDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'deployments');
  const outFile = path.join(outDir, `${config.networkId}.json`);
  await mkdir(outDir, { recursive: true });
  const record = {
    network: config.networkId,
    contractAddress,
    adminKeyHash: Buffer.from(adminKeyHash).toString('hex'),
    currentYear: Number(state.currentYear),
    demoGiIssuerKeyHash: Buffer.from(giIssuerKeyHash).toString('hex'),
    demoCollectorKeyHash: Buffer.from(demoCollectorKeyHash).toString('hex'),
    demoExporterKeyHash: Buffer.from(demoExporterKeyHash).toString('hex'),
    compactToolchain: '0.37.0',
    deployedAt: new Date().toISOString(),
  };
  await writeFile(outFile, `${JSON.stringify(record, null, 2)}\n`);
  logger.info(`Contract address: ${contractAddress}`);
  logger.info(`Wrote ${path.relative(process.cwd(), outFile)}`);
} catch (err) {
  logger.error(`deploy failed: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
  process.exitCode = 1;
} finally {
  await Promise.race([
    wallet.stop().catch((err: unknown) => logger.warn(`stop() failed: ${String(err)}`)),
    new Promise((resolve) => setTimeout(resolve, 10_000)),
  ]);
  // The wallet's sockets keep the event loop alive; exit explicitly (as in wait-for-dust).
  process.exit(process.exitCode ?? 0);
}
