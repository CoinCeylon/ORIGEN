# Ceylon Origin Proof

Privacy-preserving origin proofs for Sri Lankan exports. First rulebook: Ceylon Cinnamon.
Midnight (private origin proofs) + Cardano Preprod (public registry and batch certificates).
Hackathon build: 5 people, 14 days. Simulated issuers and synthetic data only.

Full spec: docs/design.md (read the relevant section before designing anything).
Pinned versions: docs/VERSIONS.md. Decisions: docs/adr/.

## Layout and owners
- apps/web: Next.js 15 frontend (M5)
- apps/backend: Fastify API, Clean Architecture: domain / application / infrastructure / api (M4)
- contracts/origin: Midnight Compact contract + simulator tests (M1)
- services/ai: Python 3.11 FastAPI anomaly service (M3)
- packages/shared: shared TS types, zod schemas, rulebooks, reason codes (M4 owns)
- packages/crypto: canonical JSON, SHA-256, Ed25519, commitment helpers (M2)
- infra/: docker-compose, db init; e2e/: Playwright

## Commands
- pnpm install: install everything (Node 22, pnpm 9.15.9 are pinned)
- pnpm db:up / db:down / db:reset: Postgres in Docker
- pnpm dev, pnpm typecheck, pnpm lint, pnpm test: run across all packages

## Hard rules
- Never change packages/shared inside a feature branch. Shared changes get their own PR, approved by M4 and every consumer.
- Weights are integer grams, percentages are integer basis points (100 = 1%). No floats near proofs or the database.
- Every failure returns a stable reason code from packages/shared; never invent new codes in a feature PR.
- Nothing private (producer IDs, names, phones, per-delivery weights, prices) is ever written to Midnight public state, Cardano metadata, logs, or sent to the AI service.
- The browser never talks to a chain; only the backend writes to Postgres, Midnight and Cardano.
- Midnight and Mesh versions are pinned in docs/VERSIONS.md. Never upgrade or use :latest. Compact syntax and Midnight.js APIs change often: check the docs for the pinned version instead of guessing.
- Every chain-facing port has a mock (CHAIN_MODE=mock); new adapter methods need the mock too.
- Never read or print files in secrets/ or any .env file.

## Git workflow
- Branch per task: <type>/<short-topic> using the conventional-commit types, e.g. feat/contract-skeleton, chore/midnight-stack. Max 2 days per branch.
- Conventional commits: feat, fix, test, refactor, docs, chore. PRs are squash-merged.
- Every PR: tests for the happy path and at least one failure path, green CI, one review.
- Never commit, push or run database operations (pnpm db:up / db:down / db:reset, migrations, seeds,
  SQL against Postgres) yourself, even when asked whether something can be done. The developer runs
  these manually: say whether it is ready and give the exact commands or commit message instead.
