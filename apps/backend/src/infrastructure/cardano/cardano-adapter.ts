import path from 'node:path';
import { BlockfrostProvider, KoiosProvider, MeshTxBuilder, MeshWallet } from '@meshsdk/core';
import type { ChainRecord, PublicRegistryPort, RegistryRecord, Signer, TxRef } from '../../application/ports';
import { decodeRegistryRecord, toCardanoMetadata, validateRegistryRecord } from './records';
import { EncryptedFileKeyStore, type KeyStore } from '../keystore/key-store';

const METADATA_LABEL = 20261;
const PAGE_SIZE = 100;
const RETRIES = 3;
const CONFIRMATION_TIMEOUT_MS = 5 * 60_000;
const CONFIRMATION_INTERVAL_MS = 10_000;
/** How long one label listing is reused, so a chain-reader sync (one list() per type) lists the label once. */
const LABEL_LIST_TTL_MS = 5_000;
const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

type AddressInput = { address?: string };
type LabelTx = { tx_hash: string; block_height?: number; tx_index?: number };
type TxInputs = { inputs?: AddressInput[] };
/** What list() needs from one transaction. Immutable once confirmed, so it is fetched once and kept. */
type TxDetails = { metadata: Record<string, unknown> | undefined; inputs: string[]; blockTime: string | null };
type WalletSet = { admin: MeshWallet; exporter: MeshWallet };

export type CardanoAdapterOptions = {
  apiUrl: string;
  apiKey: string;
  keyStore: KeyStore;
  koiosApiKey?: string;
  fetch?: typeof globalThis.fetch;
  sleep?: (ms: number) => Promise<void>;
  confirmationTimeoutMs?: number;
  confirmationIntervalMs?: number;
  onConfirmed?: (txId: string, confirmationMs: number) => void;
};

function safeApiUrl(rawUrl: string, apiKey: string): string {
  const url = new URL(rawUrl);
  if (url.protocol !== 'https:') throw new Error('Cardano API endpoint must use HTTPS');
  if (!url.hostname.includes('cardano-preprod')) throw new Error('Cardano API endpoint must target Preprod');
  // Demeter accepts the Blockfrost key as the first host label, which Mesh supports
  // when using a custom Blockfrost-compatible endpoint.
  if (!url.hostname.startsWith(`${apiKey}.`)) url.hostname = `${apiKey}.${url.hostname}`;
  return url.toString().replace(/\/$/, '');
}

function parseMnemonic(contents: string): string[] {
  const words = contents.trim().split(/\s+/);
  if (words.length !== 24 || words.some((word) => !word)) throw new Error('Cardano mnemonic must contain 24 words');
  return words;
}

export function detectSigner(inputAddresses: string[], adminAddress: string, exporterAddress: string): Signer {
  const inputs = new Set(inputAddresses);
  const isAdmin = inputs.has(adminAddress);
  const isExporter = inputs.has(exporterAddress);
  if (isAdmin && !isExporter) return 'admin';
  if (isExporter && !isAdmin) return 'exporter';
  return 'other';
}

function retryable(status: number) { return status === 408 || status === 425 || status === 429 || status >= 500; }

export class CardanoAdapter implements PublicRegistryPort {
  readonly kind = 'real' as const;
  private readonly apiUrl: string;
  private readonly blockfrost: BlockfrostProvider;
  private readonly koios: KoiosProvider;
  private readonly meshProvider: BlockfrostProvider;
  private readonly fetchFn: typeof globalThis.fetch;
  private readonly sleep: (ms: number) => Promise<void>;
  private wallets?: Promise<WalletSet>;
  private labelList?: { at: number; rows: Promise<LabelTx[]> };
  private readonly txDetailsCache = new Map<string, Promise<TxDetails>>();

