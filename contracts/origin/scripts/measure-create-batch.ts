// Measures the proving time of real createBatch calls on the local network (design §7.6, ADR 0005,
// target < 90 s): a 1-slot batch and a full 10-slot batch. Needs `pnpm chain:up` and
// `pnpm contract:deploy` (demo GI issuer, collector and exporter).
//
// Setup (not timed in the RESULT lines): issue 3 synthetic credentials as the demo GI issuer and
// record 11 synthetic 100 kg deliveries as the demo collector (1 for the small batch, 10 spread
// over the 3 producers for the full batch). Prints timings, slot counts and tx IDs only; secrets,
// openings, producer codes and per-delivery weights are never logged. Call-scoped private state is
// cleared at the end.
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
import { buildProviders, type OriginCircuits } from '../src/providers.js';
import { CompiledOriginContract, ledger, zkConfigPath } from '../src/contract.js';
import { emptyPrivateState, type BatchSlot, type OriginPrivateState } from '../src/witnesses.js';
import * as cm from '../src/commitments.js';
import { loadDemoSecret } from '../src/demo-secrets.js';

(globalThis as { WebSocket?: unknown }).WebSocket = WebSocket;

const PRIVATE_STATE_ID = 'originMeasure';
const LOCAL_DEV_STATE_PASSWORD = 'Origin-Local-Only-Password';
const KG = 1_000n;
const DELIVERY_G = 100n * KG;
const LOSS_BP = 500n; // cinnamon rulebook loss allowance (packages/shared), 5 %
const logger = pino({ level: process.env['LOG_LEVEL'] ?? 'info', transport: { target: 'pino-pretty' } });
const config = getConfig();
if (config.networkId !== 'undeployed') throw new Error('measure-create-batch runs on the local network only');

