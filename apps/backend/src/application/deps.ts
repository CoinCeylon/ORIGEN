import type { Ports } from './ports';
import type { Store } from './store';

/**
 * Everything a use case may touch. Passed in, never imported, so tests can swap any part.
 * `schedule` runs slow work (proofs, chain writes) after the HTTP response.
 * Today: in-process. Later (M4): pg-boss jobs that survive restarts.
 */
export type Deps = {
  store: Store;
  ports: Ports;
  schedule: (name: string, job: () => Promise<void>) => void;
};
