import { chunk64, generateKeyPair, payloadHash, signHash } from '@cop/crypto';
import { describe, expect, it } from 'vitest';
import type { PublicRegistryPort } from '../src/application/ports';
import { syncChainRecords } from '../src/application/registry-snapshot';
import type { CachedChainRecord, Store } from '../src/application/store';

async function sync(batchSigner: string, forge = false) {
  const exporter = await generateKeyPair();
  const stranger = await generateKeyPair();
  const unsigned = { v: 1, t: 'batch', sim: true, bid: 'B-1', exp: 'EXP-SIM-01' };
  const sig = chunk64(await signHash(payloadHash(unsigned), (forge ? stranger : exporter).privateKey));
  const lists: Record<string, unknown[]> = {
    'exp.reg': [{ txId: 'tx-e', seq: 0, signer: 'admin', blockTime: null, record: { v: 1, t: 'exp.reg', sim: true, id: 'EXP-SIM-01', pk: exporter.publicKey } }],
    batch: [{ txId: 'tx-b', seq: 1, signer: batchSigner, blockTime: null, record: { ...unsigned, sig } }],
  };
  let rows: CachedChainRecord[] = [];
  await syncChainRecords(
    { list: async (t: string) => lists[t] ?? [] } as unknown as PublicRegistryPort,
    { replaceChainRecords: async (_types: unknown, next: CachedChainRecord[]) => { rows = next; } } as unknown as Store,
  );
  return Object.fromEntries(rows.map((r) => [r.type, { signerOk: r.signerOk, sigOk: r.sigOk }]));
}

describe('chain reader: exp.reg and batch', () => {
  it('caches both as trusted', async () => {
    expect(await sync('exporter')).toEqual({ 'exp.reg': { signerOk: true, sigOk: true }, batch: { signerOk: true, sigOk: true } });
  });
  it('marks a batch from another wallet', async () => {
    expect((await sync('other')).batch).toEqual({ signerOk: false, sigOk: true });
  });
  it('marks a batch signed with an unregistered key', async () => {
    expect((await sync('exporter', true)).batch).toEqual({ signerOk: true, sigOk: false });
  });
});
