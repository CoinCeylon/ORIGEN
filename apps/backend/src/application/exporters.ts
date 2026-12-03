import { generateKeyPair } from '@cop/crypto';
import type { Deps } from './deps';
import type { ExporterRow } from './store';

/**
 * Demo convenience: an exporter gets keys the first time it needs them, and its public key
 * is registered on Cardano by the admin (exp.reg) so buyers can check its batch signatures.
 * Real mode: keys:init creates these up front (design §6.1).
 */
export async function ensureExporter(deps: Deps, exporterId: string): Promise<ExporterRow> {
  const existing = await deps.store.findExporter(exporterId);
  if (existing) return existing;
  const keys = await generateKeyPair();
  const tx = await deps.ports.registry.publish(
    { v: 1, t: 'exp.reg', sim: true, id: exporterId, pk: keys.publicKey }, 'admin',
  );
  const row = { id: exporterId, ed25519Pk: keys.publicKey, ed25519Sk: keys.privateKey, cardanoTx: tx.txId };
  await deps.store.insertExporter(row);
  return row;
}
