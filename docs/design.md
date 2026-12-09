Ceylon Origin Proof
Technical Design & 14-Day Build Roadmap
Blockchain (Midnight + Cardano), backend, databases, AI service and
frontend — from an empty repository to a working, tested system. First
product rulebook: Ceylon Cinnamon.




Document type            Engineering design + delivery plan (no pitch / demo content)

Team                     5 members: M1 Midnight · M2 Credentials, Cardano & security · M3 AI & data ·
                         M4 Backend & integration · M5 Frontend

Build window             14 days (Day 1 – Day 14); feature freeze end of Day 11

Networks                 Midnight local stack → Preview/Preprod · Cardano Preprod testnet

Data                     Synthetic data and simulated issuers only — no real government integration

Version                  Technical plan v1 · 1 December 2026

Items marked VERIFY depend on fast-moving tooling (Midnight ledger 9, Compact compiler, Midnight.js, Mesh
SDK). Confirm them against the official docs on Day 1 before writing code.
Ceylon Origin Proof · Technical Design & 14-Day Build Roadmap                                         v1 · December 2026




 Contents
 1. About this document                                                                                              5
     1.1 How to read it . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . 5

     1.2 Conventions . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . 5

 2. System overview                                                                                                  5
     2.1 The three layers, technically      . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . .5

     2.2 Technical goals . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . 6

     2.3 Non-goals (do not build) . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . 6

 3. Architecture                                                                                                     6
     3.1 Component responsibilities . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . 7

     3.2 Trust boundaries and what crosses them . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . 7

     3.3 Deployment (local and hosted) . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . 8

 4. Repository, tooling and environment                                                                              8
     4.1 Monorepo layout       . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . .8

     4.2 Toolchain and version pinning        . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . .9

     4.3 Environment variables       . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . .9

     4.4 Branching, commits and reviews . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . 9

     4.5 Continuous integration (GitHub Actions) . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . 10

 5. Shared contracts (packages/shared)                                                                             10
     5.1 Core types . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . 10

     5.2 The cinnamon rulebook (rulebooks/cinnamon.v1.json)           . . . . . . . . . . . . . . . . . . . . . . . 11

     5.3 Reason codes (shared enum)         . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . 12

 6. Cryptography and identity                                                                                      12
     6.1 Keys . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . 12

     6.2 Hashes, commitments and nullifiers . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . 13

     6.3 Off-chain certificate cryptography . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . 13

 7. Midnight layer (contracts/origin)                                                                              14
     7.1 Ledger state . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . 14

     7.2 Circuits . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . 14

     7.3 Design notes the team must agree on . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . 15

     7.4 Design sketch (pseudocode, not compiled) . . . . . . . . . . . . . . . . . . . . . . . . . . . . . 15

     7.5 Midnight.js wiring (MidnightAdapter)        . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . 15

     7.6 Testing and performance        . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . 16

 8. Cardano layer (CardanoAdapter)                                                                                 16
     8.1 Network, wallets and provider . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . 16

     8.2 Metadata rules . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . 17

     8.3 Record types . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . 17

     8.4 Writing and reading . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . 17



Team document · simulated issuers and synthetic data only                                                         Page 2
Ceylon Origin Proof · Technical Design & 14-Day Build Roadmap                                         v1 · December 2026




 9. Backend (apps/backend)                                                                                         18
     9.1 Modules     . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . 18

     9.2 Auth for the hackathon       . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . 18

     9.3 Batch state machine . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . 18

     9.4 Certificate rule engine . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . 19

     9.5 Delivery flow and SMS simulator . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . 19

     9.6 API catalogue     . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . 19

     9.7 Cross-cutting rules . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . 20

 10. Databases                                                                                                     20
     10.1 Schemas . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . 20

     10.2 Tables . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . 21

     10.3 Indexes, integrity and secrets      . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . 21

     10.4 Seed and reset . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . 22

 11. AI service (services/ai)                                                                                      22
     11.1 Endpoints . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . 22

     11.2 Synthetic data (Days 1–3)       . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . 22

     11.3 Models and rules . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . 22

 12. Frontend (apps/web)                                                                                           23
     12.1 Routes and screens . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . 23

     12.2 Implementation rules . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . 23

 13. End-to-end flows                                                                                              24
     13.1 Bootstrap (once per environment) . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . 24

     13.2 Register a producer . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . 24

     13.3 Record and confirm a delivery . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . 24

     13.4 Issue certificates . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . 24

     13.5 Build, prove and publish a batch . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . 25

     13.6 Buyer verification (GET /verify/:batchId) . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . 25

 14. Security and threat model                                                                                     25
     14.1 Hardening checklist . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . 26

 15. Testing strategy                                                                                              26
     15.1 Layers     . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . 26

     15.2 Definition of done (every task) . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . 26

     15.3 Attack test cases . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . 26

 16. Team collaboration                                                                                            27
     16.1 Ownership and review partners          . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . 27

     16.2 Daily rhythm . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . 27

     16.3 Working agreements . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . 27

     16.4 Handoffs (who gives what to whom, by when) . . . . . . . . . . . . . . . . . . . . . . . . . . . 28




Team document · simulated issuers and synthetic data only                                                         Page 3
Ceylon Origin Proof · Technical Design & 14-Day Build Roadmap                                        v1 · December 2026




 17. The 14-day roadmap                                                                                           28
     17.1 Phase goals . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . 29

     17.2 Day-by-day plan       . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . 29

     17.3 Gate checklists . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . 30

 18. Technical risks and fallbacks                                                                                30

 19. Before Day 1 and Day 1 morning checklist                                                                     31

 20. Glossary                                                                                                     31




Team document · simulated issuers and synthetic data only                                                        Page 4
Ceylon Origin Proof · Technical Design & 14-Day Build Roadmap                                              v1 · December 2026




 1. About this document
 This is the engineering handbook for building Ceylon Origin Proof in 14 days with five people. It
 describes every technical part of the system — Midnight contract, Cardano records, backend,
 databases, AI service and frontend — how they connect, in what order to build them, and how the
 team works together so that the pieces fit on the first try.

 It deliberately leaves out the pitch, slides and demo script. Those are handled separately once the
 system works.


 1.1 How to read it
 If you are…                 Read first                                             Then

 Everyone                    §2 Overview, §3 Architecture, §4 Repository, §5        Your own section in depth
                             Shared contracts, §16 Collaboration, §17 Roadmap

 M1 · Midnight lead          §6 Cryptography, §7 Midnight layer                     §13 End-to-end flows, §15 Testing

 M2 · Credentials,           §6 Cryptography, §8 Cardano layer, §14 Security        §7.3 circuits (you co-design credential
 Cardano, security                                                                  format)

 M3 · AI & data              §11 AI service, §10 Database (synthetic seed)          §5 Rulebook, §13 flows

 M4 · Backend &              §9 Backend, §10 Database, §13 flows                    Everything — you own integration
 integration

 M5 · Frontend               §12 Frontend, §9.6 API catalogue                       §13 flows, §5 shared types



 1.2 Conventions
  • Must / Should / Could follow the MVP tiers. Must items are required for Gate C (end of Day 9).
  • VERIFY marks a fact about external tooling that must be checked against current documentation.
  • Producer = a GI-registered cinnamon grower. Collector = the processor / collection centre that
     records deliveries. Issuer = a simulated certification body (GI issuer, EDB-role mark issuer,
     SLSI-role inspection issuer).
  • Weights are integers in grams inside circuits and the database (no floating point anywhere near a
     proof). The UI shows kg.
  • Percentages and loss allowances are integers in basis points (1% = 100 bp).


 2. System overview
 Ceylon Origin Proof is a privacy-preserving verification layer for Sri Lankan exports. A product is
 described by a rulebook; the first rulebook is Ceylon Cinnamon and a second (black pepper) proves
 the engine is generic.


 2.1 The three layers, technically
 Layer                Where it runs         What it guarantees                                 Technique

 1. Origin            Midnight contract +   Every gram in a batch came from a recorded,        Commitments in Merkle
 (private)            local proof server    grower-confirmed delivery by a valid,              trees, hidden running totals,
                                            unrevoked, GI-eligible producer who stayed         nullifiers, ZK proofs
                                            within capacity; no delivery is reused; weight     (Compact)
                                            balances

 2. Certification     Backend rule engine   Each exporter / consignment certificate is         Ed25519 signatures, SHA-256
 (open)               + Cardano registry    unaltered, signed by a registered issuer,          fingerprints, status events on
                                            within its dates, not revoked, in scope for this   Cardano, per-type rules
                                            exporter, product and batch




