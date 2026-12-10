import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp } from './helpers';

const t = await createTestApp();
afterAll(t.close);

let admin: Record<string, string>, edb: Record<string, string>, slsi: Record<string, string>, exporter: Record<string, string>;

function buildMultipart(fields: Record<string, string>, file?: { name: string; content: string }) {
  const boundary = '----CopTestBoundary7MA4YWxkTrZu0gW';
  const chunks: string[] = [];

  for (const [key, value] of Object.entries(fields)) {
    chunks.push(
      `--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`,
    );
  }
  if (file) {
    chunks.push(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${file.name}"\r\nContent-Type: application/pdf\r\n\r\n${file.content}\r\n`,
    );
  }
  chunks.push(`--${boundary}--\r\n`);

  return {
    payload: Buffer.from(chunks.join(''), 'utf8'),
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
  };
}

const issue = async (headers: Record<string, string>, body: Record<string, unknown>) => {
  const { scope, ...rest } = body;
  const fields: Record<string, string> = {
    holderId: 'EXP-SIM-01',
    product: 'cinnamon',
    validFrom: '2026-01-01',
    validUntil: '2027-12-31',
    ...Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, String(v)])),
    ...(scope ? { scope: JSON.stringify(scope) } : {}),
  };
  const mp = buildMultipart(fields, { name: 'cert.pdf', content: `%PDF-1.4 ${JSON.stringify(body)}` });
  const res = await t.app.inject({
    method: 'POST',
    url: '/certificates',
    headers: { ...headers, ...mp.headers },
    payload: mp.payload,
  });
  expect(res.statusCode).toBe(201);
  return res.json().certId as string;
};
const pcc = (extra: Record<string, unknown> = {}) => issue(edb, { type: 'pcc-mark', scope: { kind: 'exporter' }, ...extra });
const inspection = (extra: Record<string, unknown> = {}) =>
  issue(slsi, { type: 'slsi-inspection', scope: { kind: 'consignment', batchId: 'CC-2026-001' }, ...extra });

const verify = async (certIds: string[], ctx: Record<string, unknown> = {}) => {
  const res = await t.app.inject({ method: 'POST', url: '/certificates/verify', headers: exporter,
    payload: { certIds, exporterId: 'EXP-SIM-01', product: 'cinnamon', batchId: 'CC-2026-001', ...ctx } });
  expect(res.statusCode).toBe(200);
  return res.json() as { state: string; reasonCode: string }[];
};
const codes = (r: { reasonCode: string }[]) => r.map((c) => c.reasonCode);

beforeAll(async () => {
  admin = await t.login('admin', 'ADMIN');
  edb = await t.login('cert_issuer', 'EDB-SIM');
  slsi = await t.login('cert_issuer', 'SLSI-SIM');
  exporter = await t.login('exporter', 'EXP-SIM-01');
  for (const [issuerId, role] of [['EDB-SIM', 'edb'], ['SLSI-SIM', 'slsi'], ['EDB-SIM-2', 'edb']]) {
    const res = await t.app.inject({ method: 'POST', url: '/issuers', headers: admin,
      payload: { issuerId, role, name: `${issuerId} (simulated)`, product: 'cinnamon' } });
    expect(res.statusCode).toBe(201);
  }
});

describe('issue certificates (13.4)', () => {
  it('publishes a fingerprint, not the document, on Cardano', async () => {
    const id = await pcc();
    const fp = t.registry.records.find((r) => r.record.t === 'cert.fp' && r.record.cid === id)!;
    expect(fp.record.dfp).toMatch(/^[0-9a-f]{64}$/);
    expect(fp.record).not.toHaveProperty('documentBase64');
    expect((fp.record.sig as string[]).every((s) => s.length <= 64)).toBe(true);
  });

  it('an SLSI issuer cannot issue a PCC mark', async () => {
    const mp = buildMultipart({
      type: 'pcc-mark',
      holderId: 'EXP-SIM-01',
      product: 'cinnamon',
      scope: JSON.stringify({ kind: 'exporter' }),
      validFrom: '2026-01-01',
      validUntil: '2027-12-31',
    }, { name: 'x.pdf', content: '%PDF-1.4 x' });
    const res = await t.app.inject({
      method: 'POST',
      url: '/certificates',
      headers: { ...slsi, ...mp.headers },
      payload: mp.payload,
    });
    expect(res.statusCode).toBe(422);
  });
});

