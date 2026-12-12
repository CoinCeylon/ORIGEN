# AI Anomaly Detection Method (`v1.0`)

This document describes the anomaly-checking rules, thresholds, alert workflow, privacy boundary, and v1.0 limitations implemented in `services/ai` and wired into `apps/backend` (`AnomalyPort`).

## 1. Guiding principles

1. **Advisory only — never decides validity.** The AI service flags unusual claims or deliveries with human-readable reasons. A human (GI issuer, collector, or reviewer) always decides what action to take. Cryptographic validity is enforced separately by the Midnight Compact circuits and Cardano certificate checks.
2. **Fail-open on outage.** An AI timeout or transport failure must never block producer registration or delivery recording. In `HttpAnomaly` (`AI_MODE=real`), a timeout (`AI_TIMEOUT_MS`, default `3000 ms`) or HTTP error degrades to:
   - `checkCapacity` → `{ ok: true, expectedRangeKg: [0, 0], reasons: ["AI unavailable"] }`
   - `scoreDelivery` → `{ score: 0, flags: [], reason: "AI unavailable" }`
3. **Deterministic rules in `v1.0`.** Every score and flag is computed with exact rational arithmetic (`fractions.Fraction` in Python) so boundary thresholds are reproducible and free of floating-point drift. `MockAnomaly` (`AI_MODE=mock`) implements the same rules in TypeScript so local development and mock CI behave consistently.

---

## 2. Rules and thresholds

### 2.1 Producer capacity sanity check (`POST /check-capacity`)

Runs when a GI issuer registers a grower (`POST /credentials`). Uses the district yield range (`aiYieldRefKgPerAcre`) from the product rulebook (`packages/shared/src/rulebooks/cinnamon.v1.json`):

```text
lo = yield.low × landSizeAcres
hi = yield.high × landSizeAcres
expected = (lo + hi) / 2
ratio = claimedCapacityKg / expected
ok = 0.5 <= ratio <= 1.6          (inclusive on both ends)
```

- If `ok` is `false`, registration returns `422 AI_REVIEW_REQUIRED` with a human-readable explanation of the expected range.
- The GI issuer can still complete registration by supplying an explicit `overrideReason` (minimum 10 characters in the UI), which is recorded alongside `ai_check` on `issuer.producers`.

### 2.2 Delivery anomaly scoring (`POST /score-delivery`)

Runs when a collector proposes a delivery (`POST /deliveries`). Four deterministic rules are evaluated; the combined `score` is the maximum severity across all triggered rules (`0.0` when no rule fires):

| Flag type | Condition | Severity |
| :--- | :--- | :---: |
| `off_season` | Delivery calendar month is outside the rulebook's `harvestMonths` (fallback: months `5, 6, 7, 10, 11, 12`) | `0.55` |
| `spike` | Producer has ≥ 1 prior non-rejected delivery and `deliveryKg > 3 × median(priorDeliveries)` | `0.75` |
| `at_limit` | `(sum(priorDeliveries) + deliveryKg) / capacityKg >= 0.97` | `0.85` |
| `capacity_range` | `deliveryKg > capacityKg` (single delivery exceeds registered annual capacity) | `0.95` |

- `ai_score` and `ai_flags` are persisted on `collector.deliveries` and returned in `POST /deliveries` (`aiFlags`) so the collector UI can display advisory flag chips immediately.
- **Alert creation threshold:** any delivery with `score >= 0.5` creates an unreviewed row in `ops.alerts`. Because the lowest rule severity is `0.55`, any triggered delivery rule raises an alert for review.
- **SMS rejection alerts:** if a grower replies `'2'` (reject) to a delivery confirmation SMS, the backend also creates an alert of type `grower_rejected` (`score = 1.0`) in `ops.alerts`.
- Alerts are listed via `GET /alerts` and acknowledged via `POST /alerts/:id/review` (`gi_issuer` and `admin` roles only), and shown on `/alerts` in the web app.

---

## 3. Privacy boundary (what the AI never sees)

The browser never calls `services/ai`; only the backend calls it through `AnomalyPort`. Both sides enforce strict field allowlists (Pydantic `extra="forbid"` in `services/ai/src/cop_ai/api.py` returns `422` on any unexpected key; `HttpAnomaly` constructs explicit payloads validated against strict Zod schemas).

### Fields sent to the AI service

- **`POST /check-capacity`**: `product`, `districtId`, `landSizeAcres`, `claimedCapacityKg`.
- **`POST /score-delivery`**: `producerCode` (opaque code), `districtId`, `capacityKg`, `deliveryKg`, `date`, `collectorId` (opaque code), `priorDeliveries` (`[{ deliveryKg, date }]`).

### Data the AI service NEVER receives or stores

- Grower names, national IDs, or addresses
- Grower phone numbers or SMS contents
- Exact GPS coordinates or parcel boundaries
- Cryptographic secrets, salts, private keys, or commitments (`growerSecret`, `credSalt`, `deliverySecret`, `totalSalt`, Ed25519 keys)
- Prices, payments, or buyer identities
- Certificate PDFs or private batch openings

---

## 4. Synthetic dataset and v1.0 limits

- **Synthetic generator (`pnpm ai:gen`):** generates reproducible synthetic CSVs (`--seed 42`) covering ~300 growers across the 5 GI districts and ~3,000 deliveries with 8% planted fraud patterns (`at_limit`, `off_season`, `spike`, `skewed_collector`, `generous_issuer`). Used for development and rule validation only — no real farmer data is used.
- **Placeholder harvest window:** until sourced agronomic harvest months are finalized in the cinnamon rulebook, `DEFAULT_HARVEST_MONTHS = (5, 6, 7, 10, 11, 12)` is used as a fallback.
- **Rules-only in `v1.0`:** unsupervised ML (`IsolationForest`), cross-issuer pattern scoring (`/issuer-patterns`), and formal precision/recall evaluation reports are deferred beyond `v1.0`. The API contract (`/score-delivery` and `/model-info`) is already shaped to add a trained model later without breaking backend or web callers.
- **Single-season scope:** delivery scoring evaluates prior non-rejected deliveries recorded in the current database for the producer; cross-collector identity collusion across multiple producer codes is out of scope for `v1.0`.
