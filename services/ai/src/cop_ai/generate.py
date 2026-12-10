"""Synthetic data generator with planted fraud (design §11.2).

    uv run python -m cop_ai.generate --seed 42 --out data/

Writes growers.csv, deliveries.csv, labels.csv and meta.json. The same seed always gives
byte-identical files, so only this script is committed; services/ai/data/ is git-ignored.

Opaque IDs only (G0001, C01, I01, D00001): no names, phone numbers or keys. labels.csv is the
only file that says which growers are fraudulent. Weights are integer grams.
"""

import argparse
import csv
import json
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path

import numpy as np

from cop_ai.config import rulebook_dir
from cop_ai.rulebook import Rulebook, load_rulebooks

GENERATOR_VERSION = "1.0.0"
PRODUCT = "cinnamon"
YEARS = (2025, 2026)

# PLACEHOLDER, NOT SOURCED: these months only shape the synthetic data until real, sourced
# harvest months are added to the rulebook. Do not present them as facts about cinnamon.
PLACEHOLDER_PEAK_MONTHS = (5, 6, 7, 10, 11, 12)
OFF_PEAK_MONTHS = tuple(m for m in range(1, 13) if m not in PLACEHOLDER_PEAK_MONTHS)
PEAK_MONTH_NOTE = (
    "placeholder_peak_months are a placeholder, not sourced harvest data. They only shape the "
    "synthetic delivery pattern until real harvest months are added to the rulebook."
)
# Share of honest deliveries that fall in the placeholder peak months.
PEAK_SHARE = 0.95

FRAUD_SHARE = 0.08
# Order matters for assignment; counts are scaled from these weights to round(8% of growers).
FRAUD_TYPES = ("at_limit", "off_season", "spike", "skewed_collector", "generous_issuer")

N_ISSUERS = 6  # I01..I05 honest, I06 = the generous issuer
N_COLLECTORS = 8  # C01..C07 honest, C08 = the skewed collector
GENEROUS_ISSUER = f"I{N_ISSUERS:02d}"
SKEWED_COLLECTOR = f"C{N_COLLECTORS:02d}"

HONEST_SHARE = (0.56, 0.89)  # inside the 55–90% band, with a margin for integer rounding
AT_LIMIT_SHARE = (0.975, 1.0)
GENEROUS_MULTIPLIER = (2.0, 4.0)
SPIKE_MULTIPLIER = (3.5, 5.0)
SKEWED_UNIT_G = 10_000  # skewed collector rounds every weight to 10 kg

LAND_MEDIAN_ACRES = 2.0
LAND_SIGMA = 0.7
LAND_RANGE = (0.5, 10.0)
SMALLHOLDER_MAX_ACRES = 5.0

GROWER_COLUMNS = (
    "grower_id",
    "district_id",
    "land_size_acres",
    "smallholder",
    "capacity_g",
    "issuer_id",
    "collector_id",
)
DELIVERY_COLUMNS = (
    "delivery_id",
    "grower_id",
    "collector_id",
    "date",
    "year",
    "month",
    "weight_g",
)
LABEL_COLUMNS = ("grower_id", "is_fraud", "fraud_type")


@dataclass(frozen=True)
class Grower:
    grower_id: str
    district_id: int
    land_size_acres: float  # rounded to 2 decimals
    capacity_g: int
    issuer_id: str
    collector_id: str
    fraud_type: str | None

    @property
    def smallholder(self) -> bool:
        return self.land_size_acres <= SMALLHOLDER_MAX_ACRES


@dataclass(frozen=True)
class Delivery:
    grower_id: str
    collector_id: str
    year: int
    month: int
    day: int
    weight_g: int


@dataclass(frozen=True)
class Dataset:
    seed: int
    rulebook_id: str
    growers: list[Grower]
    deliveries: list[Delivery]  # sorted by date, then grower


def fraud_counts(n_growers: int) -> dict[str, int]:
    """round(8% of growers), split as evenly as possible; earlier types get the remainder."""
    total = round(n_growers * FRAUD_SHARE)
    base, extra = divmod(total, len(FRAUD_TYPES))
    return {t: base + (1 if i < extra else 0) for i, t in enumerate(FRAUD_TYPES)}


def split_total(rng: np.random.Generator, total_g: int, n: int, unit_g: int = 1) -> list[int]:
    """Split total_g into n positive parts, each a multiple of unit_g; sum = total rounded down."""
    units = total_g // unit_g
    n = max(1, min(n, units))
    weights = rng.dirichlet(np.full(n, 4.0))
    spare = units - n  # every part gets at least one unit
    raw = weights * spare
    parts = np.floor(raw).astype(np.int64)
    remainder = spare - int(parts.sum())
    if remainder:
        order = np.argsort(-(raw - parts), kind="stable")
        parts[order[:remainder]] += 1
    return [(int(p) + 1) * unit_g for p in parts]


