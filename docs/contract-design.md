# Midnight Contract Design (`contracts/origin`)

This document describes the `origin.compact` Midnight smart contract implemented for Ceylon Origin Proof (`v1.0`): its on-chain ledger state, eight exported circuits, cryptographic encodings and domain tags, in-circuit claims counting, measured proof performance, and known architectural limits.

- **Source:** [`contracts/origin/src/origin.compact`](../contracts/origin/src/origin.compact)
- **Off-chain mirror:** [`contracts/origin/src/commitments.ts`](../contracts/origin/src/commitments.ts) (`@cop/origin/commitments`)
- **Witness provider:** [`contracts/origin/src/witnesses.ts`](../contracts/origin/src/witnesses.ts)
- **Adapter:** [`apps/backend/src/infrastructure/midnight/midnight-adapter.ts`](../apps/backend/src/infrastructure/midnight/midnight-adapter.ts)
- **Pinned toolchain** ([`docs/VERSIONS.md`](VERSIONS.md)): Compact devtools `0.5.1`, Compact compiler `0.37.0` (`pragma language_version 0.29`), `@midnight-ntwrk/compact-runtime` `0.22.0`, Midnight.js `6.0.0`, Wallet SDK `2.0.1`, Midnight ledger `9`, proof server `9.0.2`, indexer `4.4.101`, node `2.1.101` (`undeployed` local network).
- **Related ADRs:** [ADR 0002](adr/0002-credentials.md) (credentials), [ADR 0003](adr/0003-record-delivery.md) (deliveries), [ADR 0005](adr/0005-create-batch.md) (batches).

---

## 1. Ledger State and Structs

Everything stored on the Midnight public ledger is commitments, Merkle roots, key hashes, nullifiers, revocation codes, and aggregate batch claims. Grower names, phone numbers, producer codes, per-delivery weights, running totals, and prices never appear in public ledger state.

### 1.1 Ledger Items

| Field | Compact type | Mutability / Capacity | Contents |
|---|---|---|---|
| `adminKeyHash` | `Bytes<32>` | `sealed` (set once in constructor) | `H("cop:admin", adminSecret)` |
| `currentYear` | `Uint<16>` | Mutable by admin (`setYear`) | Active credential period (e.g. `2026`); avoids relying on chain time |
| `issuerKeys` | `Set<Bytes<32>>` | Append-only by admin | Registered GI issuer key hashes |
| `collectorKeys` | `Set<Bytes<32>>` | Append-only by admin | Registered collector key hashes |
| `exporterKeys` | `Set<Bytes<32>>` | Append-only by admin | Registered exporter key hashes |
| `credentials` | `HistoricMerkleTree<10, Bytes<32>>` | Append-only (`2¹⁰ = 1,024` leaves) | `credCommit` leaves; historic roots stay valid for concurrent proofs |
| `revoked` | `Set<Bytes<32>>` | Append-only by issuing GI issuer | `revocationCode` values for revoked credentials |
| `producerTotals` | `Map<Bytes<32>, Bytes<32>>` | Insert on issue, overwrite on delivery | `producerKey → totalCommit` (hides running total in grams) |
| `deliveries` | `HistoricMerkleTree<12, Bytes<32>>` | Append-only (`2¹² = 4,096` leaves) | `deliveryCommit` leaves; historic roots stay valid |
| `spent` | `Set<Bytes<32>>` | Append-only by exporter (`createBatch`) | Delivery `nullifier`s already consumed by an export batch |
| `batches` | `Map<Bytes<32>, BatchRecord>` | Insert-once per `batchIdHash` | Public batch commitment and aggregate claims |

### 1.2 Contract Structs

