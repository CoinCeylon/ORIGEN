import { generateKeyPair } from '@cop/crypto';
import { fromHex, issuerKeyHash, toHex } from '@cop/origin/commitments';
import type { CreateIssuerRequest } from '@cop/shared';
import { DomainError } from '../domain/errors';
import type { Deps } from './deps';
import { issuerSecret } from './compact-secrets';
import { runChainWrite } from './chain-transactions';

const today = () => new Date().toISOString().slice(0, 10);

/** Admin creates a simulated issuer: keys + public registration on Cardano (iss.reg). */
export async function createIssuer(deps: Deps, req: CreateIssuerRequest) {
  if (await deps.store.findIssuer(req.issuerId)) throw new DomainError('DUPLICATE', `Issuer ${req.issuerId} exists`);
  const existingPrivate = `ed25519.issuer.${req.issuerId}.private`;
  const rolePrefix = `ed25519.issuer.${req.role}`;
  const useBootstrap = deps.keyStore.has(`${rolePrefix}.private`) && !deps.keyStore.has(`issuer.role-used.${req.role}`);
  const keys = deps.keyStore.has(existingPrivate)
    ? { privateKey: deps.keyStore.get(existingPrivate), publicKey: deps.keyStore.get(`ed25519.issuer.${req.issuerId}.public`) }
    : useBootstrap
      ? { privateKey: deps.keyStore.get(`${rolePrefix}.private`), publicKey: deps.keyStore.get(`${rolePrefix}.public`) }
      : await generateKeyPair();
  if (!deps.keyStore.has(existingPrivate)) {
    await deps.keyStore.setMany({
      [existingPrivate]: keys.privateKey,
      [`ed25519.issuer.${req.issuerId}.public`]: keys.publicKey,
      ...(useBootstrap ? { [`issuer.role-used.${req.role}`]: '1' } : {}),
    });
  }
  // kh = the issuer's Compact key hash (design §8.3): its own secret, else its role's, else the GI demo key.
  const roleSecret = `compact.issuer.${req.role}`;
  const compactSecret = !deps.keyStore.has(`compact.issuer.${req.issuerId}`) && deps.keyStore.has(roleSecret)
    ? fromHex(deps.keyStore.get(roleSecret), roleSecret)
    : issuerSecret(deps, req.issuerId);
  // A real Midnight contract only accepts credentials from registered issuer keys.
  // registerKey is idempotent in both the real adapter and mock port.
  // Producer-credential issuers (GI for cinnamon, DEA for pepper) must be in issuerKeys.
  if (req.role === 'gi' || req.role === 'dea') await runChainWrite(deps, {
    chain: 'midnight', kind: 'registerIssuerKey', idempotencyKey: `issuer:${req.issuerId}:midnight`,
  }, () => deps.ports.origin.registerKey({ issuerSecret: compactSecret }));
  const tx = await runChainWrite(deps, {
    chain: 'cardano', kind: 'registerIssuer', idempotencyKey: `issuer:${req.issuerId}:cardano`,
  }, (onSubmitted) => deps.ports.registry.publish({
    v: 1, t: 'iss.reg', sim: true, id: req.issuerId, role: req.role, prod: req.product, name: req.name, pk: keys.publicKey,
    kh: toHex(issuerKeyHash(compactSecret)),
  }, 'admin', onSubmitted));
  await deps.store.insertIssuer({
    id: req.issuerId, role: req.role, product: req.product, name: req.name,
    ed25519Pk: keys.publicKey, status: 'active', cardanoTx: tx.txId,
  });
  return { issuerId: req.issuerId, publicKey: keys.publicKey, cardanoTx: tx.txId };
}

/** Admin suspends or reactivates an issuer (iss.st). */
export async function setIssuerStatus(deps: Deps, issuerId: string, status: 'active' | 'suspended') {
  if (!(await deps.store.findIssuer(issuerId))) throw new DomainError('NOT_FOUND', `Unknown issuer ${issuerId}`);
  const tx = await runChainWrite(deps, {
    chain: 'cardano', kind: 'setIssuerStatus', idempotencyKey: `issuer:${issuerId}:status:${status}:${today()}:cardano`,
  }, (onSubmitted) => deps.ports.registry.publish(
    { v: 1, t: 'iss.st', sim: true, id: issuerId, st: status, d: today() }, 'admin', onSubmitted,
  ));
  await deps.store.updateIssuer(issuerId, { status });
  return { cardanoTx: tx.txId };
}