describe('rule engine', () => {
  it('happy path: PCC + inspection for this batch -> both valid', async () => {
    const r = await verify([await pcc(), await inspection()]);
    expect(r.map((c) => c.state)).toEqual(['valid', 'valid']);
  });

  it('missing inspection -> insufficient_evidence / CERT_MISSING', async () => {
    const r = await verify([await pcc()]);
    expect(r[1]).toMatchObject({ state: 'insufficient_evidence', reasonCode: 'CERT_MISSING' });
  });

  it('A7: one byte of the PDF changed after publishing -> CERT_TAMPERED', async () => {
    const id = await inspection();
    const file = t.documents.files.get(id)!;
    file[file.length - 1]! ^= 1;
    expect(codes(await verify([await pcc(), id]))[1]).toBe('CERT_TAMPERED');
  });

  it('A8: holder edited in our database -> CERT_TAMPERED (Cardano fingerprint disagrees)', async () => {
    const id = await pcc({ holderId: 'EXP-OTHER' });
    await t.store.updateCertificate(id, { holderId: 'EXP-SIM-01' });
    expect(codes(await verify([id, await inspection()]))[0]).toBe('CERT_TAMPERED');
  });

  it('A9: expired PCC -> expired / CERT_EXPIRED', async () => {
    const r = await verify([await pcc({ validFrom: '2025-01-01', validUntil: '2025-12-31' }), await inspection()]);
    expect(r[0]).toMatchObject({ state: 'expired', reasonCode: 'CERT_EXPIRED' });
  });

  it('A10: revoked inspection -> revoked / CERT_REVOKED', async () => {
    const id = await inspection();
    await t.app.inject({ method: 'POST', url: `/certificates/${id}/status`, headers: slsi, payload: { status: 'revoked' } });
    expect((await verify([await pcc(), id]))[1]).toMatchObject({ state: 'revoked', reasonCode: 'CERT_REVOKED' });
  });

  it('A11: issuer suspended after issuing -> ISSUER_SUSPENDED', async () => {
    const edb2 = await t.login('cert_issuer', 'EDB-SIM-2');
    const id = await issue(edb2, { type: 'pcc-mark', scope: { kind: 'exporter' } });
    await t.app.inject({ method: 'POST', url: '/issuers/EDB-SIM-2/status', headers: admin, payload: { status: 'suspended' } });
    expect(codes(await verify([id, await inspection()]))[0]).toBe('ISSUER_SUSPENDED');
  });

  it("A12: another exporter's licence -> not_applicable / SCOPE_HOLDER_MISMATCH", async () => {
    const r = await verify([await pcc({ holderId: 'EXP-OTHER' }), await inspection()]);
    expect(r[0]).toMatchObject({ state: 'not_applicable', reasonCode: 'SCOPE_HOLDER_MISMATCH' });
  });

  it('A13: pepper certificate on a cinnamon batch -> SCOPE_PRODUCT_MISMATCH', async () => {
    expect(codes(await verify([await pcc({ product: 'pepper' }), await inspection()]))[0]).toBe('SCOPE_PRODUCT_MISMATCH');
  });

  it('A14: SLSI inspection for batch 002 used on batch 001 -> SCOPE_BATCH_MISMATCH', async () => {
    const other = await inspection({ scope: { kind: 'consignment', batchId: 'CC-2026-002' } });
    expect(codes(await verify([await pcc(), other]))[1]).toBe('SCOPE_BATCH_MISMATCH');
  });

  it('one bad + one good certificate for the same requirement -> the good one counts', async () => {
    const r = await verify([await pcc({ holderId: 'EXP-OTHER' }), await pcc(), await inspection()]);
    expect(r[0]!.state).toBe('valid');
  });
});