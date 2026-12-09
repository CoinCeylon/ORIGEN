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

## Synthetic data

```sh
uv run python -m cop_ai.generate --seed 42 --out data/
```

Writes `growers.csv`, `deliveries.csv`, `labels.csv` and `meta.json` to `data/` (git-ignored; the
fixed seed makes the output byte-identical on every run, so only the generator is committed).

- About 300 growers over the 5 rulebook districts; land log-normal, clipped to 0.5–10 acres;
  capacity = land × a yield drawn from the district's `aiYieldRefKgPerAcre` range.
- About 3,000 deliveries over 2025–2026, 2–8 per grower per year, weighted toward
  `PLACEHOLDER_PEAK_MONTHS`. Honest growers sell 55–90% of capacity per year.
- **The peak months are a placeholder, not sourced harvest data.** They only shape the synthetic
  pattern until real months are added to the rulebook.
- 8% of growers (counted by grower) are planted fraud: `at_limit`, `off_season`, `spike`,
  `skewed_collector` (every grower of collector C08: one delivery month per year, weights rounded
  to 10 kg) and `generous_issuer` (every grower of issuer I06: capacity 2–4× the yield range).
- `labels.csv` is the only file that says who is a fraud. Weights are integer grams.
- CSV only for now; Parquet (design §11.2) needs pyarrow and is left for later.

## Notes for the backend

- **An AI outage must never block registration.** If the service is down or times out, the
  backend continues without the check (and may record that the check was skipped).
- `MockAnomaly` (CHAIN_MODE=mock) copies the same 0.5–1.6 ratio rule.
