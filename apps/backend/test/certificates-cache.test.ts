import { afterEach, describe, expect, it } from 'vitest';
import { chunk64, payloadHash, signHash } from '@cop/crypto';
import { createTestApp, multipart } from './helpers';
import { validateRegistryRecord } from '../src/infrastructure/cardano/records';
import {
  buildRegistrySnapshot, buildRegistrySnapshotFromCache, SNAPSHOT_RECORD_TYPES, syncChainRecords,
} from '../src/application/registry-snapshot';

/** Real-mode reads (public.chain_records, filled by the chain reader) and the multipart certificate upload. */
type Ctx = Awaited<ReturnType<typeof createTestApp>>;
let t: Ctx;
afterEach(async () => { await t?.close(); });

const base = { holderId: 'EXP-SIM-01', product: 'cinnamon', validFrom: '2026-01-01', validUntil: '2027-12-31' };

async function setup(cardano: 'mock' | 'cached' = 'mock') {
  t = await createTestApp({ cardano });
  const admin = await t.login('admin', 'ADMIN');
  for (const [issuerId, role] of [['EDB-SIM', 'edb'], ['SLSI-SIM', 'slsi']]) {
    const res = await t.app.inject({ method: 'POST', url: '/issuers', headers: admin,
      payload: { issuerId, role, name: `${issuerId} (simulated)`, product: 'cinnamon' } });
    expect(res.statusCode).toBe(201);
  }
  return {
    edb: await t.login('cert_issuer', 'EDB-SIM'),
    slsi: await t.login('cert_issuer', 'SLSI-SIM'),
    exporter: await t.login('exporter', 'EXP-SIM-01'),
  };
}

const entries = <K, V>(m: Map<K, V>) => [...m.entries()].sort(([a], [b]) => String(a).localeCompare(String(b)));

describe('chain_records cache', { timeout: 20_000 }, () => {
  it('writes checked rows and builds the same snapshot as the registry', async () => {
    const { edb, slsi } = await setup();
    const pcc = (await t.issueCertificate(edb, { ...base, type: 'pcc-mark', scope: { kind: 'exporter' } })).json().certId;
    await t.issueCertificate(slsi, { ...base, type: 'slsi-inspection', scope: { kind: 'consignment', batchId: 'CC-2026-001' } });
    await t.app.inject({ method: 'POST', url: `/certificates/${pcc}/status`, headers: edb, payload: { status: 'revoked' } });
    // The real Cardano adapter only publishes records that pass its whitelist; the mock does not check.
    for (const { record } of t.registry.records) expect(validateRegistryRecord(record), String(record.t)).toEqual(record);
    // Untrusted records: a registration not signed by the admin wallet, and a fingerprint with a bad signature.
    await t.registry.publish({ v: 1, t: 'iss.reg', sim: true, id: 'FAKE', role: 'edb', prod: 'cinnamon', name: 'x', pk: 'ab'.repeat(32), kh: 'x' }, 'other');
    await t.registry.publish({ v: 1, t: 'cert.fp', sim: true, cid: 'PCC-FAKE', iss: 'EDB-SIM', dfp: '0'.repeat(64), pfp: '0'.repeat(64), sig: ['00'] }, 'backend');

    expect(await syncChainRecords(t.registry, t.store)).toBe(7);

    const rows = await t.store.listChainRecords(SNAPSHOT_RECORD_TYPES);
    expect(rows.map((r) => [r.type, r.signerOk, r.sigOk])).toEqual([
      ['iss.reg', true, true], ['iss.reg', true, true], ['cert.fp', true, true], ['cert.fp', true, true],
      ['cert.st', true, true], ['iss.reg', false, true], ['cert.fp', true, false],
    ]);
    expect(rows.every((r) => r.blockTime instanceof Date)).toBe(true);

    const fromRegistry = await buildRegistrySnapshot(t.registry);
    const fromCache = await buildRegistrySnapshotFromCache(t.store);
    expect(entries(fromCache.issuers)).toEqual(entries(fromRegistry.issuers));
    expect(entries(fromCache.fingerprints)).toEqual(entries(fromRegistry.fingerprints));
    expect(entries(fromCache.certStatus)).toEqual(entries(fromRegistry.certStatus));
    expect(fromCache.issuers.has('FAKE')).toBe(false);
    expect(fromCache.fingerprints.has('PCC-FAKE')).toBe(false);
    expect(fromCache.certStatus.get(pcc)).toBe('revoked');
  });

  it('re-syncing is idempotent and drops rows that are no longer on chain', async () => {
    const { edb } = await setup();
    await t.issueCertificate(edb, { ...base, type: 'pcc-mark', scope: { kind: 'exporter' } });
    await syncChainRecords(t.registry, t.store);
    await syncChainRecords(t.registry, t.store);
    expect(await t.store.listChainRecords(SNAPSHOT_RECORD_TYPES)).toHaveLength(3);

    t.registry.records.splice(t.registry.records.findIndex((r) => r.record.t === 'cert.fp'), 1); // rolled back
    await new Promise((r) => setTimeout(r, 5));
    await syncChainRecords(t.registry, t.store);
    expect((await t.store.listChainRecords(SNAPSHOT_RECORD_TYPES)).map((r) => r.type)).toEqual(['iss.reg', 'iss.reg']);
  });

  it('in real mode, verification reads the cache, so it sees chain changes only after a sync', async () => {
    const { edb, exporter } = await setup('cached');
    const verify = async (certId: string) => {
      const res = await t.app.inject({ method: 'POST', url: '/certificates/verify', headers: exporter,
        payload: { certIds: [certId], exporterId: 'EXP-SIM-01', product: 'cinnamon' } });
      expect(res.statusCode).toBe(200);
      return (res.json() as { certId?: string; reasonCode: string }[]).map((c) => c.reasonCode);
    };
    const pcc = (await t.issueCertificate(edb, { ...base, type: 'pcc-mark', scope: { kind: 'exporter' } })).json().certId;

    await syncChainRecords(t.registry, t.store);
    expect(await verify(pcc)).toContain('CERT_OK');

    await t.app.inject({ method: 'POST', url: `/certificates/${pcc}/status`, headers: edb, payload: { status: 'revoked' } });
    expect(await verify(pcc)).toContain('CERT_OK'); // the cache has not caught up yet
    await syncChainRecords(t.registry, t.store);
    expect(await verify(pcc)).toContain('CERT_REVOKED');
  });

  it("ignores a cert.st signed by a different issuer than the certificate's", async () => {
    const { edb } = await setup();
    const pcc = (await t.issueCertificate(edb, { ...base, type: 'pcc-mark', scope: { kind: 'exporter' } })).json().certId;
    const forged = { cid: pcc, st: 'revoked', d: '2026-12-10' };
    const sig = await signHash(payloadHash(forged), t.keyStore.get('ed25519.issuer.SLSI-SIM.private'));
    await t.registry.publish({ v: 1, t: 'cert.st', sim: true, ...forged, sig: chunk64(sig) }, 'backend');

    await syncChainRecords(t.registry, t.store);
    const row = (await t.store.listChainRecords(['cert.st']))[0]!;
    expect([row.signerOk, row.sigOk]).toEqual([true, false]);
    expect((await buildRegistrySnapshotFromCache(t.store)).certStatus.has(pcc)).toBe(false);
  });
});

