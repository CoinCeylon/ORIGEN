# ADR 0005: Proving export batches on Midnight (createBatch)

- Date: 2026-12-12
- Decided by: team (task N4, card A-1), implemented by M1

**Context:** `createBatch` proves that an export batch is backed by recorded, unspent, GI-eligible
deliveries without revealing which ones. Design §6.2, §7.2 and §7.3 give its shape. This ADR fixes
the details the backend and the circuit must agree on byte for byte: the slot count, the encodings,
how claims are counted, where the slot openings come from, and how circuit failures map to reason
codes. Until now the backend used SHA-256 placeholders for the batch values (ADR 0003); they are
replaced here.

**Decision:**

- **D1: N = 10 slots.** `createBatch` always takes `BATCH_SLOTS = 10` slots (`batchSlots()` witness,
  `Vector<10, BatchSlot>`). The pairwise nullifier check is 45 comparisons. Fallback: if the
  10-slot proof is over the 90 s target on the demo machine, N drops to 6. That change touches
  `MAX_DELIVERIES_PER_BATCH` in `packages/shared`, so it is its own shared PR, never part of a
  feature branch.

  **Outcome (2026-12-12):** at N = 10 the proof server ran out of memory on an 8 GB machine
  (Apple M1, 8 GB; Docker VM 7.75 GiB) in two runs, and on a 16 GB machine (Intel i7-13700H,
  20 logical CPUs; Docker `memory=12GB` / 11.68 GiB reported) both proofs succeeded but still
  exceeded the 90 s target: 1-slot cold proving **141.0 s** (161.5 s e2e, 10.37 GiB peak) and
  10-slot warm proving **105.6 s** (125.6 s e2e, **10.59 GiB** peak). Both memory and latency
  independently trigger the D1 fallback: N drops to 6 in a separate `packages/shared` PR, followed
  by circuit/backend/web updates and a fresh `measure:batch` benchmark (`N = 6` has not been
  benchmarked yet). Details in [DEVLOG](../DEVLOG.md). Everything below is written for N = 10 and
  changes only in the slot count (6 slots, 15 pairwise comparisons, `H('cop:nroot', n0..n5)`).
- **Circuit.** `createBatch(batchIdHash, product, weightG, lossBp, claims, certResultsHash,
  fingerprint)`. It reads the slots once (one witness call), then checks:
  1. the exporter is registered; `product <= 1`; `lossBp <= 10000`; `weightG > 0`;
     `batchIdHash` is not in `batches`;
  2. per used slot: the delivery path's leaf recomputes `deliveryCommit` and its root is a root of
     `deliveries`; the credential path's leaf is `credCommit` and its root is a root of
     `credentials`; the credential is not revoked; its product equals `product`; it is GI-eligible;
     the nullifier is not in `spent`;
  3. no two used slots share a nullifier;
  4. at least one slot is used;
  5. `Σgrams × (10000 − lossBp) ≥ weightG × 10000`;
  6. `claims` recompute; `fingerprint` recomputes.

  Effects: every used nullifier goes into `spent`; `batches[batchIdHash]` gets the public
  `BatchRecord` (fingerprint, product, weight, claims, certResultsHash, exporter key hash).
- **D2: Encodings** (`contracts/origin/src/commitments.ts`, mirrored by pure circuits):
  - Batch ID: `batchIdCode = SHA-256(UTF-8("cop:bid:" + batchId))` off-chain, so IDs of any length
    fit `Bytes<32>`; `batchIdHash = H('cop:bid', batchIdCode)`.
  - Product code: `Uint<8>`, `PRODUCT_CODE` (0 cinnamon, 1 pepper; append only, ADR 0002 D2).
    The ledger record stores the product name as UTF-8 padded to 32 bytes (`productBytes`).
  - Weight: integer grams, `Uint<64>`. Loss allowance: integer basis points, `Uint<16>`.
  - Nullifier slots: `nullifiersRoot = H('cop:nroot', n0..n9)` over exactly 10 nullifiers in
    **slot order**; unused slots are 32 zero bytes. Never sorted. The backend fills slots 0..k−1 in
    `batch_deliveries.slot` order.
  - Claims tuple: `BatchClaims { producerCount: Uint<8>, districtsMask: Uint<32>,
    smallholderCount: Uint<8> }`, hashed as `claimsHash = H('cop:claims', claims)`.
  - `certResultsHash`: SHA-256 of the canonical JSON of the certificate checks (§9.4), passed as
    32 bytes.
  - Fingerprint: `H('cop:batch', batchIdHash, product, weightG, claimsHash, certResultsHash,
    nullifiersRoot)`.
  - Domain tags (UTF-8, zero-padded to 32 bytes): `cop:bid`, `cop:nroot`, `cop:claims`,
    `cop:batch`, `cop:nul`. The SHA-256 pre-encoding uses the prefix `cop:bid:`.
