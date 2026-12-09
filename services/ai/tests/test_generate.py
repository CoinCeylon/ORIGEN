import csv
import json
import statistics
from collections import defaultdict
from pathlib import Path

import pytest

from cop_ai.config import rulebook_dir
from cop_ai.generate import (
    FRAUD_TYPES,
    PLACEHOLDER_PEAK_MONTHS,
    generate,
    main,
    write,
)
from cop_ai.rulebook import load_rulebooks

FILES = ("growers.csv", "deliveries.csv", "labels.csv", "meta.json")
FORBIDDEN_COLUMN_WORDS = ("name", "phone", "key", "secret", "email")


def _rows(path: Path) -> list[dict[str, str]]:
    with path.open(encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def _header(path: Path) -> list[str]:
    with path.open(encoding="utf-8", newline="") as f:
        return next(csv.reader(f))


@pytest.fixture(scope="module", params=[42, 7])
def data_dir(request: pytest.FixtureRequest, tmp_path_factory: pytest.TempPathFactory) -> Path:
    out = tmp_path_factory.mktemp(f"seed{request.param}")
    write(generate(request.param, load_rulebooks(rulebook_dir())["cinnamon"]), out)
    return out


@pytest.fixture(scope="module")
def tables(data_dir: Path) -> dict[str, list[dict[str, str]]]:
    return {name: _rows(data_dir / f"{name}.csv") for name in ("growers", "deliveries", "labels")}


def _labels(tables: dict[str, list[dict[str, str]]]) -> dict[str, str]:
    return {r["grower_id"]: r["fraud_type"] for r in tables["labels"]}


def _by_grower(tables: dict[str, list[dict[str, str]]]) -> dict[str, list[dict[str, str]]]:
    out: dict[str, list[dict[str, str]]] = defaultdict(list)
    for d in tables["deliveries"]:
        out[d["grower_id"]].append(d)
    return out


def test_same_seed_is_byte_identical_and_other_seed_differs(tmp_path: Path) -> None:
    for name, seed in (("a", 42), ("b", 42), ("c", 43)):
        main(["--seed", str(seed), "--out", str(tmp_path / name)])
    for f in FILES:
        assert (tmp_path / "a" / f).read_bytes() == (tmp_path / "b" / f).read_bytes(), f
    for f in ("growers.csv", "deliveries.csv", "labels.csv"):
        assert (tmp_path / "a" / f).read_bytes() != (tmp_path / "c" / f).read_bytes(), f


def test_row_counts(tables: dict[str, list[dict[str, str]]]) -> None:
    assert len(tables["growers"]) == 300
    assert len(tables["labels"]) == 300
    assert 2_500 <= len(tables["deliveries"]) <= 3_500


def test_deliveries_per_grower_per_year(tables: dict[str, list[dict[str, str]]]) -> None:
    labels = _labels(tables)
    for grower_id, rows in _by_grower(tables).items():
        per_year: dict[str, int] = defaultdict(int)
        for r in rows:
            per_year[r["year"]] += 1
        assert set(per_year) == {"2025", "2026"}, grower_id
        if labels[grower_id] in ("", "at_limit", "off_season", "generous_issuer"):
            assert all(2 <= n <= 8 for n in per_year.values()), grower_id


def test_fraud_share_and_all_types_present(tables: dict[str, list[dict[str, str]]]) -> None:
    labels = tables["labels"]
    fraud = [r for r in labels if r["is_fraud"] == "true"]
    assert 0.06 <= len(fraud) / len(labels) <= 0.10
    assert {r["fraud_type"] for r in fraud} == set(FRAUD_TYPES)
    assert all(r["fraud_type"] == "" for r in labels if r["is_fraud"] == "false")


def test_honest_yearly_totals_are_55_to_90_percent(tables: dict[str, list[dict[str, str]]]) -> None:
    labels = _labels(tables)
    capacity = {g["grower_id"]: int(g["capacity_g"]) for g in tables["growers"]}
    totals: dict[tuple[str, str], int] = defaultdict(int)
    for d in tables["deliveries"]:
        totals[(d["grower_id"], d["year"])] += int(d["weight_g"])
    honest = [(k, v) for k, v in totals.items() if labels[k[0]] == ""]
    assert honest
    for (grower_id, year), total in honest:
        share = total / capacity[grower_id]
        assert 0.55 <= share <= 0.90, (grower_id, year, share)


def test_at_limit_sells_at_least_97_percent(tables: dict[str, list[dict[str, str]]]) -> None:
    labels = _labels(tables)
    capacity = {g["grower_id"]: int(g["capacity_g"]) for g in tables["growers"]}
    for grower_id, rows in _by_grower(tables).items():
        if labels[grower_id] != "at_limit":
            continue
        for year in ("2025", "2026"):
            total = sum(int(r["weight_g"]) for r in rows if r["year"] == year)
            assert 0.97 <= total / capacity[grower_id] <= 1.0


def test_no_fraud_columns_outside_labels(data_dir: Path) -> None:
    for f in ("growers.csv", "deliveries.csv"):
        header = _header(data_dir / f)
        assert not any("fraud" in c or "label" in c for c in header), (f, header)


def test_no_personal_columns_anywhere(data_dir: Path) -> None:
    for f in ("growers.csv", "deliveries.csv", "labels.csv"):
        for column in _header(data_dir / f):
            assert not any(word in column for word in FORBIDDEN_COLUMN_WORDS), (f, column)


def test_off_season_fraud_delivers_outside_peak(tables: dict[str, list[dict[str, str]]]) -> None:
    labels = _labels(tables)
    for grower_id, rows in _by_grower(tables).items():
        if labels[grower_id] == "off_season":
            off = [r for r in rows if int(r["month"]) not in PLACEHOLDER_PEAK_MONTHS]
            assert len(off) >= 2, grower_id


def test_spike_fraud_has_delivery_over_3x_median(tables: dict[str, list[dict[str, str]]]) -> None:
    labels = _labels(tables)
    spikes = [g for g, t in labels.items() if t == "spike"]
    assert spikes
    by_grower = _by_grower(tables)
    for grower_id in spikes:
        weights = [int(r["weight_g"]) for r in by_grower[grower_id]]
        assert max(weights) > 3 * statistics.median(weights), grower_id


def test_skewed_collector_and_generous_issuer_are_exclusive(
    tables: dict[str, list[dict[str, str]]],
) -> None:
    labels = _labels(tables)
    for g in tables["growers"]:
        fraud = labels[g["grower_id"]]
        assert (g["collector_id"] == "C08") == (fraud == "skewed_collector")
        assert (g["issuer_id"] == "I06") == (fraud == "generous_issuer")


def test_capacity_matches_rulebook_yield(tables: dict[str, list[dict[str, str]]]) -> None:
    book = load_rulebooks(rulebook_dir())["cinnamon"]
    labels = _labels(tables)
    for g in tables["growers"]:
        ref = book.yield_ref(int(g["district_id"]))
        assert ref is not None
        acres = float(g["land_size_acres"])
        assert 0.5 <= acres <= 10
        per_acre_kg = int(g["capacity_g"]) / 1000 / acres
        if labels[g["grower_id"]] == "generous_issuer":
            assert per_acre_kg >= 2 * ref.low - 1
        else:
            assert ref.low - 1 <= per_acre_kg <= ref.high + 1


def test_meta_json(data_dir: Path) -> None:
    info = json.loads((data_dir / "meta.json").read_text(encoding="utf-8"))
    assert info["counts"]["growers"] == 300
    assert info["fraudCountedBy"] == "grower"
    assert 600 <= info["fraudShareBp"] <= 1000
    assert "placeholder" in info["placeholderPeakMonthsNote"]
    assert info["rulebookId"] == "cinnamon_rulebook.v1"
