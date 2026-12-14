import '../src/config'; // Loads the local runtime environment the same way the backend does.
import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { CardanoAdapter } from '../src/infrastructure/cardano/cardano-adapter';
import { issuerRegistrationRecord } from '../src/infrastructure/cardano/records';

const enabled = process.env.CARDANO_LIVE_TESTS === '1';

describe.skipIf(!enabled)('Cardano Preprod live adapter', () => {
  it('publishes and reads an iss.reg record on Preprod', async () => {
    let confirmationMs: number | undefined;
    const adapter = await CardanoAdapter.fromEnv(process.env, { onConfirmed: (_txId, elapsed) => { confirmationMs = elapsed; } });
    const id = `F1-LIVE-${Date.now()}-${randomBytes(4).toString('hex')}`;
    const record = issuerRegistrationRecord({
      id, role: 'gi', prod: 'cinnamon', name: 'F1 Preprod adapter smoke test',
      pk: '00'.repeat(32), kh: 'f1-live-test',
    });
    const { txId } = await adapter.publish(record, 'admin');
    let found;
    for (let attempt = 0; attempt < 6 && !found; attempt++) {
      found = (await adapter.fetchFresh(['iss.reg'])).find((entry) => entry.record.id === id);
      if (!found) await new Promise((resolve) => setTimeout(resolve, 10_000));
    }
    expect(found).toMatchObject({ txId, signer: 'admin', record });
    expect(confirmationMs).toBeDefined();
    console.info(`F1 Preprod live test: tx=${txId} confirmation_ms=${confirmationMs}`);
  }, 330_000);
});
