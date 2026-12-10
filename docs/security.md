# Ceylon Origin Proof: Threat Model v1

Owner: M2 · Status: v1 draft · Date: 10 December 2026
Scope: simulated issuers and synthetic data only. Test statuses below come from the test files and design seen when this was written; re-confirm each against `main` before Gate C.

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

Test status: **passing** = a test exists in the files reviewed; **planned** = no test seen yet; **real stack only** = can only be proven against real Midnight or Cardano, not on mock chains.

| ID | Threat | Control | Enforced in | Test status |
|---|---|---|---|---|
| A1 | Launder non-GI produce through a producer (over capacity) | Hidden running total ≤ capacity; grower secret required | `recordDelivery` circuit; backend capacity pre-check | Pre-check: planned. Forced circuit call failing: real stack only |
| A2 | Reuse a delivery in a second batch | Nullifier set plus DB unique on `batch_deliveries.delivery_id` and `nullifier` | `createBatch` circuit; DB | Passing (`batch-flow.test.ts`) |
| A3 | Same delivery twice in one batch | Pairwise nullifier uniqueness; pre-check before proving | `createBatch` circuit; `validating` pre-check | Pre-check: passing. Circuit failure: real stack only |
| A4 | Batch heavier than inputs | Weight balance with loss allowance | `createBatch` circuit; pre-check | Passing (191 kg from 200 kg) |
| A5 | Revoked producer used | Revoked-set non-membership | `recordDelivery`, `createBatch`; pre-check | Passing (batch rejected with `CREDENTIAL_REVOKED`) |
| A6 | Fake GI issuer issues credentials | `issuerKeys` set membership | `issueCredential` circuit | Planned (contract simulator test) |
| A7 | Certificate PDF changed after publishing | `documentSha256` compared with `cert.fp` on Cardano | Certificate rule engine | Planned (due by Gate B) |
| A8 | Certificate fields edited, old signature kept | `payloadSha256` plus Ed25519 against the Cardano-published key | Certificate rule engine | Planned (due by Gate B) |
| A9 | Expired certificate | Date window check | Rule engine, verify | Planned |
| A10 | Revoked certificate | Latest `cert.st` at scan time | Rule engine, verify | Passing for revoke-after-publish (`batch-flow.test.ts`) |
| A11 | Suspended issuer | Latest `iss.st` | Rule engine | Planned |
| A12 | Another exporter's certificate | Holder scope check (`SCOPE_HOLDER_MISMATCH`) | Rule engine | Planned |
| A13 | Wrong-product certificate (pepper on cinnamon) | Product scope check (`SCOPE_PRODUCT_MISMATCH`) | Rule engine | Planned |
| A14 | SLSI certificate for batch 002 used on 001 | Linkage check (`SCOPE_BATCH_MISMATCH`) | Rule engine | Planned |
| A15 | Fake batch record on Cardano | Exporter signature plus Midnight fingerprint match | `verifyBatch` | Passing (`CARDANO_RECORD_MISMATCH`) |
| A16 | Edited QR or URL | Batch ID resolves only to on-chain records | `verifyBatch` | Passing (404 `CARDANO_RECORD_MISSING`) |
| A17 | Private data leak | Data-minimisation per chain write; field whitelist; log redaction | Chain payload builders; code review; scanner | Passing (`batch-flow.test.ts` spot check; `scripts/security/privacy-scan.ts` + `privacy-scan.test.ts`; log redaction in `security-hardening.test.ts`) |
| A18 | Secret committed to git | gitleaks in CI; `secrets/` git-ignored | CI `secrets-scan` job | Passing (verified via PR #17) |

Gate C also requires A1–A8 to be rejected on the real stack, so every row above marked "planned" for A1–A8 needs a real-stack run too.

## 5. A18 result

- **Branch:** `test/a18-gitleaks-check` (deleted after test)
- **PR:** `#17` (closed without merging)
- **Fake secret used:** High-entropy GitHub-style token (`ghp_9xK2mP7qR4tV8wZ1yB5nC3jL6fD0sA2eH4uI`) in `leak-test.txt` *(Note: `AKIAIOSFODNN7EXAMPLE` and `AKIAZ234567890ABCDEF` were bypassed by gitleaks's default allowlist/entropy rules)*
- **CI run:** https://github.com/CoinCeylon/ORIGEN/actions/runs/48410705274/job/148685189274
- **Result:** `CI/secrets-scan (pull_request)` failed in 12s as expected and blocked merge.

## 6. Key store review (F2)

Not yet run. Needs the key store source. Checklist to complete:

- [ ] Keys are never written to logs (including error paths and pino serialisers)
- [ ] Keys are never written to Postgres (only AES-GCM ciphertext of openings, encrypted with a key from the store)
- [ ] Keys never appear in API responses
- [ ] Keys are never sent to the AI service
- [ ] Passphrase comes from `KEYSTORE_PASSPHRASE` in env, with no default value
- [ ] `secrets/` and `*.enc` are in `.gitignore`
- [ ] AES-256-GCM uses a fresh random 12-byte IV per encryption and a KDF with a salt (scrypt or argon2, not a bare hash)

## 7. Known gaps found while reading the code

These are visible in the backend code reviewed so far and are not covered by a control above:

1. `GET /sms/:phone` and `POST /sms/inbound` have no authentication. Anyone who knows a phone number can read its full message history, which includes delivery weights (S1, S3). The design treats `/sms/*` as a simulator, but it exposes private data.
2. **Fixed:** Pino redaction in `server.ts` now includes `*.phone` and `req.body.phone`, verified by `security-hardening.test.ts`.
3. **Fixed:** `@fastify/rate-limit` added to `GET /verify/:batchId` (`RATE_LIMIT_VERIFY`, default 60/min) and `POST /sms/inbound` (`RATE_LIMIT_SMS`, default 20/min), verified by `security-hardening.test.ts`.
4. **Fixed:** `GET /verify/:batchId` now parses its output through `VerifyResult.parse(...)` to strip any unknown fields, verified by `security-hardening.test.ts`.
5. `gitleaks:latest` in CI floats, against the "pin everything" rule.