- **D3: How claims are counted.** Over the used slots only:
  - `producerCount`: number of distinct `producerKey`s (a producer with several deliveries counts
    once);
  - `districtsMask`: bit `districtId` set for every district that appears (ids 0..31);
  - `smallholderCount`: number of distinct producers whose credential has `smallholder = true`.

  The circuit counts a slot as "first" when no earlier used slot has the same key or district, so
  producer keys never leave the circuit. The backend computes the same values with BigInt
  (`batchClaims` in `apps/backend/src/infrastructure/hashing.ts`). The public `PublicClaims`
  (district names, smallholder share in basis points) are derived off-chain from the same inputs.
- **D4: Backend uses the real values.** `apps/backend` computes `batchIdHash`, the nullifier root,
  the claims hash and the fingerprint with `@cop/origin/commitments`. The SHA-256 placeholder
  `h()` is deleted. A backend test (`apps/backend/test/batch-hashes.test.ts`) checks them against
  `pureCircuits` from the compiled contract.
- **D5: Where slot openings come from.** Each slot's opening (delivery secret, grams, day,
  collector key hash, credential fields and salt) is read from `collector.deliveries` plus
  `issuer.producers`. `exporter.purchases` has no opening column in v1.0. **Simplification:** one
  backend simulates every organisation, so it can read the collector's and issuer's private rows.
  In production the collector would hand the exporter each delivery's opening with the sale, and
  the exporter would store it with the purchase.
- **D6: Demo exporter.** `pnpm contract:deploy` registers one demo exporter, like the demo
  collector (ADR 0003). Its secret is generated into the git-ignored `secrets/demo-exporter.hex`
  (mode 0600) and is never printed. Its key hash is written to `deployments/<network>.json` as
  `demoExporterKeyHash`; the deploy fails if `exporterKeys` does not contain it.
  `pnpm keys:import-demo` copies the demo collector and exporter secrets into the backend's
  encrypted key store (`compact.collector`, `compact.exporter`), so the backend acts as the
  registered parties. Before this, `compact.collector` was random from `keys:init` and the
  adapter registered it on first use instead.
- **D7: Circuit messages → reason codes.** The six origin failures an exporter can cause use the
  reason code itself as the assertion message (`origin.compact`):

  | Assertion message      | Reason code          | Raised when                                                     |
  |------------------------|----------------------|-----------------------------------------------------------------|
  | `DELIVERY_REUSED`      | `DELIVERY_REUSED`    | a nullifier is already in `spent`, or two slots share one       |
  | `WEIGHT_IMBALANCE`     | `WEIGHT_IMBALANCE`   | `Σgrams × (10000 − lossBp) < weightG × 10000`                   |
  | `WRONG_PRODUCT`        | `WRONG_PRODUCT`      | `product > 1`, or a slot's credential has another product       |
  | `CREDENTIAL_REVOKED`   | `CREDENTIAL_REVOKED` | a slot's revocation code is in `revoked`                        |
  | `NOT_GI_ELIGIBLE`      | `NOT_GI_ELIGIBLE`    | a slot's credential has `giEligible = false`                    |
  | `DELIVERY_UNKNOWN`     | `DELIVERY_UNKNOWN`   | a delivery path's root is not a root of `deliveries`            |
  | anything else          | `PROOF_FAILED`       | `exporter not registered`, `invalid loss allowance`, `batch weight must be positive`, `batch already exists`, `delivery path leaf mismatch`, `credential path leaf mismatch`, `credential not in tree`, `empty batch`, `claims mismatch`, `fingerprint mismatch` |

  The backend's pre-checks catch the first six earlier with readable messages; the circuit stays the
  source of truth. The real adapter's `createBatch` (card A-2) applies this mapping. No new shared
  codes.

**Alternatives:**

- Sort nullifiers before hashing the root: rejected. The circuit hashes them in slot order and
  sorting in-circuit would cost far more than keeping the backend's slot order fixed.
- Variable slot count: Compact circuits have fixed shapes; one circuit per size would multiply
  proving keys.
- Hash the batch ID string directly in-circuit: `Bytes<32>` only fits IDs up to 32 bytes, so the
  ID is pre-hashed off-chain, like `producerCode`.
- Store openings in `exporter.purchases` now: duplicates private data that one backend already
  holds; deferred until organisations run separate backends.

**Consequences:**

- Backend batch fingerprints and IDs are now the bytes the contract stores, so `verify-batch`
  compares the real Midnight record with the Cardano `fp` once A-2 wires the adapter.
- Batches written with the placeholder hashes (mock mode only) have different `batch_id_hash` and
  `fingerprint` values; reset local mock data if old batches matter.
- Every local redeploy needs `pnpm keys:import-demo` afterwards if the demo secret files were
  created fresh.
- `MockOriginLedger` is unchanged; `CHAIN_MODE=mock` runs the full batch flow.
- Until the N = 6 PR lands and is benchmarked, real-chain `createBatch` requires > 10.6 GiB of
  Docker RAM (cannot run on 8 GB machines) and takes > 105 s even warm on a 16 GB / 12 GB Docker
  machine; mock mode is unaffected.
