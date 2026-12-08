// Adapted from midnightntwrk/example-hello-world (branch chore/bump-midnight-js-6), Apache-2.0.
import { CompiledContract } from '@midnightntwrk/midnight-js-protocol/v9/compact-js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Contract } from '../managed/hello-world/contract/index.js';

export { ledger } from '../managed/hello-world/contract/index.js';

export const zkConfigPath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'managed',
  'hello-world',
);

export const CompiledHelloWorldContract = CompiledContract.make('HelloWorldContract', Contract).pipe(
  CompiledContract.withVacantWitnesses,
  CompiledContract.withCompiledFileAssets(zkConfigPath),
);
