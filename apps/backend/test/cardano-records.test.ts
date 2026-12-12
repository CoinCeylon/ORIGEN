import { describe, expect, it } from 'vitest';
import { decodeRegistryRecord, toCardanoMetadata, validateRegistryRecord, issuerRegistrationRecord, issuerStatusRecord, exporterRegistrationRecord, certificateFingerprintRecord, certificateStatusRecord, credentialRevocationRecord, batchRecord, totalsRecord } from '../src/infrastructure/cardano/records';

const sig = 'ab'.repeat(64);
const batch = { bid: 'batch-1', prod: 'cinnamon', wg: 1_000_000, dist: ['Galle', 'Matara'], pc: 8, shp: 7500, gi: true, fp: '44'.repeat(32), mn: { c: 'contract-address', tx: 'midnight-tx' }, certs: [{ typ: 'pcc-mark', cid: 'cert-1', res: 'valid' }], exp: 'EXP-SIM-01', sig };
const records = [
  ['iss.reg', issuerRegistrationRecord, { id: 'iss-1', role: 'gi', prod: 'cinnamon', name: 'Simulated GI', pk: '11'.repeat(32), kh: 'compact-key-hash' }],
  ['iss.st', issuerStatusRecord, { id: 'iss-1', st: 'active', d: 'approved' }],
  ['exp.reg', exporterRegistrationRecord, { id: 'EXP-SIM-01', pk: '55'.repeat(32) }],
  ['cert.fp', certificateFingerprintRecord, { cid: 'cert-1', typ: 'pcc-mark', iss: 'iss-1', holder: 'holder-1', prod: 'cinnamon', scope: 'export', from: '2026-01-01', to: '2027-01-01', dfp: '22'.repeat(32), pfp: '33'.repeat(32), sig }],
  ['cert.st', certificateStatusRecord, { cid: 'cert-1', st: 'active', d: 'reviewed', sig }],
  ['cred.rev', credentialRevocationRecord, { rc: 'revocation-code', iss: 'iss-1', d: 'withdrawn', sig }],
  ['batch', batchRecord, batch],
  ['tot', totalsRecord, { prod: 'cinnamon', yr: 2026, capKg: 100000, provenKg: 2500, d: 'annual total' }],
] as const;

/** Every metadata string, however deeply nested. */
function strings(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (value && typeof value === 'object') return Object.values(value).flatMap(strings);
  return [];
}

describe('Cardano record whitelists', () => {
  it.each(records)('%s adds the standard metadata header and round-trips chunked fields', (type, build, input) => {
    const record = build(input as never);
    expect(record).toMatchObject({ v: 1, t: type, sim: true });
    expect(decodeRegistryRecord(record)).toEqual(record);
  });

  it('encodes the simulated flag as a ledger-safe integer and decodes it back', () => {
    const record = issuerRegistrationRecord(records[0][2]);
    const wire = toCardanoMetadata(record);
    expect(wire.sim).toBe(1);
    expect(decodeRegistryRecord(wire)?.sim).toBe(true);
  });

  it.each([true, false])('batch keeps gi=%s as a boolean through the ledger encoding', (gi) => {
    const wire = toCardanoMetadata(batchRecord({ ...batch, gi }));
    expect(wire).toMatchObject({ sim: 1, gi: gi ? 1 : 0 });
    expect(decodeRegistryRecord(wire)).toMatchObject({ sim: true, gi });
  });

  it('batch chunks long nested values to 64 bytes, splits the signature, and rejoins the values', () => {
    const long = 'f'.repeat(72);
    const record = batchRecord({ ...batch, mn: { c: long, tx: long }, certs: [{ typ: 'pcc-mark', cid: long, res: 'valid' }] });
    expect(strings(record).every((s) => Buffer.byteLength(s, 'utf8') <= 64)).toBe(true);
    expect(record.sig).toEqual(['ab'.repeat(32), 'ab'.repeat(32)]);
    expect(decodeRegistryRecord(toCardanoMetadata(record))).toMatchObject({ mn: { c: long, tx: long }, certs: [{ cid: long }] });
  });

  it.each(records)('%s rejects extra input fields', (_type, build, input) => {
    expect(() => build({ ...input, unapproved: 'must not be published' } as never)).toThrow();
  });

  it.each([
    ['producerCode', { producerCode: 'P-001' }],
    ['grams', { grams: 2500 }],
    ['deliveries', { deliveries: [{ grams: 2500 }] }],
    ['producerCode inside certs', { certs: [{ typ: 'pcc-mark', cid: 'cert-1', res: 'valid', producerCode: 'P-001' }] }],
    ['grams inside mn', { mn: { c: 'contract-address', tx: 'midnight-tx', grams: 2500 } }],
  ])('rejects a batch carrying %s, both when building and when reading', (_name, extra) => {
    expect(() => batchRecord({ ...batch, ...extra } as never)).toThrow();
    expect(validateRegistryRecord({ ...batchRecord(batch), ...extra })).toBeNull();
  });

  it.each(records)('%s chunks long scalar strings into metadata-sized pieces', (type, build, input) => {
    const source = { ...input } as Record<string, unknown>;
    const key = ['name', 'd', 'scope', 'bid', 'id', 'prod'].find((k) => k in source)!;
    source[key] = 'x'.repeat(150);
    const record = build(source as never);
    expect(strings(record).every((s) => Buffer.byteLength(s, 'utf8') <= 64)).toBe(true);
    expect(decodeRegistryRecord(record), type).toBeTruthy();
  });
});
