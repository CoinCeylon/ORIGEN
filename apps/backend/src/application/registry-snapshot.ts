import { payloadHash, unchunk, verifyHash } from '@cop/crypto';
import type { RegistrySnapshot } from '../domain/certificate-rules';
import type { PublicRegistryPort } from './ports';

/**
 * Reads Cardano records and keeps only the ones a stranger could trust (design §8.2):
 * registry records signed by the admin wallet, certificate records signed by their issuer.
 */
export async function buildRegistrySnapshot(registry: PublicRegistryPort): Promise<RegistrySnapshot> {
  const snap: RegistrySnapshot = { issuers: new Map(), fingerprints: new Map(), certStatus: new Map() };

  for (const { record: r, signer } of await registry.list('iss.reg')) {
    if (signer !== 'admin') continue;
    snap.issuers.set(String(r.id), { role: String(r.role), publicKey: String(r.pk), status: 'active' });
  }
  for (const { record: r, signer } of await registry.list('iss.st')) {
    const iss = snap.issuers.get(String(r.id));
    if (signer === 'admin' && iss) iss.status = r.st === 'suspended' ? 'suspended' : 'active';
  }

  for (const { record: r } of await registry.list('cert.fp')) {
    const iss = snap.issuers.get(String(r.iss));
    if (iss && (await verifyHash(unchunk(r.sig as string[]), String(r.pfp), iss.publicKey))) {
      snap.fingerprints.set(String(r.cid), { dfp: String(r.dfp), pfp: String(r.pfp) });
    }
  }
  for (const { record: r } of await registry.list('cert.st')) {
    const iss = snap.issuers.get(String(r.iss));
    const signed = payloadHash({ cid: r.cid, st: r.st, d: r.d });
    if (iss && (await verifyHash(unchunk(r.sig as string[]), signed, iss.publicKey))) {
      snap.certStatus.set(String(r.cid), r.st as 'active' | 'revoked' | 'suspended');
    }
  }
  return snap;
}
