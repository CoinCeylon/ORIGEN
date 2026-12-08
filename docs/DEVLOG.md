# Development log

Newest entries at the top. One entry per notable change or decision: date, what changed, why.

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
