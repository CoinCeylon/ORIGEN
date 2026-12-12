# ADR 0006: Cardano batch and exporter records

- Date: 2026-12-12
- Decided by: card B-1 (decision D2)

**Context:** `batches.ts` published `wg` and `gi` while the whitelist expected `wkg`, and `exp.reg` was not whitelisted. Neither record could be published in real mode.

**Decision:**
- Batch weight is `wg`, integer grams.
- `batch` also carries `gi` (GI-backed, boolean). It is `1` / `0` on chain, like `sim` (ADR 0001).
- `exp.reg` has `v`, `t`, `sim`, `id` (exporter id) and `pk` (Ed25519 public key, hex).

| Record | Cardano transaction signed by | Payload signature | Trusted when |
|---|---|---|---|
| `exp.reg` | Admin wallet | None | A transaction input is from the admin address |
| `batch` | Exporter wallet | Exporter Ed25519 `sig` over SHA-256 of the canonical, unchunked record without `sig` | Sent by the exporter wallet, `sig` verifies with the `pk` in `exp.reg`, and `fp` matches the Midnight record |

**Alternatives:** `wkg` (breaks the integer-grams rule for part kilograms); dropping `gi` (the buyer result needs it).

**Consequences:**
- design §8.3 needs `wkg` changed to `wg`, `gi` added to `batch`, and an `exp.reg` row.
- Known limit: the wallet check is by role, and `/verify` takes `exp` from the record itself. With more than one exporter it should also check `exp` against the batch owner.