- **`CredentialFields`** (private opening committed into `credCommit`): `producerCode: Bytes<32>`, `product: Uint<8>`, `districtId: Uint<8>`, `capacityG: Uint<64>`, `giEligible: Boolean`, `smallholder: Boolean`, `periodYear: Uint<16>`, `issuerKeyHash: Bytes<32>`, `growerPk: Bytes<32>`.
- **`BatchSlot`** (private witness for one of the 10 fixed slots in `createBatch`): `used: Boolean`, `deliverySecret: Bytes<32>`, `grams: Uint<64>`, `day: Uint<16>`, `collectorKeyHash: Bytes<32>`, `deliveryPath: MerkleTreePath<12, Bytes<32>>`, `credential: CredentialFields`, `credentialSalt: Bytes<32>`, `credentialPath: MerkleTreePath<10, Bytes<32>>`.
- **`BatchClaims`** (public input and part of `batchFingerprint`): `producerCount: Uint<8>`, `districtsMask: Uint<32>`, `smallholderCount: Uint<8>`.
- **`BatchRecord`** (stored in `batches[batchIdHash]`): `fingerprint: Bytes<32>`, `product: Bytes<32>`, `weightG: Uint<64>`, `producerCount: Uint<8>`, `districtsMask: Uint<32>`, `smallholderCount: Uint<8>`, `certResultsHash: Bytes<32>`, `exporterKeyHash: Bytes<32>`.

---

## 2. Authorisation, Witnesses, and Disclosure

### 2.1 Authorisation without `msg.sender`

Compact has no `msg.sender`. Each privileged role holds a 32-byte secret whose domain-separated hash is stored on the ledger (`adminKeyHash`, `issuerKeys`, `collectorKeys`, `exporterKeys`). A caller proves knowledge of the matching secret via a private witness:

- `assertAdmin()` compares `adminKey(adminSecret()) == adminKeyHash` entirely inside the circuit (no `disclose()` needed).
- `assertIssuer()`, `recordDelivery`, and `createBatch` call `Set.member(...)` on `issuerKeys`, `collectorKeys`, and `exporterKeys`, which places the caller's key hash in the public transcript (accepted in ADR 0002 / ADR 0003 / ADR 0005 because role keys are already public registries).

### 2.2 Call-Scoped Private State (`witnesses.ts`)

The contract defines 15 private witnesses (`adminSecret`, `issuerSecret`, `exporterSecret`, `collectorSecret`, `growerSecret`, `credential`, `credentialSalt`, `totalSalt`, `credentialPath`, `oldTotal`, `newTotalSalt`, `grams`, `dayNumber`, `deliverySecret`, `batchSlots`).

`MidnightAdapter` treats Midnight private state as **call-scoped**: immediately before each transaction it writes only the secrets/openings required for that single circuit call, executes the proof, and clears private state back to `{}` in a `finally` block. Durable secrets live only in the encrypted key store (`apps/backend/src/infrastructure/keystore/`) and AES-256-GCM encrypted Postgres columns (`DrizzleStore`).

In `createBatch`, `batchSlots()` is read **once** into a local `Vector<10, BatchSlot>` and reused for every loop. Because an adversarial witness provider can return arbitrary values per invocation, reading slots twice would let a prover supply different values to the membership check and the pairwise uniqueness check.

### 2.3 Public Transcript Disclosures Beyond Public Inputs

Compact requires explicit `disclose()` whenever witness-derived values reach ledger operations (`Set.member`, `Set.insert`, `checkRoot`, `Map.insert`, or control flow guarding them). Beyond each circuit's declared public inputs, the following witness-derived values appear in the public transaction transcript:

| Circuit | Disclosed witness-derived value | Why required & privacy impact |
|---|---|---|
| `issueCredential`, `revokeCredential` | Caller `issuerKeyHash` | `issuerKeys.member(ik)`; issuers are public authorities also published on Cardano (ADR 0002 D7). |
| `recordDelivery` | Caller `collectorKeyHash`, `credentials` Merkle root, `revocationCode` | `collectorKeys.member`, `credentials.checkRoot`, `revoked.member`. Collector keys are public; historic tree roots are public; `revocationCode` links to `credCommit`, which was already paired with `producerKey` during `issueCredential` (ADR 0003). |
| `createBatch` | Caller `exporterKeyHash`, per-slot `used` flags, per-used-slot `deliveries` root, `credentials` root, `revocationCode`, `nullifier` | `exporterKeys.member`, guarded `if (disclose(s.used))` ledger ops, `spent.insert`. Disclosing `used` adds nothing beyond the count of inserted nullifiers; the backend fills slots `0..k-1` in order. `producerKey`, `grams`, `day`, and `deliverySecret` never leave the circuit. |

