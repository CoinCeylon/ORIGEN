import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { KeyStore } from '../keystore/key-store';
import type { Config } from '../../config';
import {
  BATCH_SLOTS, PRODUCT_CODE, adminKeyHash, collectorKeyHash, credCommit as makeCredentialCommit,
  deliveryCommit as makeDeliveryCommit, exporterKeyHash, fromHex, issuerKeyHash, producerKey, toHex,
  type BatchClaims, type CredentialFields, type ProductName,
} from '@cop/origin/commitments';
import { connectOriginRuntime, localAdminSecret, type OriginRuntime } from '@cop/origin/runtime';
import type { BatchSlot } from '@cop/origin/contract';
import type {
  MidnightBatchInput, MidnightBatchRecord, OriginLedgerPort, OriginProgress, TxRef,
} from '../../application/ports';
import { OriginProofError } from '../../application/ports';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../../');
const LOCAL_NETWORK = 'undeployed';
type DeploymentFile = { network: string; contractAddress: string };

async function contractAddress(config: Config): Promise<string> {
  if (config.MIDNIGHT_NETWORK !== LOCAL_NETWORK && config.MIDNIGHT_CONTRACT_ADDRESS) {
    return config.MIDNIGHT_CONTRACT_ADDRESS;
  }
  const file = path.join(repoRoot, 'contracts', 'origin', 'deployments', `${config.MIDNIGHT_NETWORK}.json`);
  let deployment: DeploymentFile;
  try {
    deployment = JSON.parse(await readFile(file, 'utf8')) as DeploymentFile;
  } catch {
    throw new Error('Midnight contract address is unset; deploy the contract or set MIDNIGHT_CONTRACT_ADDRESS');
  }
  if (deployment.network !== config.MIDNIGHT_NETWORK || !deployment.contractAddress) {
    throw new Error(`Invalid Midnight deployment record for ${config.MIDNIGHT_NETWORK}`);
  }
  return deployment.contractAddress;
}

/** Collect error message text from an error and any nested causes. */
function collectErrorText(error: unknown): string {
  const parts: string[] = [];
  const seen = new Set<unknown>();
  let current: unknown = error;
  while (current !== undefined && current !== null && !seen.has(current)) {
    seen.add(current);
    if (current instanceof Error) {
      if (current.message) parts.push(current.message);
      current = (current as { cause?: unknown }).cause;
    } else if (typeof current === 'string') {
      parts.push(current);
      break;
    } else {
      break;
    }
  }
  return parts.join(' | ');
}

/** Map Midnight circuit assertion messages to stable reason codes (ADR 0002, ADR 0003, ADR 0005 D7). */
export function mapOriginProofError(error: unknown): OriginProofError {
  if (error instanceof OriginProofError) return error;
  const raw = collectErrorText(error);
  const lower = raw.toLowerCase();
  if (raw.includes('CAPACITY_EXCEEDED')) {
    return new OriginProofError('CAPACITY_EXCEEDED', 'Delivery exceeds the producer registered annual capacity');
  }
  if (raw.includes('UNREGISTERED_ISSUER')) {
    return new OriginProofError('UNREGISTERED_ISSUER', 'Issuer key is not registered on Midnight');
  }
  if (raw.includes('GROWER_NOT_CONFIRMED')) {
    return new OriginProofError('GROWER_NOT_CONFIRMED', 'Grower secret does not match the registered credential');
  }
  if (raw.includes('DELIVERY_REUSED') || /nullifier|already spent|already used|delivery reused/.test(lower)) {
    return new OriginProofError('DELIVERY_REUSED', 'This delivery has already been used');
  }
  if (raw.includes('WEIGHT_IMBALANCE')) {
    return new OriginProofError('WEIGHT_IMBALANCE', 'Batch weight exceeds delivered inputs after processing loss');
  }
  if (raw.includes('WRONG_PRODUCT')) {
    return new OriginProofError('WRONG_PRODUCT', 'Batch or delivery product does not match');
  }
  if (raw.includes('CREDENTIAL_REVOKED') || /revoked|revocation/.test(lower)) {
    return new OriginProofError('CREDENTIAL_REVOKED', 'A producer credential in this batch has been revoked');
  }
  if (raw.includes('NOT_GI_ELIGIBLE')) {
    return new OriginProofError('NOT_GI_ELIGIBLE', 'A producer credential in this batch is not GI-eligible');
  }
  if (raw.includes('DELIVERY_UNKNOWN')) {
    return new OriginProofError('DELIVERY_UNKNOWN', 'A delivery in this batch is not recorded on Midnight');
  }
  return new OriginProofError('PROOF_FAILED', raw || 'Midnight proof failed');
}

