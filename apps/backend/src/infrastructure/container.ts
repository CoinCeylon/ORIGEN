import type { Config } from '../config';
import type { OriginLedgerPort, Ports } from '../application/ports';
import type { KeyStore } from './keystore/key-store';
import { CardanoAdapter } from './cardano/cardano-adapter';
import { MockAnomaly, MockOriginLedger, MockPublicRegistry } from './mock/mock-ports';
import { FileDocumentStore } from './file-document-store';

/**
 * Builds the set of ports. Each chain has its own switch (ADR 0004): CARDANO_MODE picks the Cardano
 * adapter; MIDNIGHT_MODE independently selects the Midnight adapter.
 */
export async function buildPorts(config: Config, keyStore?: KeyStore): Promise<Ports> {
  const registry = config.CARDANO_MODE === 'real'
    ? await CardanoAdapter.fromEnv(process.env, { keyStore })
    : new MockPublicRegistry(300);
  let origin: OriginLedgerPort = new MockOriginLedger(300);
  if (config.MIDNIGHT_MODE === 'real') {
    if (!keyStore) throw new Error('A key store is required when MIDNIGHT_MODE=real');
    const { MidnightAdapter } = await import('./midnight/midnight-adapter');
    origin = await MidnightAdapter.fromConfig(config, keyStore);
  }

  return {
    origin,
    registry,
    anomaly: new MockAnomaly(),
    documents: new FileDocumentStore(config.STORAGE_DIR),
  };
}
