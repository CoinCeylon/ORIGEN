import type { Deps } from './deps';
import type { ChainTxRow } from './store';

const safeError = (error: unknown) => {
  const message = error instanceof Error ? `${error.name}: ${error.message}` : 'Unknown chain write failure';
  return message.replace(/https?:\/\/\S+/g, '[provider URL]').replace(/Bearer\s+\S+/gi, 'Bearer [redacted]').slice(0, 1000);
};

/** Runs a chain write once per key, reuses confirmed results and records failed attempts for safe retry. */
export async function runChainWrite<T>(
  deps: Deps,
  input: Pick<ChainTxRow, 'chain' | 'kind' | 'idempotencyKey'>,
  submit: (onSubmitted: (txId: string) => Promise<void>) => Promise<T>,
): Promise<T> {
  const { row, started } = await deps.store.beginChainTx(input);
  if (!started) {
    if (row.status === 'confirmed') {
      return (row.result ?? (row.txHash ? { txId: row.txHash } : null)) as T;
    }
    if (row.status === 'submitted' && row.txHash && input.chain === 'cardano') {
      try {
        await deps.ports.registry.waitForConfirmation(row.txHash);
        const result = (row.result ?? { txId: row.txHash }) as T;
        await deps.store.updateChainTx(input.idempotencyKey, { status: 'confirmed', lastError: null, result });
        return result;
      } catch (error) {
        await deps.store.updateChainTx(input.idempotencyKey, { lastError: safeError(error) });
        throw error;
      }
    }
    throw new Error(`Chain write ${input.idempotencyKey} is already in progress`);
  }

  let result: T;
  try {
    result = await submit(async (txId) => {
      await deps.store.updateChainTx(input.idempotencyKey, { status: 'submitted', txHash: txId, lastError: null });
    });
  } catch (error) {
    const current = await deps.store.findChainTx(input.idempotencyKey);
    await deps.store.updateChainTx(input.idempotencyKey, {
      ...(current?.txHash ? {} : { status: 'failed' as const }), lastError: safeError(error),
    });
    throw error;
  }
  await deps.store.updateChainTx(input.idempotencyKey, {
    status: 'confirmed', txHash: result && typeof result === 'object' && 'txId' in result
      ? String((result as { txId: unknown }).txId) : null,
    lastError: null, result,
  });
  return result;
}
