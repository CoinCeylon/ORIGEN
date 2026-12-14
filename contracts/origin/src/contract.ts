// Compiled-contract wiring for Midnight.js 6 (pattern from midnightntwrk/example-hello-world, Apache-2.0).
import { CompiledContract } from '@midnightntwrk/midnight-js-protocol/v9/compact-js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Contract } from '../managed/origin/contract/index.js';
import { witnesses, type OriginPrivateState } from './witnesses.js';

export { Contract, ledger, pureCircuits } from '../managed/origin/contract/index.js';
export type { Ledger, BatchRecord, BatchSlot } from '../managed/origin/contract/index.js';

export const zkConfigPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'managed', 'origin');

export type OriginContract = Contract<OriginPrivateState>;

export const CompiledOriginContract = CompiledContract.make<OriginContract>('OriginContract', Contract).pipe(
  CompiledContract.withWitnesses(witnesses),
  CompiledContract.withCompiledFileAssets(zkConfigPath),
);
