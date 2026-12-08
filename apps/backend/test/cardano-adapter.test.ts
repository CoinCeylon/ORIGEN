import { describe, expect, it } from 'vitest';
import { detectSigner } from '../src/infrastructure/cardano/cardano-adapter';

describe('Cardano transaction signer detection', () => {
  it('recognizes transactions spending admin inputs', () => {
    expect(detectSigner(['addr-admin', 'addr-change'], 'addr-admin', 'addr-exporter')).toBe('admin');
  });

  it('recognizes transactions spending exporter inputs', () => {
    expect(detectSigner(['addr-exporter'], 'addr-admin', 'addr-exporter')).toBe('exporter');
  });

  it('reports an unrelated or mixed wallet transaction as other', () => {
    expect(detectSigner(['addr-unrelated'], 'addr-admin', 'addr-exporter')).toBe('other');
    expect(detectSigner(['addr-admin', 'addr-exporter'], 'addr-admin', 'addr-exporter')).toBe('other');
  });
});
