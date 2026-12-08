// Witness provider for contracts/origin (design §7.5, "Witness strategy").
// Private state is call-scoped: before each call the caller writes exactly the secrets that call
// needs, and clears them afterwards. Durable secrets live elsewhere (key store / Postgres), never here.
import type { WitnessContext } from '@midnight-ntwrk/compact-runtime';
import type { Ledger, Witnesses } from '../managed/origin/contract/index.js';

export type OriginPrivateState = {
  /** 32-byte admin secret; adminKey(adminSecret) must equal the ledger's adminKeyHash. */
  readonly adminSecret?: Uint8Array;
};

export const emptyPrivateState: OriginPrivateState = {};

function require32(name: string, value: Uint8Array | undefined): Uint8Array {
  if (value === undefined) throw new Error(`${name} not set in private state`);
  if (value.length !== 32) throw new Error(`${name} must be 32 bytes, got ${value.length}`);
  return value;
}

export const witnesses: Witnesses<OriginPrivateState> = {
  adminSecret: ({ privateState }: WitnessContext<Ledger, OriginPrivateState>): [OriginPrivateState, Uint8Array] => [
    privateState,
    require32('adminSecret', privateState.adminSecret),
  ],
};
