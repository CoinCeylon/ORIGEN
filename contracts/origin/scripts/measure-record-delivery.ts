// Measures the proving time of one real recordDelivery call on the local network (design §7.6,
// target < 30 s). Needs `pnpm chain:up` and `pnpm contract:deploy` (demo GI issuer + collector).
//
// Flow: issue one synthetic 400 kg credential as the demo GI issuer, then record one 150 kg
// delivery as the demo collector. Prints timings only; secrets and openings stay in call-scoped
// private state, which is cleared at the end.
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';
import pino from 'pino';
import { submitCallTx } from '@midnightntwrk/midnight-js-contracts';
import { ContractState } from '@midnightntwrk/midnight-js-protocol/v9/compact-runtime';
import { getConfig, LOCAL_GENESIS_SEED } from '../src/config.js';
import { buildWallet, syncWallet, toEnvironment } from '../src/wallet.js';
import { buildProviders } from '../src/providers.js';
import { CompiledOriginContract, ledger, zkConfigPath } from '../src/contract.js';
import { emptyPrivateState, type OriginPrivateState } from '../src/witnesses.js';
import * as cm from '../src/commitments.js';
import { loadDemoSecret } from '../src/demo-secrets.js';

(globalThis as { WebSocket?: unknown }).WebSocket = WebSocket;

const PRIVATE_STATE_ID = 'originMeasure';
const LOCAL_DEV_STATE_PASSWORD = 'Origin-Local-Only-Password';
const logger = pino({ level: process.env['LOG_LEVEL'] ?? 'info', transport: { target: 'pino-pretty' } });
const config = getConfig();
if (config.networkId !== 'undeployed') throw new Error('measure-record-delivery runs on the local network only');

const deployment = JSON.parse(
  await readFile(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'deployments', `${config.networkId}.json`), 'utf8'),
) as { contractAddress: string; currentYear: number };
const contractAddress = deployment.contractAddress;
const year = BigInt(deployment.currentYear);
const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)}s`;

const issuer = await loadDemoSecret('giIssuer');
const collector = await loadDemoSecret('collector');

const wallet = await buildWallet(logger, toEnvironment(config), process.env['MIDNIGHT_WALLET_SEED'] ?? LOCAL_GENESIS_SEED);
await wallet.start(false);
// Set once providers exist; the finally block clears the call-scoped private state even on failure.
let clearPrivateState: (() => Promise<void>) | undefined;
try {
  await syncWallet(logger, wallet.wallet, 10 * 60_000);
  const base = buildProviders(wallet, zkConfigPath, config, process.env['COP_PRIVATE_STATE_PASSWORD'] ?? LOCAL_DEV_STATE_PASSWORD);

  // Time the proof server separately from balancing / submission / finality: same provider,
  // with proveTx wrapped (Object.create keeps every other member, including prototype methods).
  const proofTimes: number[] = [];
  const inner = base.proofProvider;
  const timedProofProvider: typeof inner = Object.create(inner, {
    proveTx: {
      value: async (...args: Parameters<typeof inner.proveTx>) => {
        const start = performance.now();
        try {
          return await inner.proveTx(...args);
        } finally {
          proofTimes.push(performance.now() - start);
        }
      },
    },
  });
  const providers = { ...base, proofProvider: timedProofProvider };
  const privateState = providers.privateStateProvider.forContract(contractAddress);
  clearPrivateState = () => privateState.set(PRIVATE_STATE_ID, emptyPrivateState);
  const call = async (circuitId: 'issueCredential' | 'recordDelivery', ps: OriginPrivateState, args: Uint8Array[]) => {
    await privateState.set(PRIVATE_STATE_ID, ps);
    const start = performance.now();
    const res = await submitCallTx(providers, {
      compiledContract: CompiledOriginContract,
      contractAddress,
      privateStateId: PRIVATE_STATE_ID,
      circuitId,
      args: args as [Uint8Array, Uint8Array, Uint8Array],
    });
    const total = performance.now() - start;
    logger.info(`${circuitId}: proving ${seconds(proofTimes.at(-1) ?? NaN)}, total incl. submit + finality ${seconds(total)} (tx ${res.public.txId})`);
    return { proving: proofTimes.at(-1) ?? NaN, total };
  };
  const readLedger = async () => {
    const read = await providers.publicDataProvider.queryContractState(contractAddress);
    if (read === null) throw new Error('contract state not found on the indexer');
    return ledger(read.contractState.deserialize({ v9: ContractState }).data);
  };

  // 1. Synthetic producer credential (400 kg), issued by the demo GI issuer.
  const growerSecret = cm.randomSalt();
  const fields: cm.CredentialFields = {
    producerCode: cm.encodeProducerCode(`CIN-MEASURE-${randomUUID()}`),
    product: cm.PRODUCT_CODE.cinnamon,
    districtId: 0n,
    capacityG: 400_000n,
    giEligible: true,
    smallholder: true,
    periodYear: year,
    issuerKeyHash: cm.issuerKeyHash(issuer),
    growerPk: cm.growerPk(growerSecret),
  };
  const credentialSalt = cm.randomSalt();
  const totalSalt = cm.randomSalt();
  const cc = cm.credCommit(fields, credentialSalt);
  const pk = cm.producerKey(fields.producerCode, year);
  await call('issueCredential', { issuerSecret: issuer, credential: fields, credentialSalt, totalSalt }, [
    cc,
    pk,
    cm.totalCommit(pk, 0n, totalSalt),
  ]);

  // 2. One 150 kg delivery. The path comes from the current on-chain tree (design §7.5 merklePath).
  const credentialPath = (await readLedger()).credentials.findPathForLeaf(cc);
  if (credentialPath === undefined) throw new Error('issued credential not found in the on-chain tree');
  const grams = 150_000n;
  const dayNumber = cm.dayNumber(new Date().toISOString().slice(0, 10));
  const deliverySecret = cm.randomSalt();
  const newTotalSalt = cm.randomSalt();
  const dc = cm.deliveryCommit({ deliverySecret, producerKey: pk, credCommit: cc, grams, dayNumber, collectorKeyHash: cm.collectorKeyHash(collector) });
  const newTotalCommit = cm.totalCommit(pk, grams, newTotalSalt);
  const t = await call(
    'recordDelivery',
    { collectorSecret: collector, growerSecret, credential: fields, credentialSalt, credentialPath, oldTotal: 0n, totalSalt, newTotalSalt, grams, dayNumber, deliverySecret },
    [dc, pk, newTotalCommit],
  );

  const after = await readLedger();
  if (!after.deliveries.findPathForLeaf(dc)) throw new Error('delivery commitment not found on chain');
  if (Buffer.compare(after.producerTotals.lookup(pk), newTotalCommit) !== 0) throw new Error('producer total not updated on chain');
  logger.info(`RESULT recordDelivery proving ${seconds(t.proving)} (target < 30s), end to end ${seconds(t.total)}`);
} catch (err) {
  logger.error(`measure failed: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
  process.exitCode = 1;
} finally {
  // Secrets and openings must not outlive the run, whether it succeeded or not.
  await clearPrivateState?.().catch((err: unknown) => {
    logger.warn(`clearing private state failed: ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  });
  await Promise.race([
    wallet.stop().catch((err: unknown) => logger.warn(`stop() failed: ${String(err)}`)),
    new Promise((resolve) => setTimeout(resolve, 10_000)),
  ]);
  process.exit(process.exitCode ?? 0);
}
