# ADR 0003: Recording deliveries on Midnight (recordDelivery)

- Date: 2026-12-09
- Decided by: team (task N3), implemented by M1

**Context:** Task N3 adds `recordDelivery`, the circuit that turns a grower-confirmed delivery into
a public `deliveryCommit` leaf and updates the producer's hidden running total. Design §6.2, §7.2,
§7.3 and §7.4 give the shape. Several details were open: how the day is encoded, whether totals are
per collector, who holds the grower secret, extra limits, when revocation is checked, and what to
do if hidden totals do not work in time.

**Decision:**

- **Circuit.** `recordDelivery(deliveryCommit, producerKey, newTotalCommit)` in
  `contracts/origin/src/origin.compact`. It runs these checks in order:
  1. the collector is registered;
  2. the credential opening recomputes `credCommit`, the Merkle path's leaf equals it, and the
     path's root is a current or past root of `credentials`;
  3. the credential is not revoked;
  4. `periodYear == currentYear`;
  5. `growerPk(growerSecret)` equals the opening's `growerPk`;
  6. `producerKey` recomputes;
  7. `producerTotals[producerKey]` exists and equals `Commit(old; salt)`;
  8. `grams > 0` and `old + grams <= capacityG`;
  9. `newTotalCommit == Commit(old + grams; newSalt)`;
  10. `deliveryCommit` recomputes;
  11. `deliveries` is not full.

  Effects: insert `deliveryCommit` into `deliveries`; set `producerTotals[producerKey]` to
  `newTotalCommit` (Map.insert overwrites; tested).