Team document · simulated issuers and synthetic data only                                                               Page 5
Ceylon Origin Proof · Technical Design & 14-Day Build Roadmap                                         v1 · December 2026




 Layer              Where it runs           What it guarantees                            Technique

 3. Batch           Backend verify          A buyer sees every check with its own state   Cardano batch certificate
 (buyer-facing)     endpoint + buyer        and an overall result, independently          (metadata) + Midnight
                    portal                  re-checkable on Cardano                       contract state + live re-check
                                                                                          at scan time



 2.2 Technical goals
  • One command (pnpm dev:all or docker compose up) starts the whole stack locally.
  • Main branch always runs the full cinnamon flow: register → deliver → confirm → certificates → batch
    → proof → Cardano → verify.
  • No sensitive data ever leaves the backend except as commitments, proofs, fingerprints and agreed
    public claims.
  • Every failure has a named, explainable reason that the buyer portal can show.
  • Adding a product = adding a rulebook file + seed data, not changing contract or API code.


 2.3 Non-goals (do not build)
  • Real SMS gateway, real government / ACCPGI / SLSI integration, real certificate issuance, mainnet.
  • Multiple collectors per producer per year (one collector updates a producer's total).
  • User accounts with passwords. A demo role switcher with signed demo tokens is enough.
  • Wallet connection in the browser for business users. The backend holds the transaction wallets.


 3. Architecture
 Five runtime components, two external networks. A single backend instance simulates every
 organisation's private store for the hackathon; the boundaries between organisations are kept as
 separate database schemas and key stores so they could be split into separate deployments later.




Team document · simulated issuers and synthetic data only                                                         Page 6
Ceylon Origin Proof · Technical Design & 14-Day Build Roadmap                                                                   v1 · December 2026




   Frontend · Next.js 15 (App Router) + React + TypeScript + Tailwind
   /issuer/gi · /issuer/certs · /collector · /sms · /exporter · /verify/[batchId] · /dashboard · /alerts
   TanStack Query · SSE for proof progress · QR generate + camera scan · demo role switcher




                                               REST + SSE


   Backend · Node.js 22 + TypeScript + Fastify                                                       AI service · Python 3.11 + FastAPI
   Modules: rulebooks · issuers · credentials · certificates · deliveries                            POST /score-delivery
   batches · verification · sms-sim · dashboard · alerts                                             POST /check-capacity
   Adapters: MidnightAdapter (Midnight.js) · CardanoAdapter (Mesh)                                   POST /issuer-patterns
   AiClient (HTTP) · KeyStore · Job runner (pg-boss) · SSE hub                                       (Could) POST /extract-certificate
   Certificate rule engine · Batch state machine · zod validation                                    scikit-learn IsolationForest + rules




                                                                                                            build + submit tx
                       SQL                                                  deploy / call circuits



   Private data stores                              Midnight (VERIFY versions)                              Cardano Preprod
   PostgreSQL 16                                    Compact contract: origin.compact                        Mesh SDK tx builder
    schemas: issuer, collector,                     Local: node + indexer +                                 Blockfrost (or Koios) API
    exporter, public, ops                            proof server (Docker)                                  Metadata label 20261
   Midnight private state                           Later: Preview / Preprod                                Admin + exporter wallets
    (LevelDB via Midnight.js)                       Ledger: trees, sets, maps                               Issuer registry, status,
   Key store (encrypted JSON)                       Circuits: 6 (+1 Could)                                  batch certs, totals
   Certificate files (./storage)




     Figure 1 — Component architecture. The browser never talks to a chain directly; the backend is the only writer.



 3.1 Component responsibilities
 Component               Owns                                                          Talks to                                 Owner

 Frontend                All screens, QR, role switcher, progress UI,                  Backend REST + SSE only                  M5
                         result rendering

 Backend API             Business logic, rule engine, state machines,                  Postgres, Midnight, Cardano,             M4
                         orchestration, auth                                           AI

 MidnightAdapter         Contract deploy/join, circuit calls, private                  Proof server, Midnight                   M1 (code) + M4
                         state, witnesses                                              node/indexer                             (wiring)

 CardanoAdapter          Metadata schemas, tx build/sign/submit,                       Blockfrost / Koios, Preprod              M2
                         reads, confirmation polling

 KeyStore + crypto       Issuer/grower/admin keys, signatures,                         Backend modules                          M2
                         fingerprints, canonical JSON

 AI service              Anomaly scores, capacity sanity, issuer                       Called by backend only                   M3
                         patterns, OCR (Could)

 Database                Schemas, migrations, seed, reset                              Backend                                  M4 (M3 for seed
                                                                                                                                data)



 3.2 Trust boundaries and what crosses them
 Boundary                          Crosses                                                           Never crosses

 Backend → Midnight                Commitments, Merkle roots, nullifiers, revocation                 Producer IDs, names, phone numbers,
 (public ledger)                   codes, batch fingerprint, public claims (weight,                  per-delivery weights, running totals,
                                   producer count, districts bitmask, smallholder                    prices
                                   count)




Team document · simulated issuers and synthetic data only                                                                                   Page 7
Ceylon Origin Proof · Technical Design & 14-Day Build Roadmap                                              v1 · December 2026




 Boundary                    Crosses                                              Never crosses

 Backend → Midnight          Witness values for proving (runs locally, same       Nothing leaves the local machine
 (proof server)              machine)

 Backend → Cardano           Issuer public keys, status events, certificate       Any private record or full document
                             fingerprints, batch certificate, national totals

 Backend → AI service        Delivery features, capacity and land size, issuer    Keys, phone numbers, names
                             IDs (pseudonymous codes)

 Backend → Browser           Role-scoped data; buyer gets only VerifyResult       Other parties' private records



 3.3 Deployment (local and hosted)
 Service                  Image / runtime                             Port       Notes

 postgres                 postgres:16                                 5432       Volume pgdata; init script creates
                                                                                 schemas

 midnight-node,           Midnight local standalone stack (VERIFY     per docs   Local network for Days 1–8; switch via
 indexer                  image names)                                           env

 proof-server             Midnight proof server image (VERIFY         6300       Must match compiler + ledger version
                          tag)

 backend                  node:22                                     4000       Fastify; SSE at /events

 ai                       python:3.11-slim                            8000       FastAPI + uvicorn

 web                      node:22                                     3000       Next.js dev / start

 A docker-compose.yml runs postgres, the Midnight stack, proof server and ai. Backend and web run
 with pnpm dev for fast reload. For a hosted copy, backend + ai + postgres + proof server go on one VM
 (4 vCPU / 8–16 GB RAM, proving is CPU-heavy); web can go on Vercel.


 4. Repository, tooling and environment

 4.1 Monorepo layout
 ceylon-origin-proof/
 ├─ apps/
 │ ├─ web/                   Next.js frontend (M5)
 │ └─ backend/               Fastify API (M4)
 │     └─ src/
 │         ├─ domain/        entities, value objects, rule definitions (no I/O)
 │         ├─ application/   use cases: RegisterProducer, RecordDelivery, BuildBatch, VerifyBatch …
 │         ├─ infrastructure/ db (Drizzle), midnight/, cardano/, ai/, keystore/, jobs/, sse/
 │         └─ api/           routes, zod schemas, auth hooks
 ├─ contracts/
 │ └─ origin/                Compact contract, witnesses, simulator tests (M1)
 ├─ services/
 │ └─ ai/                    FastAPI service + data generator + notebooks (M3)
 ├─ packages/
 │ ├─ shared/                TS types, zod schemas, rulebooks/*.json, enums (M4 owns, all edit via PR)
 │ └─ crypto/                canonical JSON, hashing, Ed25519, commitment helpers (M2)
 ├─ infra/                   docker-compose.yml, db/init.sql, scripts/
 ├─ docs/                    ADRs, threat model, API notes, runbook
 └─ e2e/                     Playwright end-to-end tests (M4 + M5)


 The backend follows a Clean-Architecture split: domain has no I/O and is unit-tested; application use
 cases orchestrate; infrastructure implements ports (OriginLedgerPort, PublicRegistryPort,
 AnomalyPort, KeyStorePort). Each port has a mock implementation from Day 2, which is what lets
 five people build in parallel before the chains are ready.




Team document · simulated issuers and synthetic data only                                                             Page 8
Ceylon Origin Proof · Technical Design & 14-Day Build Roadmap                                        v1 · December 2026




 4.2 Toolchain and version pinning
 Tool                      Version                               Notes

 Node.js                   22 LTS                                Required by Midnight.js; use .nvmrc

 pnpm                      9.x                                   Workspaces; lockfile committed

 TypeScript                5.x, strict                           Shared tsconfig.base.json

 Compact compiler          VERIFY — match ledger 9 support       Pin exact version in
                           matrix                                contracts/origin/COMPACT_VERSION

 Midnight.js packages      VERIFY — one matching set             All @midnight-ntwrk/* pinned to the same release

 Proof server image        VERIFY — matching tag                 Never use :latest

 @meshsdk/core             latest stable at Day 1, then pinned   Preprod + Blockfrost provider

 PostgreSQL                16                                    Drizzle ORM + drizzle-kit migrations

 Python                    3.11                                  FastAPI, pydantic v2, scikit-learn, pandas, uvicorn

 Next.js                   15                                    App Router, TanStack Query, Tailwind, qrcode,
                                                                 @zxing/browser

 Testing                   Vitest, Playwright, pytest            One test command per package

 OS                        Linux / macOS; Windows via WSL2 +     Midnight tooling expects a Unix shell
                           Docker Desktop


  Version rule (Day 1, M1 owns): Midnight moved to ledger 9 in early November 2026 and retired older
  hosted endpoints in October 2026. Before any contract code, M1 copies the compiler, Midnight.js and
  proof-server versions from the official support matrix into docs/VERSIONS.md. Nobody upgrades any of
  them after Day 2 without a team decision.



 4.3 Environment variables
 # apps/backend/.env.example
 DATABASE_URL=postgres://cop:cop@localhost:5432/cop
 MIDNIGHT_NETWORK=local            # local | preview | preprod
 MIDNIGHT_NODE_URL=...             # VERIFY from docs
 MIDNIGHT_INDEXER_URL=...          # VERIFY
 MIDNIGHT_INDEXER_WS_URL=...       # VERIFY
 PROOF_SERVER_URL=http://localhost:6300
 MIDNIGHT_CONTRACT_ADDRESS=        # filled by deploy script
 PRIVATE_STATE_DIR=./.midnight-state
 CARDANO_NETWORK=preprod
 CARDANO_API_URL=https://cardano-preprod.blockfrost-m1.dmtr.host
 CARDANO_API_KEY=...                 # Demeter key; never commit
 KOIOS_API_KEY=                      # optional fallback key
 CARDANO_ADMIN_MNEMONIC_FILE=./secrets/admin.mnemonic       # imported by keys:init; never commit
 CARDANO_EXPORTER_MNEMONIC_FILE=./secrets/exporter.mnemonic # imported by keys:init; never commit
 METADATA_LABEL=20261
 KEYSTORE_FILE=./secrets/keystore.json.enc
 KEYSTORE_PASSPHRASE=...
 AI_URL=http://localhost:8000
 DEMO_JWT_SECRET=...
 CHAIN_MODE=real                   # real | mock (mock = in-memory ports for UI work)



 4.4 Branching, commits and reviews
  • main is always runnable. Work on short-lived branches: feat/record-delivery, feat/buyer-portal.
  • Fewer, meaningful commits: squash-merge each PR into one commit with a clear message
      (feat(contract): recordDelivery with hidden capacity total). Conventional Commit
      prefixes: feat, fix, test, refactor, docs, chore.
  • Every PR needs one approval from the member's review partner (§15.2) and green CI.




Team document · simulated issuers and synthetic data only                                                         Page 9
Ceylon Origin Proof · Technical Design & 14-Day Build Roadmap                                        v1 · December 2026




  • PRs that change packages/shared need approval from M4 and every consumer, and must be
       announced in the team channel.
  • Merge to main at least once a day per member; no branch lives longer than two days.


 4.5 Continuous integration (GitHub Actions)
 Job                      Runs                                                                 Blocks merge?

 lint-typecheck           eslint + tsc for all TS packages; ruff + mypy for AI                 Yes

 unit                     Vitest (shared, crypto, backend domain), pytest (ai)                 Yes

 contract                 Compile Compact (pinned compiler in a container) + simulator tests   Yes, from Day 4

 integration              Backend against Postgres service + CHAIN_MODE=mock                   Yes, from Day 5

 e2e-nightly              Full stack incl. local Midnight; Playwright full flow                No (reported each
                                                                                               morning from Day 8)



 5. Shared contracts (packages/shared)
 These types are the agreement between all five members. They are locked at the end of Day 1
 (interface meeting) and changed afterwards only by PR with every consumer approving. Each type has
 a matching zod schema so the backend validates inputs and the frontend gets the same TypeScript
 type.


 5.1 Core types




Team document · simulated issuers and synthetic data only                                                        Page 10
Ceylon Origin Proof · Technical Design & 14-Day Build Roadmap                                     v1 · December 2026




 type Grams = number;                 // integer
 type BasisPoints = number;           // integer, 100 = 1%
 type Hex32 = string;                 // 64 lowercase hex chars

 interface Rulebook {
   product: 'cinnamon' | 'pepper';
   version: number;
   unit: 'g';
   period: { kind: 'calendar-year' | 'season'; current: string };   // '2026'
   producerIssuerRole: 'gi' | 'dea';
   credentialFields: string[];              // which fields the credential carries
   requiredCertificates: CertificateRequirement[];
   lossAllowanceBp: BasisPoints;            // processing loss allowed
   maxDeliveriesPerBatch: 10;               // must equal the circuit constant
   districts: { id: number; name: string }[];   // id = bit position in districtsMask
   publicClaims: ('weight'|'districts'|'producerCount'|'smallholderShare'|'giBacked')[];
   aiYieldRefKgPerAcre: { district: number; low: number; high: number }[];
 }

 interface CertificateRequirement {
   type: 'gi-mark-licence' | 'pcc-mark' | 'slsi-inspection';
   scope: 'exporter' | 'consignment';
   issuerRole: 'edb' | 'slsi';
   required: boolean;                       // missing => insufficient_evidence
 }

 interface ProducerCredential {             // private; opening of credCommit
   producerCode: string; product: string; districtId: number;
   capacityG: Grams; giEligible: boolean; smallholder: boolean;
   periodYear: number; issuerId: string; growerPk: Hex32; salt: Hex32;
 }

 interface Certificate {
   certId: string; type: CertificateRequirement['type']; issuerId: string;
   holderId: string; product: string;
   scope: { kind: 'exporter' } | { kind: 'consignment'; batchId: string };
   validFrom: string; validUntil: string;   // ISO dates
   documentSha256: Hex32;                   // fingerprint of the uploaded PDF
   payloadSha256: Hex32;                    // hash of canonical JSON of this object minus signature
   signature: string;                       // Ed25519 by issuer, 128 hex
 }

 interface Delivery { deliveryId: string; producerCode: string; collectorId: string;
   grams: Grams; date: string; status: 'pending'|'confirmed'|'rejected'|'recorded'; }

 interface BatchRequest { batchId: string; product: string; weightG: Grams;
   destination: string; deliveryIds: string[]; certificateIds: string[]; }

 type CheckState = 'valid'|'expired'|'revoked'|'not_applicable'|'insufficient_evidence'|'failed';
 interface CheckResult { name: string; layer: 'origin'|'certification'|'batch';
   state: CheckState; reasonCode: string; detail: string; }
 interface VerifyResult { batchId: string; checkedAt: string;
   overall: 'satisfied'|'not_satisfied'|'manual_review';
   claims: PublicClaims; checks: CheckResult[];
   cardanoTx: string; midnight: { contract: string; tx: string }; }



 5.2 The cinnamon rulebook (rulebooks/cinnamon.v1.json)
 Field                      Value for the MVP                                                 Who confirms

 product / period           cinnamon / calendar year 2026                                     M3 (research)

 producer issuer role       gi (simulated GI issuer: ACCPGI / Dept. of Cinnamon Development   —
                            role)

 unit                       grams of dried quills                                             M3: confirm quills vs
                                                                                              bark form

 lossAllowanceBp            placeholder 500 (5%) until researched                             M3 by Day 3




Team document · simulated issuers and synthetic data only                                                     Page 11
Ceylon Origin Proof · Technical Design & 14-Day Build Roadmap                                                v1 · December 2026




 Field                         Value for the MVP                                                        Who confirms

 required certificates         gi-mark-licence or pcc-mark (exporter scope, required) ·                 M2
                               slsi-inspection (consignment scope, required)

 districts (bit ids)           0 Galle · 1 Matara · 2 Kalutara · 3 Ratnapura · 4 Hambantota (VERIFY     M3
                               the five GI districts against the GI specification)

 maxDeliveriesPerBatch         10 (circuit constant N)                                                  M1 after proof-time
                                                                                                        test

 public claims                 weight, districts, producerCount, smallholderShare, giBacked             —

 AI yield reference            kg dried quills per acre per year, low/high per district (researched)    M3

 The pepper rulebook (Day 10) differs only in issuer role (simulated Department of Export Agriculture),
 period (season), loss allowance, districts and an empty certificate requirement list.


 5.3 Reason codes (shared enum)
 Every failed check returns a stable code so the UI, tests and logs agree. The UI maps codes to
 plain-language text.

 Layer                 Codes

 origin                ORIGIN_OK · CAPACITY_EXCEEDED · DELIVERY_UNKNOWN · DELIVERY_REUSED ·
                       CREDENTIAL_REVOKED · WRONG_PRODUCT · NOT_GI_ELIGIBLE · WEIGHT_IMBALANCE ·
                       UNREGISTERED_ISSUER · GROWER_NOT_CONFIRMED · PROOF_FAILED

 certification         CERT_OK · CERT_TAMPERED · CERT_SIG_INVALID · ISSUER_UNKNOWN · ISSUER_SUSPENDED ·
                       CERT_EXPIRED · CERT_NOT_YET_VALID · CERT_REVOKED · SCOPE_HOLDER_MISMATCH ·
                       SCOPE_PRODUCT_MISMATCH · SCOPE_BATCH_MISMATCH · CERT_MISSING

 batch                 BATCH_OK · CARDANO_RECORD_MISSING · CARDANO_RECORD_MISMATCH ·
                       MIDNIGHT_RECORD_MISSING · FINGERPRINT_MISMATCH



 6. Cryptography and identity
 Owned by M2 in packages/crypto, used by everyone. Two families of primitives are used and must
 never be mixed up: off-chain (SHA-256, Ed25519, canonical JSON) for certificates and Cardano, and
 in-circuit (Compact's persistent hash / commitment functions, VERIFY names) for everything Midnight
 checks.


 6.1 Keys
 Key                           Type                        Held by (demo)             Used for

 Admin (registry root)         Compact secret (32 B) +     Backend key store          registerIssuer / registerExporter circuits;
                               Cardano wallet                                         signing Cardano registry txs

 Issuer keys (GI,              Ed25519 (off-chain) +       Key store, one per         Signing certificates and status events;
 EDB-role, SLSI-role)          Compact secret (GI issuer   simulated issuer           issueCredential / revokeCredential
                               only)

 Grower secret                 Compact secret (32 B)       Key store (SMS             Proves the grower confirmed a delivery
                                                           simulator acts for the     (knowledge of secret)
                                                           grower)

 Collector secret              Compact secret              Key store                  Authorises recordDelivery

 Exporter secret + wallet Compact secret +                 Key store / mnemonic       createBatch; signing and paying for
                          Ed25519 + Cardano                file                       batch certificate
                          wallet

 Midnight wallet               Midnight wallet seed        Backend                    Paying Midnight transaction fees on the
                               (VERIFY)                                               chosen network




Team document · simulated issuers and synthetic data only                                                                 Page 12
Ceylon Origin Proof · Technical Design & 14-Day Build Roadmap                                       v1 · December 2026




 Demo key store: one AES-256-GCM encrypted JSON file, decrypted at backend start with a passphrase
 from env. Long-lived keys and Cardano mnemonics stay in this store and never go to the database,
 logs, browser or AI service. `pnpm keys:init` generates demo keys and imports the already-funded
 admin and exporter mnemonic files; it refuses to overwrite an existing key store. Per-record
 openings stored in the database use application-level AES-GCM encryption.


 6.2 Hashes, commitments and nullifiers
 All in-circuit values use domain-separated hashes so a value of one kind can never be replayed as
 another. H(tag, …) below means Compact's persistent hash over the tag and fields; Commit(…) means
 a hiding commitment with a random salt.

 Value                  Definition                                                            Public?

 issuerKeyHash          H('cop:issuer', issuerSecret)                                         Yes — stored in
                                                                                              issuerKeys set

 growerPk               H('cop:grower', growerSecret)                                         No — only inside
                                                                                              credential opening

 credCommit             Commit('cop:cred', producerCode, product, districtId, capacityG,      Yes — leaf in credentials
                        giEligible, smallholder, periodYear, issuerKeyHash, growerPk; salt)   tree

 producerKey            H('cop:pkey', producerCode, periodYear)                               Yes — map key for
                                                                                              hidden totals
                                                                                              (pseudonymous)

 totalCommit            Commit('cop:tot', producerKey, totalG; salt_t)                        Yes — value in
                                                                                              producerTotals map

 deliveryCommit         H('cop:dlv', deliverySecret, producerKey, credCommit, grams,          Yes — leaf in deliveries
                        dayNumber, collectorKeyHash)                                          tree

 nullifier              H('cop:nul', deliverySecret)                                          Yes — added to spent
                                                                                              set when used in a
                                                                                              batch

 revocationCode         H('cop:rev', credCommit)                                              Yes — added to revoked
                                                                                              set

 batchFingerprint       H('cop:batch', batchIdHash, product, weightG, claimsHash,             Yes — in batch record
                        certResultsHash, nullifiersRoot)                                      and Cardano


  Why a deliverySecret? The nullifier must be unlinkable to the delivery commitment for observers, yet
  deterministic for the contract. Only the collector/exporter side knows deliverySecret, so nobody else can
  compute which commitment a nullifier spends. Generate it with a CSPRNG, 32 bytes, stored only in the
  collector schema.



 6.3 Off-chain certificate cryptography
  1. Canonical JSON: RFC 8785 (JCS) serialisation of the certificate object without its signature field.
  2. payloadSha256 = SHA-256 of the canonical bytes; documentSha256 = SHA-256 of the uploaded
     PDF bytes.
  3. Signature = Ed25519(issuerPrivateKey, payloadSha256 bytes). Library: @noble/ed25519 +
     @noble/hashes.
  4. Verification = recompute both hashes from stored data and file, then verify the signature against
     the issuer's public key as published on Cardano (not the one in our own database).




Team document · simulated issuers and synthetic data only                                                       Page 13
Ceylon Origin Proof · Technical Design & 14-Day Build Roadmap                                                          v1 · December 2026




 7. Midnight layer (contracts/origin)
 Owned by M1, reviewed by M4. Build order is strict: smallest working slice first (register issuer → issue
 one credential → record one delivery → batch of one), then widen. Everything below is a design; exact
 Compact syntax, ledger ADT names and standard-library functions are VERIFY items to check against
 the Compact reference for the pinned compiler.


 7.1 Ledger state
 Field                           Type (VERIFY)                            Purpose

 adminKeyHash                    Cell / sealed field Bytes<32>            Set once at deploy; authorises registrations

 currentYear                     Cell Uint<16>                            Period check for credentials (set by admin); avoids
                                                                          relying on chain time

 issuerKeys                      Set<Bytes<32>>                           Registered GI issuer key hashes

 collectorKeys /                 Set<Bytes<32>>                           Registered collector and exporter key hashes
 exporterKeys

 credentials                     HistoricMerkleTree<10,                   credCommit leaves (1,024 producers); historic so older
                                 Bytes<32>>                               roots stay provable

 revoked                         Set<Bytes<32>>                           revocationCodes

 producerTotals                  Map<Bytes<32>, Bytes<32>>                producerKey → totalCommit

 deliveries                      HistoricMerkleTree<12,                   deliveryCommit leaves (4,096)
                                 Bytes<32>>

 spent                           Set<Bytes<32>>                           Nullifiers of deliveries already exported

 batches                         Map<Bytes<32>, BatchRecord>              batchIdHash → {fingerprint, product, weightG,
                                                                          producerCount, districtsMask, smallholderCount,
                                                                          certResultsHash, exporterKeyHash}



 7.2 Circuits
 Circuit               Public inputs       Witnesses (private)      Assertions                                          Ledger effect

 registerIssuer /      keyHash             adminSecret              H(adminSecret) = adminKeyHash                       insert keyHash
 registerCollector /
 registerExporter

 setYear               year                adminSecret              admin check                                         currentYear :=
                                                                                                                        year

 issueCredential       credCommit,         issuerSecret,            issuer registered; credCommit recomputes            insert leaf; map[p
                       producerKey,        credential opening,      from opening; periodYear = currentYear;             roducerKey] :=
                       initTotalCommit     salt_t                   initTotalCommit = Commit(producerKey, 0;            initTotalCommit
                                                                    salt_t); producerKey not already in map

 revokeCredential      revocationCode      issuerSecret,            issuer registered; code = H('cop:rev',              insert into
                                           credCommit               credCommit)                                         revoked

 recordDelivery        deliveryCommit,     collectorSecret,         collector registered; credential in tree and not    insert delivery
                       producerKey,        growerSecret,            revoked; periodYear current; H(growerSecret)        leaf; map[produce
                       newTotalCommit      credential opening +     = growerPk; map[producerKey] =                      rKey] :=
                                           Merkle path, old total   Commit(old); old + grams ≤ capacityG; grams         newTotalCommit
                                           + salt, new salt,        > 0; newTotalCommit = Commit(old+grams);
                                           grams, day,              deliveryCommit recomputes
                                           deliverySecret

 createBatch (N =      batchIdHash,        exporterSecret; per      exporter registered; per used slot: delivery in     insert nullifiers; b
 10 slots)             product, weightG,   slot: used flag,         tree, credential in tree, not revoked, product      atches[batchIdHa
                       lossBp, claims,     delivery opening +       matches, giEligible, nullifier not spent and        sh] := record
                       certResultsHash,    path, credential         unique within batch; Σgrams × (10000 −
                       fingerprint         opening + path           lossBp) ≥ weightG × 10000; claims recompute
                                                                    (distinct producers, districts bitmask,
                                                                    smallholder count); fingerprint recomputes;
                                                                    batchIdHash unused




Team document · simulated issuers and synthetic data only                                                                             Page 14
Ceylon Origin Proof · Technical Design & 14-Day Build Roadmap                                v1 · December 2026




 Circuit            Public inputs     Witnesses (private)       Assertions                    Ledger effect

 (Could) proveGro   producerKey,      credential opening,       total ≥ threshold             none (proof only)
 werIncome          thresholdG        total opening



 7.3 Design notes the team must agree on
  • Authorisation without msg.sender. Compact circuits prove knowledge of a secret whose hash is
    registered on the ledger. Every privileged circuit takes the caller's secret as a witness. This is the
    standard pattern; confirm with the official examples.
  • Disclosure. Recent Compact versions require explicit disclose() when witness-derived data
    reaches the public ledger. Every public input above is deliberately disclosed; nothing else may be
    (VERIFY behaviour for the pinned compiler).
  • Grower confirmation. recordDelivery requires growerSecret. In the MVP the backend holds it and
    only releases it to the proof call after the SMS simulator receives "1". In production the grower's
    own device would hold it (two-step propose/confirm circuits) — state this as a simplification.
  • Distinct producer count. With N = 10 the circuit compares producerKeys pairwise (45
    comparisons) to count distinct producers and smallholders. Keep N small.
  • Padding. Unused slots carry used = false and dummy values; every assertion is guarded by the
    flag. A batch must have ≥ 1 used slot.
  • Batches larger than 10 deliveries are built as sub-batches; the backend links them under one
    export batch ID (Should). For the MVP, design demo batches with ≤ 10 deliveries.
  • Expiry. Credentials carry periodYear checked against currentYear; finer expiry dates are enforced
    off-chain plus revocation.
  • Fallback if hidden totals block progress (Day 5 decision): drop producerTotals and check
    capacity in createBatch only, using a public per-producer spent-total commitment updated at batch
    time.


 7.4 Design sketch (pseudocode, not compiled)
 This sketch shows the shape and order of checks for M1 to translate into real Compact. It is
 intentionally not valid syntax.

 circuit recordDelivery(deliveryCommit, producerKey, newTotalCommit):
   ck = H("cop:collector", witness.collectorSecret)
   assert collectorKeys.member(ck)
   c = witness.credentialOpening()
   cc = Commit("cop:cred", c.fields..., c.salt)
   assert credentials.checkRoot(pathRoot(witness.credPath, cc))
   assert !revoked.member(H("cop:rev", cc))
   assert c.periodYear == currentYear
   assert H("cop:grower", witness.growerSecret) == c.growerPk
   assert H("cop:pkey", c.producerCode, c.periodYear) == producerKey
   t = witness.oldTotal()
   assert producerTotals.lookup(producerKey) == Commit("cop:tot", producerKey, t.value, t.salt)
   g = witness.grams()
   assert g > 0 && t.value + g <= c.capacityG
   assert newTotalCommit == Commit("cop:tot", producerKey, t.value + g, witness.newSalt)
   assert deliveryCommit == H("cop:dlv", witness.deliverySecret, producerKey, cc, g, witness.day, ck)
   deliveries.insert(disclose(deliveryCommit))
   producerTotals.insert(disclose(producerKey), disclose(newTotalCommit))



 7.5 Midnight.js wiring (MidnightAdapter)
 M1 writes the adapter functions against the compiled contract; M4 wires them into use cases.
 Providers (VERIFY package names for the pinned release): wallet provider, HTTP proof provider (proof
 server URL), indexer public-data provider, level private-state provider, node ZK-config provider
 (compiled keys and circuits).



Team document · simulated issuers and synthetic data only                                               Page 15
Ceylon Origin Proof · Technical Design & 14-Day Build Roadmap                                         v1 · December 2026




 Adapter method                 Does                                                        Returns

 deploy()                       Deploy contract, run setYear + register admin-held keys;    contractAddress
                                save address to ops.contract

 registerKey(kind, keyHash)     registerIssuer / Collector / Exporter                       txId

 issueCredential(opening)       Computes commitments, calls circuit                         {txId, credCommit,
                                                                                            leafIndex}

 recordDelivery(input)          Loads Merkle path + total opening from DB, sets             {txId, deliveryCommit,
                                call-scoped private state, calls circuit                    leafIndex, newTotal}

 revokeCredential(credCom       Calls circuit                                               txId
 mit)

 createBatch(input)             Builds 10 slots + paths, computes claims and fingerprint,   {txId, batchIdHash,
                                calls circuit                                               fingerprint}

 readBatch(batchIdHash)         Reads contract state from indexer                           BatchRecord | null

 merklePath(tree, leafIndex)    Computes path from the current tree state                   path

 Witness strategy. Compact witnesses read from the contract's private state. Before each call the
 adapter writes exactly the openings that call needs into a call-scoped private state object, and clears it
 afterwards. The durable private records live in Postgres (owned by each party's schema); LevelDB
 holds only what Midnight.js itself needs.
 Progress events. Proving can take tens of seconds. The adapter emits proving → submitted →
 finalized events that the backend forwards to the browser over SSE.


 7.6 Testing and performance
  • Unit-test every circuit in the contract simulator / compiled JS runtime (Vitest) for success and each
    failure: over capacity, revoked, reused nullifier, duplicate within batch, wrong product, not
    GI-eligible, overweight, unregistered issuer/collector/exporter, wrong grower secret.
  • Measure proving time for recordDelivery and createBatch on Day 5–6 on the demo laptop. Target:
    recordDelivery < 30 s, createBatch < 90 s. If slower: N 10 → 6, tree depths down, and pre-warm the
    proof server.
  • Deploy to the hosted network (Preview/Preprod, VERIFY which is current) on Day 8 only if local is
    stable; otherwise stay local and record the hosted deployment separately.


 8. Cardano layer (CardanoAdapter)
 Owned by M2. Cardano carries only public, non-sensitive records that someone abroad must be able to
 check without trusting us. All records are transaction metadata under one label; no Plutus scripts are
 needed for the MVP.


 8.1 Network, wallets and provider
  • Network: Preprod. Two wallets: admin (registry records) and exporter (batch certificates). Fund
    both from the faucet on Day 1 and keep ≥ 200 test ADA each.
  • Provider: Blockfrost-compatible Demeter Preprod endpoint (API key in env); Koios as fallback.
    Library: Mesh SDK (MeshTxBuilder, BlockfrostProvider, MeshWallet from decrypted key store).
  • Metadata label: 20261 (team-chosen; VERIFY it is not a registered CIP-10 label in active use).




Team document · simulated issuers and synthetic data only                                                         Page 16
Ceylon Origin Proof · Technical Design & 14-Day Build Roadmap                                             v1 · December 2026




 8.2 Metadata rules
     • Every string ≤ 64 bytes (Cardano metadata limit). Long values (signatures = 128 hex) are split into
       arrays of ≤ 64-char chunks.
     • Every record: v (schema version), t (type), sim: true for simulated issuers.
     • Issuer-authored records carry an Ed25519 sig over SHA-256 of the canonical record without sig.
     • Registry records are trusted only if the transaction was signed by the admin address; readers check
       the transaction inputs.


 8.3 Record types
 t            Fields                                                  Written by           Trusted when

 iss.reg      id, role (gi|edb|slsi|dea), prod, name, pk (Ed25519     Admin wallet         Tx input from admin address
              hex), kh (Compact key hash)

 iss.st       id, st (active|suspended), d                            Admin wallet         Tx input from admin address

 cert.fp      cid, typ, iss, holder, prod, scope, from, to, dfp       Backend for issuer   sig verifies with iss pk from
              (document SHA-256), pfp (payload SHA-256), sig[]                             iss.reg

 cert.st      cid, st (revoked|suspended|active), d, sig[]            Backend for issuer   sig verifies

 cred.rev     rc (revocation code), iss, d, sig[]                     Backend for GI       sig verifies; mirrors Midnight
                                                                      issuer               revoked set

 batch        bid, prod, wkg, dist[], pc, shp (bp), fp, mn {c, tx},   Exporter wallet      sig by exporter pk; fp
              certs[{typ, cid, res}], exp, sig[]                                           matches Midnight record

 tot          prod, yr, capKg, provenKg, d                            Admin wallet         Tx input from admin address


 { "20261": { "v": 1, "t": "batch", "sim": true,
   "bid": "CC-2026-001", "prod": "cinnamon", "wkg": 1000,
   "dist": ["Galle", "Matara"], "pc": 8, "shp": 7500,
   "fp": "9f2c…(64 hex)", "mn": { "c": "<contract addr chunk>", "tx": "<midnight tx id>" },
   "certs": [ { "typ": "pcc-mark", "cid": "PCC-SIM-0042", "res": "valid" },
              { "typ": "slsi-inspection", "cid": "SLSI-SIM-7781", "res": "valid" } ],
   "exp": "EXP-SIM-01", "sig": ["<first 64 hex>", "<last 64 hex>"] } }



 8.4 Writing and reading
     • Write path: build → sign → submit → store tx hash with status submitted in ops.chain_txs → poll
       Blockfrost every 10 s until confirmed (timeout 5 min) → confirmed. Each write has an idempotency
       key so a retry never double-publishes.
     • Read path: a background job (every 30 s) pages /metadata/txs/labels/20261 and caches
       parsed, validated records in public.chain_records. Verification at scan time re-fetches the specific
       batch tx and the latest status records for the involved issuers and certificates, so revocations are
       never missed because of cache.
     • Explorer links: the buyer portal links every tx to a Preprod explorer (Cardanoscan / Cexplorer
       preprod).
     • (Could) native token: mint one CIP-25/CIP-68 token per batch so ownership can move with the
       shipment. Only after Day 9 gate.




Team document · simulated issuers and synthetic data only                                                           Page 17
Ceylon Origin Proof · Technical Design & 14-Day Build Roadmap                                              v1 · December 2026




 9. Backend (apps/backend)
 Owned by M4, reviewed by M2. The backend is the only component that writes to Postgres, Midnight
 and Cardano. It is a modular monolith: one deployable, internally split by organisation and by layer.


 9.1 Modules
 Module               Use cases                                                                Depends on

 rulebooks            Load and validate rulebook JSON at start; expose current rulebook        shared
                      per product

 issuers              Register simulated issuers; publish iss.reg / iss.st; register Compact   KeyStore, Cardano, Midnight
                      key hashes

 credentials          RegisterProducer (AI capacity check → issueCredential),                  AI, Midnight, Cardano
                      RevokeCredential

 certificates         IssueCertificate (sign + fingerprint + cert.fp), ChangeStatus            KeyStore, Cardano, storage
                      (cert.st), VerifyCertificate

 deliveries           ProposeDelivery, ConfirmDelivery (SMS), RecordOnChain,                   SMS-sim, AI, Midnight
                      ScoreDelivery

 batches              CreateDraft, AttachCertificates, Submit (state machine), Publish         certificates, Midnight,
                                                                                               Cardano

 verification         VerifyBatch for buyers (live re-check)                                   Cardano reader, Midnight
                                                                                               reader, rule engine

 sms-sim              Outbox / inbox of simulated SMS; reply parsing ("1" = confirm, "2"       SSE
                      = reject)

 dashboard / alerts   National totals, issuer activity, AI alerts list and review              Cardano, AI

 demo                 Role switcher login, reset, seed                                         all



 9.2 Auth for the hackathon
 POST /demo/login {role, partyId} returns a signed JWT (HS256, DEMO_JWT_SECRET) with role ∈
 {gi_issuer, cert_issuer, collector, exporter, admin}. Every route declares the roles it accepts; the buyer
 verification routes are public. A route can only read rows belonging to the token's partyId — enforce
 this in the repository layer, not only in the UI.


 9.3 Batch state machine
 State                Entered when                                 Next                  Failure goes to

 draft                Exporter creates batch                       validating (on        —
                                                                   submit)

 validating           Certificate rule engine + local              proving               rejected (reason code); no chain
                      pre-checks (capacity, reuse, weight) run                           tx

 proving              Job calls MidnightAdapter.createBatch        midnight_recorded     failed_proof (PROOF_FAILED +
                                                                                         circuit message)

 midnight_recorded    Midnight tx finalized                        publishing            —

 publishing           Cardano batch tx submitted                   published             publish_retry (max 3) →
                                                                                         failed_publish

 published            Cardano tx confirmed; QR becomes             (final)               —
                      active

 Pre-checks in validating mirror the circuit assertions using the private database. They exist to give
 fast, readable errors and to avoid paying for a proof that will fail; the circuit remains the source of
 truth. Jobs run on pg-boss (Postgres-backed queue) so a backend restart resumes in-flight batches.




Team document · simulated issuers and synthetic data only                                                                Page 18
Ceylon Origin Proof · Technical Design & 14-Day Build Roadmap                                                   v1 · December 2026




 9.4 Certificate rule engine
 Pure domain code, no I/O — inputs are the batch, the rulebook, the attached certificates, the files'
 hashes and a snapshot of Cardano records. Fully unit-tested by M4 with M2's attack cases.
  1. For each requirement in the rulebook: collect attached certificates of that type. None and required
     → insufficient_evidence (CERT_MISSING).
  2. Integrity: recompute documentSha256 from the stored file and payloadSha256 from canonical
     JSON; both must equal the cert.fp record on Cardano → else failed (CERT_TAMPERED).
  3. Issuer: issuer exists in iss.reg with the required role and latest iss.st is active → else failed
     (ISSUER_UNKNOWN / ISSUER_SUSPENDED). Signature verifies with the Cardano-published key →
     else failed (CERT_SIG_INVALID).
  4. Status: evaluation date within validFrom..validUntil → else expired / CERT_NOT_YET_VALID; latest
     cert.st not revoked → else revoked.
  5. Scope: holderId = batch exporter and product = batch product → else not_applicable
     (SCOPE_HOLDER_MISMATCH / SCOPE_PRODUCT_MISMATCH).
  6. Linkage: consignment certificates must name this batchId → else not_applicable
     (SCOPE_BATCH_MISMATCH).
  7. Requirement result = valid if at least one attached certificate passes all checks; otherwise the
     most informative failure.
  8. certResultsHash = SHA-256 of canonical JSON of the results list → passed into createBatch so the
     Midnight record commits to the certificate outcome.

 Overall result: any origin failure, or any required certificate failed / expired / revoked / not_applicable
 → not_satisfied; otherwise any insufficient_evidence → manual_review; otherwise satisfied.


 9.5 Delivery flow and SMS simulator
  1. Collector scans producer QR (payload: producerCode + card nonce) and enters kg → POST
     /deliveries creates status pending, runs a capacity pre-check against collector.producer_totals,
     asks AI for a score.
  2. sms-sim writes an outbound message to ops.sms_messages and pushes it over SSE to the phone
     screen.
  3. Grower replies "1" → POST /sms/inbound → delivery confirmed → job calls recordDelivery (needs
     growerSecret, released only now). "2" → rejected and an alert is raised.
  4. On Midnight finalization: store deliveryCommit, leafIndex, new total and salts; status recorded.
     Only recorded deliveries can be sold to an exporter.
  5. Transfer to exporter: POST /deliveries/transfer copies the delivery opening (including
     deliverySecret, encrypted) to exporter.purchases.


 9.6 API catalogue
 Method + path                    Role            Purpose                                            Key response

 POST /demo/login                 any             Role-switch token                                  {token}

 GET /rulebooks/:product          any             Current rulebook                                   Rulebook

 POST /issuers                    admin           Create simulated issuer, keys, iss.reg,            {issuerId, cardanoTx,
                                                  Compact registration                               midnightTx}

 POST /issuers/:id/status         admin           Suspend / reactivate                               {cardanoTx}

 POST /credentials                gi_issuer       Register producer (AI check first; override flag   {producerCode,
                                                  needed if flagged)                                 credCommit, qrPayload,
                                                                                                     aiCheck}

 POST /credentials/:code/revoke   gi_issuer       Revoke on Midnight + cred.rev on Cardano           {midnightTx, cardanoTx}




Team document · simulated issuers and synthetic data only                                                                    Page 19
Ceylon Origin Proof · Technical Design & 14-Day Build Roadmap                                                      v1 · December 2026




 Method + path                       Role             Purpose                                           Key response

 POST /certificates (multipart)      cert_issuer      Upload PDF + fields; sign, fingerprint, publish   Certificate
                                                      cert.fp

 POST /certificates/:id/status       cert_issuer      Revoke / suspend                                  {cardanoTx}

 POST /certificates/verify           any              Run five checks on one certificate                CheckResult[]

 POST /deliveries                    collector        Propose delivery                                  {deliveryId, status,
                                                                                                        remainingPct, aiFlags}

 POST /sms/inbound                   sms-sim          Grower reply                                      {deliveryId, status}

 GET /sms/:phone                     sms-sim          Message history                                   Message[]

 POST /deliveries/transfer           collector        Sell recorded deliveries to an exporter           {count}

 GET /exporter/deliveries            exporter         Available (unspent) deliveries                    DeliverySummary[]

 POST /batches                       exporter         Create draft                                      {batchId}

 POST /batches/:id/submit            exporter         Run state machine                                 {status}

 GET /batches/:id                    exporter         Status, claims, checks, txs, QR URL               Batch

 GET /verify/:batchId                public           Buyer verification (live)                         VerifyResult

 GET /dashboard/:product             public           Capacity vs proven exports, issuer activity       Dashboard

 GET /alerts, POST                   gi_issuer,       AI alerts                                         Alert[]
 /alerts/:id/review                  admin

 GET /events                         any (token)      SSE: sms, delivery, batch, chain events           event stream

 POST /demo/reset                    admin            Reset DB + redeploy or restore snapshot           {ok}



 9.7 Cross-cutting rules
  • Validation: zod on every body and query; shared schemas from packages/shared.
  • Idempotency: every chain write has an idempotency key (e.g. batch:CC-2026-001:cardano) stored
       in ops.chain_txs.
  • Logging: pino JSON logs with redaction of secrets, salts, phone numbers and opening fields.
  • Async by default: proofs and chain confirmations are always async jobs; HTTP requests never wait
       on a proof.
  • Mock mode: CHAIN_MODE=mock swaps Midnight and Cardano adapters for in-memory fakes with
       the same interface and realistic delays.


 10. Databases
 PostgreSQL 16 with Drizzle ORM. One database, five schemas. Schemas imitate separate
 organisations: in production each would be a different database owned by a different party. Midnight.js
 private state (LevelDB) lives on disk next to the backend.


 10.1 Schemas
 Schema               Owner organisation                  Contains

 issuer               Simulated issuers (GI, EDB-role,    Issuers, producers + credential openings, revocations, certificates
                      SLSI-role)                          issued

 collector            Processor / collection centre       Collectors, producer cards, deliveries + secrets, producer running
                                                          totals

 exporter             Exporter                            Exporters, purchased deliveries, batches, batch slots, held
                                                          certificates

 public               Nobody (mirrors public data)        Rulebooks, cached chain records, national totals

 ops                  The platform                        Chain tx tracking, jobs, SMS log, alerts, audit log, contract
                                                          deployment




Team document · simulated issuers and synthetic data only                                                                      Page 20
Ceylon Origin Proof · Technical Design & 14-Day Build Roadmap                                                          v1 · December 2026




 10.2 Tables
 Table                        Columns (type) — keys and constraints

 issuer.issuers               id text PK · role text CHECK in (gi, edb, slsi, dea) · product text · name text · ed25519_pk char(64) ·
                              compact_key_hash char(64) · status text · cardano_tx text · created_at timestamptz

 issuer.producers             id uuid PK · producer_code text UNIQUE · product · district_id smallint · land_size_acres numeric(6,2) ·
                              capacity_g bigint CHECK > 0 · gi_eligible bool · smallholder bool · period_year smallint · grower_phone
                              text · grower_pk char(64) · cred_salt char(64) · cred_commit char(64) UNIQUE · leaf_index int · issuer_id
                              FK · revoked bool · ai_check jsonb

 issuer.revocations           id uuid PK · producer_id FK · revocation_code char(64) UNIQUE · reason text · midnight_tx · cardano_tx ·
                              at

 issuer.certificates          cert_id text PK · type · issuer_id FK · holder_id text · product · scope_kind CHECK in (exporter,
                              consignment) · scope_batch_id text NULL · valid_from date · valid_until date · document_path text ·
                              document_sha256 char(64) · payload_sha256 char(64) · signature char(128) · status · cardano_tx

 collector.collectors         id text PK · name · compact_key_hash char(64)

 collector.producer_cards     producer_code PK · credential_opening jsonb (encrypted) · leaf_index · card_nonce

 collector.deliveries         id uuid PK · delivery_code text UNIQUE · producer_code FK · collector_id FK · grams bigint CHECK > 0 ·
                              delivery_date date · status CHECK in (pending, confirmed, rejected, recorded, transferred) ·
                              delivery_secret bytea (encrypted) · delivery_commit char(64) UNIQUE · leaf_index int · midnight_tx ·
                              ai_score real · ai_flags jsonb · created_at

 collector.producer_totals    producer_code PK · total_g bigint · total_salt char(64) · total_commit char(64) · updated_at

 exporter.exporters           id text PK · name · ed25519_pk · compact_key_hash · cardano_address

 exporter.purchases           delivery_id uuid PK · exporter_id FK · delivery_opening jsonb (encrypted) · purchased_at

 exporter.batches             id text PK · exporter_id FK · product · weight_g bigint · destination · loss_bp int · status · claims jsonb ·
                              cert_results jsonb · cert_results_hash char(64) · batch_id_hash char(64) · fingerprint char(64) ·
                              midnight_tx · cardano_tx · failure_code · created_at · updated_at

 exporter.batch_deliveries    batch_id FK · delivery_id FK UNIQUE · slot smallint CHECK 0–9 · nullifier char(64) UNIQUE · PK (batch_id,
                              slot)

 exporter.batch_certificate   batch_id FK · cert_id · PK (batch_id, cert_id)
 s

 public.rulebooks             product + version PK · json jsonb · active bool

 public.chain_records         tx_hash + idx PK · type · payload jsonb · signer_ok bool · sig_ok bool · block_time · fetched_at

 public.national_totals       product + year PK · capacity_kg · proven_kg · cardano_tx

 ops.chain_txs                id uuid PK · chain (midnight|cardano) · kind · idempotency_key UNIQUE · status · tx_hash · attempts ·
                              last_error · created_at · updated_at

 ops.sms_messages             id uuid PK · phone · direction (out|in) · body · delivery_id FK NULL · created_at

 ops.alerts                   id uuid PK · type · target_kind · target_id · score real · reason text · reviewed bool · created_at

 ops.audit_log                id bigserial PK · actor_role · actor_id · action · target · at

 ops.contract                 network PK · address · deployed_at · compiler_version



 10.3 Indexes, integrity and secrets
  • Indexes: deliveries(producer_code, status), deliveries(collector_id, delivery_date),
     batches(exporter_id, status), chain_records(type, block_time), alerts(reviewed, created_at).
  • UNIQUE on nullifier and on batch_deliveries.delivery_id gives a second, database-level guard
     against reuse (the circuit is the first).
  • Columns marked encrypted use application-level AES-GCM with a key from the key store, so a
     database dump does not reveal openings or delivery secrets.
  • Migrations: drizzle-kit generate + migrate; never edit applied migrations; one migration per PR.




Team document · simulated issuers and synthetic data only                                                                            Page 21
Ceylon Origin Proof · Technical Design & 14-Day Build Roadmap                                               v1 · December 2026




 10.4 Seed and reset
  • pnpm db:seed loads M3's synthetic producers, deliveries and labels into the issuer/collector
     schemas without chain writes (used for AI training and dashboard).
  • pnpm demo:seed creates the small on-chain demo set: 3 issuers, 1 collector, 1 exporter, 10
     producers, ~15 recorded deliveries, 2 certificates. It calls the real adapters, so it takes several
     minutes — run it ahead of time.
  • pnpm demo:reset restores a database snapshot paired with a pre-deployed contract address (fast)
     instead of redeploying (slow).


 11. AI service (services/ai)
 Owned by M3, reviewed by M5. Python 3.11, FastAPI, pydantic v2, scikit-learn. The AI flags with
 reasons; it never decides validity. Every response has a list of human-readable reasons.


 11.1 Endpoints
 Endpoint                  Input                                       Output                                   Tier

 POST /check-capacity      {product, districtId, landSizeAcres,        {ok, expectedRangeKg:[lo,hi], ratio,     Should (Must
                           claimedCapacityKg}                          reasons[]}                               for the demo
                                                                                                                flow)

 POST /score-delivery      {producerCode, districtId, capacityKg,      {score 0–1, flags[{type, reason}]}       Should
                           deliveryKg, date, collectorId,
                           priorDeliveries[]}

 POST /issuer-patterns     {issuerId, product, period}                 {score, flags[]}                         Should

 POST                      PDF file                                    {fields{…}, confidence{…},               Could
 /extract-certificate                                                  warnings[]}

 GET /health, GET          —                                           version, trained_at, metrics             Must
 /model-info



 11.2 Synthetic data (Days 1–3)
 Entity                   Generation rule

 Producers (≈ 300)        District across the five GI districts; land size log-normal 0.5–10 acres; smallholder if ≤ 5 acres;
                          capacity = land × yield sampled within the district's researched range

 Deliveries (≈ 3,000)     Seasonal monthly pattern (peaks in researched harvest months); 2–8 deliveries per producer;
                          yearly sum ≈ 55–90% of capacity for honest producers

 Planted fraud (≈ 8%)     Always-at-limit sellers (≥ 97% of capacity every year); off-season deliveries; sudden spikes (>
                          3× producer median); a collector with a skewed pattern; an issuer whose capacities are 2–4×
                          peers

 Labels                   is_fraud + fraud_type per row, kept separately for evaluation only

 Output                   CSV + Parquet in services/ai/data/, fixed random seed; generator script committed



 11.3 Models and rules
  • Rules first (transparent): capacity ratio outside [0.5, 1.6] of expected → flag; delivery outside
     harvest window → flag; delivery > 3× producer median → flag; cumulative ≥ 97% of capacity → flag.
  • IsolationForest on per-delivery features (kg / capacity, cumulative share, month, days since last
     delivery, z-score vs district, collector share) for patterns rules miss.
  • Score = max(rule severity, model anomaly score normalised to 0–1). Threshold tuned on Day 5 for
     ≈ 10% alert rate.




Team document · simulated issuers and synthetic data only                                                                Page 22
Ceylon Origin Proof · Technical Design & 14-Day Build Roadmap                                                v1 · December 2026




     • Report on the frozen dataset: precision, recall and false-alarm rate per fraud type (Day 12). Save to
       docs/ai-evaluation.md.


 12. Frontend (apps/web)
 Owned by M5, reviewed by M3. Next.js 15 App Router, TypeScript, Tailwind, TanStack Query,
 react-hook-form + zod (shared schemas). Desktop-first except the collector app and SMS simulator,
 which are mobile-first.


 12.1 Routes and screens
 Route                Role              Main elements                                                               Tier

 /                    any               Role switcher (demo login), links to each portal; "Simulated issuers        Must
                                        — demo only" banner

 /issuer/gi           gi_issuer         Register producer form, live AI capacity check panel, producer list,        Must
                                        revoke action, QR card print view

 /issuer/certs        cert_issuer       Upload PDF + fields, sign & publish, certificate list with status,          Must
                                        revoke

 /collector           collector         Camera QR scan (manual code fallback), kg input, remaining                  Must
                                        capacity %, pending confirmations, AI flag chips

 /sms/[phone]         sms-sim           Phone-style chat, "Reply 1 to confirm / 2 to reject"                        Must

 /exporter            exporter          Available deliveries table, batch builder (≤ 10), certificate picker,       Must
                                        submit, live progress timeline, QR on success

 /verify/[batchId]    public            Overall result banner, claims, origin checks and certificate checks         Must
                                        listed separately with state + reason, Cardano and Midnight links,
                                        checked-at time

 /verify/scan         public            Camera scan → redirect to /verify/[id]                                      Must

 /dashboard           public            Registered GI capacity vs proven exports per product, issuer activity       Should

 /alerts              gi_issuer,        AI alerts with reasons, mark reviewed                                       Should
                      admin



 12.2 Implementation rules
     • All data via a typed API client generated from packages/shared types; no fetch calls scattered in
       components.
     • Mock mode from Day 2: MSW handlers return fixtures that match the shared types, so screens are
       built before the backend exists.
     • Long operations subscribe to /events (SSE) and show a step timeline: validating → proving →
       Midnight recorded → publishing → published.
     • QR codes: qrcode to render (payload = full verify URL); @zxing/browser to scan; always offer
       manual code entry.
     • Result rendering: one shared <CheckRow> component maps CheckState to icon, colour and the
       reason text from reasonCode. Never show a single green "authentic" badge if any check is not valid.
     • Buyer portal never shows producer names, per-delivery weights or prices — only VerifyResult fields.
     • Accessibility: colour plus icon plus text for every state; keyboard reachable forms.




Team document · simulated issuers and synthetic data only                                                              Page 23
Ceylon Origin Proof · Technical Design & 14-Day Build Roadmap                                             v1 · December 2026




 13. End-to-end flows
 Each flow lists the components in order. These flows are also the end-to-end test scenarios (§15).


 13.1 Bootstrap (once per environment)
  1. pnpm keys:init generates demo keys and imports the existing funded Cardano mnemonics into the
     encrypted key store. Keep the passphrase and encrypted file backed up separately.
  2. pnpm contract:deploy deploys origin.compact, sets currentYear = 2026, stores the address in
     ops.contract.
  3. Admin registers issuers: Midnight registerIssuer (GI) + Cardano iss.reg for each issuer (GI,
     EDB-role, SLSI-role).
  4. Admin registers the collector and exporter key hashes on Midnight.
  5. Backend loads rulebooks/cinnamon.v1.json; the chain-reader job starts caching label 20261.


 13.2 Register a producer
 #    Actor / component                       Action

 1    GI issuer UI → POST /credentials        Producer details + land size + claimed capacity

 2    Backend → AI /check-capacity            Expected range; if flagged, UI requires an explicit override reason

 3    Backend (credentials)                   Generate grower secret, growerPk, salts; compute credCommit,
                                              producerKey, initial totalCommit

 4    MidnightAdapter.issueCredential         Proof + tx; leaf index returned

 5    Backend                                 Store in issuer.producers; copy opening to collector.producer_cards; init
                                              producer_totals = 0

 6    UI                                      Show and print QR card (producerCode + card nonce)



 13.3 Record and confirm a delivery
 #    Actor / component                       Action

 1    Collector UI → POST /deliveries         Scan QR, enter kg → pending; capacity pre-check; AI score

 2    sms-sim → SSE                           "Delivery of 150 kg to Southern Cinnamon Processors. Reply 1 to confirm."

 3    SMS UI → POST /sms/inbound              "1" → confirmed

 4    Job →                                   Witnesses: collector secret, grower secret, credential opening + path, old
      MidnightAdapter.recordDelivery          total; proof + tx

 5    Backend                                 Store commit, leaf index, new total; status recorded; SSE update to
                                              collector UI



 13.4 Issue certificates
 #    Actor / component                       Action

 1    Cert issuer UI → POST /certificates     Upload PDF + fields (type, holder, product, scope, dates)

 2    Backend (certificates)                  documentSha256, canonical payload, payloadSha256, Ed25519 signature
                                              with the issuer key

 3    CardanoAdapter                          Publish cert.fp; wait for confirmation

 4    Backend                                 Copy certificate to exporter.exporter_certificates for the holder




Team document · simulated issuers and synthetic data only                                                           Page 24
Ceylon Origin Proof · Technical Design & 14-Day Build Roadmap                                               v1 · December 2026




 13.5 Build, prove and publish a batch
 #    Actor / component                       Action

 1    Exporter UI → POST /batches             Draft: product, weight, destination, ≤ 10 deliveries, certificates

 2    POST /batches/:id/submit →              Rule engine (certificates) + origin pre-checks; any failure → rejected with
      validating                              reason codes

 3    proving                                 MidnightAdapter.createBatch with 10 slots; claims + fingerprint +
                                              certResultsHash

 4    midnight_recorded                       Store Midnight tx, nullifiers in batch_deliveries

 5    publishing                              Exporter signs and publishes the batch record on Cardano

 6    published                               QR = https://<host>/verify/CC-2026-001; dashboard totals updated



 13.6 Buyer verification (GET /verify/:batchId)
  1. Fetch the batch record from Cardano (fresh, not cache); check exporter signature → else
     CARDANO_RECORD_MISMATCH.
  2. Read the Midnight batch record by batchIdHash; fingerprint must equal Cardano fp → else
     FINGERPRINT_MISMATCH. Existence of the record means the createBatch proof was accepted.
  3. Re-run certificate checks with the latest iss.st / cert.st records (a certificate revoked after
     publishing shows as revoked now, with both dates).
  4. Check that no credential behind the batch has been revoked since (backend knows which; the
     portal shows only a yes/no).
  5. Return VerifyResult with per-check states, overall result, claims, tx links and checkedAt.


 14. Security and threat model
 Owned by M2. Every row below has an automated test (§15.3).

 Threat                                 Control                                      Where enforced                 Test

 Launder non-GI produce via a           Hidden total ≤ capacity; grower secret       recordDelivery circuit         A1
 producer                               needed

 Reuse a delivery in two batches        Nullifier set + DB unique                    createBatch + DB               A2

 Duplicate delivery inside one batch    Pairwise nullifier uniqueness                createBatch                    A3

 Batch heavier than inputs              Weight balance with loss                     createBatch                    A4

 Revoked producer used                  Revoked set non-membership                   recordDelivery, createBatch    A5

 Fake GI issuer                         issuerKeys membership                        issueCredential                A6

 Tampered certificate file              documentSha256 vs cert.fp                    Rule engine                    A7

 Forged certificate fields              payloadSha256 + Ed25519 vs Cardano           Rule engine                    A8
                                        key

 Expired / revoked / suspended          Dates + latest status records at scan        Rule engine + verify           A9–A11
 certificate or issuer                  time

 Certificate of another exporter /      Scope and linkage checks                     Rule engine                    A12–A1
 product / batch                                                                                                    4

 Fake batch record on Cardano           Exporter signature + Midnight                Verify endpoint                A15
                                        fingerprint match

 Edited QR / URL                        Batch ID resolves only to on-chain           Verify endpoint                A16
                                        records

 Private data leak                      Data-minimisation review of every chain      Code review + test             A17
                                        write; log redaction                         scanning tx payloads

 Secret in git                          gitleaks in CI; secrets/ in .gitignore       CI                             A18




Team document · simulated issuers and synthetic data only                                                             Page 25
Ceylon Origin Proof · Technical Design & 14-Day Build Roadmap                                              v1 · December 2026




 14.1 Hardening checklist
  • Keys only in the encrypted key store; decrypted in memory; never logged.
  • CORS locked to the web origin; rate limit on public /verify and /sms/inbound.
  • All dependencies pinned; Midnight and Mesh versions never float.
  • Every chain payload passes through one function per record type that whitelists fields (no spreading
      of DB rows into metadata).
  • Public endpoints return only VerifyResult / Dashboard shapes, validated by zod on output too.


 15. Testing strategy

 15.1 Layers
 Layer                  Tool                      Owner       Scope                                   When

 Domain unit            Vitest                    M4 / M2     Rule engine, state machine, crypto,     Every PR
                                                              claims calculation

 Contract               Compact simulator +       M1          Every circuit, success + each failure   Every PR from Day 3
                        Vitest

 Adapter                Vitest + local Midnight   M1, M2      Real proofs and txs for each adapter    Daily from Day 6
 integration            + Preprod                             method

 API integration        Vitest + Postgres +       M4          Use cases through HTTP                  Every PR from Day 5
                        mock chain

 AI                     pytest                    M3          Endpoints, determinism, metric          Every PR
                                                              thresholds

 End-to-end             Playwright                M4 + M5     Flows 13.2–13.6 through the UI on       Nightly from Day 8;
                                                              the real stack                          before every merge
                                                                                                      Days 12–14

 Attack suite           Vitest + Playwright       M2          A1–A18                                  Day 11 and Day 13



 15.2 Definition of done (every task)
  • Code merged to main through a reviewed PR with green CI.
  • Tests for the happy path and at least one failure path.
  • Types and zod schemas updated in packages/shared if any interface changed, and consumers told.
  • Works in mock mode and real mode where applicable.
  • Short note in docs/ if it introduces a decision, a command, or an env variable.


 15.3 Attack test cases
 ID             Setup                                                          Expected

 A1             Producer at 330/400 kg; record 200 kg more                     Pre-check CAPACITY_EXCEEDED; forced
                                                                               circuit call fails

 A2             Use a delivery already in a published batch                    DELIVERY_REUSED

 A3             Same delivery twice in one batch                               Rejected before proving; circuit also fails

 A4             1,200 kg batch from 1,000 kg inputs                            WEIGHT_IMBALANCE

 A5             Revoke producer, then batch with their delivery                CREDENTIAL_REVOKED

 A6             issueCredential with unregistered issuer secret                Circuit fails (UNREGISTERED_ISSUER)

 A7             Change one byte of a certificate PDF after publishing          CERT_TAMPERED




Team document · simulated issuers and synthetic data only                                                              Page 26
Ceylon Origin Proof · Technical Design & 14-Day Build Roadmap                                            v1 · December 2026




 ID          Setup                                                             Expected

 A8          Edit the holder field, keep the old signature                     CERT_SIG_INVALID

 A9–A11      Expired PCC; revoked SLSI; suspended issuer                       expired / revoked / ISSUER_SUSPENDED →
                                                                               not satisfied

 A12–A14     Other exporter's licence; pepper certificate on cinnamon;         not_applicable with matching code
             SLSI for batch 002 on 001

 A15         Hand-written batch metadata tx from a non-exporter wallet         CARDANO_RECORD_MISMATCH

 A16         Verify URL for a non-existent batch                               404 with CARDANO_RECORD_MISSING

 A17         Scan all published metadata and Midnight public inputs for        None found
             producer codes, phones, grams

 A18         Commit a fake key to a branch                                     CI fails



 16. Team collaboration
 Five people, fourteen days, two new blockchains. The plan works only if people can build in parallel
 against agreed interfaces and integrate every day. These are the working rules.


 16.1 Ownership and review partners
 Member                    Primary ownership                              Review          Pairs with (scheduled)
                                                                          partner

 M1 · Midnight lead        contracts/origin, MidnightAdapter internals,   M4              M4 on Day 5 (adapter wiring), M2
                           proof server, deployments                                      on Day 3 (commitment formats)

 M2 · Credentials,         packages/crypto, CardanoAdapter, key           M1              M4 on Day 5 (Cardano wiring), M1
 Cardano, security         store, threat model, attack suite                              on Day 3

 M3 · AI & data            services/ai, synthetic data, seed CSVs,        M5              M4 on Day 7 (AI in flows)
                           evaluation

 M4 · Backend &            apps/backend, database, packages/shared,       M2              Everyone; integration owner
 integration lead          CI, e2e, runs standup

 M5 · Frontend             apps/web, API client, UI states, Playwright    M3              M4 on Day 7–8 (real API hookup)
                           UI steps



 16.2 Daily rhythm
 Time                  What                           Rule

 09:00 (15 min)        Standup, led by M4             Yesterday merged · today's target · blockers. Problems are taken
                                                      offline right after.

 13:30 (async)         Midday check-in message        One line each in the team channel: on track / at risk

 17:30                 Integration merge window       Everyone merges what is ready; M4 runs the full flow on main

 18:00 (15 min)        Show-and-tell                  Each member shows what merged, running, not slides

 Gate days (2, 6, 9,   Gate review (30 min)           Checklist in §17.3. A failed gate stops new work until fixed together.
 11)



 16.3 Working agreements
  • Interface first. Day 1 ends with packages/shared types locked. Everyone builds against mocks of
      the others' parts; nobody waits.
  • Interface change protocol. Propose in channel → PR to packages/shared → approvals from M4
      and every consumer → announce. Never change a shared type in a feature PR.
  • Blocker rule. Stuck 60 minutes → post in #blockers with what you tried. Stuck 2 hours → pair with
      your review partner or M4. Midnight questions also go to the Midnight Discord on the same day.



Team document · simulated issuers and synthetic data only                                                             Page 27
Ceylon Origin Proof · Technical Design & 14-Day Build Roadmap                                                   v1 · December 2026




  • Main is sacred. If main breaks, whoever broke it fixes it before anything else; M4 can revert.
  • Timeboxes. Could items get a hard stop (e.g. 15:00 on Day 11). Unfinished Could work is shelved
      on a branch, not merged.
  • Decisions. Any decision that changes design (e.g. hidden-totals fallback, N per batch) gets a 5-line
      ADR in docs/adr/.
  • Board. GitHub Projects: Backlog → Today → In review → Done; each card has an owner and a day.


 16.4 Handoffs (who gives what to whom, by when)
 Day        From → To                Deliverable

 1          M4 → all                 packages/shared types + zod schemas + reason codes; repo, CI, compose

 1          M1 → all                 docs/VERSIONS.md with pinned Midnight toolchain

 2          M2 → M4, M5              Cardano metadata schemas + crypto package API (hash, sign, verify, canonicalise)

 2          M3 → M4                  Synthetic dataset v1 + seed loader format

 2          M4 → M5                  Mock API (MSW fixtures) for every Must endpoint

 3          M3 → M4                  AI API contract live (rules version)

 4          M1 → M4                  Compiled contract + witness interface + adapter method signatures

 5          M2 → M4                  CardanoAdapter usable for all record types on Preprod

 6          M1 → M4                  createBatch callable through the adapter; measured proof times

 7          M4 → M5                  All Must endpoints live on real chain mode

 9          Everyone                 Gate C: full flow without manual steps

 13         Everyone → pitch         Stable release candidate + docs
            prep



 17. The 14-day roadmap
 Five phases, four gates. The full cinnamon flow must run on main by the end of Day 9; features freeze
 at the end of Day 11; Days 12–14 are for hardening, documentation and a tagged release.


                                      D1     D2     D3      D4   D5     D6     D7      D8   D9    D10     D11    D12      D13   D14

 1 Foundations
                                    Days 1–2
 versions, scaffolds, mocks


 2 Build pieces
                                                   Days 3–6
 circuits, adapters, rule engine


 3 Integrate
                                                                              Days 7–9
 full flow on real chains


 4 Should features
                                                                                                 Days 10–11
 pepper, dashboard, alerts


 5 Harden + release
                                                                                                                Days 12–14
 attacks, docs, v1.0 tag


                                                   Gate A                     Gate B             Gate C          Freeze


                        Figure 2 — Phases and gates over 14 days. Gate C (end of Day 9) is the critical one.




Team document · simulated issuers and synthetic data only                                                                    Page 28
Ceylon Origin Proof · Technical Design & 14-Day Build Roadmap                                                             v1 · December 2026




 17.1 Phase goals
 Phase                      Days      Goal                                                                                    Exit gate

 1 Foundations              1–2       Every risky tool proven on every laptop; interfaces locked; mock mode                   Gate A
                                      lets everyone start

 2 Build pieces             3–6       Each piece works alone with tests: contract circuits, Cardano adapter,                  Gate B
                                      rule engine, use cases, screens on mocks, AI v1

 3 Integrate                7–9       Full cinnamon flow on local Midnight + Cardano Preprod through the                      Gate C
                                      UI, no manual steps

 4 Should features          10–11     Pepper rulebook switch, dashboard, alerts, AI in UI, hosted                             Feature freeze
                                      deployment; Could items timeboxed

 5 Harden + release         12–14     Attack suite green, regression, performance, docs, one-command                          Release
                                      setup, v1.0 tag



 17.2 Day-by-day plan
 Day   M1 Midnight                   M2 Certs / Cardano /        M3 AI / data              M4 Backend /                 M5 Frontend
                                     security                                              integration

 1     Install pinned Compact,       Lace + Mesh wallets,        Research cinnamon         Monorepo, pnpm, CI,          Next.js scaffold,
       local Midnight stack in       faucet funding; first       yields, GI districts,     compose (Postgres),          Tailwind, routes, role
       Docker; run hello-world;      metadata tx script;         harvest months,           Drizzle schema v0; 16:00     switcher, MSW setup,
       write VERSIONS.md             crypto package skeleton     product forms, loss;      interface meeting → lock     wireframes
                                     (JCS, SHA-256, Ed25519)     design data generator     shared types

 2     Official example end to end   Metadata schemas for all    Generator v1 with         Ports + mock adapters;       GI issuer portal +
       via Midnight.js; contract     record types;               planted fraud; FastAPI    rulebook loader; all         collector app on mocks
       skeleton: ledger + setYear    CardanoAdapter write +      skeleton: /health,        migrations; /demo/login;     · Gate A
       + registerIssuer compiling;   confirmation; key store +   /check-capacity           MSW fixtures for M5
       simulator harness             keys:init                   (rules)

 3     issueCredential +             Certificate signing +       Delivery rules +          Issuers + credentials use    SMS simulator screen;
       revokeCredential + tests;     fingerprints; cert.fp /     feature pipeline;         cases (mock chain); rule     certificate issuer portal
       agree commitment formats      cert.st publish;            /score-delivery (rules)   engine: integrity, issuer,
       with M2                       chain-reader cache job                                signature

 4     recordDelivery with hidden    Threat model v1 + attack    IsolationForest +         Deliveries + SMS flow +      Exporter batch builder
       total + capacity; tests       list; cred.rev and iss.st   explanations in           SSE hub; rule engine:        (mock) + progress
       (over capacity, wrong         records                     /score-delivery           status, scope, linkage       timeline
       grower, revoked)

 5     createBatch: membership       Batch record publish +      /check-capacity with      MidnightAdapter wiring       Buyer portal with every
       + nullifiers; measure         signature verify; pair      researched ranges;        (issueCredential,            check state (mock);
       recordDelivery proof time;    with M4 on Cardano          threshold tuning          recordDelivery); batch       CheckRow component
       hidden-totals go/no-go;       wiring                                                state machine on pg-boss
       pair with M4 on adapter

 6     createBatch: weight           Attack cases against the    /issuer-patterns;         Batches + verification use   Dashboard + alerts
       balance, claims,              rule engine;                freeze dataset v1         cases (mock); API            layouts; loading / error
       fingerprint; failure tests;   /certificates/verify                                  integration tests            states · Gate B
       set N from timings

 7     Deploy script on local        Cardano live in issuers,    AI integrated into        Real-chain flow: issuer →    Issuer, collector, SMS
       network; support adapter;     certificates and batch      credential + delivery     credential → delivery →      screens on real API
       fix circuit bugs              flows                       flows (with M4)           confirm

 8     createBatch through           Live re-check logic in      Alert generation from     Batch → Midnight →           Exporter + buyer
       adapter on real local         /verify end to end          scores; evaluation        Cardano; first Playwright    portal on real data; QR
       network; performance                                      script                    e2e                          scan
       tuning

 9     Bug fixing; try hosted        Bug fixing; attack A1–A8    Bug fixing                Gate C: full flow demo to    Bug fixing; UI edge
       Midnight deployment           on real stack                                         team; nightly e2e green      cases

 10    Pepper rulebook tests         National totals record;     Pepper synthetic data;    Rulebook switch;             Pepper screens;
       against contract; hosted      pepper issuer on registry   issuer-pattern alerts     dashboard API                dashboard + alerts on
       deployment (or stay local)                                                                                       real data

 11    Could: proveGrowerIncome      Full attack suite A1–A18;   Could: certificate OCR    demo:seed / demo:reset;      Polish · feature
       (hard stop 15:00)             fix gaps                    spike (hard stop          retry logic                  freeze end of day
                                                                 15:00)

 12    Contract edge-case tests;     Security write-up, threat   Precision / recall /      Regression tests;            UI test pass;
       final deployment; record      model final                 false-alarm report        one-command setup            accessibility fixes
       address




Team document · simulated issuers and synthetic data only                                                                                Page 29
Ceylon Origin Proof · Technical Design & 14-Day Build Roadmap                                                v1 · December 2026




 Day    M1 Midnight               M2 Certs / Cardano /       M3 AI / data        M4 Backend /              M5 Frontend
                                  security                                       integration

 13     docs/contract-design.md   docs/security.md; attack   docs/ai-method.md   README, runbook, ADR      UI docs; screenshots
                                  suite rerun                                    index; full flow ×5       for pitch team

 14     Final checks              Final checks               Final checks        Tag v1.0, freeze repo,    Final checks; hand-off
                                                                                 record full-flow backup   to pitch prep
                                                                                 video




 17.3 Gate checklists
 Gate                     All of these must be true

 A · end of Day 2         Pinned versions on every laptop · official Midnight example deployed locally · metadata tx
                          confirmed on Preprod and read back · shared types locked · CI green · mock mode serves every
                          Must endpoint · synthetic data v1 generated

 B · end of Day 6         issueCredential, recordDelivery, createBatch pass success + failure simulator tests · proof times
                          measured and N decided · CardanoAdapter writes and reads all record types · rule engine passes
                          A7–A14 unit tests · all use cases pass in mock mode · all Must screens on mocks · AI endpoints
                          answer

 C · end of Day 9         From the UI, with CHAIN_MODE=real: register producer → delivery → SMS confirm → certificates →
                          batch → proof → Cardano → buyer scan shows correct results, with no manual steps · Playwright
                          e2e green on main · A1–A8 rejected on the real stack

 Freeze · end of Day      Should features merged or dropped · Could items merged only if tested · no open P1 bugs ·
 11                       demo:reset works



 18. Technical risks and fallbacks
 Risk                                Likelihood       Early signal                 Fallback

 Midnight toolchain mismatch or      High             Example fails on Day 1       Pin from support matrix; ask on Discord
 docs drift                                                                        the same day; use Midnight's MCP / agent
                                                                                   skills to check Compact

 Hidden running totals too           Medium           recordDelivery not passing   Capacity checked at batch time only
 complex                                              by end of Day 4              (§7.3), decided Day 5

 createBatch proving too slow        Medium           > 90 s on Day 6              Reduce N to 6; shallower trees; pre-warm
                                                                                   proof server

 Hosted Midnight network             Medium           Deploy fails Day 9–10        Stay on local network; record hosted
 unstable                                                                          deployment separately

 Preprod / Blockfrost outage or      Low–Medium       Confirmations > 5 min        Koios fallback provider; retry queue;
 rate limit                                                                        cached reads for dashboard

 Integration slips past Day 9        Medium           Gate C red                   Drop pepper switch and dashboard; whole
                                                                                   team on the Must flow

 Laptop resource limits (proof       Medium           Out-of-memory                Run proof server on the strongest
 server)                                                                           machine or a cloud VM; others point
                                                                                   PROOF_SERVER_URL to it

 Key loss / wallet drained           Low              Tx failures                  keys:init is reproducible from seed file
                                                                                   kept offline; faucet refill




Team document · simulated issuers and synthetic data only                                                                 Page 30
Ceylon Origin Proof · Technical Design & 14-Day Build Roadmap                                              v1 · December 2026




 19. Before Day 1 and Day 1 morning checklist
  • Install: Docker (WSL2 on Windows), Node 22 via nvm, pnpm 9, Python 3.11, Git, VS Code + Compact
     extension (VERIFY), Lace wallet.
  • Read: Midnight "build a private smart contract" tutorial and the Compact language reference; Mesh
     SDK transaction + metadata guide; Blockfrost Preprod docs.
  • Accounts: GitHub org + repo, Blockfrost Preprod project, Midnight Discord, team chat with
     #general, #blockers, #midnight, #cardano, #frontend, #ai.
  • M1 brings the official support matrix; M2 brings two funded Preprod wallets; M3 brings yield
     sources; M4 brings the repo skeleton plan; M5 brings wireframes.
  • Day 1, 09:00: kick-off (30 min) — walk through §3, §5, §16, §17; confirm owners; create board cards
     for Days 1–3.
  • Day 1, 16:00: interface meeting (60 min) — lock packages/shared.


 20. Glossary
 Term                   Meaning in this project

 Commitment             A hash that hides values (with a random salt) but binds to them; can later be opened privately
                        inside a proof

 Nullifier              A one-time code derived from a delivery secret; publishing it marks that delivery as spent without
                        revealing which one

 Merkle path            The sibling hashes that prove a leaf is in a tree with a given root

 Witness                Private input supplied to a Compact circuit from the caller's machine

 Circuit                A Compact function compiled into a ZK proof system; its assertions are what the proof guarantees

 Proof server           Local service that generates ZK proofs for circuit calls

 Rulebook               Product configuration: issuers, credential fields, required certificates, loss allowance, claims

 Fingerprint            SHA-256 (off-chain) or in-circuit hash identifying a document or batch

 Metadata label         The number under which Cardano transaction metadata is grouped (ours: 20261)

 Gate                   A scheduled checkpoint; if it fails, new work stops until it passes




Team document · simulated issuers and synthetic data only                                                              Page 31

