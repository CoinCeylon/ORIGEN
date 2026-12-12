# Development log

Newest entries at the top. One entry per notable change or decision: date, what changed, why.

## 2026-12-12: N4 createBatch: real batch hashes, demo exporter, proof does not fit in memory at N = 10

- The backend now computes `batchIdHash`, the nullifier root (slot order, zero-padded, never sorted),
  the claims hash and the batch fingerprint with `@cop/origin/commitments`; the SHA-256 placeholder
  `h()` is gone. `apps/backend/test/batch-hashes.test.ts` checks them against the compiled contract's
  `pureCircuits`. Decisions in [ADR 0005](adr/0005-create-batch.md).
- `pnpm contract:deploy` registers a demo exporter (`secrets/demo-exporter.hex`, `demoExporterKeyHash`
  in `deployments/undeployed.json`) and checks it is in `exporterKeys`. Redeployed, so the contract
  address changed. `pnpm keys:import-demo` copies the demo collector and exporter secrets into the
  backend key store.
- **createBatch (N = 10) benchmark results (`pnpm --filter @cop/origin measure:batch`, proof server 9.0.2):**
  - **8 GB machine (Apple M1, 8 GB; Docker VM 7.75 GiB, 8 CPUs):** the proof server ran out of
    memory twice (Docker `OOMKilled`, exit 137), cold for `createBatch` both times:
    - Run 1: killed about 100 s after the request reached the proof server.
    - Run 2, other apps closed: killed about 70 s into the proof.
    - The 1-slot batch never completed either: the circuit always has 10 slots, so a 1-slot batch
      costs the same memory as a full one.
    - Setup proofs in run 2: `issueCredential` proving 14.4–17.7 s (end to end 30.7–37.9 s);
      `recordDelivery` proving 13.5–31.0 s (end to end 29.4–48.1 s; 31.0 s was the first, cold).
  - **16 GB machine (13th Gen Intel Core i7-13700H, 20 logical CPUs, 16 GB RAM / Windows 11 WSL2;
    Docker `memory=12GB`, `swap=8GB`, 11.68 GiB reported):** both proofs succeeded and finalized on
    chain, starting from a fresh `chain:up` + deploy:
    - **1-slot batch (cold, first `createBatch` since `chain:up`):** proving **141.0 s**, end to end
      **161.5 s** (tx `0038a1326387180012553ee90abe5ff638c21effbb15e3feadbd4c00f2f9a1b882`); peak
      proof-server memory **10.37 GiB** (`88.76%`).
    - **10-slot batch (warm, immediately after 1-slot):** proving **105.6 s**, end to end **125.6 s**
      (tx `00ba30e411b816e063159328af70be21e0c31b9539a55587a61d9be3730b1aa69c`); peak proof-server
      memory **10.59 GiB** (`90.66%`, sampled every 2 s, 238 samples).
    - Setup proofs on the same run: 3 `issueCredential` calls proving 4.9–6.0 s (end to end
      24.0–29.3 s); 11 `recordDelivery` calls proving 8.6–13.5 s (mean 9.35 s, 13.5 s cold first
      call; end to end 23.9–30.7 s).
- **Decision D1 fallback is confirmed on both RAM and proving time:** N = 10 OOMs on 8 GB machines
  (peaks at 10.59 GiB) and still exceeds the 90 s proving target even warm on a 16 GB / 12 GB Docker
  machine (105.6 s). N drops from 10 to 6 in a separate `packages/shared` PR (`MAX_DELIVERIES_PER_BATCH`),
  followed by updating the circuit, `BATCH_SLOTS`, DB slot constraint and exporter UI. `N = 6` has not
  been benchmarked yet and must be re-measured with `measure:batch` after that PR lands.

## 2026-12-12: B-1 Cardano whitelist for batch and exp.reg

- `exp.reg` (id, pk) is now whitelisted, so exporter registration can be published in real mode.
- `batch` uses `wg` (integer grams, decision D2) and includes `gi`. `gi` is `1` / `0` on chain
  and is read back as a boolean, so the exporter signature still verifies.
- `batches.ts` and `exporters.ts` publish through the whitelist builders, which split long
  values into chunks of at most 64 bytes.
- The chain reader now also checks and caches `exp.reg` (admin wallet) and `batch` (exporter
  wallet and exporter signature) in `public.chain_records`.
- Tests cover forbidden fields, the records the batch flow publishes, A15 and the chain sync.
  [ADR 0006](adr/0006-batch-record.md) records who signs what.
- Live Preprod check: pending. `exp.reg` tx: `<tx id>`; `batch` tx: `<tx id>`.

## 2026-12-10: Cardano live: per-chain switch, chain_records cache, PDF upload

- `CARDANO_MODE` (mock | real, defaults to `CHAIN_MODE`) runs the real Preprod adapter while Midnight
  stays mock ([ADR 0004](adr/0004-chain-mode-switches.md)).
- `public.chain_records` caches label-20261 records with the §8.2 trust checks (`signer_ok`, `sig_ok`).
  The chain reader re-syncs it every 20 s in real mode (a plain interval until N6 moves it to pg-boss).
  It also removes rows that are no longer on chain. In real mode, certificate verification reads only
  the cache, so a new certificate or a revocation shows up after the next sync.
- `POST /certificates` takes multipart form data (fields plus a `file` PDF part, 5 MB max). The PDF path is
  stored in `issuer.certificates.document_path`.
- Fixed real-mode publishing. The mock registry accepts any record, but the Preprod adapter publishes only
  whitelisted records. `iss.reg` was missing `kh` (the issuer's Compact key hash), so "Create demo issuers"
  failed. `cert.st` carried an `iss` field the whitelist rejects, so revoking failed. `cert.st` now
  follows §8.3 (cid, st, d, sig): readers check its signature against the issuer of the certificate's
  `cert.fp`, so one issuer cannot change another issuer's certificate. A test now checks every published
  issuer and certificate record against the whitelist.
- The adapter now fetches each transaction's metadata, inputs and block time once and keeps them
  (confirmed transactions never change). It reuses the label listing for 5 s, so one sync lists the label
  once instead of four times.
- Still open for real Cardano: `exp.reg` is not in the whitelist, and the `batch` record uses `wg`/`gi`
  where §8.3 says `wkg`. Neither is used until batches run against real chains.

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