- **Witnesses.**
  - Reused: `credential`, `credentialSalt` and `totalSalt` (the old total's salt).
  - New: `collectorSecret`, `growerSecret`, `credentialPath: MerkleTreePath<10, Bytes<32>>`,
    `oldTotal: Uint<64>`, `newTotalSalt`, `grams: Uint<64>`, `dayNumber: Uint<16>` and
    `deliverySecret`.
- **Encoding.** `tag(s)` is `pad(32, s)`, as in ADR 0002:

  ```
  collectorKeyHash = persistentHash<Vector<2,Bytes<32>>>([tag("cop:collector"), collectorSecret])
  deliveryCommit   = persistentHash<[Bytes<32>, Bytes<32>, Bytes<32>, Bytes<32>, Uint<64>, Uint<16>, Bytes<32>]>(
                       [tag("cop:dlv"), deliverySecret, producerKey, credCommit, grams, dayNumber, collectorKeyHash])
  nullifier        = persistentHash<Vector<2,Bytes<32>>>([tag("cop:nul"), deliverySecret])
  ```

  `contracts/origin/src/commitments.ts` reproduces these values. It also provides `dayNumber`,
  `credentialPath` and `deliveryPath`, which build the tree off-chain with the same onchain-runtime
  code as the ledger's `pathForLeaf`. All are tested against the pure circuits and the ledger.
- **D7 dayNumber** is the number of UTC days since 2026-01-01 (`Uint<16>`, so it lasts until
  2205). Dates before 2026-01-01 and invalid calendar dates are refused off-chain. The contract
  does not check the day: it is only committed, and only for later audit.
- **D8 One counter per producer across all collectors.** `producerTotals` is keyed by `producerKey`
  only, so deliveries to different collectors add up to the same capacity.
- **D9 The backend holds `growerSecret`.** It is generated at registration and stored in the key
  store (`compact.grower.<producerCode>`). The delivery job reads it only after the SMS simulator
  received "1". This is a simplification: in production the grower's own device would hold the
  secret (two-step propose/confirm circuits, §7.3).
- **D10 No extra per-sale limit in the contract.** The only limits are `grams > 0` and the yearly
  capacity.
- **D11 Revocation is checked at record time.** A revoked credential cannot record new
  deliveries. Deliveries recorded before the revocation stay in the tree; `createBatch` (N4)
  checks revocation again (A5).
- **Decision 1 fallback (§7.3).** If hidden totals cannot pass by Thu 2026-12-10 10:00, we drop
  `producerTotals` from `recordDelivery`. Capacity is then checked only in `createBatch`, against a
  public per-producer spent-total commitment that is updated at batch time. Status: not needed.
  `recordDelivery` with hidden totals passes in the simulator and on the local network (proving
  16–23 s, see DEVLOG 2026-12-09).
- **Three values besides the public inputs reach the public transcript (accepted).**

  | Value | Why it is public | What it reveals |
  |---|---|---|
  | collector key hash | argument of `collectorKeys.member`; the compiler requires `disclose()` | which registered collector recorded the delivery; collector keys are already listed in `collectorKeys`, and collector identity is not on the private-data list |
  | credentials root | argument of `credentials.checkRoot`; the compiler requires `disclose()` | nothing new: it is a past or current root of a public tree |
  | revocation code | argument of `revoked.member`; the compiler does not require `disclose()` (it derives from a `persistentCommit`, which the compiler treats as safe), but `Set.member` arguments are public; we keep an explicit `disclose()` so this is visible in the source | links the delivery to the producer's `credCommit`. That link is already public: `producerKey` is a public input and was paired with `credCommit` in the `issueCredential` transaction |

  Hiding the collector would need a Merkle tree of collector keys and a path witness. That was
  rejected for issuers in ADR 0002, and the same reasons apply here.

**Alternatives:**

- Per-collector counters: rejected (D8). A producer could exceed capacity by selling to several
  collectors.
- Day as a full date or a Unix timestamp: rejected (D7). A day count is enough, fits in 16 bits
  and has one obvious encoding.
- Checking revocation only in `createBatch`: rejected (D11). Refusing early avoids recording
  deliveries that can never be exported.
- Grower confirmation in two circuits (propose / confirm, grower-held secret): deferred to
  production (D9). It doubles the proofs per delivery and needs a grower wallet.

**Consequences:**

- Assert messages:
  - `CREDENTIAL_REVOKED`, `GROWER_NOT_CONFIRMED` and `CAPACITY_EXCEEDED` match shared reason codes.
  - These are contract-internal: `collector not registered`, `credential path leaf mismatch`,
    `credential not in tree`, `wrong period`, `producer key mismatch`, `producer has no total`,
    `old total mismatch`, `grams must be positive`, `new total mismatch`,
    `delivery commitment mismatch` and `deliveries full`. The MidnightAdapter maps them to
    `PROOF_FAILED` or a pre-check code. No new shared codes.
- Backend:
  - `apps/backend` now computes every §6.2 value with `@cop/origin/commitments`, so its values are
    the bytes the contract recomputes.
  - `OriginLedgerPort.recordDelivery` also takes `newTotalCommit`.
  - Batch-only values (`cop:bid`, nullifier root, fingerprint) stay on the placeholder
    `infrastructure/hashing.ts` until `createBatch` (N4) defines their Compact encoding.
    (Done in [ADR 0005](0005-create-batch.md): the placeholder is removed.)
- Compact secrets:
  - The backend reads compact issuer secrets from `compact.issuer.<issuerId>`, falling back to
    `compact.issuer.gi`.
  - It reads collector secrets from `compact.collector.<collectorId>`, falling back to
    `compact.collector`.
  - In real mode, those key hashes must be the ones registered on chain.
- Demo collector:
  - `pnpm contract:deploy` registers one demo collector. Its secret is generated into the
    git-ignored `secrets/demo-collector.hex` (mode 0600) and is never printed.
  - Its key hash is written to `deployments/<network>.json`.
  - The secret files are handled by `contracts/origin/src/demo-secrets.ts`.
- Not in N3: the real MidnightAdapter (loading the path and the total opening from the database, and
  setting call-scoped private state, §7.5) is wired in a later task.