const deployment = JSON.parse(
  await readFile(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'deployments', `${config.networkId}.json`), 'utf8'),
) as { contractAddress: string; currentYear: number };
const contractAddress = deployment.contractAddress;
const year = BigInt(deployment.currentYear);
const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)}s`;

const issuer = await loadDemoSecret('giIssuer');
const collector = await loadDemoSecret('collector');
const exporter = await loadDemoSecret('exporter');

type Producer = {
  fields: cm.CredentialFields; salt: Uint8Array; cc: Uint8Array; pk: Uint8Array;
  growerSecret: Uint8Array; totalG: bigint; totalSalt: Uint8Array;
};
type Delivery = { producer: Producer; dc: Uint8Array; deliverySecret: Uint8Array; grams: bigint; day: bigint };

const wallet = await buildWallet(logger, toEnvironment(config), process.env['MIDNIGHT_WALLET_SEED'] ?? LOCAL_GENESIS_SEED);
await wallet.start(false);
// Set once providers exist; the finally block clears the call-scoped private state even on failure.
let clearPrivateState: (() => Promise<void>) | undefined;
try {
  await syncWallet(logger, wallet.wallet, 10 * 60_000);
  const base = buildProviders(wallet, zkConfigPath, config, process.env['COP_PRIVATE_STATE_PASSWORD'] ?? LOCAL_DEV_STATE_PASSWORD);

  // Time the proof server separately from balancing / submission / finality (as in measure-record-delivery).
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
  const call = async (circuitId: OriginCircuits, ps: OriginPrivateState, args: readonly unknown[]) => {
    await privateState.set(PRIVATE_STATE_ID, ps);
    const start = performance.now();
    const res = await submitCallTx(providers, {
      compiledContract: CompiledOriginContract,
      contractAddress,
      privateStateId: PRIVATE_STATE_ID,
      circuitId,
      args: args as never,
    });
    const total = performance.now() - start;
    const proving = proofTimes.at(-1) ?? NaN;
    logger.info(`${circuitId}: proving ${seconds(proving)}, total incl. submit + finality ${seconds(total)} (tx ${res.public.txId})`);
    return { proving, total, txId: res.public.txId };
  };
  const readLedger = async () => {
    const read = await providers.publicDataProvider.queryContractState(contractAddress);
    if (read === null) throw new Error('contract state not found on the indexer');
    return ledger(read.contractState.deserialize({ v9: ContractState }).data);
  };

  const start = await readLedger();
  if (!start.exporterKeys.member(cm.exporterKeyHash(exporter))) {
    throw new Error('demo exporter is not registered on chain: run pnpm contract:deploy first');
  }
  if (!start.collectorKeys.member(cm.collectorKeyHash(collector))) {
    throw new Error('demo collector is not registered on chain: run pnpm contract:deploy first');
  }

  // 1. Three synthetic producers (2,000 kg capacity each), districts 0..2, smallholders 0 and 2.
  const producers: Producer[] = [];
  for (let i = 0; i < 3; i += 1) {
    const growerSecret = cm.randomSalt();
    const fields: cm.CredentialFields = {
      producerCode: cm.encodeProducerCode(`CIN-MEASURE-${randomUUID()}`),
      product: cm.PRODUCT_CODE.cinnamon,
      districtId: BigInt(i),
      capacityG: 2_000n * KG,
      giEligible: true,
      smallholder: i % 2 === 0,
      periodYear: year,
      issuerKeyHash: cm.issuerKeyHash(issuer),
      growerPk: cm.growerPk(growerSecret),
    };
    const salt = cm.randomSalt();
    const totalSalt = cm.randomSalt();
    const cc = cm.credCommit(fields, salt);
    const pk = cm.producerKey(fields.producerCode, year);
    await call('issueCredential', { issuerSecret: issuer, credential: fields, credentialSalt: salt, totalSalt },
      [cc, pk, cm.totalCommit(pk, 0n, totalSalt)]);
    producers.push({ fields, salt, cc, pk, growerSecret, totalG: 0n, totalSalt });
  }

  // 2. Eleven deliveries: #0 for the 1-slot batch, #1..#10 round-robin over the producers.
  const day = cm.dayNumber(new Date().toISOString().slice(0, 10));
  const collectorKeyHash = cm.collectorKeyHash(collector);
  const deliveries: Delivery[] = [];
  for (let i = 0; i < 11; i += 1) {
    const producer = producers[i % producers.length]!;
    const credentialPath = (await readLedger()).credentials.findPathForLeaf(producer.cc);
    if (credentialPath === undefined) throw new Error('issued credential not found in the on-chain tree');
    const deliverySecret = cm.randomSalt();
    const newTotalSalt = cm.randomSalt();
    const dc = cm.deliveryCommit({ deliverySecret, producerKey: producer.pk, credCommit: producer.cc,
      grams: DELIVERY_G, dayNumber: day, collectorKeyHash });
    const newTotal = producer.totalG + DELIVERY_G;
    await call('recordDelivery', {
      collectorSecret: collector, growerSecret: producer.growerSecret, credential: producer.fields,
      credentialSalt: producer.salt, credentialPath, oldTotal: producer.totalG, totalSalt: producer.totalSalt,
      newTotalSalt, grams: DELIVERY_G, dayNumber: day, deliverySecret,
    }, [dc, producer.pk, cm.totalCommit(producer.pk, newTotal, newTotalSalt)]);
    producer.totalG = newTotal;
    producer.totalSalt = newTotalSalt;
    deliveries.push({ producer, dc, deliverySecret, grams: DELIVERY_G, day });
  }

  // 3. The two batches. Paths come from the current on-chain trees; historic roots stay valid.
  const hex = (b: Uint8Array) => cm.toHex(b);
  const proveBatch = async (label: string, used: Delivery[]) => {
    const state = await readLedger();
    const slots: BatchSlot[] = used.map((d) => {
      const deliveryPath = state.deliveries.findPathForLeaf(d.dc);
      const credentialPath = state.credentials.findPathForLeaf(d.producer.cc);
      if (!deliveryPath || !credentialPath) throw new Error('delivery or credential not found in the on-chain tree');
      return {
        used: true, deliverySecret: d.deliverySecret, grams: d.grams, day: d.day, collectorKeyHash,
        deliveryPath, credential: d.producer.fields, credentialSalt: d.producer.salt, credentialPath,
      };
    });
    // Padding slots copy slot 0 with used = false; the circuit ignores their contents (§7.3).
    const batchSlots = [...slots, ...Array.from({ length: cm.BATCH_SLOTS - slots.length }, () => ({ ...slots[0]!, used: false }))];
    const nullifiers = batchSlots.map((s) => (s.used ? cm.nullifier(s.deliverySecret) : new Uint8Array(32)));
    const distinct = [...new Map(used.map((d) => [hex(d.producer.pk), d.producer])).values()];
    const claims: cm.BatchClaims = {
      producerCount: BigInt(distinct.length),
      districtsMask: used.reduce((m, d) => m | (1n << d.producer.fields.districtId), 0n),
      smallholderCount: BigInt(distinct.filter((p) => p.fields.smallholder).length),
    };
    const totalG = used.reduce((s, d) => s + d.grams, 0n);
    const weightG = (totalG * (10_000n - LOSS_BP)) / 10_000n;
    const batchIdHash = cm.batchIdHash(cm.encodeBatchId(`MEASURE-${randomUUID()}`));
    const certResultsHash = cm.randomSalt(); // synthetic; the backend uses SHA-256 of canonical JSON (§9.4)
    const product = cm.PRODUCT_CODE.cinnamon;
    const fingerprint = cm.batchFingerprint({ batchIdHash, product, weightG, claims, certResultsHash,
      nullifiersRoot: cm.batchNullifierRoot(nullifiers) });

    const t = await call('createBatch', { exporterSecret: exporter, batchSlots },
      [batchIdHash, product, weightG, LOSS_BP, claims, certResultsHash, fingerprint]);

    const after = await readLedger();
    if (!after.batches.member(batchIdHash)) throw new Error(`${label}: batch record not found on chain`);
    if (hex(after.batches.lookup(batchIdHash).fingerprint) !== hex(fingerprint)) throw new Error(`${label}: fingerprint on chain differs`);
    if (!used.every((d) => after.spent.member(cm.nullifier(d.deliverySecret)))) throw new Error(`${label}: nullifiers not spent on chain`);
    return t;
  };

  const one = await proveBatch('1-slot', deliveries.slice(0, 1));
  const ten = await proveBatch('10-slot', deliveries.slice(1, 11));
  logger.info(`RESULT createBatch 1 slot: proving ${seconds(one.proving)}, end to end ${seconds(one.total)} (target < 90s)`);
  logger.info(`RESULT createBatch 10 slots: proving ${seconds(ten.proving)}, end to end ${seconds(ten.total)} (target < 90s)`);
  if (ten.proving > 90_000) logger.warn('10-slot proving is over 90 s: see ADR 0005 D1 (fallback N = 6, separate shared PR)');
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
