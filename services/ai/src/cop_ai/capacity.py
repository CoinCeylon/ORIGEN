"""Capacity sanity check (design §11.3, first rule).

The check only flags a claim with a reason a person can read. It never decides validity:
a GI issuer may still register the producer with an explicit override reason.
"""

from dataclasses import dataclass
from fractions import Fraction

from cop_ai.rulebook import Rulebook

# Inclusive limits on claimed / expected. Kept as exact fractions so 0.5 and 1.6 are never
# misjudged through float rounding. MockAnomaly in the backend copies the same rule.
MIN_RATIO = Fraction(1, 2)
MAX_RATIO = Fraction(8, 5)


class UnknownDistrictError(ValueError):
    pass


@dataclass(frozen=True)
class CapacityResult:
    ok: bool
    expected_range_kg: tuple[float, float]
    expected_kg: float
    ratio: float
    reasons: list[str]


def _exact(value: float) -> Fraction:
    """The decimal the client sent, exactly: 0.3 -> 3/10 (Fraction(0.3) would keep binary error)."""
    return Fraction(repr(value))


def _fmt_number(value: float) -> str:
    """4000 -> '4,000'; 2.5 -> '2.5'; 1234.567 -> '1,234.57'."""
    if float(value).is_integer():
        return f"{int(value):,}"
    return f"{value:,.2f}".rstrip("0").rstrip(".")


def _fmt_acres(acres: float) -> str:
    return f"{_fmt_number(acres)} acre" + ("" if acres == 1 else "s")


def check_capacity(
    rulebook: Rulebook,
    district_id: int,
    land_size_acres: float,
    claimed_capacity_kg: float,
) -> CapacityResult:
    district = rulebook.district(district_id)
    yield_ref = rulebook.yield_ref(district_id)
    if district is None or yield_ref is None:
        valid = ", ".join(str(d.id) for d in rulebook.districts)
        raise UnknownDistrictError(
            f"Unknown districtId {district_id} for product '{rulebook.product}' (valid: {valid})."
        )

    acres = _exact(land_size_acres)
    lo = _exact(yield_ref.low) * acres
    hi = _exact(yield_ref.high) * acres
    expected = (lo + hi) / 2
    ratio = _exact(claimed_capacity_kg) / expected
    ok = MIN_RATIO <= ratio <= MAX_RATIO

    reasons: list[str] = []
    if not ok:
        reasons.append(
            f"Claimed {_fmt_number(claimed_capacity_kg)} kg is {float(ratio):.1f}× the expected "
            f"{_fmt_number(round(float(expected), 2))} kg for {_fmt_acres(land_size_acres)} in "
            f"{district.name} (expected {_fmt_number(round(float(lo), 2))}–"
            f"{_fmt_number(round(float(hi), 2))} kg)."
        )

    return CapacityResult(
        ok=ok,
        expected_range_kg=(round(float(lo), 2), round(float(hi), 2)),
        expected_kg=round(float(expected), 2),
        ratio=round(float(ratio), 2),
        reasons=reasons,
    )
