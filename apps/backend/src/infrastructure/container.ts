import type { Config } from '../config';
import type { Ports } from '../application/ports';
import type { KeyStore } from './keystore/key-store';
import { CardanoAdapter } from './cardano/cardano-adapter';
import { MockAnomaly, MockOriginLedger, MockPublicRegistry } from './mock/mock-ports';
import { FileDocumentStore } from './file-document-store';

export async function buildPorts(config: Config, keyStore?: KeyStore): Promise<Ports> {
  const registry = config.CARDANO_MODE === 'real'
    ? await CardanoAdapter.fromEnv(process.env, { keyStore })
    : new MockPublicRegistry(300);

  return {
    origin: new MockOriginLedger(300),
    registry,
    anomaly: new MockAnomaly(),
    documents: new FileDocumentStore(config.STORAGE_DIR),
  };
}