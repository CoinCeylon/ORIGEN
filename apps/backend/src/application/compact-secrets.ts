import { fromHex } from '@cop/origin/commitments';
import type { Deps } from './deps';

/**
 * Compact (in-circuit) secrets from the key store (design §6.1, ADR 0002 role mapping).
 * A per-actor entry wins; otherwise the demo role key is used, like the Ed25519 issuer keys.
 */
function secret(deps: Deps, specific: string, fallback: string): Uint8Array {
  const name = deps.keyStore.has(specific) ? specific : fallback;
  return fromHex(deps.keyStore.get(name), name);
}

export const issuerSecret = (deps: Deps, issuerId: string) =>
  secret(deps, `compact.issuer.${issuerId}`, 'compact.issuer.gi');

export const collectorSecret = (deps: Deps, collectorId: string) =>
  secret(deps, `compact.collector.${collectorId}`, 'compact.collector');

export const exporterSecret = (deps: Deps, exporterId: string) =>
  secret(deps, `compact.exporter.${exporterId}`, 'compact.exporter');

/** Key store name of a producer's grower secret (ADR 0003 D9: the backend holds it). */
export const growerSecretName = (producerCode: string) => `compact.grower.${producerCode}`;