/** Decode the contract's zero-padded 32-byte UTF-8 product name (productBytes in origin.compact). */
export function decodeProductBytes(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('utf8').replace(/\0+$/, '');
}

/** Real adapter for the Midnight origin circuits. Calls are serialized so leaf indices and
 * witness paths are computed against the state immediately preceding each transaction. */
export class MidnightAdapter implements OriginLedgerPort {
  readonly kind = 'real' as const;
  readonly contractAddress: string;
  private writeTail: Promise<void> = Promise.resolve();
  private readonly registeredIssuerKeys = new Set<string>();
  private readonly registeredCollectorKeys = new Set<string>();
  private readonly registeredExporterKeys = new Set<string>();

  private constructor(
    private readonly runtime: OriginRuntime,
    private readonly adminSecret: Uint8Array,
    private readonly allowAutoRegisterLocalKeys: boolean,
  ) {
    this.contractAddress = runtime.contractAddress;
  }

  /** Construct an adapter around a pre-built runtime (used by unit tests). */
  static fromRuntime(runtime: OriginRuntime, adminSecret: Uint8Array, allowAutoRegisterLocalKeys = true): MidnightAdapter {
    return new MidnightAdapter(runtime, adminSecret, allowAutoRegisterLocalKeys);
  }

  static async fromConfig(config: Config, keyStore: KeyStore): Promise<MidnightAdapter> {
    const network = config.MIDNIGHT_NETWORK;
    const local = network === LOCAL_NETWORK;
    const adminSecret = local ? localAdminSecret(network) : fromHex(keyStore.get('compact.admin'), 'compact.admin');
    const walletSeed = local ? undefined : keyStore.get('midnight.seed');
    const password = config.COP_PRIVATE_STATE_PASSWORD || undefined;
    if (!local && !password) throw new Error('COP_PRIVATE_STATE_PASSWORD is required for a non-local Midnight network');

    const runtime = await connectOriginRuntime({
      config: {
        networkId: network,
        indexer: config.MIDNIGHT_INDEXER_URL,
        indexerWS: config.MIDNIGHT_INDEXER_WS_URL,
        node: config.MIDNIGHT_NODE_URL,
        nodeWS: config.MIDNIGHT_NODE_URL.replace(/^http/, 'ws'),
        proofServer: config.PROOF_SERVER_URL,
      },
      contractAddress: await contractAddress(config),
      walletSeed,
      privateStatePassword: password,
    });
    const adapter = new MidnightAdapter(runtime, adminSecret, local);
    try {
      const state = await runtime.readLedger();
      if (Buffer.compare(state.adminKeyHash, adminKeyHash(adminSecret)) !== 0) {
        throw new Error('Configured Midnight admin key does not match the deployed contract');
      }
    } catch (error) {
      await runtime.close();
      throw error;
    }
    return adapter;
  }

  async close() { await this.runtime.close(); }

  onProgress(listener: (event: OriginProgress) => void) { return this.runtime.onProgress(listener); }

  readLedger(): ReturnType<OriginRuntime['readLedger']> { return this.runtime.readLedger(); }

  private async serialized<T>(fn: () => Promise<T>): Promise<T> {
    const result = this.writeTail.then(fn, fn);
    this.writeTail = result.then(() => undefined, () => undefined);
    return result;
  }

  private async waitForLedger<T>(read: (state: Awaited<ReturnType<OriginRuntime['readLedger']>>) => T | false): Promise<T> {
    const deadline = Date.now() + 120_000;
    let pause = 250;
    while (Date.now() < deadline) {
      try {
        const result = read(await this.runtime.readLedger());
        if (result !== false) return result;
      } catch {
        // The indexer may briefly lag a finalized transaction.
      }
      await new Promise((resolve) => setTimeout(resolve, pause));
      pause = Math.min(pause * 2, 4_000);
    }
    throw new OriginProofError('PROOF_FAILED', 'Midnight state indexing timed out after transaction finality');
  }

  private async submit<T extends readonly unknown[]>(
    circuitId: Parameters<OriginRuntime['call']>[0],
    privateState: Parameters<OriginRuntime['call']>[1],
    args: T,
  ): Promise<TxRef> {
    try {
      return { txId: await this.runtime.call(circuitId, privateState, args) };
    } catch (error) {
      throw mapOriginProofError(error);
    }
  }