---

## 3. Constructor and the 8 Circuits

The constructor `constructor(initialAdminKeyHash: Bytes<32>)` sets the sealed `adminKeyHash` once at deployment. Eight exported circuits implement the full lifecycle:

| # | Circuit | Public inputs | Private witnesses | Key assertions | Ledger effect |
|---|---|---|---|---|---|
| 1 | `setYear` | `year: Uint<16>` | `adminSecret` | `adminKey(adminSecret) == adminKeyHash` | `currentYear = year` |
| 2 | `registerIssuer` | `keyHash: Bytes<32>` | `adminSecret` | Admin check; `!issuerKeys.member(keyHash)` | `issuerKeys.insert(keyHash)` |
| 3 | `registerCollector` | `keyHash: Bytes<32>` | `adminSecret` | Admin check; `!collectorKeys.member(keyHash)` | `collectorKeys.insert(keyHash)` |
| 4 | `registerExporter` | `keyHash: Bytes<32>` | `adminSecret` | Admin check; `!exporterKeys.member(keyHash)` | `exporterKeys.insert(keyHash)` |
| 5 | `issueCredential` | `cc`, `pk`, `initTotalCommit` | `issuerSecret`, `credential`, `credentialSalt`, `totalSalt` | Caller in `issuerKeys`; `c.issuerKeyHash == ik`; `credCommit == cc`; `c.periodYear == currentYear`; `producerKey == pk`; `totalCommit(pk, 0, totalSalt) == initTotalCommit`; `districtId < 32 && capacityG > 0`; `!producerTotals.member(pk)`; `!credentials.isFull()` | `credentials.insert(cc)`; `producerTotals.insert(pk, initTotalCommit)` |
| 6 | `revokeCredential` | `code: Bytes<32>` | `issuerSecret`, `credential`, `credentialSalt` | Caller in `issuerKeys`; `c.issuerKeyHash == ik` (only issuing issuer may revoke, ADR 0002 D3); `revocationCode(credCommit) == code`; `!revoked.member(code)` (no double revocation, D4) | `revoked.insert(code)` |
| 7 | `recordDelivery` | `dc`, `pk`, `newTotalCommit` | `collectorSecret`, `growerSecret`, `credential`, `credentialSalt`, `credentialPath`, `oldTotal`, `totalSalt`, `newTotalSalt`, `grams`, `dayNumber`, `deliverySecret` | Caller in `collectorKeys`; `credentialPath.leaf == cc` and root valid in `credentials`; `!revoked.member(revocationCode(cc))`; `c.periodYear == currentYear`; `growerPk(growerSecret) == c.growerPk`; `producerKey == pk`; `producerTotals[pk] == totalCommit(pk, oldTotal, totalSalt)`; `grams > 0`; `oldTotal + grams <= c.capacityG`; `totalCommit(pk, oldTotal + grams, newTotalSalt) == newTotalCommit`; `deliveryCommit == dc`; `!deliveries.isFull()` | `deliveries.insert(dc)`; `producerTotals.insert(pk, newTotalCommit)` (overwrites) |
| 8 | `createBatch` | `batchIdHash`, `product`, `weightG`, `lossBp`, `claims`, `certResultsHash`, `fingerprint` | `exporterSecret`, `batchSlots` (`Vector<10, BatchSlot>`) | Caller in `exporterKeys`; `product <= 1`; `lossBp <= 10000`; `weightG > 0`; `!batches.member(batchIdHash)`; per used slot: delivery leaf & historic root in `deliveries`, credential leaf & historic root in `credentials`, not in `revoked`, `c.product == product`, `c.giEligible`, nullifier not in `spent`; pairwise distinct nullifiers across used slots (45 checks); `usedCount > 0`; `Σgrams × (10000 − lossBp) ≥ weightG × 10000`; `claims` recompute; `fingerprint` recomputes | Insert each used slot's nullifier into `spent`; `batches.insert(batchIdHash, BatchRecord{...})` |

