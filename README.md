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

## Team workflow
1. Take a card on the board, then `git switch -c m<N>/<topic>`.
2. Small commits, push, open a PR (template fills in). Review partner approves, CI green, squash-merge.
3. Merge to main at least daily (17:30 window). No branch lives longer than 2 days.
4. `packages/shared` changes go in their own PR, approved by M4 and every consumer.

## Docs
- `docs/design.md`: full technical design and 14-day roadmap
- `docs/VERSIONS.md`: pinned toolchain
- `docs/adr/`: decisions
- `CLAUDE.md` and `.claude/rules/`: instructions Claude Code loads for this repo
