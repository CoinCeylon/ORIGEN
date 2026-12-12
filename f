[1mdiff --git a/apps/backend/src/application/batches.ts b/apps/backend/src/application/batches.ts[m
[1mindex 729fad0..7b555a2 100644[m
[1m--- a/apps/backend/src/application/batches.ts[m
[1m+++ b/apps/backend/src/application/batches.ts[m
[36m@@ -1,8 +1,9 @@[m
[31m-import { chunk64, payloadHash, signHash } from '@cop/crypto';[m
[32m+[m[32mimport { payloadHash, signHash } from '@cop/crypto';[m
 import { Product, RULEBOOKS, overallResult, type BatchRequest, type CheckResult, type PublicClaims } from '@cop/shared';[m
 import { assertTransition, computeClaims, originPreChecks, type BatchInput } from '../domain/batch-rules';[m
 import { DomainError } from '../domain/errors';[m
 import { fromHex, nullifier, toHex } from '@cop/origin/commitments';[m
[32m+[m[32mimport { batchRecord } from '../infrastructure/cardano/records';[m
 import { h } from '../infrastructure/hashing';[m
 import { verifyCertificates } from './certificates';[m
 import type { Deps } from './deps';[m
[36m@@ -118,25 +119,29 @@[m [mexport async function proveAndPublish(deps: Deps, batchId: string) {[m
 [m
   // --- Cardano: exporter-signed batch certificate (design §8.3 "batch") -------[m
   await moveTo(deps, batch, 'publishing');[m
[31m-  const exporter = await ensureExporter(deps, batch.exporterId);[m
[32m+[m[32m  await ensureExporter(deps, batch.exporterId);[m
   const certChecks = (batch.checks as CheckResult[]) ?? [];[m
   const certIds = await deps.store.batchCertificateIds(batch.id);[m
[31m-  const record: Record<string, unknown> = {[m
[31m-    v: 1, t: 'batch', sim: true, bid: batch.id, prod: batch.product, wg: batch.weightG,[m
[32m+[m[32m  const fields = {[m
[32m+[m[32m    bid: batch.id, prod: batch.product, wg: batch.weightG,[m
     dist: claims.districts, pc: claims.producerCount, shp: claims.smallholderShareBp, gi: claims.giBacked,[m
     fp: fingerprint, mn: { c: deps.ports.origin.contractAddress, tx: midnightTx },[m
     certs: await Promise.all(certIds.map(async (cid) => ({[m
[31m-      typ: (await deps.store.findCertificate(cid))?.type,[m
[32m+[m[32m      typ: (await deps.store.findCertificate(cid))!.type,[m
       cid,[m
       res: certChecks.find((c) => c.name.includes(cid))?.state ?? 'unused',[m
     }))),[m
     exp: batch.exporterId,[m
   };[m
[31m-  record.sig = chunk64(await signHash(payloadHash(record), deps.keyStore.get(`ed25519.exporter.${batch.exporterId}.private`)));[m
[32m+[m[32m  // Signed over the unchunked record, which is what readers see after decoding.[m
[32m+[m[32m  const signature = await signHash([m
[32m+[m[32m    payloadHash({ v: 1, t: 'batch', sim: true, ...fields }),[m
[32m+[m[32m    deps.keyStore.get(`ed25519.exporter.${batch.exporterId}.private`),[m
[32m+[m[32m  );[m
 [m
   for (let attempt = 1; attempt <= 3; attempt++) {[m
     try {[m
[31m-      const { txId } = await deps.ports.registry.publish(record as { t: string }, 'exporter');[m
[32m+[m[32m      const { txId } = await deps.ports.registry.publish(batchRecord({ ...fields, sig: signature }), 'exporter');[m
       await moveTo(deps, batch, 'published', { cardanoTx: txId });[m
       return;[m
     } catch {[m
[1mdiff --git a/apps/backend/src/application/exporters.ts b/apps/backend/src/application/exporters.ts[m
[1mindex 3f443c3..1ac8e2f 100644[m
[1m--- a/apps/backend/src/application/exporters.ts[m
[1m+++ b/apps/backend/src/application/exporters.ts[m
[36m@@ -1,4 +1,5 @@[m
 import { generateKeyPair } from '@cop/crypto';[m
[32m+[m[32mimport { exporterRegistrationRecord } from '../infrastructure/cardano/records';[m
 import type { Deps } from './deps';[m
 import type { ExporterRow } from './store';[m
 [m
[36m@@ -24,9 +25,7 @@[m [mexport async function ensureExporter(deps: Deps, exporterId: string): Promise<Ex[m
       ...(useBootstrap ? { 'exporter.default-used': '1' } : {}),[m
     });[m
   }[m
[31m-  const tx = await deps.ports.registry.publish([m
[31m-    { v: 1, t: 'exp.reg', sim: true, id: exporterId, pk: keys.publicKey }, 'admin',[m
[31m-  );[m
[32m+[m[32m  const tx = await deps.ports.registry.publish(exporterRegistrationRecord({ id: exporterId, pk: keys.publicKey }), 'admin');[m
   const row = { id: exporterId, ed25519Pk: keys.publicKey, cardanoTx: tx.txId };[m
   await deps.store.insertExporter(row);[m
   return row;[m
[1mdiff --git a/apps/backend/src/infrastructure/cardano/records.ts b/apps/backend/src/infrastructure/cardano/records.ts[m
[1mindex c44e428..6e04bf3 100644[m
[1m--- a/apps/backend/src/infrastructure/cardano/records.ts[m
[1m+++ b/apps/backend/src/infrastructure/cardano/records.ts[m
[36m@@ -4,20 +4,22 @@[m [mimport type { RegistryRecord } from '../../application/ports';[m
 [m
 const text = z.string().min(1);[m
 const sig = z.string().regex(/^[0-9a-fA-F]{128}$/, 'expected a 64-byte Ed25519 signature');[m
[32m+[m[32mconst hex32 = z.string().regex(/^[0-9a-fA-F]{64}$/);[m
 [m
 const issuerRegistrationInput = z.object({[m
[31m-  id: text, role: z.enum(['gi', 'edb', 'slsi', 'dea']), prod: text, name: text, pk: z.string().regex(/^[0-9a-fA-F]{64}$/), kh: text,[m
[32m+[m[32m  id: text, role: z.enum(['gi', 'edb', 'slsi', 'dea']), prod: text, name: text, pk: hex32, kh: text,[m
 }).strict();[m
 const issuerStatusInput = z.object({ id: text, st: z.enum(['active', 'suspended']), d: text }).strict();[m
[32m+[m[32mconst exporterRegistrationInput = z.object({ id: text, pk: hex32 }).strict();[m
 const certificateFingerprintInput = z.object({[m
   cid: text, typ: text, iss: text, holder: text, prod: text, scope: text, from: text, to: text,[m
[31m-  dfp: z.string().regex(/^[0-9a-fA-F]{64}$/), pfp: z.string().regex(/^[0-9a-fA-F]{64}$/), sig,[m
[32m+[m[32m  dfp: hex32, pfp: hex32, sig,[m
 }).strict();[m
 const certificateStatusInput = z.object({ cid: text, st: z.enum(['revoked', 'suspended', 'active']), d: text, sig }).strict();[m
 const credentialRevocationInput = z.object({ rc: text, iss: text, d: text, sig }).strict();[m
 const batchInput = z.object({[m
[31m-  bid: text, prod: text, wkg: z.number().int().nonnegative(), dist: z.array(text), pc: z.number().int().nonnegative(),[m
[31m-  shp: z.number().int().nonnegative(), fp: z.string().regex(/^[0-9a-fA-F]{64}$/),[m
[32m+[m[32m  bid: text, prod: text, wg: z.number().int().nonnegative(), dist: z.array(text), pc: z.number().int().nonnegative(),[m
[32m+[m[32m  shp: z.number().int().nonnegative(), gi: z.boolean(), fp: hex32,[m
   mn: z.object({ c: text, tx: text }).strict(),[m
   certs: z.array(z.object({ typ: text, cid: text, res: text }).strict()), exp: text, sig,[m
 }).strict();[m
[36m@@ -50,6 +52,9 @@[m [mfunction encodeIssuerRegistration(value: z.output<typeof issuerRegistrationInput[m
 function encodeIssuerStatus(value: z.output<typeof issuerStatusInput>) {[m
   return { v: 1, t: 'iss.st', sim: true, id: encodeMetadataText(value.id), st: value.st, d: encodeMetadataText(value.d) };[m
 }[m
[32m+[m[32mfunction encodeExporterRegistration(value: z.output<typeof exporterRegistrationInput>) {[m
[32m+[m[32m  return { v: 1, t: 'exp.reg', sim: true, id: encodeMetadataText(value.id), pk: value.pk };[m
[32m+[m[32m}[m
 function encodeCertificateFingerprint(value: z.output<typeof certificateFingerprintInput>) {[m
   return { v: 1, t: 'cert.fp', sim: true, cid: encodeMetadataText(value.cid), typ: encodeMetadataText(value.typ), iss: encodeMetadataText(value.iss), holder: encodeMetadataText(value.holder), prod: encodeMetadataText(value.prod), scope: encodeMetadataText(value.scope), from: encodeMetadataText(value.from), to: encodeMetadataText(value.to), dfp: value.dfp, pfp: value.pfp, sig: chunk64(value.sig) };[m
 }[m
[36m@@ -61,8 +66,8 @@[m [mfunction encodeCredentialRevocation(value: z.output<typeof credentialRevocationI[m
 }[m
 function encodeBatch(value: z.output<typeof batchInput>) {[m
   return {[m
[31m-    v: 1, t: 'batch', sim: true, bid: encodeMetadataText(value.bid), prod: encodeMetadataText(value.prod), wkg: value.wkg,[m
[31m-    dist: value.dist.map(encodeMetadataText), pc: value.pc, shp: value.shp, fp: value.fp,[m
[32m+[m[32m    v: 1, t: 'batch', sim: true, bid: encodeMetadataText(value.bid), prod: encodeMetadataText(value.prod), wg: value.wg,[m
[32m+[m[32m    dist: value.dist.map(encodeMetadataText), pc: value.pc, shp: value.shp, gi: value.gi, fp: value.fp,[m
     mn: { c: encodeMetadataText(value.mn.c), tx: encodeMetadataText(value.mn.tx) },[m
     certs: value.certs.map((cert) => ({ typ: encodeMetadataText(cert.typ), cid: encodeMetadataText(cert.cid), res: encodeMetadataText(cert.res) })),[m
     exp: encodeMetadataText(value.exp), sig: chunk64(value.sig),[m
[36m@@ -78,12 +83,13 @@[m [mfunction outputSchema(t: string, fields: z.ZodRawShape) {[m
   return z.object({ ...header, t: z.literal(t), ...fields }).strict();[m
 }[m
 const outputs = {[m
[31m-  issReg: outputSchema('iss.reg', { id: encodedText, role: z.enum(['gi', 'edb', 'slsi', 'dea']), prod: encodedText, name: encodedText, pk: z.string().regex(/^[0-9a-fA-F]{64}$/), kh: encodedText }),[m
[32m+[m[32m  issReg: outputSchema('iss.reg', { id: encodedText, role: z.enum(['gi', 'edb', 'slsi', 'dea']), prod: encodedText, name: encodedText, pk: hex32, kh: encodedText }),[m
   issSt: outputSchema('iss.st', { id: encodedText, st: z.enum(['active', 'suspended']), d: encodedText }),[m
[31m-  certFp: outputSchema('cert.fp', { cid: encodedText, typ: encodedText, iss: encodedText, holder: encodedText, prod: encodedText, scope: encodedText, from: encodedText, to: encodedText, dfp: z.string().regex(/^[0-9a-fA-F]{64}$/), pfp: z.string().regex(/^[0-9a-fA-F]{64}$/), sig: z.array(z.string().max(64)).length(2) }),[m
[32m+[m[32m  expReg: outputSchema('exp.reg', { id: encodedText, pk: hex32 }),[m
[32m+[m[32m  certFp: outputSchema('cert.fp', { cid: encodedText, typ: encodedText, iss: encodedText, holder: encodedText, prod: encodedText, scope: encodedText, from: encodedText, to: encodedText, dfp: hex32, pfp: hex32, sig: z.array(z.string().max(64)).length(2) }),[m
   certSt: outputSchema('cert.st', { cid: encodedText, st: z.enum(['revoked', 'suspended', 'active']), d: encodedText, sig: z.array(z.string().max(64)).length(2) }),[m
   credRev: outputSchema('cred.rev', { rc: encodedText, iss: encodedText, d: encodedText, sig: z.array(z.string().max(64)).length(2) }),[m
[31m-  batch: outputSchema('batch', { bid: encodedText, prod: encodedText, wkg: z.number().int().nonnegative(), dist: z.array(z.union([encodedText, z.array(z.string().max(64))])), pc: z.number().int().nonnegative(), shp: z.number().int().nonnegative(), fp: z.string().regex(/^[0-9a-fA-F]{64}$/), mn: z.object({ c: encodedText, tx: encodedText }).strict(), certs: z.array(z.object({ typ: encodedText, cid: encodedText, res: encodedText }).strict()), exp: encodedText, sig: z.array(z.string().max(64)).length(2) }),[m
[32m+[m[32m  batch: outputSchema('batch', { bid: encodedText, prod: encodedText, wg: z.number().int().nonnegative(), dist: z.array(encodedText), pc: z.number().int().nonnegative(), shp: z.number().int().nonnegative(), gi: z.boolean(), fp: hex32, mn: z.object({ c: encodedText, tx: encodedText }).strict(), certs: z.array(z.object({ typ: encodedText, cid: encodedText, res: encodedText }).strict()), exp: encodedText, sig: z.array(hex32).length(2) }),[m
   tot: outputSchema('tot', { prod: encodedText, yr: z.number().int().nonnegative(), capKg: z.number().nonnegative(), provenKg: z.number().nonnegative(), d: encodedText }),[m
 };[m
 [m
[36m@@ -95,6 +101,7 @@[m [mfunction record<T>(schema: z.ZodType<T>, input: unknown, encode: (value: T) => u[m
 /** Whitelist builders: inputs are strict, and output objects are assembled field by field. */[m
 export const issuerRegistrationRecord = (input: Input<typeof issuerRegistrationInput>) => record(issuerRegistrationInput, input, encodeIssuerRegistration, outputs.issReg);[m
 export const issuerStatusRecord = (input: Input<typeof issuerStatusInput>) => record(issuerStatusInput, input, encodeIssuerStatus, outputs.issSt);[m
[32m+[m[32mexport const exporterRegistrationRecord = (input: Input<typeof exporterRegistrationInput>) => record(exporterRegistrationInput, input, encodeExporterRegistration, outputs.expReg);[m
 export const certificateFingerprintRecord = (input: Input<typeof certificateFingerprintInput>) => record(certificateFingerprintInput, input, encodeCertificateFingerprint, outputs.certFp);[m
 export const certificateStatusRecord = (input: Input<typeof certificateStatusInput>) => record(certificateStatusInput, input, encodeCertificateStatus, outputs.certSt);[m
 export const credentialRevocationRecord = (input: Input<typeof credentialRevocationInput>) => record(credentialRevocationInput, input, encodeCredentialRevocation, outputs.credRev);[m
[36m@@ -104,6 +111,7 @@[m [mexport const totalsRecord = (input: Input<typeof totalsInput>) => record(totalsI[m
 const textPaths: Record<string, (string | number)[][]> = {[m
   'iss.reg': [['id'], ['prod'], ['name'], ['kh']],[m
   'iss.st': [['id'], ['d']],[m
[32m+[m[32m  'exp.reg': [['id']],[m
   'cert.fp': [['cid'], ['typ'], ['iss'], ['holder'], ['prod'], ['scope'], ['from'], ['to']],[m
   'cert.st': [['cid'], ['d']],[m
   'cred.rev': [['rc'], ['iss'], ['d']],[m
[36m@@ -141,7 +149,7 @@[m [mexport function validateRegistryRecord(value: unknown): RegistryRecord | null {[m
 }[m
 [m
 /** Cardano transaction metadata has no boolean primitive. Keep the app schema boolean[m
[31m- * and serialize true as integer 1 only at the ledger boundary. */[m
[32m+[m[32m * and serialize booleans as integer 1 / 0 only at the ledger boundary. */[m
 export function toCardanoMetadata(value: RegistryRecord): RegistryRecord {[m
   const convert = (item: unknown): unknown => {[m
     if (typeof item === 'boolean') return item ? 1 : 0;[m
[36m@@ -156,7 +164,10 @@[m [mexport function toCardanoMetadata(value: RegistryRecord): RegistryRecord {[m
 export function decodeRegistryRecord(value: unknown): RegistryRecord | null {[m
   const source = z.record(z.string(), z.unknown()).safeParse(value);[m
   if (!source.success) return null;[m
[31m-  const decodedWire = source.data.sim === 1 ? { ...source.data, sim: true } : source.data;[m
[32m+[m[32m  const decodedWire: Record<string, unknown> = { ...source.data };[m
[32m+[m[32m  if (decodedWire.sim === 1) decodedWire.sim = true;[m
[32m+[m[32m  // The exporter signs `gi` as a boolean, so it must come back as one.[m
[32m+[m[32m  if (decodedWire.t === 'batch' && (decodedWire.gi === 1 || decodedWire.gi === 0)) decodedWire.gi = decodedWire.gi === 1;[m
   const valid = validateRegistryRecord(decodedWire);[m
   if (!valid) return null;[m
   const normalized = structuredClone(valid) as Record<string, unknown>;[m
[36m@@ -166,4 +177,4 @@[m [mexport function decodeRegistryRecord(value: unknown): RegistryRecord | null {[m
   return normalized as RegistryRecord;[m
 }[m
 [m
[31m-export const cardanoRecordTypes = ['iss.reg', 'iss.st', 'cert.fp', 'cert.st', 'cred.rev', 'batch', 'tot'] as const;[m
[32m+[m[32mexport const cardanoRecordTypes = ['iss.reg', 'iss.st', 'exp.reg', 'cert.fp', 'cert.st', 'cred.rev', 'batch', 'tot'] as const;[m
[1mdiff --git a/apps/backend/test/cardano-records.test.ts b/apps/backend/test/cardano-records.test.ts[m
[1mindex 795cee0..2fcf00f 100644[m
[1m--- a/apps/backend/test/cardano-records.test.ts[m
[1m+++ b/apps/backend/test/cardano-records.test.ts[m
[36m@@ -1,17 +1,26 @@[m
 import { describe, expect, it } from 'vitest';[m
[31m-import { decodeRegistryRecord, toCardanoMetadata, issuerRegistrationRecord, issuerStatusRecord, certificateFingerprintRecord, certificateStatusRecord, credentialRevocationRecord, batchRecord, totalsRecord } from '../src/infrastructure/cardano/records';[m
[32m+[m[32mimport { decodeRegistryRecord, toCardanoMetadata, validateRegistryRecord, issuerRegistrationRecord, issuerStatusRecord, exporterRegistrationRecord, certificateFingerprintRecord, certificateStatusRecord, credentialRevocationRecord, batchRecord, totalsRecord } from '../src/infrastructure/cardano/records';[m
 [m
 const sig = 'ab'.repeat(64);[m
[32m+[m[32mconst batch = { bid: 'batch-1', prod: 'cinnamon', wg: 1_000_000, dist: ['Galle', 'Matara'], pc: 8, shp: 7500, gi: true, fp: '44'.repeat(32), mn: { c: 'contract-address', tx: 'midnight-tx' }, certs: [{ typ: 'pcc-mark', cid: 'cert-1', res: 'valid' }], exp: 'EXP-SIM-01', sig };[m
 const records = [[m
   ['iss.reg', issuerRegistrationRecord, { id: 'iss-1', role: 'gi', prod: 'cinnamon', name: 'Simulated GI', pk: '11'.repeat(32), kh: 'compact-key-hash' }],[m
   ['iss.st', issuerStatusRecord, { id: 'iss-1', st: 'active', d: 'approved' }],[m
[32m+[m[32m  ['exp.reg', exporterRegistrationRecord, { id: 'EXP-SIM-01', pk: '55'.repeat(32) }],[m
   ['cert.fp', certificateFingerprintRecord, { cid: 'cert-1', typ: 'pcc-mark', iss: 'iss-1', holder: 'holder-1', prod: 'cinnamon', scope: 'export', from: '2026-01-01', to: '2027-01-01', dfp: '22'.repeat(32), pfp: '33'.repeat(32), sig }],[m
   ['cert.st', certificateStatusRecord, { cid: 'cert-1', st: 'active', d: 'reviewed', sig }],[m
   ['cred.rev', credentialRevocationRecord, { rc: 'revocation-code', iss: 'iss-1', d: 'withdrawn', sig }],[m
[31m-  ['batch', batchRecord, { bid: 'batch-1', prod: 'cinnamon', wkg: 1000, dist: ['Galle', 'Matara'], pc: 8, shp: 7500, fp: '44'.repeat(32), mn: { c: 'contract-address', tx: 'midnight-tx' }, certs: [{ typ: 'pcc-mark', cid: 'cert-1', res: 'valid' }], exp: 'EXP-SIM-01', sig }],[m
[32m+[m[32m  ['batch', batchRecord, batch],[m
   ['tot', totalsRecord, { prod: 'cinnamon', yr: 2026, capKg: 100000, provenKg: 2500, d: 'annual total' }],[m
 ] as const;[m
 [m
[32m+[m[32m/** Every metadata string, however deeply nested. */[m
[32m+[m[32mfunction strings(value: unknown): string[] {[m
[32m+[m[32m  if (typeof value === 'string') return [value];[m
[32m+[m[32m  if (value && typeof value === 'object') return Object.values(value).flatMap(strings);[m
[32m+[m[32m  return [];[m
[32m+[m[32m}[m
[32m+[m
 describe('Cardano record whitelists', () => {[m
   it.each(records)('%s adds the standard metadata header and round-trips chunked fields', (type, build, input) => {[m
     const record = build(input as never);[m
[36m@@ -26,21 +35,41 @@[m [mdescribe('Cardano record whitelists', () => {[m
     expect(decodeRegistryRecord(wire)?.sim).toBe(true);[m
   });[m
 [m
[32m+[m[32m  it.each([true, false])('batch keeps gi=%s as a boolean through the ledger encoding', (gi) => {[m
[32m+[m[32m    const wire = toCardanoMetadata(batchRecord({ ...batch, gi }));[m
[32m+[m[32m    expect(wire).toMatchObject({ sim: 1, gi: gi ? 1 : 0 });[m
[32m+[m[32m    expect(decodeRegistryRecord(wire)).toMatchObject({ sim: true, gi });[m
[32m+[m[32m  });[m
[32m+[m
[32m+[m[32m  it('batch chunks long nested values to 64 bytes, splits the signature, and rejoins the values', () => {[m
[32m+[m[32m    const long = 'f'.repeat(72);[m
[32m+[m[32m    const record = batchRecord({ ...batch, mn: { c: long, tx: long }, certs: [{ typ: 'pcc-mark', cid: long, res: 'valid' }] });[m
[32m+[m[32m    expect(strings(record).every((s) => Buffer.byteLength(s, 'utf8') <= 64)).toBe(true);[m
[32m+[m[32m    expect(record.sig).toEqual(['ab'.repeat(32), 'ab'.repeat(32)]);[m
[32m+[m[32m    expect(decodeRegistryRecord(toCardanoMetadata(record))).toMatchObject({ mn: { c: long, tx: long }, certs: [{ cid: long }] });[m
[32m+[m[32m  });[m
[32m+[m
   it.each(records)('%s rejects extra input fields', (_type, build, input) => {[m
     expect(() => build({ ...input, unapproved: 'must not be published' } as never)).toThrow();[m
   });[m
 [m
[31m-  it.each(records)('%s chunks long scalar strings into metadata-sized pieces', (_type, build, input) => {[m
[31m-    const longText = 'x'.repeat(150);[m
[32m+[m[32m  it.each([[m
[32m+[m[32m    ['producerCode', { producerCode: 'P-001' }],[m
[32m+[m[32m    ['grams', { grams: 2500 }],[m
[32m+[m[32m    ['deliveries', { deliveries: [{ grams: 2500 }] }],[m
[32m+[m[32m    ['producerCode inside certs', { certs: [{ typ: 'pcc-mark', cid: 'cert-1', res: 'valid', producerCode: 'P-001' }] }],[m
[32m+[m[32m    ['grams inside mn', { mn: { c: 'contract-address', tx: 'midnight-tx', grams: 2500 } }],[m
[32m+[m[32m  ])('rejects a batch carrying %s, both when building and when reading', (_name, extra) => {[m
[32m+[m[32m    expect(() => batchRecord({ ...batch, ...extra } as never)).toThrow();[m
[32m+[m[32m    expect(validateRegistryRecord({ ...batchRecord(batch), ...extra })).toBeNull();[m
[32m+[m[32m  });[m
[32m+[m
[32m+[m[32m  it.each(records)('%s chunks long scalar strings into metadata-sized pieces', (type, build, input) => {[m
     const source = { ...input } as Record<string, unknown>;[m
[31m-    if ('name' in source) source.name = longText;[m
[31m-    else if ('d' in source) source.d = longText;[m
[31m-    else if ('scope' in source) source.scope = longText;[m
[31m-    else if ('bid' in source) source.bid = longText;[m
[31m-    else if ('prod' in source) source.prod = longText;[m
[32m+[m[32m    const key = ['name', 'd', 'scope', 'bid', 'id', 'prod'].find((k) => k in source)!;[m
[32m+[m[32m    source[key] = 'x'.repeat(150);[m
     const record = build(source as never);[m
[31m-    const stringFields = Object.values(record).flatMap((value) => Array.isArray(value) ? value : [value]).filter((value): value is string => typeof value === 'string');[m
[31m-    expect(stringFields.every((value) => Buffer.byteLength(value, 'utf8') <= 64)).toBe(true);[m
[31m-    expect(decodeRegistryRecord(record)).toBeTruthy();[m
[32m+[m[32m    expect(strings(record).every((s) => Buffer.byteLength(s, 'utf8') <= 64)).toBe(true);[m
[32m+[m[32m    expect(decodeRegistryRecord(record), type).toBeTruthy();[m
   });[m
 });[m
