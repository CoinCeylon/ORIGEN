import { describe, expect, it } from 'vitest';
import { generateKeyPair, signHash } from '@cop/crypto';
import { RULEBOOKS } from '@cop/shared';
import {
  certificatePayloadHash, evaluateCertificate, type CertificatePayload, type RegistrySnapshot,
} from '../src/domain/certificate-rules';

/** Pure domain tests: no database, no HTTP. */
const req = RULEBOOKS.cinnamon!.requiredCertificates[0]!;
const ctx = { exporterId: 'EXP-1', product: 'cinnamon', batchId: 'B1', today: '2026-12-03' };
const base: CertificatePayload = {
  certId: 'PCC-1', type: 'pcc-mark', issuerId: 'EDB', holderId: 'EXP-1', product: 'cinnamon',
  scope: { kind: 'exporter' }, validFrom: '2026-01-01', validUntil: '2027-01-01', documentSha256: 'd'.repeat(64),
};

describe('evaluateCertificate', () => {
  it('A8 (forger variant): fields edited AND a matching fingerprint published, old signature kept -> CERT_SIG_INVALID', async () => {
    const keys = await generateKeyPair();
    const oldSig = await signHash(certificatePayloadHash({ ...base, holderId: 'EXP-OTHER' }), keys.privateKey);
    const forged = { ...base }; // holder changed to EXP-1
    const reg: RegistrySnapshot = {
      issuers: new Map([['EDB', { role: 'edb', publicKey: keys.publicKey, status: 'active' }]]),
      fingerprints: new Map([['PCC-1', { dfp: base.documentSha256, pfp: certificatePayloadHash(forged) }]]),
      certStatus: new Map(),
    };
    const r = await evaluateCertificate(
      { payload: forged, signature: oldSig, actualDocumentSha256: base.documentSha256 }, req, reg, ctx);
    expect(r).toMatchObject({ state: 'failed', reasonCode: 'CERT_SIG_INVALID' });
  });

  it('unknown issuer -> ISSUER_UNKNOWN', async () => {
    const reg: RegistrySnapshot = {
      issuers: new Map(),
      fingerprints: new Map([['PCC-1', { dfp: base.documentSha256, pfp: certificatePayloadHash(base) }]]),
      certStatus: new Map(),
    };
    const r = await evaluateCertificate({ payload: base, signature: '0'.repeat(128), actualDocumentSha256: base.documentSha256 }, req, reg, ctx);
    expect(r.reasonCode).toBe('ISSUER_UNKNOWN');
  });
});