def _months(rng: np.random.Generator, n: int, off_peak: int = 0) -> list[int]:
    """n delivery months: `off_peak` of them forced off-peak, the rest peak-weighted."""
    peak_p = PEAK_SHARE / len(PLACEHOLDER_PEAK_MONTHS)
    off_p = (1 - PEAK_SHARE) / len(OFF_PEAK_MONTHS)
    months_all = list(range(1, 13))
    probs = [peak_p if m in PLACEHOLDER_PEAK_MONTHS else off_p for m in months_all]
    forced = [int(m) for m in rng.choice(OFF_PEAK_MONTHS, size=off_peak)]
    free = [int(m) for m in rng.choice(months_all, size=n - off_peak, p=probs)]
    return forced + free


def _year_deliveries(
    rng: np.random.Generator,
    grower: Grower,
    year: int,
    weights: Sequence[int],
    months: Sequence[int],
) -> list[Delivery]:
    days = rng.integers(1, 29, size=len(weights))
    return [
        Delivery(grower.grower_id, grower.collector_id, year, int(m), int(d), int(w))
        for w, m, d in zip(weights, months, days, strict=True)
    ]


def _share(rng: np.random.Generator, band: tuple[float, float]) -> float:
    return float(rng.uniform(*band))


def _grower_deliveries(rng: np.random.Generator, grower: Grower) -> list[Delivery]:
    fraud = grower.fraud_type
    cap = grower.capacity_g
    out: list[Delivery] = []

    if fraud == "spike":
        return _spike_deliveries(rng, grower)

    for year in YEARS:
        n = int(rng.integers(2, 9))
        band = AT_LIMIT_SHARE if fraud == "at_limit" else HONEST_SHARE
        total = int(cap * _share(rng, band))
        if fraud == "skewed_collector":
            weights = split_total(rng, total, n, unit_g=SKEWED_UNIT_G)
            month = int(rng.choice(PLACEHOLDER_PEAK_MONTHS))
            months = [month] * len(weights)
        else:
            weights = split_total(rng, total, n)
            off_peak = max(2, len(weights) // 2) if fraud == "off_season" else 0
            months = _months(rng, len(weights), off_peak=off_peak)
        out.extend(_year_deliveries(rng, grower, year, weights, months))
    return out


def _spike_deliveries(rng: np.random.Generator, grower: Grower) -> list[Delivery]:
    """Honest yearly totals, but one delivery in one year is > 3× the grower's median."""
    cap = grower.capacity_g
    spike_year = YEARS[int(rng.integers(0, len(YEARS)))]
    normal_year = next(y for y in YEARS if y != spike_year)

    normal_weights = split_total(rng, int(cap * _share(rng, HONEST_SHARE)), int(rng.integers(5, 9)))
    median_normal = float(np.median(normal_weights))

    spike_total = int(cap * _share(rng, HONEST_SHARE))
    n_small = int(rng.integers(2, 5))
    spike = int(median_normal * float(rng.uniform(*SPIKE_MULTIPLIER)))
    # Keep at least 1 kg per small delivery; the spike takes the rest if it would not fit.
    spike = min(spike, spike_total - n_small * 1_000)
    small = split_total(rng, spike_total - spike, n_small)
    spike_weights = [spike, *small]

    all_weights = normal_weights + spike_weights
    if spike <= 3 * float(np.median(all_weights)):  # pragma: no cover - guarded by tests
        raise AssertionError(f"spike for {grower.grower_id} is not > 3x median")

    return _year_deliveries(
        rng, grower, normal_year, normal_weights, _months(rng, len(normal_weights))
    ) + _year_deliveries(rng, grower, spike_year, spike_weights, _months(rng, len(spike_weights)))


def generate(seed: int, rulebook: Rulebook, n_growers: int = 300) -> Dataset:
    rng = np.random.default_rng(seed)
    district_ids = [d.id for d in rulebook.districts]

    # Which growers carry which fraud type (counted by grower).
    fraud_of: list[str | None] = [None] * n_growers
    order = rng.permutation(n_growers)
    pos = 0
    for fraud_type, count in fraud_counts(n_growers).items():
        for idx in order[pos : pos + count]:
            fraud_of[int(idx)] = fraud_type
        pos += count

    growers: list[Grower] = []
    for i in range(n_growers):
        fraud = fraud_of[i]
        district_id = int(rng.choice(district_ids))
        ref = rulebook.yield_ref(district_id)
        if ref is None:
            raise ValueError(f"rulebook has no yield reference for district {district_id}")
        land = float(np.clip(rng.lognormal(np.log(LAND_MEDIAN_ACRES), LAND_SIGMA), *LAND_RANGE))
        land = round(land, 2)
        capacity_kg = land * float(rng.uniform(ref.low, ref.high))
        if fraud == "generous_issuer":
            capacity_kg *= float(rng.uniform(*GENEROUS_MULTIPLIER))
            issuer = GENEROUS_ISSUER
        else:
            issuer = f"I{int(rng.integers(1, N_ISSUERS)):02d}"
        if fraud == "skewed_collector":
            collector = SKEWED_COLLECTOR
        else:
            collector = f"C{int(rng.integers(1, N_COLLECTORS)):02d}"
        growers.append(
            Grower(
                grower_id=f"G{i + 1:04d}",
                district_id=district_id,
                land_size_acres=land,
                capacity_g=round(capacity_kg * 1000),
                issuer_id=issuer,
                collector_id=collector,
                fraud_type=fraud,
            )
        )

    deliveries = [d for g in growers for d in _grower_deliveries(rng, g)]
    deliveries.sort(key=lambda d: (d.year, d.month, d.day, d.grower_id))
    return Dataset(seed=seed, rulebook_id=rulebook.id, growers=growers, deliveries=deliveries)


def _write_csv(path: Path, header: Sequence[str], rows: list[list[object]]) -> None:
    with path.open("w", encoding="utf-8", newline="") as f:
        writer = csv.writer(f, lineterminator="\n")
        writer.writerow(header)
        writer.writerows(rows)


def meta(dataset: Dataset) -> dict[str, object]:
    n = len(dataset.growers)
    by_type = {t: sum(1 for g in dataset.growers if g.fraud_type == t) for t in FRAUD_TYPES}
    n_fraud = sum(by_type.values())
    return {
        "generatorVersion": GENERATOR_VERSION,
        "seed": dataset.seed,
        "product": PRODUCT,
        "rulebookId": dataset.rulebook_id,
        "years": list(YEARS),
        "counts": {
            "growers": n,
            "deliveries": len(dataset.deliveries),
            "fraudGrowers": n_fraud,
            "fraudByType": by_type,
        },
        "fraudShareBp": round(n_fraud * 10_000 / n),
        "fraudCountedBy": "grower",
        "units": {"weight": "g", "land": "acres (2 decimals)"},
        "placeholderPeakMonths": list(PLACEHOLDER_PEAK_MONTHS),
        "placeholderPeakMonthsNote": PEAK_MONTH_NOTE,
        "note": "Synthetic data only. Opaque IDs; no names, phone numbers or keys.",
    }


def write(dataset: Dataset, out: Path) -> None:
    out.mkdir(parents=True, exist_ok=True)
    _write_csv(
        out / "growers.csv",
        GROWER_COLUMNS,
        [
            [
                g.grower_id,
                g.district_id,
                f"{g.land_size_acres:.2f}",
                str(g.smallholder).lower(),
                g.capacity_g,
                g.issuer_id,
                g.collector_id,
            ]
            for g in dataset.growers
        ],
    )
    _write_csv(
        out / "deliveries.csv",
        DELIVERY_COLUMNS,
        [
            [
                f"D{i + 1:05d}",
                d.grower_id,
                d.collector_id,
                f"{d.year:04d}-{d.month:02d}-{d.day:02d}",
                d.year,
                d.month,
                d.weight_g,
            ]
            for i, d in enumerate(dataset.deliveries)
        ],
    )
    _write_csv(
        out / "labels.csv",
        LABEL_COLUMNS,
        [
            [g.grower_id, str(g.fraud_type is not None).lower(), g.fraud_type or ""]
            for g in dataset.growers
        ],
    )
    (out / "meta.json").write_text(
        json.dumps(meta(dataset), indent=2, sort_keys=True, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )


def main(argv: Sequence[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="Generate synthetic cinnamon data.")
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--out", type=Path, default=Path("data"))
    parser.add_argument("--growers", type=int, default=300)
    args = parser.parse_args(argv)

    rulebook = load_rulebooks(rulebook_dir())[PRODUCT]
    dataset = generate(args.seed, rulebook, args.growers)
    write(dataset, args.out)
    info = meta(dataset)
    print(f"Wrote {args.out}/ with seed {args.seed}: {json.dumps(info['counts'])}")


if __name__ == "__main__":
    main()
