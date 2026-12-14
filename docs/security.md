# Ceylon Origin Proof: Threat Model and Security Status

Owner: M2 · Status: implementation review · Date: 13 December 2026
Scope: simulated issuers and synthetic data only. “Test exists” means coverage is present in this checkout; it does not claim that tests or real-network checks were run for this review.

## 1. Assets

| # | Asset | Where it lives | Why it matters |
|---|---|---|---|
| S1 | Grower identities (producer code, name, phone) | `issuer.producers`, `collector.producer_cards`, `ops.sms_messages` | Privacy goal of the whole project; the phone number is the grower's confirmation channel |
| S2 | Grower capacities and running totals | `issuer.producers.capacity_g`, `collector.producer_totals`; hidden totals on Midnight | Reveals farm size and commercial position |
| S3 | Delivery secrets and per-delivery weights | `collector.deliveries` (encrypted), `exporter.purchases` | The delivery secret links a nullifier to its delivery; weights reveal volumes |
| S4 | Keys | Encrypted key store: admin, issuer, collector, exporter, grower secrets, Ed25519 keys, wallet mnemonics | Whoever holds a key can register issuers, sign certificates, confirm deliveries or publish batches |
| S5 | Certificate integrity | `cert.fp` / `cert.st` / `iss.reg` on Cardano; PDFs in `./storage` | A buyer relies on certificates being unaltered, in scope and unrevoked |
| S6 | The buyer's verdict | `GET /verify/:batchId` → `VerifyResult` | The product. A wrong "satisfied" is the worst failure; a leaking response is the second worst |

## 2. Attackers

| Attacker | Capability | Goal | Main threats |
|---|---|---|---|
| Dishonest exporter | Holds the exporter key and wallet; can submit batches and publish Cardano records; sees its own purchased deliveries | Export more than was grown, or non-GI produce, as certified origin | Launder via capacity (A1), reuse deliveries (A2, A3), inflate weight (A4), use revoked producers (A5), publish fake or forged batch records (A15), edit QR (A16) |
| Fake issuer | Can generate keys and sign anything, but is not registered by admin | Mint credentials or certificates that look official | Fake GI issuer (A6), forged or tampered certificates (A7, A8), unregistered issuer signatures |
| Colluding collector | Holds the collector key; records deliveries; knows delivery secrets | Record deliveries that never happened, or exceed capacity | Over-capacity (A1), fake deliveries without grower confirmation, skewed patterns (AI alerts) |
| Curious buyer or outsider | Public endpoints, public chain data, QR codes | Learn who the growers are, their volumes, or probe the API | Private data leak (A17), URL tampering (A16), scraping `/verify`, abusing `/sms/inbound` and `/sms/:phone` |
| Database-dump holder | Full copy of Postgres, no key store | Recover grower identities, secrets, openings | Reading phones, openings, delivery secrets; mitigated by AES-GCM columns and keys held outside the DB |

## 3. Trust boundaries (design §3.2)

| Boundary | Crosses | Never crosses |
|---|---|---|
| Backend → Midnight (public ledger) | Commitments, Merkle roots, nullifiers, revocation codes, batch fingerprint, public claims (weight, producer count, districts bitmask, smallholder count) | Producer IDs, names, phone numbers, per-delivery weights, running totals, prices |
| Backend → Midnight (proof server) | Witness values for proving (same machine) | Nothing leaves the local machine |
| Backend → Cardano | Issuer public keys, status events, certificate fingerprints, batch certificate, national totals | Any private record or full document |
| Backend → AI service | Delivery features, capacity and land size, issuer IDs (pseudonymous codes) | Keys, phone numbers, names |
| Backend → Browser | Role-scoped data; buyer gets only `VerifyResult` | Other parties' private records |

## 4. Threat table

Test status distinguishes checked-in coverage from execution. Mock tests do not establish behavior against Midnight or Cardano Preprod. The real-stack end-to-end flow is separate from the attack tests.