### 3.1 Pure Helper Circuits

`origin.compact` also exports 17 `pure circuit` functions compiled into `pureCircuits.*` so TypeScript tests can cross-check `@cop/origin/commitments` byte-for-byte:
`adminKey`, `issuerKey`, `collectorKey`, `exporterKey`, `growerPk`, `credCommit`, `producerKey`, `totalCommit`, `revocationCode`, `deliveryCommit`, `nullifier`, `batchIdHash`, `batchNullifierRoot`, `batchClaimsHash`, `batchFingerprint`, `productBytes`, and `districtBit` (plus three private constant-table pure helpers: `slotIndexes`, `districtIds`, `districtBits`).

### 3.2 Circuit Assertion Messages → `@cop/shared` Reason Codes

`mapOriginProofError` in `midnight-adapter.ts` maps circuit failure messages into stable `OriginProofError` codes (ADR 0002, ADR 0003, ADR 0005 D7). The nine business-rule assertions emit their exact `@cop/shared` reason code directly from `origin.compact`:

| Circuit assertion message | Mapped reason code | Circuits | Verified live (`MIDNIGHT_LIVE=1`) |
|---|---|---|---|
| `UNREGISTERED_ISSUER` | `UNREGISTERED_ISSUER` | `issueCredential`, `revokeCredential` | Yes (A6) |
| `GROWER_NOT_CONFIRMED` | `GROWER_NOT_CONFIRMED` | `recordDelivery` | Unit + simulator |
| `CAPACITY_EXCEEDED` | `CAPACITY_EXCEEDED` | `recordDelivery` | Yes (A1) |
| `CREDENTIAL_REVOKED` | `CREDENTIAL_REVOKED` | `recordDelivery`, `createBatch` | Yes (A5a, A5b) |
| `DELIVERY_REUSED` | `DELIVERY_REUSED` | `createBatch` (both `spent.member` and pairwise check) | Yes (A2, A3) |
| `WEIGHT_IMBALANCE` | `WEIGHT_IMBALANCE` | `createBatch` | Yes (A4) |
| `WRONG_PRODUCT` | `WRONG_PRODUCT` | `createBatch` | Simulator + unit |
| `NOT_GI_ELIGIBLE` | `NOT_GI_ELIGIBLE` | `createBatch` | Simulator + unit |
| `DELIVERY_UNKNOWN` | `DELIVERY_UNKNOWN` | `createBatch` | Simulator + unit |
| Any other assertion (`not admin`, `already registered`, `wrong period`, `claims mismatch`, `fingerprint mismatch`, etc.) | `PROOF_FAILED` | All circuits | Unit |

Live A1–A6 direct-circuit rejection results (bypassing backend pre-checks) are recorded in [`docs/security.md`](security.md) and tested in [`apps/backend/test/attack-circuits.live.test.ts`](../apps/backend/test/attack-circuits.live.test.ts).

---

## 4. Encodings and Domain Tags

### 4.1 Domain Separation Tags

Every Compact hash and commitment prepends a 32-byte domain tag `tag(s) = pad(32, s)` (UTF-8 bytes of `s`, right-padded with `0x00` to 32 bytes). Two variable-length string identifiers (`producerCode`, `batchId`) are pre-hashed off-chain with SHA-256 and a colon-terminated UTF-8 prefix before entering Compact as `Bytes<32>`.

