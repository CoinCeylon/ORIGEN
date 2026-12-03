import type { Config } from '../config';
import type { Ports } from '../application/ports';
import { MockAnomaly, MockOriginLedger, MockPublicRegistry } from './mock/mock-ports';
import { FileDocumentStore } from './file-document-store';

/**
 * Builds the set of ports for the current CHAIN_MODE.
 * Real adapters (Midnight.js, Mesh, HTTP AI client) plug in here when M1/M2/M3 deliver them.
 */
export function buildPorts(config: Config): Ports {
  if (config.CHAIN_MODE === 'real') {
    throw new Error('CHAIN_MODE=real is not implemented yet. Use CHAIN_MODE=mock.');
  }
  return {
    origin: new MockOriginLedger(300),
    registry: new MockPublicRegistry(300),
    anomaly: new MockAnomaly(),
    documents: new FileDocumentStore(config.STORAGE_DIR),
  };
}
