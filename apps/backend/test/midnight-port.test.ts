import { describe, expect, it } from 'vitest';
import { MockOriginLedger } from '../src/infrastructure/mock/mock-ports';

describe('Midnight mock port', () => {
  it('registers an issuer key once and emits the progress stages', async () => {
    const origin = new MockOriginLedger();
    const progress: string[] = [];
    origin.onProgress((event) => progress.push(event.stage));
    const issuerSecret = new Uint8Array(32).fill(7);

    const registered = await origin.registerKey({ issuerSecret });
    const duplicate = await origin.registerKey({ issuerSecret });

    expect(registered?.txId).toMatch(/^mn_/);
    expect(duplicate).toBeNull();
    expect(progress).toEqual(['proving', 'submitted', 'finalized']);
  });
});
