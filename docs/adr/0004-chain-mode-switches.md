# ADR 0004: Separate Chain Mode Switches
- `CHAIN_MODE` remains the global default (`mock` | `real`).
- `CARDANO_MODE` (`mock` | `real`) overrides Cardano independently, defaulting to `CHAIN_MODE`.
- This lets us run the real `CardanoAdapter` on Preprod while Midnight stays `MockOriginLedger` until task N5.
- `container.ts` wires `CardanoAdapter.fromEnv` when `CARDANO_MODE=real`.