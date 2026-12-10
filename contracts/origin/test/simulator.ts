// In-process simulator: runs circuits through the compiled JS runtime (no proofs, no chain).
// Each call starts from the last committed state; a failing call leaves the state unchanged.
import {
  createCircuitContext,
  createConstructorContext,
  sampleContractAddress,
  type CircuitContext,
  type ContractAddress,
  type StateValue,
} from '@midnight-ntwrk/compact-runtime';
import { Contract, ledger, type ImpureCircuits, type Ledger } from '../managed/origin/contract/index.js';
import { witnesses, type OriginPrivateState } from '../src/witnesses.js';

const COIN_PUBLIC_KEY = '00'.repeat(32);

type ImpureCircuit = keyof ImpureCircuits<OriginPrivateState>;
type CircuitArgs<K extends ImpureCircuit> = Parameters<ImpureCircuits<OriginPrivateState>[K]> extends [unknown, ...infer R] ? R : never;

export class OriginSimulator {
  readonly contract = new Contract<OriginPrivateState>(witnesses);
  readonly address: ContractAddress = sampleContractAddress();
  private state!: StateValue;

  private constructor() {}

  static async deploy(adminKeyHash: Uint8Array): Promise<OriginSimulator> {
    const sim = new OriginSimulator();
    const init = await sim.contract.initialState(createConstructorContext<OriginPrivateState>({}, COIN_PUBLIC_KEY), adminKeyHash);
    sim.state = init.currentContractState.data.state;
    return sim;
  }

  get ledger(): Ledger {
    return ledger(this.state);
  }

  private context(circuitId: ImpureCircuit, privateState: OriginPrivateState): CircuitContext<OriginPrivateState> {
    return createCircuitContext<OriginPrivateState>({
      circuitId,
      contractAddress: this.address,
      coinPublicKeyOrZswapState: COIN_PUBLIC_KEY,
      contractState: this.state,
      privateState,
    });
  }

  /** Runs an impure circuit as `privateState` and commits the resulting ledger state on success. */
  async call<K extends ImpureCircuit>(
    circuitId: K,
    privateState: OriginPrivateState,
    ...args: CircuitArgs<K>
  ): Promise<void> {
    const circuit = this.contract.impureCircuits[circuitId] as unknown as (
      ctx: CircuitContext<OriginPrivateState>,
      ...a: CircuitArgs<K>
    ) => Promise<{ context: CircuitContext<OriginPrivateState> }>;
    const { context } = await circuit(this.context(circuitId, privateState), ...args);
    const next = context.queryContexts[this.address];
    if (next === undefined) throw new Error('circuit did not return a query context for the contract');
    this.state = next.state.state;
  }
}
