import { z } from 'zod';
import { chunk64 } from '@cop/crypto';
import type { RegistryRecord } from '../../application/ports';

const text = z.string().min(1);
const sig = z.string().regex(/^[0-9a-fA-F]{128}$/, 'expected a 64-byte Ed25519 signature');
const hex32 = z.string().regex(/^[0-9a-fA-F]{64}$/);

const issuerRegistrationInput = z.object({
  id: text, role: z.enum(['gi', 'edb', 'slsi', 'dea']), prod: text, name: text, pk: hex32, kh: text,
}).strict();
const issuerStatusInput = z.object({ id: text, st: z.enum(['active', 'suspended']), d: text }).strict();
const exporterRegistrationInput = z.object({ id: text, pk: hex32 }).strict();
const certificateFingerprintInput = z.object({
  cid: text, typ: text, iss: text, holder: text, prod: text, scope: text, from: text, to: text,
  dfp: hex32, pfp: hex32, sig,
}).strict();
const certificateStatusInput = z.object({ cid: text, st: z.enum(['revoked', 'suspended', 'active']), d: text, sig }).strict();
const credentialRevocationInput = z.object({ rc: text, iss: text, d: text, sig }).strict();
const batchInput = z.object({
  bid: text, prod: text, wg: z.number().int().nonnegative(), dist: z.array(text), pc: z.number().int().nonnegative(),
  shp: z.number().int().nonnegative(), gi: z.boolean(), fp: hex32,
  mn: z.object({ c: text, tx: text }).strict(),
  certs: z.array(z.object({ typ: text, cid: text, res: text }).strict()), exp: text, sig,
}).strict();
const totalsInput = z.object({ prod: text, yr: z.number().int().nonnegative(), capKg: z.number().nonnegative(), provenKg: z.number().nonnegative(), d: text }).strict();

type Input<T extends z.ZodType> = z.input<T>;
type EncodedText = string | string[];

/** Cardano limits each metadata text item to 64 UTF-8 bytes. chunk64 handles the
 * ASCII values used by hashes/signatures; this fallback also safely splits UTF-8. */
export function encodeMetadataText(value: string): EncodedText {
  if (Buffer.byteLength(value, 'utf8') <= 64) return value;
  if (/^[\x00-\x7f]*$/.test(value)) return chunk64(value);
  const chunks: string[] = [];
  let part = '';
  for (const point of value) {
    if (Buffer.byteLength(part + point, 'utf8') > 64) {
      chunks.push(part);
      part = '';
    }
    part += point;
  }
  if (part) chunks.push(part);
  return chunks;
}

function encodeIssuerRegistration(value: z.output<typeof issuerRegistrationInput>) {
  return { v: 1, t: 'iss.reg', sim: true, id: encodeMetadataText(value.id), role: value.role, prod: encodeMetadataText(value.prod), name: encodeMetadataText(value.name), pk: value.pk, kh: encodeMetadataText(value.kh) };
}
function encodeIssuerStatus(value: z.output<typeof issuerStatusInput>) {
  return { v: 1, t: 'iss.st', sim: true, id: encodeMetadataText(value.id), st: value.st, d: encodeMetadataText(value.d) };
}
function encodeExporterRegistration(value: z.output<typeof exporterRegistrationInput>) {
  return { v: 1, t: 'exp.reg', sim: true, id: encodeMetadataText(value.id), pk: value.pk };
}
function encodeCertificateFingerprint(value: z.output<typeof certificateFingerprintInput>) {
  return { v: 1, t: 'cert.fp', sim: true, cid: encodeMetadataText(value.cid), typ: encodeMetadataText(value.typ), iss: encodeMetadataText(value.iss), holder: encodeMetadataText(value.holder), prod: encodeMetadataText(value.prod), scope: encodeMetadataText(value.scope), from: encodeMetadataText(value.from), to: encodeMetadataText(value.to), dfp: value.dfp, pfp: value.pfp, sig: chunk64(value.sig) };
}
function encodeCertificateStatus(value: z.output<typeof certificateStatusInput>) {
  return { v: 1, t: 'cert.st', sim: true, cid: encodeMetadataText(value.cid), st: value.st, d: encodeMetadataText(value.d), sig: chunk64(value.sig) };
}
function encodeCredentialRevocation(value: z.output<typeof credentialRevocationInput>) {
  return { v: 1, t: 'cred.rev', sim: true, rc: encodeMetadataText(value.rc), iss: encodeMetadataText(value.iss), d: encodeMetadataText(value.d), sig: chunk64(value.sig) };
}
function encodeBatch(value: z.output<typeof batchInput>) {
  return {
    v: 1, t: 'batch', sim: true, bid: encodeMetadataText(value.bid), prod: encodeMetadataText(value.prod), wg: value.wg,
    dist: value.dist.map(encodeMetadataText), pc: value.pc, shp: value.shp, gi: value.gi, fp: value.fp,
    mn: { c: encodeMetadataText(value.mn.c), tx: encodeMetadataText(value.mn.tx) },
    certs: value.certs.map((cert) => ({ typ: encodeMetadataText(cert.typ), cid: encodeMetadataText(cert.cid), res: encodeMetadataText(cert.res) })),
    exp: encodeMetadataText(value.exp), sig: chunk64(value.sig),
  };
}
function encodeTotals(value: z.output<typeof totalsInput>) {
  return { v: 1, t: 'tot', sim: true, prod: encodeMetadataText(value.prod), yr: value.yr, capKg: value.capKg, provenKg: value.provenKg, d: encodeMetadataText(value.d) };
}