| Value | Primitive | Domain tag / prefix | Input layout |
|---|---|---|---|
| `producerCode` (pre-hash) | Off-chain SHA-256 | `"cop:pcode:"` | `UTF-8("cop:pcode:" + rawProducerCode)` (no trimming or case folding) |
| `batchIdCode` (pre-hash) | Off-chain SHA-256 | `"cop:bid:"` | `UTF-8("cop:bid:" + rawBatchId)` |
| `adminKeyHash` | `persistentHash` | `pad(32, "cop:admin")` | `Vector<2, Bytes<32>>`: `[tag, adminSecret]` |
| `issuerKeyHash` | `persistentHash` | `pad(32, "cop:issuer")` | `Vector<2, Bytes<32>>`: `[tag, issuerSecret]` |
| `collectorKeyHash` | `persistentHash` | `pad(32, "cop:collector")` | `Vector<2, Bytes<32>>`: `[tag, collectorSecret]` |
| `exporterKeyHash` | `persistentHash` | `pad(32, "cop:exporter")` | `Vector<2, Bytes<32>>`: `[tag, exporterSecret]` |
| `growerPk` | `persistentHash` | `pad(32, "cop:grower")` | `Vector<2, Bytes<32>>`: `[tag, growerSecret]` |
| `credCommit` | `persistentCommit` | `pad(32, "cop:cred")` | `[tag, CredentialFields]`, opening salt `credentialSalt: Bytes<32>` |
| `producerKey` | `persistentHash` | `pad(32, "cop:pkey")` | `[tag, producerCode, periodYear: Uint<16>]` |
| `totalCommit` | `persistentCommit` | `pad(32, "cop:tot")` | `[tag, producerKey, totalG: Uint<64>]`, opening salt `totalSalt: Bytes<32>` |
| `revocationCode` | `persistentHash` | `pad(32, "cop:rev")` | `Vector<2, Bytes<32>>`: `[tag, credCommit]` |
| `deliveryCommit` | `persistentHash` | `pad(32, "cop:dlv")` | `[tag, deliverySecret, producerKey, credCommit, grams: Uint<64>, day: Uint<16>, collectorKeyHash]` |
| `nullifier` | `persistentHash` | `pad(32, "cop:nul")` | `Vector<2, Bytes<32>>`: `[tag, deliverySecret]` |
| `batchIdHash` | `persistentHash` | `pad(32, "cop:bid")` | `Vector<2, Bytes<32>>`: `[tag, batchIdCode]` |
| `batchNullifierRoot` | `persistentHash` | `pad(32, "cop:nroot")` | `[tag, Vector<10, Bytes<32>>]` (slot order `0..9`; unused slots = 32 zero bytes, never sorted) |
| `batchClaimsHash` | `persistentHash` | `pad(32, "cop:claims")` | `[tag, BatchClaims]` (`{ producerCount, districtsMask, smallholderCount }`) |
| `batchFingerprint` | `persistentHash` | `pad(32, "cop:batch")` | `[tag, batchIdHash, product: Uint<8>, weightG: Uint<64>, batchClaimsHash(claims), certResultsHash, nullifiersRoot]` |

### 4.2 Scalar and Field Encodings

