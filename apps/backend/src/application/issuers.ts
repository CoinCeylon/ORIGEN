import { generateKeyPair } from '@cop/crypto';
import type { CreateIssuerRequest } from '@cop/shared';
import { DomainError } from '../domain/errors';
import type { Deps } from './deps';

const today = () => new Date().toISOString().slice(0, 10);

/** Admin creates a simulated issuer: keys + public registration on Cardano (iss.reg). */
export async function createIssuer(deps: Deps, req: CreateIssuerRequest) {
  if (await deps.store.findIssuer(req.issuerId)) throw new DomainError('DUPLICATE', `Issuer ${req.issuerId} exists`);
  const keys = await generateKeyPair();
  const tx = await deps.ports.registry.publish(
    { v: 1, t: 'iss.reg', sim: true, id: req.issuerId, role: req.role, prod: req.product, name: req.name, pk: keys.publicKey },
    'admin',
  );
  await deps.store.insertIssuer({
    id: req.issuerId, role: req.role, product: req.product, name: req.name,
    ed25519Pk: keys.publicKey, ed25519Sk: keys.privateKey, status: 'active', cardanoTx: tx.txId,
  });
  return { issuerId: req.issuerId, publicKey: keys.publicKey, cardanoTx: tx.txId };
}

/** Admin suspends or reactivates an issuer (iss.st). */
export async function setIssuerStatus(deps: Deps, issuerId: string, status: 'active' | 'suspended') {
  if (!(await deps.store.findIssuer(issuerId))) throw new DomainError('NOT_FOUND', `Unknown issuer ${issuerId}`);
  const tx = await deps.ports.registry.publish(
    { v: 1, t: 'iss.st', sim: true, id: issuerId, st: status, d: today() }, 'admin',
  );
  await deps.store.updateIssuer(issuerId, { status });
  return { cardanoTx: tx.txId };
}
