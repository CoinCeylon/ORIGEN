# Ceylon Origin Proof

Privacy-preserving origin proofs for Sri Lankan exports (first rulebook: Ceylon Cinnamon), built on Midnight and Cardano Preprod.
Hackathon build: simulated issuers and synthetic data only.

## Prerequisites (macOS / Linux / WSL2)
- Node 22 via fnm or nvm (`.nvmrc` switches automatically)
- pnpm (any version; the repo pins 9.15.9 through `packageManager`)
- Docker Desktop (running)
- Python 3.11 via uv (`uv python install 3.11`), for services/ai
- Claude Code (optional)

## Setup
```bash
git clone <repo-url> && cd ceylon-origin-proof
node -v                      # must print v22.x
pnpm install
pnpm db:up                   # Postgres 16 on :5432 with schemas issuer, collector, exporter, ops
cp apps/backend/.env.example apps/backend/.env
```

## Run the whole flow (mock chains)
```bash
pnpm db:up                                   # or skip Docker: pnpm --filter @cop/backend dev:memory
pnpm dev                                     # backend :4000 + web :3000
```
Open http://localhost:3000 → "Create demo issuers" → follow the 8 steps on the home page.

## Everyday commands
| Command | Does |
|---|---|
| `pnpm dev` | Run every app in dev mode |
| `pnpm typecheck` / `pnpm lint` / `pnpm test` | Across all packages |
| `pnpm db:up` / `pnpm db:down` / `pnpm db:reset` | Postgres (reset wipes data) |
| `pnpm chain:up` / `pnpm chain:down` / `pnpm chain:logs` / `pnpm chain:hello` | Midnight local network (see below) |

## Midnight local network
A local Midnight network (ledger 9, network id `undeployed`) with the image tags pinned in `docs/VERSIONS.md`.
It runs under the compose profile `midnight`, so `pnpm db:up` still starts only Postgres.
Give Docker at least 8 GB of memory; the first `chain:up` downloads several GB of images.

```bash
pnpm chain:up      # node, indexer, proof server (the indexer waits until the node has produced block 1)
pnpm chain:down    # stop the 3 Midnight containers (Postgres keeps running); the next chain:up starts a fresh network
pnpm chain:hello   # toolchain check: compile, deploy and call the official hello-world contract
```

`chain:hello` needs the Compact devtools and compiler versions from `docs/VERSIONS.md` and a running network.
It lives in `contracts/hello-world` and is not part of `pnpm test`.

| Service | Port | URL |
|---|---|---|
| Midnight node | 9944 | `http://localhost:9944` |
| Indexer (GraphQL / WebSocket) | 8088 | `http://localhost:8088/api/v4/graphql`, `ws://localhost:8088/api/v4/graphql/ws` |
| Proof server | 6300 | `http://localhost:6300` |

Health checks:
```bash
curl -s http://localhost:9944/health                 # isSyncing: false
curl -s -X POST -H 'Content-Type: application/json' \
  -d '{"query":"{ block { height } }"}' http://localhost:8088/api/v4/graphql   # height > 0
curl -s http://localhost:6300/health                 # status ok
docker compose -f infra/docker-compose.yml --profile midnight ps
```

## Team workflow
1. Take a card on the board, then `git switch -c m<N>/<topic>`.
2. Small commits, push, open a PR (template fills in). Review partner approves, CI green, squash-merge.
3. Merge to main at least daily (17:30 window). No branch lives longer than 2 days.
4. `packages/shared` changes go in their own PR, approved by M4 and every consumer.

## Docs
- `docs/design.md`: full technical design and 14-day roadmap
- `docs/VERSIONS.md`: pinned toolchain
- `docs/contract-design.md`: Midnight Compact contract design, encodings, measured proof times, and limits
- `docs/ai-method.md`: AI anomaly scoring rules, thresholds, privacy boundary, and v1.0 limits
- `docs/runbook.md`: local setup, service ports, verification, and mock demo reset
- `docs/release-checklist.md`: release checks and real-stack rehearsal record
- `docs/security.md`: threat model, test coverage, and known limitations
- `docs/adr/README.md`: decision index
- `CLAUDE.md` and `.claude/rules/`: instructions Claude Code loads for this repo
