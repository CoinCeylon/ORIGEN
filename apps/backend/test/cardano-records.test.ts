import { describe, expect, it } from 'vitest';
import { decodeRegistryRecord, toCardanoMetadata, issuerRegistrationRecord, issuerStatusRecord, certificateFingerprintRecord, certificateStatusRecord, credentialRevocationRecord, batchRecord, totalsRecord } from '../src/infrastructure/cardano/records';

const sig = 'ab'.repeat(64);
const records = [
  ['iss.reg', issuerRegistrationRecord, { id: 'iss-1', role: 'gi', prod: 'cinnamon', name: 'Simulated GI', pk: '11'.repeat(32), kh: 'compact-key-hash' }],
  ['iss.st', issuerStatusRecord, { id: 'iss-1', st: 'active', d: 'approved' }],
  ['cert.fp', certificateFingerprintRecord, { cid: 'cert-1', typ: 'pcc-mark', iss: 'iss-1', holder: 'holder-1', prod: 'cinnamon', scope: 'export', from: '2026-01-01', to: '2027-01-01', dfp: '22'.repeat(32), pfp: '33'.repeat(32), sig }],
  ['cert.st', certificateStatusRecord, { cid: 'cert-1', st: 'active', d: 'reviewed', sig }],
  ['cred.rev', credentialRevocationRecord, { rc: 'revocation-code', iss: 'iss-1', d: 'withdrawn', sig }],
  ['batch', batchRecord, { bid: 'batch-1', prod: 'cinnamon', wkg: 1000, dist: ['Galle', 'Matara'], pc: 8, shp: 7500, fp: '44'.repeat(32), mn: { c: 'contract-address', tx: 'midnight-tx' }, certs: [{ typ: 'pcc-mark', cid: 'cert-1', res: 'valid' }], exp: 'EXP-SIM-01', sig }],
  ['tot', totalsRecord, { prod: 'cinnamon', yr: 2026, capKg: 100000, provenKg: 2500, d: 'annual total' }],
] as const;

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

  it.each(records)('%s rejects extra input fields', (_type, build, input) => {
    expect(() => build({ ...input, unapproved: 'must not be published' } as never)).toThrow();
  });

  it.each(records)('%s chunks long scalar strings into metadata-sized pieces', (_type, build, input) => {
    const longText = 'x'.repeat(150);
    const source = { ...input } as Record<string, unknown>;
    if ('name' in source) source.name = longText;
    else if ('d' in source) source.d = longText;
    else if ('scope' in source) source.scope = longText;
    else if ('bid' in source) source.bid = longText;
    else if ('prod' in source) source.prod = longText;
    const record = build(source as never);
    const stringFields = Object.values(record).flatMap((value) => Array.isArray(value) ? value : [value]).filter((value): value is string => typeof value === 'string');
    expect(stringFields.every((value) => Buffer.byteLength(value, 'utf8') <= 64)).toBe(true);
    expect(decodeRegistryRecord(record)).toBeTruthy();
  });
});