- **Weights (`capacityG`, `grams`, `oldTotal`, `weightG`):** integer grams (`Uint<64>`). No floating-point numbers anywhere near proofs or persistence.
- **Loss allowance (`lossBp`):** integer basis points (`Uint<16>`, `0..10000`, where `100 = 1%`; Cinnamon rulebook uses `500` = 5%).
- **Product (`product`):** `Uint<8>` code via append-only `PRODUCT_CODE` (`0 = cinnamon`, `1 = pepper`; ADR 0002 D2). Stored in `BatchRecord.product` as UTF-8 zero-padded to 32 bytes via `productBytes(product)` (`"cinnamon"` or `"pepper"`).
- **District (`districtId`):** `Uint<8>` in `0..31`, matching the rulebook district ID and its bit index in `districtsMask`. In `cinnamon.v1.json`: `0 = Galle`, `1 = Matara`, `2 = Kalutara`, `3 = Ratnapura`, `4 = Hambantota`.
- **Delivery date (`dayNumber`):** `Uint<16>`, integer UTC days elapsed since `2026-01-01` (valid through `2205`, ADR 0003 D7). Committed in `deliveryCommit` for audit; not range-checked in-circuit.
- **`certResultsHash`:** 32-byte SHA-256 of the canonical JSON of the verified Cardano certificate checks, binding the Midnight origin proof to the exporter/consignment certificates checked at batch creation.
- **Salts and secrets:** 32 random bytes from the OS CSPRNG (`node:crypto.randomBytes(32)`), stored as 64-char hex (encrypted at rest for openings/salts).
- **Off-chain parity:** [`contracts/origin/src/commitments.ts`](../contracts/origin/src/commitments.ts) implements every hash, commitment, and Merkle path (`StateBoundedMerkleTree`) using `@midnight-ntwrk/compact-runtime` without requiring the compiled contract artifact. Byte-for-byte equality with `pureCircuits.*` is verified by `contracts/origin/test/` and [`apps/backend/test/batch-hashes.test.ts`](../apps/backend/test/batch-hashes.test.ts).

---

## 5. In-Circuit Claims Counting and Weight Balance

### 5.1 Weight Balance

`createBatch` sums `s.grams` across all slots with `s.used == true` into a `Uint<68>` accumulator (`totalGrams`) so summing up to 10 `Uint<64>` values cannot overflow, then asserts:

```text
totalGrams × (10000 − lossBp) ≥ weightG × 10000
```

This enforces that the exported batch weight does not exceed the delivered input weight after accounting for processing loss (`lossBp`), using pure integer arithmetic.

### 5.2 Distinct-Entity Claims Without Leaking Producer Keys

A single producer may supply multiple deliveries inside the same batch, and multiple producers may share a district. To count distinct producers, distinct smallholders, and active districts **without disclosing any `producerKey` or per-slot `districtId`**, `createBatch` runs two statically bounded `O(N²)` folds over `slotIndexes() = [0..9]`:

1. **`firstProducer[i]`** is `true` iff `slots[i].used` and no earlier used slot `j < i` has `pks[j] == pks[i]`.
2. **`firstDistrict[i]`** is `true` iff `slots[i].used` and no earlier used slot `j < i` has `slots[j].credential.districtId == slots[i].credential.districtId`.
3. **Aggregates:**
   - `producerCount` = number of `true` entries in `firstProducer`.
   - `smallholderCount` = number of slots where `firstProducer[i] && slots[i].credential.smallholder`.
   - `districtsMask` = sum over `firstDistrict[i]` of `districtBit(slots[i].credential.districtId)`. Because Compact has no bitwise-shift or bitwise-OR operator for `Uint<32>`, `districtBit` performs a 32-entry table lookup for `2^districtId` (`districtIds()` / `districtBits()`), and because `firstDistrict` guarantees each district bit is added at most once, integer addition equals bitwise OR without overflow.
4. The circuit asserts `claims.producerCount == producerCount`, `claims.smallholderCount == smallholderCount`, and `claims.districtsMask == districtsMask`.

The backend (`batchClaims` in `apps/backend/src/infrastructure/hashing.ts`) computes the same `BatchClaims` triple in `BigInt`, and derives human-readable `PublicClaims` (district names and integer smallholder share in basis points) off-chain for the buyer verification page.

---

## 6. Measured Proof Times and Resource Usage

All local proofs were measured against Midnight proof server `9.0.2`, node `2.1.101`, and indexer `4.4.101` (`undeployed` local network), recorded in [`docs/DEVLOG.md`](DEVLOG.md) and [ADR 0005](adr/0005-create-batch.md).

### 6.1 Compilation and Simulator

| Step | Environment | Measured time |
|---|---|---|
| Full compile (`pnpm --filter @cop/origin compile`, Compact `0.37.0`, 7 circuits at N3) | Local dev | `14.8 s` |
| Fast compile without proving keys (`compile:fast`) | Local dev / CI | `< 1 s` |
| Simulator test suite (`contracts/origin/test`) | Local dev | `~1.8 s` |

