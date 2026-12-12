import { generateKeyPair } from '@cop/crypto';
import { exporterRegistrationRecord } from '../infrastructure/cardano/records';
import type { Deps } from './deps';
import type { ExporterRow } from './store';
import { runChainWrite } from './chain-transactions';

/**
 * Demo convenience: an exporter gets keys the first time it needs them, and its public key
 * is registered on Cardano by the admin (exp.reg) so buyers can check its batch signatures.
 * Real mode: keys:init creates these up front (design §6.1).
 */
export async function ensureExporter(deps: Deps, exporterId: string): Promise<ExporterRow> {
  const existing = await deps.store.findExporter(exporterId);
  if (existing) return existing;
  const privateName = `ed25519.exporter.${exporterId}.private`;
  const useBootstrap = deps.keyStore.has('ed25519.exporter.default.private') && !deps.keyStore.has('exporter.default-used');
  const keys = deps.keyStore.has(privateName)
    ? { privateKey: deps.keyStore.get(privateName), publicKey: deps.keyStore.get(`ed25519.exporter.${exporterId}.public`) }
    : useBootstrap
      ? { privateKey: deps.keyStore.get('ed25519.exporter.default.private'), publicKey: deps.keyStore.get('ed25519.exporter.default.public') }
      : await generateKeyPair();
  if (!deps.keyStore.has(privateName)) {
    await deps.keyStore.setMany({
      [privateName]: keys.privateKey,
      [`ed25519.exporter.${exporterId}.public`]: keys.publicKey,
      ...(useBootstrap ? { 'exporter.default-used': '1' } : {}),
    });
  }
  const tx = await runChainWrite(deps, {
    chain: 'cardano', kind: 'registerExporter', idempotencyKey: `exporter:${exporterId}:cardano`,
  }, (onSubmitted) => deps.ports.registry.publish(exporterRegistrationRecord({ id: exporterId, pk: keys.publicKey }), 'admin', onSubmitted));
  const row = { id: exporterId, ed25519Pk: keys.publicKey, cardanoTx: tx.txId };
  await deps.store.insertExporter(row);
  return row;
}
