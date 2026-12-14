# Ceylon Origin Proof

**Prove where an export was grown. Keep who grew it private.**

> ## 🎬 [JUDGES: WATCH THE DEMO VIDEO](https://drive.google.com/drive/folders/1C_VHw3aJt-lu6AnEIcz9D0GGk-7UdHEU)

Ceylon Origin Proof is a privacy-preserving origin verification system for Sri Lankan agricultural exports.
An exporter proves with zero-knowledge proofs that every gram in a batch came from registered growers who confirmed each delivery.
Buyers anywhere can then check that proof, and every export certificate, themselves by scanning a QR code.
Growers' names, farm sizes, phone numbers and sale prices never go on a public record.

It runs on **Midnight** (private origin proofs) and **Cardano Preprod** (a public registry and batch certificates).

> **One engine, any product.** Ceylon Cinnamon is the first rulebook and Black Pepper is the second. A product is described by a
> rulebook file (its districts, its required certificates, its allowed processing loss and its yield ranges), so adding tea, rubber
> or cloves means adding a JSON file, not changing the contract or the API.

> Hackathon build: every issuer is simulated and all data is synthetic.

---

## The problem

Premium Sri Lankan products like Ceylon Cinnamon (a GI-protected product) and pepper sell on their origin, but buyers can't easily check that origin:

- **Buyers have to trust paperwork.** Certificates can be edited, expired, revoked or copied from another shipment, and nobody checks them all.
- **Cheaper non-GI produce gets mixed in.** Without per-gram tracking, a batch can claim more origin-backed weight than its growers produced.
- **Full transparency would hurt smallholders.** Putting the supply chain on a public ledger would expose growers' identities, land and prices to competitors and middlemen.

We wanted a buyer to be able to verify the origin *without* anyone revealing the supply chain.

## How it works: three layers

Every batch carries three independent checks. The buyer sees each one with its own result, in plain words.

| | Layer | What it guarantees | How |
|---|---|---|---|
| **1** | **Origin** (private, on Midnight) | Every gram in the batch came from a recorded delivery that the grower confirmed. The grower is GI-eligible, registered by a valid issuer and not revoked, and stayed within their farm's capacity. No delivery is used twice, and the weights balance after the allowed processing loss. | A Compact smart contract with commitments in Merkle trees, hidden running totals, nullifiers and **zero-knowledge proofs** |
| **2** | **Certification** (open, on Cardano) | Each export licence and consignment inspection is unaltered, signed by a registered issuer, within its dates, not revoked, and issued for *this* exporter, product and batch. | Ed25519 signatures, SHA-256 document fingerprints, and issuer and certificate status events published to **Cardano** |
| **3** | **Batch** (buyer-facing) | The buyer gets an overall result plus every individual check, and can re-check each one independently. | A Cardano batch certificate + Midnight contract state, **re-checked live at scan time** from the QR code |

### The flow

```text
 GI issuer            Collector             Grower               Exporter                 Buyer
 registers grower ──▶ records delivery ──▶ confirms by SMS ──▶ builds batch + proof ──▶ scans QR
 (credential on       (hidden running       (grower's secret     (ZK proof on Midnight,    (live re-check of
  Midnight)            total on Midnight)    key signs it)        certificate on Cardano)   both chains)
                                                                        ▲
                         Licence and inspection issuers ────────────────┘
                         sign certificates (fingerprints on Cardano)
```

An **AI anomaly service** runs alongside this flow. It flags producer capacities that don't fit the district's yields, and unusual deliveries, so a human can review them.
It is advisory only: it never decides validity, and it never receives producer IDs, names, phones or prices.

## What stays private and what is public

