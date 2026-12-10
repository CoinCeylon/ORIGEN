# Development log

Newest entries at the top. One entry per notable change or decision: date, what changed, why.

## 2026-12-09: N3 recordDelivery in contracts/origin

- Added `recordDelivery` and the delivery helpers in `src/commitments.ts` (`deliveryCommit`,
  `nullifier`, `dayNumber`, credential/delivery Merkle paths). Decisions are in
  [ADR 0003](adr/0003-record-delivery.md). The backend now uses `@cop/origin/commitments` for
  every §6.2 value instead of the SHA-256 placeholders.
- Full compile (Compact 0.37.0): 7 circuits in 14.8 s. 68 simulator tests in about 1.8 s.
- **recordDelivery proving time on the local network: 23.0 s and 16.3 s (two runs), under the
  30 s target.** End to end, with balancing, submission and finality: 42.7 s and 36.1 s. Measured
  on an Apple M1 with 8 GB, proof server 9.0.2 in Docker, with
  `pnpm --filter @cop/origin measure:record`. That script issues one synthetic 400 kg credential,
  records one 150 kg delivery, then checks the leaf and the new total on chain. Proving time is
  the `proveTx` call alone. The first run started with a cold proof server for this circuit.
- `issueCredential` in the same run: proving 8.9 s, end to end 30.1 s.
- Local deploy now runs 4 proofs: deploy 20.5 s, setYear 23.9 s, registerIssuer 18.7 s,
  registerCollector 22.8 s. Redeployed, so the contract address in `deployments/undeployed.json`
  changed.
- Decision 1 fallback (drop hidden totals) is not needed: hidden totals pass in the simulator and
  on chain.

## 2026-12-08: N2 credentials in contracts/origin

- Added `issueCredential` and `revokeCredential`, plus `src/commitments.ts` (the off-chain mirror of
  the §6.2 hashes). Decisions are in [ADR 0002](adr/0002-credentials.md).
- Full compile (`pnpm --filter @cop/origin compile`, Compact 0.37.0): 6 circuits in 11.8 s (was
  4 circuits in 5.9 s). Fast compile without keys: under 1 s. 45 simulator tests in about 1.4 s.
- Local deploy now runs 3 proofs: deploy 21.4 s, setYear 24.1 s, registerIssuer 22.8 s.

## 2026-12-08: Task 1 done: local Midnight network + Hello World

- `pnpm chain:up` starts node 2.1.101, indexer 4.4.101 and proof server 9.0.2 (compose profile `midnight`,
  ports 9944 / 8088 / 6300) and all three report healthy. `chain:down` now removes only those three
  containers, so Postgres keeps running.
- Hello World passes on the local network: `pnpm chain:hello` compiles the official hello-world contract
  with Compact 0.37.0, waits for the genesis wallet's DUST, deploys it and stores "Hello World!"
  (2/2 tests, about 2 minutes). Code in `contracts/hello-world`, adapted from
  midnightntwrk/example-hello-world branch `chore/bump-midnight-js-6` (Apache-2.0), the only official
  source that matches all our pins. It is not part of `pnpm test` (needs the compiler and a running chain).
- Found: Midnight.js 6.0.0, testkit-js 6.0.0 and Wallet SDK 2.0.1 are published under `@midnightntwrk/*`;
  `@midnight-ntwrk/*` stops at 5.0.1. Compiled contracts still import `@midnight-ntwrk/compact-runtime`
  0.22.0, which must be a direct dependency under pnpm. Recorded in VERSIONS.md.
- The official `midnight-local-dev/standalone.yml` still ships pre-ledger-9 images (node 1.0.0,
  indexer 4.3.3, proof server 8.1.0); we kept the support-matrix pins and its structure. Indexer 4.4.x
  uses SQLite, so the old storage / pub-sub passwords are gone; `APP__INFRA__SECRET` comes from
  `MIDNIGHT_INDEXER_SECRET` with a public local-only default.
- Docker Desktop gotcha: if a container fails with "unable to find user root: no matching entries in
  passwd file", Docker's image store has an empty, broken unpack of that image. Removing and pulling it
  again does not help; switch off "Use containerd for pulling and storing images" or purge Docker data.
- Compact devtools installed at the pinned 0.5.1 (`compact self update` only goes to latest; use the
  0.5.1 release from github.com/midnightntwrk/compact).

## 2026-12-08: Midnight versions pinned (ledger 9)

- Filled the Midnight rows in [VERSIONS.md](VERSIONS.md) from the official support matrix
  (https://docs.midnight.network/relnotes/support-matrix, last updated 2026-12-05):
  Compact devtools 0.5.1, Compact toolchain 0.37.0 (language 0.29.0), compact-runtime 0.22.0,
  Midnight.js 6.0.0, Wallet SDK 2.0.1, testkit-js 6.0.0, proof server 9.0.2, Indexer 4.4.101,
  node 2.1.101, ledger 9. Development network: undeployed (local).
- Recorded two compatibility warnings: Midnight.js 6.0.0 only accepts contracts compiled with
  toolchain 0.37.0, and Wallet SDK 1.x cannot transact on ledger 9.
- Pinned the compiler for the contract in contracts/origin/COMPACT_VERSION (0.37.0), as design §4.2 asks.
- Still open: @meshsdk/core version (M2); adding the Midnight node, indexer and proof server
  services to infra/docker-compose.yml with these pinned tags (M1).