| ID | Threat | Control | Enforced in | Test status |
|---|---|---|---|---|
| A1 | Launder non-GI produce through a producer (over capacity) | Hidden running total ≤ capacity; grower secret required | `recordDelivery` circuit; backend capacity pre-check | **Pass (real local Midnight, 2026-12-13):** rejected with `CAPACITY_EXCEEDED` in `apps/backend/test/attack-circuits.live.test.ts` (`MIDNIGHT_LIVE=1`); simulator test also passes (`contracts/origin/test/deliveries.test.ts`) |
| A2 | Reuse a delivery in a second batch | Nullifier set plus DB unique on `batch_deliveries.delivery_id` and `nullifier` | `createBatch` circuit; DB | **Pass (real local Midnight, 2026-12-13):** rejected with `DELIVERY_REUSED` in `attack-circuits.live.test.ts` and `midnight-adapter.live.test.ts` (`MIDNIGHT_LIVE=1`); simulator and mock API tests also pass |
| A3 | Same delivery twice in one batch | Pairwise nullifier uniqueness; pre-check before proving | `createBatch` circuit; `validating` pre-check | **Pass (real local Midnight, 2026-12-13):** rejected with `DELIVERY_REUSED` in `attack-circuits.live.test.ts` (`MIDNIGHT_LIVE=1`); simulator and mock API tests also pass |
| A4 | Batch heavier than inputs | Weight balance with loss allowance | `createBatch` circuit; pre-check | **Pass (real local Midnight, 2026-12-13):** rejected with `WEIGHT_IMBALANCE` in `attack-circuits.live.test.ts` (`MIDNIGHT_LIVE=1`); simulator and mock API tests also pass |
| A5 | Revoked producer used | Revoked-set non-membership | `recordDelivery`, `createBatch`; pre-check | **Pass (real local Midnight, 2026-12-13):** both post-revocation `recordDelivery` and `createBatch` rejected with `CREDENTIAL_REVOKED` in `attack-circuits.live.test.ts` (`MIDNIGHT_LIVE=1`); simulator and mock API tests also pass |
| A6 | Fake GI issuer issues credentials | `issuerKeys` set membership | `issueCredential` circuit | **Pass (real local Midnight, 2026-12-13):** rejected with `UNREGISTERED_ISSUER` in `attack-circuits.live.test.ts` (`MIDNIGHT_LIVE=1`); simulator test also passes (`contracts/origin/test/credentials.test.ts`) |
| A7 | Certificate PDF changed after publishing | `documentSha256` compared with `cert.fp` on Cardano | Certificate rule engine | Mock API failure test exists (`apps/backend/test/certificates.test.ts`); Preprod result pending |
| A8 | Certificate fields edited, old signature kept | `payloadSha256` plus Ed25519 against the Cardano-published key | Certificate rule engine | Mock API failure test exists (`apps/backend/test/certificates.test.ts`); Preprod result pending |
| A9 | Expired certificate | Date window check | Rule engine, verify | Mock API failure test exists (`apps/backend/test/certificates.test.ts`); Preprod result pending |
| A10 | Revoked certificate | Latest `cert.st` at scan time | Rule engine, verify | Mock API failure tests exist (`certificates.test.ts`, `batch-flow.test.ts`); Preprod result pending |
| A11 | Suspended issuer | Latest `iss.st` | Rule engine | Mock API failure test exists (`apps/backend/test/certificates.test.ts`); Preprod result pending |
| A12 | Another exporter's certificate | Holder scope check (`SCOPE_HOLDER_MISMATCH`) | Rule engine | Mock API failure test exists (`apps/backend/test/certificates.test.ts`); Preprod result pending |
| A13 | Wrong-product certificate (pepper on cinnamon) | Product scope check (`SCOPE_PRODUCT_MISMATCH`) | Rule engine | Mock API failure test exists (`apps/backend/test/certificates.test.ts`); Preprod result pending |
| A14 | SLSI certificate for batch 002 used on 001 | Linkage check (`SCOPE_BATCH_MISMATCH`) | Rule engine | Mock API failure test exists (`apps/backend/test/certificates.test.ts`); Preprod result pending |
| A15 | Fake batch record on Cardano | Exporter signature plus Midnight fingerprint match | `verifyBatch` | Mock API and signature failure tests exist (`batch-flow.test.ts`, `cardano-batch-publish.test.ts`); Preprod result pending |
| A16 | Edited QR or URL | Batch ID resolves only to on-chain records | `verifyBatch` | Mock API 404 failure test exists (`apps/backend/test/batch-flow.test.ts`); Preprod result pending |
| A17 | Private data leak | Data-minimisation per chain write; field whitelist; log redaction | Chain payload builders; code review; scanner | **Pass (2026-12-13):** zero producer codes, phones or per-delivery grams found across Cardano records, Midnight public inputs, and buyer `/verify` output in `apps/backend/test/privacy-scan.test.ts` and across live Midnight public inputs in `attack-circuits.live.test.ts` (`MIDNIGHT_LIVE=1`) |
| A18 | Secret committed to git | Pinned gitleaks scan in CI; `secrets/` git-ignored | CI `secrets-scan` job | CI job configured; its result is pending for this checkout |