const encodedText = z.union([z.string().refine((s) => Buffer.byteLength(s, 'utf8') <= 64), z.array(z.string().min(1).refine((s) => Buffer.byteLength(s, 'utf8') <= 64)).min(2)]);
const header = { v: z.literal(1), sim: z.literal(true) };
function outputSchema(t: string, fields: z.ZodRawShape) {
  return z.object({ ...header, t: z.literal(t), ...fields }).strict();
}
const outputs = {
  issReg: outputSchema('iss.reg', { id: encodedText, role: z.enum(['gi', 'edb', 'slsi', 'dea']), prod: encodedText, name: encodedText, pk: hex32, kh: encodedText }),
  issSt: outputSchema('iss.st', { id: encodedText, st: z.enum(['active', 'suspended']), d: encodedText }),
  expReg: outputSchema('exp.reg', { id: encodedText, pk: hex32 }),
  certFp: outputSchema('cert.fp', { cid: encodedText, typ: encodedText, iss: encodedText, holder: encodedText, prod: encodedText, scope: encodedText, from: encodedText, to: encodedText, dfp: hex32, pfp: hex32, sig: z.array(z.string().max(64)).length(2) }),
  certSt: outputSchema('cert.st', { cid: encodedText, st: z.enum(['revoked', 'suspended', 'active']), d: encodedText, sig: z.array(z.string().max(64)).length(2) }),
  credRev: outputSchema('cred.rev', { rc: encodedText, iss: encodedText, d: encodedText, sig: z.array(z.string().max(64)).length(2) }),
  batch: outputSchema('batch', { bid: encodedText, prod: encodedText, wg: z.number().int().nonnegative(), dist: z.array(encodedText), pc: z.number().int().nonnegative(), shp: z.number().int().nonnegative(), gi: z.boolean(), fp: hex32, mn: z.object({ c: encodedText, tx: encodedText }).strict(), certs: z.array(z.object({ typ: encodedText, cid: encodedText, res: encodedText }).strict()), exp: encodedText, sig: z.array(hex32).length(2) }),
  tot: outputSchema('tot', { prod: encodedText, yr: z.number().int().nonnegative(), capKg: z.number().nonnegative(), provenKg: z.number().nonnegative(), d: encodedText }),
};

function record<T>(schema: z.ZodType<T>, input: unknown, encode: (value: T) => unknown, output: z.ZodType): RegistryRecord {
  const result = output.parse(encode(schema.parse(input)));
  return result as RegistryRecord;
}

/** Whitelist builders: inputs are strict, and output objects are assembled field by field. */
export const issuerRegistrationRecord = (input: Input<typeof issuerRegistrationInput>) => record(issuerRegistrationInput, input, encodeIssuerRegistration, outputs.issReg);
export const issuerStatusRecord = (input: Input<typeof issuerStatusInput>) => record(issuerStatusInput, input, encodeIssuerStatus, outputs.issSt);
export const exporterRegistrationRecord = (input: Input<typeof exporterRegistrationInput>) => record(exporterRegistrationInput, input, encodeExporterRegistration, outputs.expReg);
export const certificateFingerprintRecord = (input: Input<typeof certificateFingerprintInput>) => record(certificateFingerprintInput, input, encodeCertificateFingerprint, outputs.certFp);
export const certificateStatusRecord = (input: Input<typeof certificateStatusInput>) => record(certificateStatusInput, input, encodeCertificateStatus, outputs.certSt);
export const credentialRevocationRecord = (input: Input<typeof credentialRevocationInput>) => record(credentialRevocationInput, input, encodeCredentialRevocation, outputs.credRev);
export const batchRecord = (input: Input<typeof batchInput>) => record(batchInput, input, encodeBatch, outputs.batch);
export const totalsRecord = (input: Input<typeof totalsInput>) => record(totalsInput, input, encodeTotals, outputs.tot);