  async registerKey(input: { issuerSecret: Uint8Array }): Promise<TxRef | null> {
    return this.serialized(async () => {
      const keyHash = issuerKeyHash(input.issuerSecret);
      const current = await this.runtime.readLedger();
      if (current.issuerKeys.member(keyHash)) return null;
      if (this.registeredIssuerKeys.has(toHex(keyHash))) return null;
      const tx = await this.submit('registerIssuer', { adminSecret: this.adminSecret }, [keyHash]);
      await this.waitForLedger((state) => state.issuerKeys.member(keyHash) || false);
      this.registeredIssuerKeys.add(toHex(keyHash));
      return tx;
    });
  }

  async issueCredential(input: {
    credCommit: string; producerKey: string; initTotalCommit: string;
    issuerSecret: Uint8Array; credential: CredentialFields; credentialSalt: Uint8Array; totalSalt: Uint8Array;
  }) {
    return this.serialized(async () => {
      const before = await this.runtime.readLedger();
      const leafIndex = Number(before.credentials.firstFree());
      const tx = await this.submit('issueCredential', {
        issuerSecret: input.issuerSecret,
        credential: input.credential,
        credentialSalt: input.credentialSalt,
        totalSalt: input.totalSalt,
      }, [
        fromHex(input.credCommit, 'credCommit'),
        fromHex(input.producerKey, 'producerKey'),
        fromHex(input.initTotalCommit, 'initTotalCommit'),
      ]);
      await this.waitForLedger((state) => state.credentials.firstFree() > BigInt(leafIndex) || false);
      return { ...tx, leafIndex };
    });
  }

  async recordDelivery(input: {
    deliveryCommit: string; producerKey: string; newTotalCommit: string;
    collectorSecret: Uint8Array; growerSecret: Uint8Array; credential: CredentialFields;
    credentialSalt: Uint8Array; oldTotal: bigint; totalSalt: Uint8Array;
    newTotalSalt: Uint8Array; grams: bigint; dayNumber: bigint; deliverySecret: Uint8Array;
  }) {
    return this.serialized(async () => {
      const before = await this.runtime.readLedger();
      const credentialCommit = makeCredentialCommit(input.credential, input.credentialSalt);
      const credentialPath = before.credentials.findPathForLeaf(credentialCommit);
      if (!credentialPath) throw new OriginProofError('PROOF_FAILED', 'Credential commitment is not on Midnight');

      // The initial demo deployment may have registered a different demo collector key. Register
      // the backend's active collector key with the local admin authority before its first delivery.
      const collectorHash = collectorKeyHash(input.collectorSecret);
      const collectorHashHex = toHex(collectorHash);
      if (!before.collectorKeys.member(collectorHash) && !this.registeredCollectorKeys.has(collectorHashHex)) {
        if (!this.allowAutoRegisterLocalKeys) {
          throw new OriginProofError('PROOF_FAILED', 'Collector key is not registered on Midnight');
        }
        await this.submit('registerCollector', { adminSecret: this.adminSecret }, [collectorHash]);
        await this.waitForLedger((state) => state.collectorKeys.member(collectorHash) || false);
        this.registeredCollectorKeys.add(collectorHashHex);
      }

      const leafIndex = Number(before.deliveries.firstFree());
      const tx = await this.submit('recordDelivery', {
        collectorSecret: input.collectorSecret,
        growerSecret: input.growerSecret,
        credential: input.credential,
        credentialSalt: input.credentialSalt,
        credentialPath,
        oldTotal: input.oldTotal,
        totalSalt: input.totalSalt,
        newTotalSalt: input.newTotalSalt,
        grams: input.grams,
        dayNumber: input.dayNumber,
        deliverySecret: input.deliverySecret,
      }, [
        fromHex(input.deliveryCommit, 'deliveryCommit'),
        fromHex(input.producerKey, 'producerKey'),
        fromHex(input.newTotalCommit, 'newTotalCommit'),
      ]);
      await this.waitForLedger((state) => state.deliveries.firstFree() > BigInt(leafIndex) || false);
      return { ...tx, leafIndex };
    });
  }

  async revokeCredential(input: {
    revocationCode: string; issuerSecret: Uint8Array; credential: CredentialFields; credentialSalt: Uint8Array;
  }): Promise<TxRef> {
    return this.serialized(async () => {
      const revocationCode = fromHex(input.revocationCode, 'revocationCode');
      const tx = await this.submit('revokeCredential', {
        issuerSecret: input.issuerSecret,
        credential: input.credential,
        credentialSalt: input.credentialSalt,
      }, [revocationCode]);
      await this.waitForLedger((state) => state.revoked.member(revocationCode) || false);
      return tx;
    });
  }

