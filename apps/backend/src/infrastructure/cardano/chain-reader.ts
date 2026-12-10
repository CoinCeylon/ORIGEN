import { payloadHash, unchunk, verifyHash } from '@cop/crypto';
import type { PublicRegistryPort } from '../../application/ports';
import type { Db } from '../db/drizzle-store';
import { chainRecords } from '../db/schema';
import { cardanoRecordTypes } from './records';

export async function syncChainRecords(registry: PublicRegistryPort, db: Db): Promise<void> {
  const issuers = new Map<string, { publicKey: string }>();

  const regRecords = await registry.list('iss.reg');
  for (const { txId, seq, signer, record } of regRecords) {
    const signerOk = signer === 'admin';
    if (signerOk) {
      issuers.set(String(record.id), { publicKey: String(record.pk) });
    }
    await db
      .insert(chainRecords)
      .values({
        txHash: txId,
        idx: seq,
        type: 'iss.reg',
        payload: record,
        signerOk,
        sigOk: true,
        fetchedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [chainRecords.txHash, chainRecords.idx],
        set: { payload: record, signerOk, sigOk: true, fetchedAt: new Date() },
      });
  }

  for (const type of cardanoRecordTypes) {
    if (type === 'iss.reg') continue;
    const rows = await registry.list(type);
    for (const { txId, seq, signer, record } of rows) {
      let signerOk = true;
      let sigOk = true;

      if (type === 'iss.st') {
        signerOk = signer === 'admin';
      } else if (type === 'cert.fp') {
        const iss = issuers.get(String(record.iss));
        sigOk = Boolean(iss && (await verifyHash(unchunk(record.sig as string[]), String(record.pfp), iss.publicKey)));
      } else if (type === 'cert.st') {
        const iss = issuers.get(String(record.iss));
        const signed = payloadHash({ cid: record.cid, st: record.st, d: record.d });
        sigOk = Boolean(iss && (await verifyHash(unchunk(record.sig as string[]), signed, iss.publicKey)));
      }

      await db
        .insert(chainRecords)
        .values({
          txHash: txId,
          idx: seq,
          type,
          payload: record,
          signerOk,
          sigOk,
          fetchedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [chainRecords.txHash, chainRecords.idx],
          set: { payload: record, signerOk, sigOk, fetchedAt: new Date() },
        });
    }
  }
}

export function startChainReader(registry: PublicRegistryPort, db: Db, intervalMs = 20_000): () => void {
  const runSync = async () => {
    try {
      await syncChainRecords(registry, db);
    } catch (err) {
      console.warn('[chain-reader] sync failed:', err instanceof Error ? err.message : err);
    }
  };

  void runSync();
  const timer = setInterval(() => {
    void runSync();
  }, intervalMs);
  return () => clearInterval(timer);
}