### 6.2 On-Chain Proving Benchmarks

Proving time is the `proveTx` call alone; end-to-end includes transaction balancing, submission, and finality.

| Circuit / Workload | Machine & Docker RAM | Proving (`proveTx`) | End-to-end | Peak proof-server RAM | Notes |
|---|---|---|---|---|---|
| Deploy + admin setup (`deploy`, `setYear`, `registerIssuer`, `registerCollector`) | Apple M1, 8 GB RAM (Docker 7.75 GiB) | — | `18.7–23.9 s` per tx | — | 4 proofs at N3 (`deploy` 20.5 s, `setYear` 23.9 s, `registerIssuer` 18.7 s, `registerCollector` 22.8 s); A-1 adds 5th proof (`registerExporter`) |
| `issueCredential` | Apple M1, 8 GB RAM | `8.9–17.7 s` | `30.1–37.9 s` | — | Across `measure:record` and `measure:batch` setup |
| `issueCredential` (3 calls) | Intel i7-13700H, 16 GB RAM (Docker `memory=12GB`, 11.68 GiB reported) | `4.9–6.0 s` | `24.0–29.3 s` | — | `measure:batch` setup |
| `recordDelivery` | Apple M1, 8 GB RAM | `13.5–31.0 s` (`16.3 s` warm, `23.0–31.0 s` cold) | `29.4–48.1 s` | — | Meets `< 30 s` warm target |
| `recordDelivery` (11 calls) | Intel i7-13700H, 16 GB RAM (Docker 12 GB) | `8.6–13.5 s` (mean `9.35 s`; `13.5 s` cold) | `23.9–30.7 s` | — | Meets `< 30 s` target |
| **`createBatch` (N = 10, 1 used slot)** | Apple M1, 8 GB RAM (Docker 7.75 GiB) | **OOM (`exit 137`)** | Failed (~70–100 s) | `> 7.75 GiB` | Fixed 10-slot circuit allocates full proving memory even for 1 used slot |
| **`createBatch` (N = 10, 1 used slot, cold)** | Intel i7-13700H, 16 GB RAM (Docker 12 GB) | **`141.0 s`** | **`161.5 s`** | **`10.37 GiB`** (`88.76%`) | First `createBatch` after `chain:up`; finalized on chain |
| **`createBatch` (N = 10, 10 used slots, warm)** | Intel i7-13700H, 16 GB RAM (Docker 12 GB) | **`105.6 s`** | **`125.6 s`** | **`10.59 GiB`** (`90.66%`) | Immediately after 1-slot; finalized on chain |
| Live attack suite (`attack-circuits.live.test.ts`, A1–A6 + valid 1-slot `createBatch` + A17) | Intel i7-13700H, 16 GB RAM (Docker 12 GB) | — | `396.37 s` (entire suite) | — | Verified `2026-12-13` (`MIDNIGHT_LIVE=1`) |

### 6.3 Status of ADR 0005 Decision D1 (`N = 10 → 6`)

At `N = 10`, `createBatch` fails on 8 GB machines (OOM) and exceeds the `90 s` proving target even warm on a 16 GB / 12 GB Docker machine (`105.6 s`, `10.59 GiB` peak). Both memory and latency independently trigger the ADR 0005 D1 fallback to drop `N` from `10` to `6` (`15` pairwise nullifier comparisons instead of `45`, `H("cop:nroot", n0..n5)`).

Because changing `maxDeliveriesPerBatch` touches `packages/shared`, it requires its own shared PR followed by contract, backend (`BATCH_SLOTS`, DB slot constraint), and web updates. **`N = 6` has not been implemented or benchmarked yet** and must be re-measured with `pnpm --filter @cop/origin measure:batch` once that PR lands. Until then, running `createBatch` on real local Midnight requires at least `12 GB` allocated to Docker (`PROOF_SERVER_URL` can point to a higher-RAM host).

