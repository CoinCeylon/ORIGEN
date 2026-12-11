import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { KeyStore } from '../keystore/key-store';
import type { Config } from '../../config';
import {
  adminKeyHash, collectorKeyHash, credCommit as makeCredentialCommit, fromHex, issuerKeyHash, toHex,
  type CredentialFields,
} from '@cop/origin/commitments';
import { connectOriginRuntime, localAdminSecret, type OriginRuntime } from '@cop/origin/runtime';
import type {
  MidnightBatchInput, MidnightBatchRecord, OriginLedgerPort, OriginProgress, TxRef,
} from '../../application/ports';
import { OriginProofError } from '../../application/ports';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../../');
const LOCAL_NETWORK = 'undeployed';
type DeploymentFile = { network: string; contractAddress: string };

async function contractAddress(config: Config): Promise<string> {
  if (config.MIDNIGHT_CONTRACT_ADDRESS) return config.MIDNIGHT_CONTRACT_ADDRESS;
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

function proofError(error: unknown): OriginProofError {
  const text = error instanceof Error ? error.message.toLowerCase() : '';
  if (/nullifier|already spent|already used|delivery reused/.test(text)) {
    return new OriginProofError('DELIVERY_REUSED', 'This delivery has already been used');
  }
  if (/revoked|revocation/.test(text)) {
    return new OriginProofError('PROOF_FAILED', 'The credential is revoked');
  }
  return new OriginProofError('PROOF_FAILED', 'Midnight proof failed');
}

/** Real adapter for the existing Midnight circuits. Calls are serialized so leaf indices and
 * witness paths are computed against the state immediately preceding each transaction. */
export class MidnightAdapter implements OriginLedgerPort {
  readonly kind = 'real' as const;
  readonly contractAddress: string;
  private writeTail: Promise<void> = Promise.resolve();
  private readonly registeredIssuerKeys = new Set<string>();
  private readonly registeredCollectorKeys = new Set<string>();

  private constructor(
    private readonly runtime: OriginRuntime,
    private readonly adminSecret: Uint8Array,
    private readonly allowAutoRegisterCollectors: boolean,
  ) {
    this.contractAddress = runtime.contractAddress;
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
      throw proofError(error);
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
        if (!this.allowAutoRegisterCollectors) {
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

  async createBatch(_input: MidnightBatchInput): Promise<TxRef> {
    throw new OriginProofError('PROOF_FAILED', 'The createBatch circuit is not in the deployed contract yet');
  }

  async readBatch(_batchIdHash: string): Promise<MidnightBatchRecord | null> {
    // The circuit that writes this map is N1/N3 and is not in the deployed contract yet.
    return null;
  }
}