  constructor(private readonly options: CardanoAdapterOptions) {
    if (!options.apiKey) throw new Error('CARDANO_API_KEY is required');
    this.apiUrl = safeApiUrl(options.apiUrl, options.apiKey);
    this.blockfrost = new BlockfrostProvider(this.apiUrl);
    this.koios = options.koiosApiKey
      ? new KoiosProvider('preprod', options.koiosApiKey)
      : new KoiosProvider('https://preprod.koios.rest/api/v1');
    this.meshProvider = new Proxy(this.blockfrost, {
      get: (target, property) => {
        const value = Reflect.get(target, property, target) as unknown;
        if (typeof value !== 'function') return value;
        return async (...args: unknown[]) => {
          let primaryError: unknown;
          for (let attempt = 0; attempt < RETRIES; attempt++) {
            try { return await value.apply(target, args); }
            catch (error) {
              primaryError = error;
              if (attempt + 1 < RETRIES) await this.sleep(250 * 2 ** attempt);
            }
          }
          const fallback = Reflect.get(this.koios, property, this.koios) as unknown;
          if (typeof fallback !== 'function') throw primaryError;
          try { return await fallback.apply(this.koios, args); }
          catch { throw new Error('Cardano primary and Koios providers failed'); }
        };
      },
    });
    this.fetchFn = options.fetch ?? globalThis.fetch;
    this.sleep = options.sleep ?? delay;
  }

  static async fromEnv(env: NodeJS.ProcessEnv = process.env, overrides: Partial<CardanoAdapterOptions> = {}): Promise<CardanoAdapter> {
    if (env.CARDANO_NETWORK && env.CARDANO_NETWORK !== 'preprod') throw new Error('Cardano adapter only supports Preprod');
    const required = (key: string) => {
      const value = env[key];
      if (!value) throw new Error(`${key} is required`);
      return value;
    };
    const keyStore = overrides.keyStore ?? await EncryptedFileKeyStore.open(
      path.resolve(process.cwd(), env.KEYSTORE_FILE ?? '../../secrets/keystore.json.enc'), required('KEYSTORE_PASSPHRASE'),
    );
    return new CardanoAdapter({
      apiUrl: required('CARDANO_API_URL'), apiKey: required('CARDANO_API_KEY'),
      keyStore,
      koiosApiKey: env.KOIOS_API_KEY,
      ...overrides,
    });
  }

  private async walletSet(): Promise<WalletSet> {
    if (!this.wallets) {
      this.wallets = (async () => {
        const admin = new MeshWallet({ networkId: 0, fetcher: this.meshProvider, submitter: this.meshProvider, key: { type: 'mnemonic', words: parseMnemonic(this.options.keyStore.get('cardano.admin.mnemonic')) } });
        const exporter = new MeshWallet({ networkId: 0, fetcher: this.meshProvider, submitter: this.meshProvider, key: { type: 'mnemonic', words: parseMnemonic(this.options.keyStore.get('cardano.exporter.mnemonic')) } });
        await Promise.all([admin.init(), exporter.init()]);
        return { admin, exporter };
      })();
    }
    return this.wallets;
  }

  private async requestJson<T>(url: string, init: RequestInit = {}, provider: 'blockfrost' | 'koios' = 'blockfrost'): Promise<T> {
    const base = provider === 'blockfrost' ? this.apiUrl : 'https://preprod.koios.rest/api/v1';
    const fullUrl = `${base}${url}`;
    let lastError: unknown;
    for (let attempt = 0; attempt < RETRIES; attempt++) {
      try {
        const headers = new Headers(init.headers);
        if (provider === 'koios' && this.options.koiosApiKey) headers.set('Authorization', `Bearer ${this.options.koiosApiKey}`);
        const response = await this.fetchFn(fullUrl, { ...init, headers });
        if (!response.ok) {
          if (retryable(response.status) && attempt + 1 < RETRIES) {
            await this.sleep(250 * 2 ** attempt);
            continue;
          }
          throw new Error(`Cardano provider returned HTTP ${response.status}`);
        }
        return await response.json() as T;
      } catch (error) {
        lastError = error;
        if (attempt + 1 < RETRIES && !(error instanceof Error && error.message.startsWith('Cardano provider returned HTTP 4'))) {
          await this.sleep(250 * 2 ** attempt);
          continue;
        }
        break;
      }
    }
    throw lastError instanceof Error ? lastError : new Error('Cardano provider request failed');
  }

