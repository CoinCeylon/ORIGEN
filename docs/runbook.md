# Local Runbook

This runbook is for the synthetic-data demo. Mock mode is the default. Never use real producer data.

## Prerequisites and setup

- Node.js 22 and pnpm 9.15.9
- Docker only when using the persistent PostgreSQL or local Midnight services
- Python 3.11 and `uv` only when running the AI service

Install the workspace dependencies:

```bash
pnpm install
```

For a database-free mock demo, start the in-memory backend and web app in separate terminals:

```bash
pnpm --filter @cop/backend dev:memory
pnpm --filter @cop/web dev
```

Open `http://localhost:3000`. The in-memory backend starts with mock Cardano and Midnight adapters; all state is discarded when it stops.

The file-keystore and persistent backend setup needs a developer-provided `apps/backend/.env` and the files named by its configuration. Copy `apps/backend/.env.example` and fill the values locally; never put secrets in the repository or paste them into issue reports. `pnpm keys:init` initializes the encrypted keystore once and refuses to overwrite an existing one. `pnpm dev` starts the configured backend and web app. The backend applies pending Drizzle migrations at startup; a developer must review and run any required database operation manually.

## Services and ports

| Service | Port | Notes |
|---|---:|---|
| Web | 3000 | Next.js |
| Backend API | 4000 | Fastify |
| PostgreSQL | 5433 | Docker host port; persistent backend only |
| AI API | 8000 | Optional; mock AI is the default |
| Midnight node | 9944 | Optional local chain |
| Midnight indexer | 8088 | Optional local chain |
| Midnight proof server | 6300 | Optional local chain |

## Verification commands

Mock-chain test and static-check commands:

```bash
env -u TEST_DATABASE_URL pnpm --filter @cop/backend test -- test/certificates.test.ts test/batch-flow.test.ts test/cardano-batch-publish.test.ts test/security-hardening.test.ts test/privacy-scan.test.ts
pnpm --filter @cop/origin test -- test/credentials.test.ts test/deliveries.test.ts test/batches.test.ts
pnpm typecheck
pnpm lint
```

The backend command clears `TEST_DATABASE_URL`, so its tests use temporary in-memory PGlite rather than a configured Postgres server. These tests include the checked-in A7–A16 mock cases and relevant A1–A6 simulator checks. They do not prove Preprod behavior.

For the full end-to-end flow against an already-configured real stack, start the backend with the intended Cardano and Midnight modes and the web app, then run:

```bash
pnpm e2e:real
```

This command does not run the individual A7–A16 attacks. Do not claim those attacks passed on Preprod based on the end-to-end flow. Do not put API keys, wallet mnemonics, or other secrets on a command line or in shell history.

## Manual demo reset

There is no `/demo/reset` endpoint. The safe repeatable reset is the in-memory mock demo: stop the backend process and start `pnpm --filter @cop/backend dev:memory` again. Its database and mock-chain state are both in memory and restart empty.

For the persistent local mock demo, a developer may first take any needed local backup, then run `pnpm db:reset`; this destroys the local Docker Postgres volume. Restart the backend so it applies migrations, then recreate the synthetic demo records through the UI. Mock chain state also restarts with the backend.

This procedure cannot reset Cardano Preprod. Midnight `pnpm chain:down` discards the local chain state, so contract state and the configured contract address must be redeployed together before using real Midnight mode. Do not reset or redeploy a shared environment as part of a local demo reset.

## Configuration references

- `apps/backend/.env.example` lists local configuration names and non-secret defaults.
- `docs/VERSIONS.md` records pinned tool versions.
- `docs/security.md` records threat coverage and outstanding security limitations.
- `docs/release-checklist.md` records release checks and real-stack rehearsal results.
- `docs/adr/README.md` indexes architecture decisions.