const textPaths: Record<string, (string | number)[][]> = {
  'iss.reg': [['id'], ['prod'], ['name'], ['kh']],
  'iss.st': [['id'], ['d']],
  'exp.reg': [['id']],
  'cert.fp': [['cid'], ['typ'], ['iss'], ['holder'], ['prod'], ['scope'], ['from'], ['to']],
  'cert.st': [['cid'], ['d']],
  'cred.rev': [['rc'], ['iss'], ['d']],
  batch: [['bid'], ['prod'], ['dist'], ['mn', 'c'], ['mn', 'tx'], ['certs'], ['exp']],
  tot: [['prod'], ['d']],
};

function restoreField(recordValue: Record<string, unknown>, path: (string | number)[]) {
  let parent: unknown = recordValue;
  for (const key of path.slice(0, -1)) parent = (parent as Record<string, unknown>)[String(key)];
  const key = String(path[path.length - 1]);
  const value = (parent as Record<string, unknown> | undefined)?.[key];
  if (key === 'dist' && Array.isArray(value)) {
    (parent as Record<string, unknown>)[key] = value.map((item) => Array.isArray(item) ? item.join('') : item);
  } else if (key === 'certs' && Array.isArray(value)) {
    (parent as Record<string, unknown>)[key] = value.map((cert) => {
      if (!cert || typeof cert !== 'object') return cert;
      const fields = cert as Record<string, unknown>;
      return Object.fromEntries(Object.entries(fields).map(([field, item]) => [field, Array.isArray(item) && item.every((part) => typeof part === 'string') ? item.join('') : item]));
    });
  } else if (Array.isArray(value) && value.every((part) => typeof part === 'string')) {
    (parent as Record<string, unknown>)[key] = value.join('');
  }
}

/** Validates metadata from the whitelist before it can be published or trusted. */
export function validateRegistryRecord(value: unknown): RegistryRecord | null {
  const parsed = z.record(z.string(), z.unknown()).safeParse(value);
  if (!parsed.success || typeof parsed.data.t !== 'string') return null;
  const schema = Object.values(outputs).find((candidate) => candidate.shape.t.value === parsed.data.t);
  if (!schema) return null;
  const validated = schema.safeParse(parsed.data);
  if (!validated.success) return null;
  return validated.data as RegistryRecord;
}

/** Cardano transaction metadata has no boolean primitive. Keep the app schema boolean
 * and serialize booleans as integer 1 / 0 only at the ledger boundary. */
export function toCardanoMetadata(value: RegistryRecord): RegistryRecord {
  const convert = (item: unknown): unknown => {
    if (typeof item === 'boolean') return item ? 1 : 0;
    if (Array.isArray(item)) return item.map(convert);
    if (item && typeof item === 'object') return Object.fromEntries(Object.entries(item).map(([key, nested]) => [key, convert(nested)]));
    return item;
  };
  return convert(value) as RegistryRecord;
}

/** Reassembles the chunked scalar fields without joining signature chunk arrays. */
export function decodeRegistryRecord(value: unknown): RegistryRecord | null {
  const source = z.record(z.string(), z.unknown()).safeParse(value);
  if (!source.success) return null;
  const decodedWire: Record<string, unknown> = { ...source.data };
  if (decodedWire.sim === 1) decodedWire.sim = true;
  // The exporter signs `gi` as a boolean, so it must come back as one.
  if (decodedWire.t === 'batch' && (decodedWire.gi === 1 || decodedWire.gi === 0)) decodedWire.gi = decodedWire.gi === 1;
  const valid = validateRegistryRecord(decodedWire);
  if (!valid) return null;
  const normalized = structuredClone(valid) as Record<string, unknown>;
  const type = normalized.t;
  if (typeof type !== 'string') return null;
  for (const path of textPaths[type] ?? []) restoreField(normalized, path);
  return normalized as RegistryRecord;
}

export const cardanoRecordTypes = ['iss.reg', 'iss.st', 'exp.reg', 'cert.fp', 'cert.st', 'cred.rev', 'batch', 'tot'] as const;
