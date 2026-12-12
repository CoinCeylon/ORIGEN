import { collectorKeyHash, exporterKeyHash, toHex } from '@cop/origin/commitments';
import type { KeyStore } from './key-store';

/**
 * Local demo only (ADR 0003, ADR 0005): makes the backend's Compact collector and exporter secrets
 * equal to the ones `pnpm contract:deploy` registered (secrets/demo-collector.hex,
 * secrets/demo-exporter.hex). Returns key names and public key hashes only, never the secrets.
 */
export async function importDemoCompactSecrets(keyStore: KeyStore, secrets: { collector: Uint8Array; exporter: Uint8Array }) {
  // Hashing first also checks both secrets are 32 bytes before anything is written.
  const hashes = {
    'compact.collector': toHex(collectorKeyHash(secrets.collector)),
    'compact.exporter': toHex(exporterKeyHash(secrets.exporter)),
  };
  await keyStore.setMany({
    'compact.collector': toHex(secrets.collector),
    'compact.exporter': toHex(secrets.exporter),
  });
  return hashes;
}