  private async primaryThenKoios<T>(path: string, init?: RequestInit, koiosPath?: string, koiosInit?: RequestInit): Promise<T> {
    try {
      return await this.requestJson<T>(path, init, 'blockfrost');
    } catch {
      if (!koiosPath) throw new Error('Cardano primary provider failed and no Koios fallback is available for this operation');
      return this.requestJson<T>(koiosPath, koiosInit, 'koios');
    }
  }

  async publish(record: RegistryRecord, signer: Signer, onSubmitted?: (txId: string) => Promise<void>): Promise<TxRef> {
    const safeRecord = validateRegistryRecord(record);
    if (!safeRecord) throw new Error('Cardano record failed whitelist validation');
    if (signer === 'other') throw new Error('Cannot publish with signer "other"');
    const wallets = await this.walletSet();
    const wallet = signer === 'exporter' ? wallets.exporter : wallets.admin;
    const builder = new MeshTxBuilder({ fetcher: this.meshProvider, submitter: this.meshProvider });
    const address = await wallet.getChangeAddress();
    const utxos = await wallet.getUtxos();
    const availableLovelace = utxos.reduce((sum, utxo) => {
      const coin = utxo.output.amount.find((asset) => asset.unit === 'lovelace');
      return sum + BigInt(coin?.quantity ?? '0');
    }, 0n);
    if (availableLovelace < 1_000_000n) {
      throw new Error(`Selected Cardano Preprod wallet has insufficient spendable test ADA (${availableLovelace} lovelace)`);
    }
    const unsigned = await builder
      .metadataValue(METADATA_LABEL, toCardanoMetadata(safeRecord))
      .changeAddress(address)
      .selectUtxosFrom(utxos)
      .complete();
    const signed = await wallet.signTx(unsigned);
    const txId = await this.meshProvider.submitTx(signed);
    await onSubmitted?.(txId);
    const confirmationMs = await this.waitForTx(txId);
    this.options.onConfirmed?.(txId, confirmationMs);
    return { txId };
  }

