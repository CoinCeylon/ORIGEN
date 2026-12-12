// Witness provider for contracts/origin (design §7.5, "Witness strategy").
// Private state is call-scoped: before each call the caller writes exactly the secrets that call
// needs, and clears them afterwards. Durable secrets live elsewhere (key store / Postgres), never here.
import type { MerkleTreePath, WitnessContext } from '@midnight-ntwrk/compact-runtime';
import type { BatchSlot, CredentialFields, Ledger, Witnesses } from '../managed/origin/contract/index.js';

import { BATCH_SLOTS } from './commitments.js';

export type { BatchSlot, CredentialFields };

export type OriginPrivateState = {
  /** 32-byte admin secret; adminKey(adminSecret) must equal the ledger's adminKeyHash. */
  readonly adminSecret?: Uint8Array;
  /** 32-byte issuer secret; issuerKey(issuerSecret) must be in issuerKeys. */
  readonly issuerSecret?: Uint8Array;
  /** 32-byte exporter secret; exporterKey(exporterSecret) must be registered. */
  readonly exporterSecret?: Uint8Array;
  /** Credential opening: the committed fields (issueCredential, revokeCredential). */
  readonly credential?: CredentialFields;
  /** 32-byte salt of credCommit. */
  readonly credentialSalt?: Uint8Array;
  /** 32-byte salt of the producer's totalCommit (salt_t); in recordDelivery, the current (old) total. */
  readonly totalSalt?: Uint8Array;
  // ---- recordDelivery (ADR 0003) ----
  /** 32-byte collector secret; collectorKey(collectorSecret) must be in collectorKeys. */
  readonly collectorSecret?: Uint8Array;
  /** 32-byte grower secret; released by the backend only after SMS "1" (ADR 0003 D9). */
  readonly growerSecret?: Uint8Array;
  /** Path of the credential's leaf in the credentials tree (commitments.credentialPath). */
  readonly credentialPath?: MerkleTreePath<Uint8Array>;
  /** The producer's current running total in grams (opening of producerTotals[producerKey]). */
  readonly oldTotal?: bigint;
  /** 32-byte salt of the new totalCommit. */
  readonly newTotalSalt?: Uint8Array;
  /** Delivered weight in integer grams. */
  readonly grams?: bigint;
  /** Delivery day: days since 2026-01-01 (commitments.dayNumber, ADR 0003 D7). */
  readonly dayNumber?: bigint;
  /** 32-byte random delivery secret (§6.2); later used for the nullifier. */
  readonly deliverySecret?: Uint8Array;
  // ---- createBatch ----
  /** Exactly BATCH_SLOTS (10) slots; padding slots carry used = false and any well-typed values. */
  readonly batchSlots?: readonly BatchSlot[];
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
  collectorSecret: ({ privateState }: Ctx) => [privateState, bytes32('collectorSecret', privateState.collectorSecret)],
  growerSecret: ({ privateState }: Ctx) => [privateState, bytes32('growerSecret', privateState.growerSecret)],
  credentialPath: ({ privateState }: Ctx) => [privateState, present('credentialPath', privateState.credentialPath)],
  oldTotal: ({ privateState }: Ctx) => [privateState, present('oldTotal', privateState.oldTotal)],
  newTotalSalt: ({ privateState }: Ctx) => [privateState, bytes32('newTotalSalt', privateState.newTotalSalt)],
  grams: ({ privateState }: Ctx) => [privateState, present('grams', privateState.grams)],
  dayNumber: ({ privateState }: Ctx) => [privateState, present('dayNumber', privateState.dayNumber)],
  deliverySecret: ({ privateState }: Ctx) => [privateState, bytes32('deliverySecret', privateState.deliverySecret)],
  exporterSecret: ({ privateState }: Ctx) => [privateState, bytes32('exporterSecret', privateState.exporterSecret)],
  batchSlots: ({ privateState }: Ctx) => {
    const slots = present('batchSlots', privateState.batchSlots);
    if (slots.length !== BATCH_SLOTS) throw new Error(`batchSlots must have ${BATCH_SLOTS} slots, got ${slots.length}`);
    return [privateState, [...slots]];
  },
};