  async createBatch(input: MidnightBatchInput): Promise<TxRef> {
    return this.serialized(async () => {
      if (input.slots.length === 0 || input.slots.length > BATCH_SLOTS) {
        throw new OriginProofError('PROOF_FAILED', `Batch requires 1..${BATCH_SLOTS} deliveries, got ${input.slots.length}`);
      }
      const productCode = PRODUCT_CODE[input.product as ProductName];
      if (productCode === undefined) {
        throw new OriginProofError('WRONG_PRODUCT', `Unsupported product ${input.product}`);
      }

      const before = await this.runtime.readLedger();
      const exporterHash = exporterKeyHash(input.exporterSecret);
      const exporterHashHex = toHex(exporterHash);
      if (!before.exporterKeys.member(exporterHash) && !this.registeredExporterKeys.has(exporterHashHex)) {
        if (!this.allowAutoRegisterLocalKeys) {
          throw new OriginProofError('PROOF_FAILED', 'Exporter key is not registered on Midnight');
        }
        await this.submit('registerExporter', { adminSecret: this.adminSecret }, [exporterHash]);
        await this.waitForLedger((state) => state.exporterKeys.member(exporterHash) || false);
        this.registeredExporterKeys.add(exporterHashHex);
      }

      const usedSlots: BatchSlot[] = input.slots.map((slot) => {
        const cc = makeCredentialCommit(slot.credential, slot.credentialSalt);
        const pk = producerKey(slot.credential.producerCode, slot.credential.periodYear);
        const dc = makeDeliveryCommit({
          deliverySecret: slot.deliverySecret,
          producerKey: pk,
          credCommit: cc,
          grams: slot.grams,
          dayNumber: slot.dayNumber,
          collectorKeyHash: slot.collectorKeyHash,
        });
        const deliveryPath = before.deliveries.findPathForLeaf(dc);
        if (!deliveryPath) {
          throw new OriginProofError('DELIVERY_UNKNOWN', 'Delivery commitment is not on Midnight');
        }
        const credentialPath = before.credentials.findPathForLeaf(cc);
        if (!credentialPath) {
          throw new OriginProofError('PROOF_FAILED', 'Credential commitment is not on Midnight');
        }
        return {
          used: true,
          deliverySecret: slot.deliverySecret,
          grams: slot.grams,
          day: slot.dayNumber,
          collectorKeyHash: slot.collectorKeyHash,
          deliveryPath,
          credential: slot.credential,
          credentialSalt: slot.credentialSalt,
          credentialPath,
        };
      });

      // Pad unused slots up to BATCH_SLOTS with used = false (design §7.3, ADR 0005 D1).
      const batchSlots: BatchSlot[] = [
        ...usedSlots,
        ...Array.from({ length: BATCH_SLOTS - usedSlots.length }, () => ({ ...usedSlots[0]!, used: false })),
      ];

      const batchIdHashBytes = fromHex(input.batchIdHash, 'batchIdHash');
      const claims: BatchClaims = {
        producerCount: BigInt(input.producerCount),
        districtsMask: BigInt(input.districtsMask),
        smallholderCount: BigInt(input.smallholderCount),
      };

      // runtime.call sets call-scoped private state before invoking the circuit and clears it in finally.
      const tx = await this.submit('createBatch', {
        exporterSecret: input.exporterSecret,
        batchSlots,
      }, [
        batchIdHashBytes,
        productCode,
        BigInt(input.weightG),
        BigInt(input.lossBp),
        claims,
        fromHex(input.certResultsHash, 'certResultsHash'),
        fromHex(input.fingerprint, 'fingerprint'),
      ]);

      await this.waitForLedger((state) => state.batches.member(batchIdHashBytes) || false);
      return tx;
    });
  }

  async readBatch(batchIdHash: string): Promise<MidnightBatchRecord | null> {
    const key = fromHex(batchIdHash, 'batchIdHash');
    const state = await this.runtime.readLedger();
    if (!state.batches.member(key)) return null;
    const rec = state.batches.lookup(key);
    return {
      batchIdHash,
      product: decodeProductBytes(rec.product),
      weightG: Number(rec.weightG),
      fingerprint: toHex(rec.fingerprint),
      producerCount: Number(rec.producerCount),
      districtsMask: Number(rec.districtsMask),
      smallholderCount: Number(rec.smallholderCount),
      certResultsHash: toHex(rec.certResultsHash),
    };
  }
}