The B-5 real-stack request remains outstanding. The checked-in A7–A16 tests construct mock adapters; setting `CARDANO_MODE=real` does not convert them into Preprod tests. `pnpm e2e:real` exercises the end-to-end flow against an already-running real stack, but does not execute these individual attack cases. Record live attack results only after tests specifically targeting the real adapters have been run.

## 5. A18 and CI secret scanning

The CI `secrets-scan` job runs Gitleaks against repository history. The image is pinned to `v8.30.1`; the scan must pass in CI for the branch containing this change. A previous isolated scanner check is historical evidence only, not a result for this checkout.

## 6. Key store review (F2)

Source review checklist (static review only; no runtime or database checks performed):

- [x] Key and secret fields are included in Pino redaction (`apps/backend/src/api/server.ts`); API/application paths reviewed return public keys or identifiers.
- [x] Producer credential salts, delivery secrets, and total salts are stored as AES-GCM envelopes by `DrizzleStore`; the key is held in the encrypted keystore.
- [x] The AI client payload is feature data; the request type has no key or phone fields.
- [ ] `KEYSTORE_PASSPHRASE` has no default; local developer configuration must supply it before file-keystore startup.
- [x] `secrets/` and `keystore.json*` are ignored by `.gitignore`.
- [x] `encryptValue` uses AES-256-GCM and a fresh random 12-byte IV. The key-store file uses scrypt with a random salt.

## 7. Known gaps found while reading the code

Known limitations remaining after this review:

1. `GET /sms/:phone` and `POST /sms/inbound` have no authentication. Anyone who knows a phone number can read its full message history, which includes delivery weights (S1, S3). The design treats `/sms/*` as a simulator, but it exposes private data.
2. **Fixed:** Pino redaction in `server.ts` now includes `*.phone` and `req.body.phone`, verified by `security-hardening.test.ts`.
3. **Fixed:** `@fastify/rate-limit` added to `GET /verify/:batchId` (`RATE_LIMIT_VERIFY`, default 60/min) and `POST /sms/inbound` (`RATE_LIMIT_SMS`, default 20/min), verified by `security-hardening.test.ts`.
4. **Fixed:** `GET /verify/:batchId` now parses its output through `VerifyResult.parse(...)` to strip any unknown fields, verified by `security-hardening.test.ts`.
5. Real-stack results for A7–A16 have not been collected. The available focused tests use mock adapters.
6. Dependency locking is partial at the infrastructure layer: GitHub Actions use movable major tags, and Docker uses movable `postgres:16` and `python:3.11-slim` tags. Pin these to immutable commit or image digests to satisfy the full §14.1 requirement.

## 8. Hardening checklist

| Control | Implementation | Evidence in this checkout |
|---|---|---|
| CORS | Fastify CORS allows the configured `WEB_ORIGIN` | `apps/backend/src/api/server.ts`; configured origin defaults to local web |
| Rate limits | Verify and inbound SMS routes have configurable per-minute limits | `apps/backend/src/api/routes/batches.ts`, `apps/backend/src/api/routes/sms.ts`, `security-hardening.test.ts` |
| Dependency/tool versions | JS and Python package resolutions are locked; Midnight/Mesh and Gitleaks are version-pinned. **Incomplete:** Actions and Postgres/Python base image references are mutable tags. | `pnpm-lock.yaml`, `services/ai/uv.lock`, `docs/VERSIONS.md`, `.github/workflows/ci.yml`, `infra/docker-compose.yml`, `services/ai/Dockerfile` |
| Cardano payload whitelist | Every registry record is validated against a type-specific Zod schema before publishing or accepting it | `apps/backend/src/infrastructure/cardano/records.ts`, `cardano-records.test.ts` |
| API request validation | Route request bodies and parameters use Zod schemas | `apps/backend/src/api/routes/` |
| API verification response | Buyer verification result is parsed through `VerifyResult` before sending | `apps/backend/src/api/routes/batches.ts`, `security-hardening.test.ts` |

The checklist reflects source review. Test execution and external network checks remain separate and are not implied by these entries.