  private async waitForTx(txId: string): Promise<number> {
    const started = Date.now();
    const timeout = this.options.confirmationTimeoutMs ?? CONFIRMATION_TIMEOUT_MS;
    const interval = this.options.confirmationIntervalMs ?? CONFIRMATION_INTERVAL_MS;
    while (Date.now() - started < timeout) {
      try {
        await this.requestJson(`/txs/${txId}`, {}, 'blockfrost');
        return Date.now() - started;
      } catch {
        try {
          const status = await this.requestJson<Array<{ tx_hash: string; block_hash?: string | null }>>('/tx_status', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ _tx_hashes: [txId] }),
          }, 'koios');
          if (status.some((item) => item.tx_hash === txId && item.block_hash)) return Date.now() - started;
        } catch { /* try again after the polling interval */ }
      }
      await this.sleep(interval);
    }
    throw new Error(`Cardano transaction ${txId} was submitted but not confirmed before timeout`);
  }

  async waitForConfirmation(txId: string): Promise<void> {
    await this.waitForTx(txId);
  }

  /** Every tx carrying label 20261, in chain order. Reused for LABEL_LIST_TTL_MS. */
  private labelTxs(): Promise<LabelTx[]> {
    if (this.labelList && Date.now() - this.labelList.at < LABEL_LIST_TTL_MS) return this.labelList.rows;
    const rows = this.fetchLabelTxs();
    this.labelList = { at: Date.now(), rows };
    rows.catch(() => { this.labelList = undefined; });
    return rows;
  }

  private async fetchLabelTxs(): Promise<LabelTx[]> {
    const rows: LabelTx[] = [];
    let page = 1;
    while (true) {
      let current: LabelTx[];
      try {
        current = await this.requestJson<LabelTx[]>(`/metadata/txs/labels/${METADATA_LABEL}?page=${page}&count=${PAGE_SIZE}&order=asc`);
      } catch (err) {
        // Blockfrost answers 404 for a label nobody has used yet: that is an empty registry, not an outage.
        if (err instanceof Error && err.message.includes('HTTP 404')) {
          current = [];
        } else {
          current = await this.requestJson<LabelTx[]>(
            `/tx_by_metalabel?_label=${METADATA_LABEL}&_limit=${PAGE_SIZE}&_offset=${(page - 1) * PAGE_SIZE}`, {}, 'koios',
          );
        }
      }
      rows.push(...current);
      if (current.length < PAGE_SIZE) break;
      page++;
    }
    // Providers may return a page newest-first despite order parameters. Use block/tx
    // coordinates when present; otherwise preserve the provider's requested chain order.
    rows.sort((a, b) => (a.block_height ?? 0) - (b.block_height ?? 0) || (a.tx_index ?? 0) - (b.tx_index ?? 0));
    return rows;
  }

  private txDetails(txId: string): Promise<TxDetails> {
    let details = this.txDetailsCache.get(txId);
    if (!details) {
      details = this.fetchTxDetails(txId);
      this.txDetailsCache.set(txId, details);
      details.catch(() => this.txDetailsCache.delete(txId));
    }
    return details;
  }

  private async fetchTxDetails(txId: string): Promise<TxDetails> {
    try {
      const [entries, utxos, tx] = await Promise.all([
        this.requestJson<Array<{ label: string | number; json_metadata: unknown }>>(`/txs/${txId}/metadata`),
        this.requestJson<TxInputs>(`/txs/${txId}/utxos`),
        this.requestJson<{ block_time?: number }>(`/txs/${txId}`),
      ]);
      const entry = entries.find((candidate) => String(candidate.label) === String(METADATA_LABEL));
      return {
        metadata: entry ? { [String(METADATA_LABEL)]: entry.json_metadata } : undefined,
        inputs: (utxos.inputs ?? []).flatMap((input) => input.address ? [input.address] : []),
        blockTime: tx.block_time ? new Date(tx.block_time * 1000).toISOString() : null,
      };
    } catch {
      const body = (extra: object = {}) => ({
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ _tx_hashes: [txId], ...extra }),
      });
      const [meta, info] = await Promise.all([
        this.requestJson<Array<{ tx_hash: string; metadata: Record<string, unknown> }>>('/tx_metadata', body(), 'koios'),
        this.requestJson<Array<{ tx_hash: string; tx_timestamp?: number; inputs?: AddressInput[] }>>('/tx_info', body({ _inputs: true }), 'koios'),
      ]);
      const tx = info.find((item) => item.tx_hash === txId);
      return {
        metadata: meta.find((item) => item.tx_hash === txId)?.metadata,
        inputs: (tx?.inputs ?? []).flatMap((input) => input.address ? [input.address] : []),
        blockTime: tx?.tx_timestamp ? new Date(tx.tx_timestamp * 1000).toISOString() : null,
      };
    }
  }

  async list(t: string): Promise<ChainRecord[]> {
    const wallets = await this.walletSet();
    const [adminAddress, exporterAddress] = await Promise.all([wallets.admin.getChangeAddress(), wallets.exporter.getChangeAddress()]);
    const rows = await this.labelTxs();
    const chain: ChainRecord[] = [];
    // Details for new transactions are fetched four at a time to stay under provider rate limits.
    for (let i = 0; i < rows.length; i += 4) {
      const page = rows.slice(i, i + 4);
      const fresh = page.some((row) => !this.txDetailsCache.has(row.tx_hash));
      const details = await Promise.all(page.map((row) => this.txDetails(row.tx_hash)));
      for (const [j, d] of details.entries()) {
        const raw = d.metadata?.[String(METADATA_LABEL)] ?? d.metadata;
        const record = decodeRegistryRecord(raw);
        if (!record || record.t !== t) continue;
        chain.push({
          txId: page[j]!.tx_hash, signer: detectSigner(d.inputs, adminAddress, exporterAddress),
          seq: i + j, record, blockTime: d.blockTime,
        });
      }
      if (fresh && i + 4 < rows.length) await this.sleep(250);
    }
    return chain;
  }

  async fetchFresh(types: string[]): Promise<ChainRecord[]> {
    // Force a new label listing so records published since the last sync are visible immediately.
    this.labelList = undefined;
    const groups = await Promise.all(types.map((type) => this.list(type)));
    return groups.flat().sort((a, b) => a.seq - b.seq);
  }
}
