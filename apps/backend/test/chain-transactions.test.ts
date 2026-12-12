import { describe, expect, it } from 'vitest';
import type { Deps } from '../src/application/deps';
import type { ChainTxRow, Store } from '../src/application/store';
import { runChainWrite } from '../src/application/chain-transactions';

function setup() {
  let row: ChainTxRow | null = null;
  const store = {
    async beginChainTx(input: Pick<ChainTxRow, 'chain' | 'kind' | 'idempotencyKey'>) {
      if (!row) {
        row = { id: 'tx-1', ...input, status: 'submitted', txHash: null, attempts: 1, lastError: null,
          result: null, createdAt: new Date(), updatedAt: new Date() };
        return { row, started: true };
      }
      if (row.status === 'failed') {
        row = { ...row, status: 'submitted', attempts: row.attempts + 1, lastError: null };
        return { row, started: true };
      }
      return { row, started: false };
    },
    async findChainTx() { return row; },
    async updateChainTx(_key: string, patch: Partial<Pick<ChainTxRow, 'status' | 'txHash' | 'lastError' | 'result'>>) {
      if (row) row = { ...row, ...patch, updatedAt: new Date() };
    },
  } as unknown as Store;
  const deps = { store } as Deps;
  return { deps, get row() { return row; } };
}

describe('chain write idempotency', () => {
  it('returns the confirmed result for a repeated key without submitting twice', async () => {
    const { deps } = setup();
    let submits = 0;
    const input = { chain: 'cardano' as const, kind: 'publishBatch', idempotencyKey: 'batch:B-1:cardano' };
    const submit = async () => { submits++; return { txId: 'ada-1' }; };

    expect(await runChainWrite(deps, input, submit)).toEqual({ txId: 'ada-1' });
    expect(await runChainWrite(deps, input, submit)).toEqual({ txId: 'ada-1' });
    expect(submits).toBe(1);
  });

  it('records three failed attempts and allows each retry under the same key', async () => {
    const { deps } = setup();
    const input = { chain: 'cardano' as const, kind: 'publishBatch', idempotencyKey: 'batch:B-2:cardano' };
    for (let attempt = 0; attempt < 3; attempt++) {
      await expect(runChainWrite(deps, input, async () => { throw new Error('provider unavailable'); }))
        .rejects.toThrow('provider unavailable');
    }
    expect(await deps.store.findChainTx(input.idempotencyKey)).toMatchObject({
      status: 'failed', attempts: 3, lastError: 'Error: provider unavailable',
    });
  });

  it('resumes confirmation for a submitted Cardano tx instead of submitting again', async () => {
    const { deps } = setup();
    let submits = 0;
    let confirmations = 0;
    deps.ports = { registry: {
      waitForConfirmation: async () => { confirmations++; },
    } } as never;
    const input = { chain: 'cardano' as const, kind: 'publishBatch', idempotencyKey: 'batch:B-3:cardano' };

    await expect(runChainWrite(deps, input, async (onSubmitted) => {
      submits++;
      await onSubmitted('ada-3');
      throw new Error('confirmation timed out');
    })).rejects.toThrow('confirmation timed out');

    expect(await runChainWrite(deps, input, async () => {
      submits++;
      return { txId: 'ada-duplicate' };
    })).toEqual({ txId: 'ada-3' });
    expect(submits).toBe(1);
    expect(confirmations).toBe(1);
    expect(await deps.store.findChainTx(input.idempotencyKey)).toMatchObject({ status: 'confirmed', txHash: 'ada-3' });
  });
});
