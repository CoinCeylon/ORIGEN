import { payloadHash, unchunk, verifyHash } from '@cop/crypto';
import type { RegistrySnapshot } from '../domain/certificate-rules';
import type { ChainRecord, PublicRegistryPort } from './ports';
import type { CachedChainRecord, Store } from './store';

/** The record types a registry snapshot is built from, in the order they must be applied. */
export const SNAPSHOT_RECORD_TYPES = ['iss.reg', 'iss.st', 'cert.fp', 'cert.st'] as const;

/** A chain record plus the two trust checks of design §8.2. */
export type CheckedRecord = ChainRecord & { signerOk: boolean; sigOk: boolean };

/**
 * Decides which records a stranger could trust (design §8.2): registry records (iss.*) must be signed
 * by the admin wallet, certificate records (cert.*) must carry a valid Ed25519 signature from their
 * issuer's registered key. A cert.st names no issuer: it must be signed by the issuer of the trusted
 * cert.fp for the same certificate, so one issuer can never change another's certificate.
 * signerOk is about the Cardano wallet, sigOk about the payload signature.
 */
export async function checkRecords(registry: PublicRegistryPort): Promise<CheckedRecord[]> {
  const [regs, sts, fps, certSts] = await Promise.all([
    registry.list('iss.reg'), registry.list('iss.st'), registry.list('cert.fp'), registry.list('cert.st'),
  ]);

  // Issuer keys come only from admin-signed registrations; a later registration replaces an earlier one.
  const keys = new Map<string, string>();
  for (const { record: r, signer } of regs) if (signer === 'admin') keys.set(String(r.id), String(r.pk));

  const signedBy = async (r: ChainRecord['record'], signedHash: string, issuerId: unknown) => {
    const pk = keys.get(String(issuerId));
    return Boolean(pk && (await verifyHash(unchunk(r.sig as string[]), signedHash, pk)));
  };

  const checkedFps = await Promise.all(fps.map(async (c) => ({
    ...c, signerOk: true, sigOk: await signedBy(c.record, String(c.record.pfp), c.record.iss),
  })));
  const certIssuer = new Map<string, unknown>();
  for (const c of checkedFps) if (c.sigOk && !certIssuer.has(String(c.record.cid))) certIssuer.set(String(c.record.cid), c.record.iss);

  return [
    ...regs.map((c) => ({ ...c, signerOk: c.signer === 'admin', sigOk: true })),
    ...sts.map((c) => ({ ...c, signerOk: c.signer === 'admin', sigOk: true })),
    ...checkedFps,
    ...await Promise.all(certSts.map(async (c) => ({
      ...c, signerOk: true,
      sigOk: await signedBy(c.record, payloadHash({ cid: c.record.cid, st: c.record.st, d: c.record.d }), certIssuer.get(String(c.record.cid))),
    }))),
  ];
}

/** Folds trusted records into a snapshot: types in SNAPSHOT_RECORD_TYPES order, chain order (seq) within a type. */
function foldSnapshot(records: Array<Pick<CheckedRecord, 'seq' | 'record' | 'signerOk' | 'sigOk'>>): RegistrySnapshot {
  const snap: RegistrySnapshot = { issuers: new Map(), fingerprints: new Map(), certStatus: new Map() };
  const rank = (t: unknown) => SNAPSHOT_RECORD_TYPES.indexOf(t as (typeof SNAPSHOT_RECORD_TYPES)[number]);
  const trusted = records
    .filter((c) => c.signerOk && c.sigOk && rank(c.record.t) >= 0)
    .sort((a, b) => rank(a.record.t) - rank(b.record.t) || a.seq - b.seq);

  for (const { record: r } of trusted) {
    if (r.t === 'iss.reg') {
      snap.issuers.set(String(r.id), { role: String(r.role), publicKey: String(r.pk), status: 'active' });
    } else if (r.t === 'iss.st') {
      const iss = snap.issuers.get(String(r.id));
      if (iss) iss.status = r.st === 'suspended' ? 'suspended' : 'active';
    } else if (r.t === 'cert.fp') {
      snap.fingerprints.set(String(r.cid), { dfp: String(r.dfp), pfp: String(r.pfp) });
    } else if (r.t === 'cert.st') {
      snap.certStatus.set(String(r.cid), r.st as 'active' | 'revoked' | 'suspended');
    }
  }
  return snap;
}

/** Snapshot read straight from the registry (mock mode). */
export async function buildRegistrySnapshot(registry: PublicRegistryPort): Promise<RegistrySnapshot> {
  return foldSnapshot(await checkRecords(registry));
}

/** Snapshot read from the public.chain_records cache that the chain reader fills (real mode). */
export async function buildRegistrySnapshotFromCache(store: Store): Promise<RegistrySnapshot> {
  return foldSnapshot((await store.listChainRecords(SNAPSHOT_RECORD_TYPES)).map((row) => ({
    seq: row.idx, record: row.payload, signerOk: row.signerOk, sigOk: row.sigOk,
  })));
}

/**
 * Reads every snapshot record type from the registry, checks it and upserts it into the cache.
 * Rows that are no longer on chain (rollback, provider re-ordering) are removed.
 */
export async function syncChainRecords(registry: PublicRegistryPort, store: Store): Promise<number> {
  const rows: CachedChainRecord[] = (await checkRecords(registry)).map((c) => ({
    txHash: c.txId, idx: c.seq, type: String(c.record.t), payload: c.record,
    signerOk: c.signerOk, sigOk: c.sigOk, blockTime: c.blockTime ? new Date(c.blockTime) : null,
  }));
  await store.replaceChainRecords(SNAPSHOT_RECORD_TYPES, rows);
  return rows.length;
}
