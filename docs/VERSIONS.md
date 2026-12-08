# Pinned toolchain versions

Owner: M1 (Midnight rows), M2 (Cardano rows). Filled on Day 1 from the official support matrix.
Nobody upgrades anything here after Day 2 without a team decision (ADR).

| Tool | Version | Source / date checked |
|---|---|---|
| Node.js | 22 (.nvmrc) | — |
| pnpm | 9.15.9 (package.json) | — |
| Python | 3.11 | — |
| PostgreSQL | 16 | — |
| Midnight ledger | 9 | Midnight support matrix, updated 2026-12-05 (checked 2026-12-08) |
| Compact devtools | 0.5.1 | Midnight support matrix, 2026-12-05 |
| Compact toolchain (compiler) | 0.37.0 (language 0.29.0) | Midnight support matrix, 2026-12-05 |
| @midnight-ntwrk/compact-runtime | 0.22.0 | Midnight support matrix, 2026-12-05 |
| Midnight.js (@midnightntwrk/midnight-js-*) | 6.0.0 | Midnight support matrix, 2026-12-05 |
| Wallet SDK (@midnightntwrk/wallet-sdk) | 2.0.1 | Midnight support matrix, 2026-12-05 |
| testkit-js (@midnightntwrk/testkit-js) | 6.0.0 | Midnight support matrix, 2026-12-05 |
| Proof server image | 9.0.2 (never :latest) | Midnight support matrix, 2026-12-05 |
| Midnight Indexer | 4.4.101 | Midnight support matrix, 2026-12-05 |
| Midnight node | 2.1.101 | Midnight support matrix, 2026-12-05 |
| Midnight network for development | undeployed (local) | Midnight support matrix, 2026-12-05 |
| @meshsdk/core | 1.9.1 | [Mesh provider docs](https://meshjs.dev/providers) and [npm package](https://www.npmjs.com/package/@meshsdk/core) (checked 2026-12-08) |
| Next.js | 15.x (M5) | |

Source: https://docs.midnight.network/relnotes/support-matrix

## Warnings

- **Midnight.js 6.0.0 only accepts contracts compiled with Compact toolchain 0.37.0.** A contract built with any other compiler version will be rejected; recompile after any toolchain change.
- **npm scope changed with Midnight.js 6.** Midnight.js 6.0.0, testkit-js 6.0.0 and Wallet SDK 2.0.1 are published under `@midnightntwrk/*` (no hyphen); the old `@midnight-ntwrk/*` scope stops at Midnight.js 5.0.1. Exception: compiled contracts still import `@midnight-ntwrk/compact-runtime` (0.22.0), so every package that loads a compiled contract must list it as a direct dependency (pnpm does not hoist it).
- **Wallet SDK 1.x cannot transact on ledger 9.** Use Wallet SDK 2.0.1; do not let a 1.x version in through a transitive dependency.
