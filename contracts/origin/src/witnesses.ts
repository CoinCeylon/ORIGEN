// Witness provider for contracts/origin (design §7.5, "Witness strategy").
// Private state is call-scoped: before each call the caller writes exactly the secrets that call
// needs, and clears them afterwards. Durable secrets live elsewhere (key store / Postgres), never here.
import type { WitnessContext } from '@midnight-ntwrk/compact-runtime';
import type { CredentialFields, Ledger, Witnesses } from '../managed/origin/contract/index.js';

export type { CredentialFields };

export type OriginPrivateState = {
  /** 32-byte admin secret; adminKey(adminSecret) must equal the ledger's adminKeyHash. */
  readonly adminSecret?: Uint8Array;
  /** 32-byte issuer secret; issuerKey(issuerSecret) must be in issuerKeys. */
  readonly issuerSecret?: Uint8Array;
  /** Credential opening: the committed fields (issueCredential, revokeCredential). */
  readonly credential?: CredentialFields;
  /** 32-byte salt of credCommit. */
  readonly credentialSalt?: Uint8Array;
  /** 32-byte salt of the producer's totalCommit (salt_t). */
  readonly totalSalt?: Uint8Array;
};

export const emptyPrivateState: OriginPrivateState = {};

type Ctx = WitnessContext<Ledger, OriginPrivateState>;

function present<T>(name: string, value: T | undefined): T {
  if (value === undefined) throw new Error(`${name} not set in private state`);
  return value;
}

function bytes32(name: string, value: Uint8Array | undefined): Uint8Array {
  const v = present(name, value);
  if (v.length !== 32) throw new Error(`${name} must be 32 bytes, got ${v.length}`);
  return v;
}

export const witnesses: Witnesses<OriginPrivateState> = {
  adminSecret: ({ privateState }: Ctx) => [privateState, bytes32('adminSecret', privateState.adminSecret)],
  issuerSecret: ({ privateState }: Ctx) => [privateState, bytes32('issuerSecret', privateState.issuerSecret)],
  credential: ({ privateState }: Ctx) => [privateState, present('credential', privateState.credential)],
  credentialSalt: ({ privateState }: Ctx) => [privateState, bytes32('credentialSalt', privateState.credentialSalt)],
  totalSalt: ({ privateState }: Ctx) => [privateState, bytes32('totalSalt', privateState.totalSalt)],
};
