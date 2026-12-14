import { chunk64, generateKeyPair, payloadHash, signHash, unchunk, verifyHash } from '@cop/crypto';
import { describe, expect, it } from 'vitest';
import { proveAndPublish } from '../src/application/batches';
import type { Deps } from '../src/application/deps';
import { ensureExporter } from '../src/application/exporters';
import { verifyBatch } from '../src/application/verify-batch';
import { decodeRegistryRecord, toCardanoMetadata, validateRegistryRecord } from '../src/infrastructure/cardano/records';
import type { ChainTxRow } from '../src/application/store';

type Published = { record: Record<string, unknown>; signer: string };

/** Only what these three use cases touch. */
function setup() {
  const published: Published[] = [];
  const keys = new Map<string, string>([
    ['compact.issuer.gi', '11'.repeat(32)],
    ['compact.collector', '22'.repeat(32)],
    ['compact.exporter', '44'.repeat(32)],
  ]);
  const batch: Record<string, unknown> = {
    id: 'CC-2026-001', exporterId: 'EXP-SIM-01', product: 'cinnamon', weightG: 1_000_000, lossBp: 500, status: 'proving',
    batchIdHash: '11'.repeat(32), certResultsHash: '22'.repeat(32), checks: [],
    claims: { districts: ['Galle'], producerCount: 1, smallholderShareBp: 10000, giBacked: true },
  };
  const chainTxs = new Map<string, ChainTxRow>();
  const deps = {
    keyStore: {
      has: (k: string) => keys.has(k),
      get: (k: string) => keys.get(k)!,
      setMany: async (values: Record<string, string>) => { for (const [k, v] of Object.entries(values)) keys.set(k, v); },
    },
    store: {
      findExporter: async () => null,
      insertExporter: async () => {},
      findBatch: async () => batch,
      updateBatch: async () => {},
      batchLinks: async () => [{ deliveryId: 'D-1' }],
      findDelivery: async () => ({
        id: 'D-1', producerCode: 'P-001', collectorId: 'COL-1', grams: 1_100_000, deliveryDate: '2026-12-01',
        status: 'confirmed', deliverySecret: '33'.repeat(32), leafIndex: 0,
      }),
      findProducer: async () => ({
        producerCode: 'P-001', product: 'cinnamon', producerKey: 'k', districtId: 1, capacityG: 2_000_000,
        giEligible: true, smallholder: true, periodYear: 2026, issuerId: 'GI-SIM',
        growerPk: '55'.repeat(32), credSalt: '66'.repeat(32), leafIndex: 0, revoked: false,
      }),
      purchaser: async () => 'EXP-SIM-01',
      batchOfDelivery: async () => 'CC-2026-001',
      setNullifier: async () => {},
      batchCertificateIds: async () => [],
      releaseDeliveries: async () => {},
      async beginChainTx(input: Pick<ChainTxRow, 'chain' | 'kind' | 'idempotencyKey'>) {
        const existing = chainTxs.get(input.idempotencyKey);
        if (existing?.status === 'failed') {
          const restarted = { ...existing, status: 'submitted' as const, attempts: existing.attempts + 1, lastError: null };
          chainTxs.set(input.idempotencyKey, restarted);
          return { row: restarted, started: true };
        }
        if (existing) return { row: existing, started: false };
        const row: ChainTxRow = { id: input.idempotencyKey, ...input, status: 'submitted', txHash: null,
          attempts: 1, lastError: null, result: null, createdAt: new Date(), updatedAt: new Date() };
        chainTxs.set(input.idempotencyKey, row);
        return { row, started: true };
      },
      async findChainTx(key: string) { return chainTxs.get(key) ?? null; },
      async updateChainTx(key: string, patch: Partial<Pick<ChainTxRow, 'status' | 'txHash' | 'lastError' | 'result'>>) {
        const row = chainTxs.get(key);
        if (row) chainTxs.set(key, { ...row, ...patch, updatedAt: new Date() });
      },
    },
    ports: {
      origin: { contractAddress: 'c'.repeat(68), createBatch: async () => ({ txId: 'd'.repeat(72) }) },
      registry: {
        publish: async (record: Published['record'], signer: string) => {
          published.push({ record, signer });
          return { txId: `tx-${published.length}` };
        },
      },
    },
  };
  return { deps: deps as unknown as Deps, published, batch };
}

describe('records published by the batch flow', () => {
  it('pass the whitelist and keep a valid exporter signature after a ledger round trip', async () => {
    const { deps, published, batch } = setup();
    await proveAndPublish(deps, 'CC-2026-001');

    expect(batch.status).toBe('published');
    expect(published.map((p) => [p.record.t, p.signer])).toEqual([['exp.reg', 'admin'], ['batch', 'exporter']]);
    for (const { record } of published) expect(validateRegistryRecord(record)).not.toBeNull();

    const [exporter, read] = published.map((p) => decodeRegistryRecord(toCardanoMetadata(p.record as never)) as Record<string, unknown>);
    const { sig, ...unsigned } = read!;
    expect(await verifyHash(unchunk(sig as string[]), payloadHash(unsigned), String(exporter!.pk))).toBe(true);
  });

  it('publishes exp.reg with only the public key', async () => {
    const { deps, published } = setup();
    await ensureExporter(deps, 'EXP-SIM-01');
    expect(Object.keys(published[0]!.record).sort()).toEqual(['id', 'pk', 'sim', 't', 'v']);
  });
});

describe('A15: batch record signer', () => {
  async function verify(signer: string, forge = false) {
    const exporter = await generateKeyPair();
    const stranger = await generateKeyPair();
    const unsigned = { v: 1, t: 'batch', sim: true, bid: 'B-1', fp: '44'.repeat(32), exp: 'EXP-SIM-01', wg: 1000, dist: [], pc: 1, shp: 0, gi: false, mn: { c: 'c', tx: 't' } };
    const sig = chunk64(await signHash(payloadHash(unsigned), (forge ? stranger : exporter).privateKey));
    const lists: Record<string, unknown[]> = {
      batch: [{ record: { ...unsigned, sig }, signer, txId: 'tx-b' }],
      'exp.reg': [{ record: { t: 'exp.reg', id: 'EXP-SIM-01', pk: exporter.publicKey }, signer: 'admin', txId: 'tx-e' }],
    };
    const deps = {
      ports: { registry: {
        list: async (t: string) => lists[t],
        fetchFresh: async (types: string[]) => types.flatMap((t) => lists[t] ?? []),
      }, origin: { readBatch: async () => ({ fingerprint: unsigned.fp }) } },
      store: { findBatch: async () => null },
    } as unknown as Deps;
    return (await verifyBatch(deps, 'B-1')).checks[0]!.reasonCode;
  }

  it('accepts the exporter wallet and key', async () => {
    expect(await verify('exporter')).toBe('BATCH_OK');
  });
  it('rejects a record sent from a non-exporter wallet, even with a good signature', async () => {
    expect(await verify('admin')).toBe('CARDANO_RECORD_MISMATCH');
  });
  it('rejects a record signed with an unregistered key', async () => {
    expect(await verify('exporter', true)).toBe('CARDANO_RECORD_MISMATCH');
  });
});