describe('POST /certificates (multipart)', { timeout: 20_000 }, () => {
  const fields = { ...base, type: 'pcc-mark', scope: { kind: 'exporter' } };

  it('stores the uploaded PDF and its path, and fingerprints exactly those bytes', async () => {
    const { edb } = await setup();
    const res = await t.issueCertificate(edb, fields, '%PDF-1.7 real upload');
    expect(res.statusCode).toBe(201);
    const { certId, documentSha256 } = res.json();
    expect(Buffer.from(t.documents.files.get(certId)!).toString()).toBe('%PDF-1.7 real upload');
    expect((await t.store.findCertificate(certId))?.documentPath).toBe(`memory:${certId}`);
    expect(t.registry.records.find((r) => r.record.cid === certId)?.record.dfp).toBe(documentSha256);
  });

  it('refuses a request without a file (400) and publishes nothing', async () => {
    const { edb } = await setup();
    const before = t.registry.records.length;
    const res = await t.issueCertificate(edb, fields, null);
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('VALIDATION');
    expect(t.registry.records.length).toBe(before);
  });

  it('refuses a file that is not a PDF, bad scope JSON and the old JSON body', async () => {
    const { edb } = await setup();
    expect((await t.issueCertificate(edb, fields, 'hello')).statusCode).toBe(400);

    const badScope = multipart({ ...base, type: 'pcc-mark', scope: '{not json' }, { name: 'c.pdf', content: '%PDF-1.4' });
    const res = await t.app.inject({ method: 'POST', url: '/certificates', headers: { ...edb, ...badScope.headers }, payload: badScope.payload });
    expect(res.statusCode).toBe(400);

    const json = await t.app.inject({ method: 'POST', url: '/certificates', headers: edb,
      payload: { ...fields, documentBase64: Buffer.from('%PDF-1.4').toString('base64') } });
    expect(json.statusCode).toBeGreaterThanOrEqual(400);
    expect(json.statusCode).toBeLessThan(500);
  });
});