| Private (stays in the backend's per-organisation stores) | Public (on chain, or shown to the buyer) |
|---|---|
| Producer IDs, names and phone numbers | Commitments, nullifiers and zero-knowledge proofs |
| Farm size and capacity | Total batch weight |
| Per-delivery weights | Districts of origin and number of producers |
| Prices | Share of the batch from smallholders, GI-backed flag |
| | Issuer public keys, certificate fingerprints and status events |

Tests enforce this split. A privacy scanner checks every Cardano record, every Midnight public input and the buyer's `/verify` response for producer codes, phone numbers and per-delivery weights ([security.md](docs/security.md), A17).

## A generic engine: rulebooks

Products are data, not code. Each rulebook lives in [packages/shared/src/rulebooks/](packages/shared/src/rulebooks/):

| | Ceylon Cinnamon ([cinnamon.v1.json](packages/shared/src/rulebooks/cinnamon.v1.json)) | Black Pepper ([pepper.v1.json](packages/shared/src/rulebooks/pepper.v1.json)) |
|---|---|---|
| Period | Calendar year 2026 | Season 2026 |
| Who registers growers | GI body | Dept. of Export Agriculture role |
| Districts | Galle, Matara, Kalutara, Ratnapura, Hambantota | Matale, Kandy, Kegalle, Kurunegala, Badulla, Monaragala |
| Required certificates | PCC / GI mark licence (exporter), SLSI inspection (consignment) | None |
| Processing loss allowed | 5% | 3% |
| Public claims | weight, districts, producer count, smallholder share, GI-backed | weight, districts, producer count, smallholder share |

The same Midnight contract, backend, AI rules and UI serve both products. Pick the product in the portal's sidebar and every page follows that product's rulebook.

## Try it in 2 minutes (no Docker, no wallets)

Requires Node 22 and pnpm.

```bash
git clone https://github.com/CoinCeylon/ORIGEN.git && cd ORIGEN
pnpm install
pnpm --filter @cop/backend dev:memory   # terminal 1: backend on :4000, in-memory DB, mock chains
pnpm --filter @cop/web dev              # terminal 2: web app on :3000
```

Then open http://localhost:3000:

1. **Open demo console** and create the simulated issuers (GI, collector, exporter, licence and inspection issuers).
2. As the **GI issuer**, register a few growers. The AI capacity check flags a farm whose claimed capacity doesn't fit.
3. As the **collector**, record deliveries. Each grower confirms theirs on the simulated **grower's phone** (SMS).
4. As the **certificate issuers**, issue the export licence and the consignment inspection.
5. As the **exporter**, build a batch from confirmed deliveries and watch the proof being generated.
6. **Verify a batch**: open the QR link and see every check pass, with links to the on-chain records.
7. Try to break it: revoke the inspection certificate, then scan the batch again. The buyer page shows exactly which check now fails and why.
8. Switch the product to **Black Pepper** in the sidebar and run the same flow under a different rulebook.

Restarting the in-memory backend resets the demo.

## Tested against real attacks

We wrote 18 attack scenarios and test each one ([docs/security.md](docs/security.md)). Some examples:

| Attack | Stopped by | Reason code |
|---|---|---|
| Launder non-GI produce through a grower (over capacity) | Hidden running total ≤ capacity, inside the circuit | `CAPACITY_EXCEEDED` |
| Reuse a delivery in a second batch | Nullifier set | `DELIVERY_REUSED` |
| Batch heavier than its deliveries | Weight balance with loss allowance | `WEIGHT_IMBALANCE` |
| Use a revoked grower | Revoked-set non-membership | `CREDENTIAL_REVOKED` |
| Fake GI issuer | Registered-issuer set membership | `UNREGISTERED_ISSUER` |
| Edited certificate PDF or fields | SHA-256 fingerprint and Ed25519 signature checks | |
| Another exporter's, product's or batch's certificate | Scope checks | `SCOPE_*_MISMATCH` |
| Private data leak | Field whitelists, log redaction, privacy scanner | |

The circuit attacks (A1–A6) pass against a **real local Midnight network** as well as the simulator.
Certificate attacks (A7–A16) have mock-chain tests, and their Cardano Preprod results are still being recorded.
Every failure returns a stable, explainable reason code that the buyer page shows in plain words.

## Architecture

```mermaid
flowchart TB
    subgraph USERS["Users"]
        direction LR
        ISS["GI and certificate issuers"]
        COL["Collector"]
        GROW["Grower<br/>(SMS simulator)"]
        EXP["Exporter"]
        BUY["Buyer<br/>(scans QR)"]
    end

    subgraph WEB["Web app · Next.js 15"]
        PORTALS["Role portals<br/>issuer · collector · exporter · dashboard · alerts"]
        VERIFY["Public /verify page<br/>QR scan · every check in plain words"]
    end

    subgraph BACKEND["Backend · Node 22 + Fastify (Clean Architecture)"]
        direction TB
        API["REST API + SSE<br/>zod validation · demo role tokens"]
        APP["Application services<br/>credentials · deliveries · certificates · batches · verification"]
        RULES["Rulebook engine<br/>cinnamon.v1 · pepper.v1 · any new product"]
        CERT["Certificate rule engine<br/>signature · fingerprint · dates · status · scope"]
        PORTS["Chain ports<br/>real adapter or mock (CHAIN_MODE)"]
        KEYS["Encrypted key store<br/>Ed25519 issuer keys · wallets"]
    end

    DB[("Postgres 16<br/>one schema per organisation:<br/>issuer · collector · exporter · ops")]
    AI["AI anomaly service<br/>Python 3.11 + FastAPI<br/>advisory only, no private data"]

    subgraph MID["Midnight · private layer"]
        PROOF["Proof server<br/>generates ZK proofs"]
        CONTRACT["Compact contract 'origin'<br/>credentials · deliveries · batches<br/>commitments · nullifiers · hidden totals"]
    end

    subgraph CAR["Cardano Preprod · public layer"]
        REG["Issuer registry<br/>public keys · issuer status"]
        CSTAT["Certificate fingerprints<br/>and status events"]
        BATCH["Batch certificates<br/>public claims only"]
    end

    ISS --> PORTALS
    COL --> PORTALS
    GROW --> PORTALS
    EXP --> PORTALS
    BUY --> VERIFY

    PORTALS -- "REST + SSE" --> API
    VERIFY -- "REST" --> API

    API --> APP
    APP --> RULES
    APP --> CERT
    APP --> PORTS
    APP --> KEYS
    APP --> DB
    APP -- "anonymised features" --> AI

    PORTS -- "Midnight.js" --> PROOF
    PROOF --> CONTRACT
    PORTS -- "Mesh SDK" --> REG
    PORTS -- "Mesh SDK" --> CSTAT
    PORTS -- "Mesh SDK" --> BATCH
```

**Origin proof path:** the issuer registers a grower (a credential on Midnight), the collector records a delivery that the grower confirms, and the exporter builds a batch. The proof server then proves the batch's origin, and the backend publishes a batch certificate to Cardano.
**Verification path:** the buyer scans the QR code and the backend re-checks the Midnight contract state and the Cardano records live. The browser never talks to a chain directly, and only the backend writes to Postgres, Midnight and Cardano.

Every chain-facing port has a mock (`CHAIN_MODE=mock`), so the whole system runs and is tested without wallets. Midnight and Cardano can be switched to real mode separately (`MIDNIGHT_MODE`, `CARDANO_MODE`; see [ADR 0004](docs/adr/0004-chain-mode-switches.md)).

**Design choices that matter:**
- Weights are integer grams and percentages are integer basis points, so there are no floating-point numbers anywhere near a proof.
- Each organisation's private data lives in its own database schema and key store, so they could be split into separate deployments.
- The Midnight and Mesh versions are pinned ([docs/VERSIONS.md](docs/VERSIONS.md)), and every design decision is recorded as an ADR ([docs/adr/](docs/adr/README.md)).

## Tech stack

| Area | Technology |
|---|---|
| Private proofs | Midnight, Compact contract, Midnight.js, local proof server |
| Public registry | Cardano Preprod, Mesh SDK |
| Backend | Node 22, TypeScript, Fastify, Drizzle, Postgres 16 (PGlite in tests) |
| Frontend | Next.js 15, React, Tailwind, TanStack Query |
| AI | Python 3.11, FastAPI, deterministic rules (exact rational arithmetic) |
| Crypto | Canonical JSON, SHA-256, Ed25519 commitments |
| Testing | Vitest, Compact simulator, pytest, Playwright end-to-end, gitleaks in CI |

## Repository layout

| Path | What it is |
|---|---|
| [apps/web](apps/web) | Next.js frontend: role portals and the buyer verification page |
| [apps/backend](apps/backend) | Fastify API in four layers: domain, application, infrastructure, api |
| [contracts/origin](contracts/origin) | Midnight Compact contract (`issueCredential`, `recordDelivery`, `createBatch`, …) and simulator tests |
| [services/ai](services/ai) | Python anomaly-scoring service |
| [packages/shared](packages/shared) | Shared types, zod schemas, **rulebooks** and reason codes |
| [packages/crypto](packages/crypto) | Canonical JSON, hashing, signatures, commitment helpers |
| [e2e](e2e) | Playwright end-to-end tests (mock and real stack) |
| [infra](infra) | docker-compose for Postgres and the local Midnight network |
| [docs](docs) | Design, security, AI method, runbook, ADRs |

## Full setup (persistent database, real chains)

**Prerequisites:** Node 22 (`.nvmrc`), pnpm 9.15.9 (pinned via `packageManager`), Docker Desktop, and Python 3.11 via [uv](https://docs.astral.sh/uv/) for the AI service.

```bash
pnpm install
pnpm db:up                                       # Postgres 16 on host port 5433
cp apps/backend/.env.example apps/backend/.env   # then fill in local values
pnpm dev                                         # backend :4000 + web :3000
```

| Command | Does |
|---|---|
| `pnpm dev` | Run the backend and web app in dev mode |
| `pnpm typecheck` / `pnpm lint` / `pnpm test` | Run checks across all packages |
| `pnpm ai:dev` / `pnpm ai:test` | Run or test the AI service (port 8000) |
| `pnpm e2e` / `pnpm e2e:real` | Run end-to-end tests on mock chains / on a configured real stack |
| `pnpm db:up` / `pnpm db:down` / `pnpm db:reset` | Start, stop or reset Postgres (reset wipes data) |
| `pnpm chain:up` / `pnpm chain:down` / `pnpm chain:logs` | Run a local Midnight network (node :9944, indexer :8088, proof server :6300) |
| `pnpm contract:deploy` | Deploy the `origin` contract to the local Midnight network |

The local Midnight network needs at least 8 GB of memory for Docker, and the first `chain:up` downloads several GB of images. See [docs/runbook.md](docs/runbook.md) for ports, health checks, real-chain configuration and demo reset.

## Documentation

- [docs/design.md](docs/design.md): full technical design
- [docs/contract-design.md](docs/contract-design.md): Midnight contract design, encodings and measured proof times
- [docs/security.md](docs/security.md): threat model, the 18 attack tests and known limitations
- [docs/ai-method.md](docs/ai-method.md): AI anomaly rules, thresholds and privacy boundary
- [docs/runbook.md](docs/runbook.md): local setup, ports, verification and demo reset
- [docs/adr/](docs/adr/README.md): architecture decision records
- [docs/VERSIONS.md](docs/VERSIONS.md): pinned toolchain versions

## Limits of this build

This is a hackathon prototype. All issuers (the GI body, EDB, SLSI and DEA roles) are **simulated**, all data is **synthetic**, SMS confirmations go through a simulator, and nothing runs on mainnet.
It is not affiliated with or endorsed by any Sri Lankan authority. See [docs/security.md](docs/security.md) for the known limitations.
