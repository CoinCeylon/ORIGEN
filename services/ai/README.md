# cop-ai: Ceylon Origin Proof AI service

Python 3.11 + FastAPI. Called only by the backend (`apps/backend`, `AnomalyPort`), never by the
browser. Owner: M3. Design: `docs/design.md` §11.

**The AI never decides validity.** It returns a flag plus reasons a person can read; a human
(GI issuer, collector, reviewer) decides. Every response carries a `reasons` list.

**Privacy.** The service never receives or stores names, phone numbers, keys or secrets. Requests
with unknown fields are rejected (422). Generated data uses opaque IDs only (G0001, C01, I01).

## Run

```sh
uv sync
uv run uvicorn cop_ai.api:create_app --factory --host 127.0.0.1 --port 8000 --reload
uv run pytest
```

## Configuration

| Env var | Default | Meaning |
|---|---|---|
| `COP_RULEBOOK_DIR` | `<repo>/packages/shared/src/rulebooks` | Folder of rulebook JSON files, loaded once at startup |

## Endpoints (JSON is camelCase on the wire)

| Method | Path | Response |
|---|---|---|
| GET | `/health` | `{"status":"ok"}` |
| GET | `/model-info` | service, version, rulebooks `[{id, product, version}]`, `capacityThresholds`, `anomalyModel` (`null` until a model is trained) |
| POST | `/check-capacity` | see below |

### POST /check-capacity

Request: `{product, districtId, landSizeAcres, claimedCapacityKg}`

Response: `{ok, expectedRangeKg: [lo, hi], expectedKg, ratio, reasons}`

```
lo = yield.low × acres        hi = yield.high × acres       (rulebook aiYieldRefKgPerAcre)
expected = (lo + hi) / 2      ratio = claimed / expected
ok = 0.5 <= ratio <= 1.6      (both limits inclusive, compared exactly)
```

A flagged claim gets one sentence, for example:
"Claimed 4,000 kg is 8.0× the expected 500 kg for 2 acres in Galle (expected 300–700 kg)."
An unknown product or district, land ≤ 0 or a claim < 0 returns 422 with a message.

## Notes for the backend

- **An AI outage must never block registration.** If the service is down or times out, the
  backend continues without the check (and may record that the check was skipped).
- `MockAnomaly` (CHAIN_MODE=mock) copies the same 0.5–1.6 ratio rule.