---

## 7. Known Limits and Architectural Trade-offs (`v1.0`)

| Area | Current limit (`v1.0`) | Why & production path |
|---|---|---|
| **Fixed batch size `N = 10`** | At most 10 deliveries per `createBatch` proof; 1-slot proofs pay the full 10-slot proving cost (`~10.6 GiB` RAM, `105–141 s`). | Compact circuits have fixed shapes. Reduce `N` to `6` per ADR 0005 D1 for lower RAM/latency; support larger commercial shipments via backend sub-batch aggregation under one export batch ID. |
| **Merkle tree capacities** | `credentials`: depth `10` (`1,024` producers); `deliveries`: depth `12` (`4,096` deliveries). Inserts fail with `credentials full` / `deliveries full` at capacity. | Chosen to keep Merkle path witnesses and proving time small for the hackathon. Production deployment should increase tree heights (e.g. `16` / `20`) or roll contracts per harvest year. |
| **Single collector per producer (multi-tenant limit)** | `producerTotals` stores one hidden `totalCommit` per `producerKey` across all collectors (ADR 0003 D8). To call `recordDelivery`, the prover must supply `(oldTotal, totalSalt)` opening the current `totalCommit`. | Works across multiple collectors in `v1.0` only because one backend holds `collector.producer_totals`. If independent collectors ran separate backends without sharing total openings, only the collector holding the latest opening could record the next delivery — effectively restricting a producer to one collector unless the grower's own device (or a shared state channel) holds and updates `(total, totalSalt)`. |
| **Backend holds `growerSecret`** | `growerSecret` is generated at registration, stored in the backend key store (`compact.grower.<producerCode>`), and released to `recordDelivery` after the SMS simulator receives `"1"` (ADR 0003 D9). | Simplification for a single-backend hackathon demo. In production, the grower's own device/wallet holds `growerSecret` and signs confirmation via two-step propose/confirm circuits. |
| **Backend reads collector/issuer rows for batch openings** | `exporter.purchases` stores no delivery opening; `batches.ts` reads `collector.deliveries` and `issuer.producers` directly (ADR 0005 D5). | One backend simulates all roles in `v1.0`. In production, the collector transfers each delivery's opening `(deliverySecret, grams, day, credential, credentialSalt, leaf indices)` to the exporter at purchase time. |
| **Yearly period & no same-year re-registration** | Credentials expire only on `periodYear != currentYear`; revoking a credential does not remove `producerTotals[producerKey]` (ADR 0002 D5). | Prevents a revoked producer from re-registering in the same year to reset their running total and exceed capacity. Finer expiry dates are enforced off-chain plus revocation. |
| **Pseudonymous `producerKey` & public transcript** | `producerKey = H("cop:pkey", H("cop:pcode:" + code), periodYear)` is public in `issueCredential` and `recordDelivery`, and `revocationCode` appears in `Set.member` calls. | Anyone who guesses a formatted producer code (e.g. `CIN-GALLE-0001`) can compute `producerKey` and observe when `producerTotals[pk]` updates. Delivered amounts and totals stay hidden inside `totalCommit`; adding a per-producer secret blinding factor to `producerKey` would remove dictionary linkability in production. |
| **Serialized adapter writes** | `MidnightAdapter` serializes all contract calls through an internal promise queue (`writeTail`). | Keeps off-chain Merkle paths (`credentialPath`, `deliveryPath`) and `producerTotals` openings consistent with chain state without race conditions. Production throughput would use durable job queues (`pg-boss`) and per-producer locking. |
| **Dropped `Could` scope** | `proveGrowerIncome`, hosted Midnight network, pepper rulebook/UI (`product = 1` is already supported by the circuit), and sub-batch linking are not in `v1.0`. | Cut to keep the three-person completion plan focused on the full Ceylon Cinnamon flow on local Midnight + Cardano Preprod. |
