"""Delivery anomaly scoring rules (design §11.3).

Four deterministic rules:
  1. outside harvest months (off_season)
  2. delivery > 3x the producer's prior median (spike)
  3. cumulative deliveries >= 97% of registered capacity (at_limit)
  4. single delivery kg/capacity out of range (capacity_range)

The AI only flags with human-readable reasons; it never decides validity.
"""

import statistics
from dataclasses import dataclass
from datetime import date
from fractions import Fraction

from cop_ai.capacity import UnknownDistrictError
from cop_ai.rulebook import Rulebook

# Fallback harvest window matching generate.py until sourced harvestMonths land in the rulebook.
DEFAULT_HARVEST_MONTHS: tuple[int, ...] = (5, 6, 7, 10, 11, 12)

SEVERITY_OFF_SEASON = 0.55
SEVERITY_SPIKE = 0.75
SEVERITY_AT_LIMIT = 0.85
SEVERITY_CAPACITY_RANGE = 0.95

CUMULATIVE_LIMIT_SHARE = Fraction(97, 100)
SPIKE_MULTIPLIER = Fraction(3, 1)


def _exact(value: float) -> Fraction:
    return Fraction(repr(value))


@dataclass(frozen=True)
class PriorDeliveryInput:
    delivery_kg: float
    date: date


@dataclass(frozen=True)
class DeliveryFlag:
    type: str
    reason: str


@dataclass(frozen=True)
class ScoreDeliveryResult:
    score: float
    flags: list[DeliveryFlag]


def score_delivery(
    rulebook: Rulebook,
    *,
    district_id: int,
    capacity_kg: float,
    delivery_kg: float,
    delivery_date: date,
    prior_deliveries: list[PriorDeliveryInput],
) -> ScoreDeliveryResult:
    """Evaluate the four delivery rules and return max rule severity in [0, 1]."""
    if rulebook.district(district_id) is None:
        valid = ", ".join(str(d.id) for d in rulebook.districts)
        raise UnknownDistrictError(
            f"Unknown districtId {district_id} for product '{rulebook.product}' (valid: {valid})."
        )

    flags: list[DeliveryFlag] = []
    severities: list[float] = []

    harvest_months = (
        rulebook.harvest_months if rulebook.harvest_months is not None else DEFAULT_HARVEST_MONTHS
    )
    if delivery_date.month not in harvest_months:
        month_name = delivery_date.strftime("%B")
        allowed = ", ".join(str(m) for m in sorted(harvest_months))
        flags.append(
            DeliveryFlag(
                type="off_season",
                reason=f"Delivery in {month_name} is outside harvest months ({allowed}).",
            )
        )
        severities.append(SEVERITY_OFF_SEASON)

    if prior_deliveries:
        median_kg = statistics.median(d.delivery_kg for d in prior_deliveries)
        if median_kg > 0 and _exact(delivery_kg) > SPIKE_MULTIPLIER * _exact(median_kg):
            ratio = delivery_kg / median_kg
            flags.append(
                DeliveryFlag(
                    type="spike",
                    reason=(
                        f"Delivery of {delivery_kg:g} kg is {ratio:.1f}× the producer's "
                        f"median ({median_kg:g} kg)."
                    ),
                )
            )
            severities.append(SEVERITY_SPIKE)

    prior_total = sum((_exact(d.delivery_kg) for d in prior_deliveries), Fraction(0))
    cumulative = prior_total + _exact(delivery_kg)
    cap_exact = _exact(capacity_kg)
    cumulative_share = cumulative / cap_exact
    if cumulative_share >= CUMULATIVE_LIMIT_SHARE:
        pct = float(cumulative_share) * 100
        flags.append(
            DeliveryFlag(
                type="at_limit",
                reason=(
                    f"Cumulative deliveries ({float(cumulative):g} kg) reach {pct:.1f}% "
                    f"of registered capacity ({capacity_kg:g} kg)."
                ),
            )
        )
        severities.append(SEVERITY_AT_LIMIT)

    if _exact(delivery_kg) > cap_exact:
        flags.append(
            DeliveryFlag(
                type="capacity_range",
                reason=(
                    f"Delivery of {delivery_kg:g} kg exceeds registered capacity "
                    f"({capacity_kg:g} kg)."
                ),
            )
        )
        severities.append(SEVERITY_CAPACITY_RANGE)

    score = max(severities, default=0.0)
    return ScoreDeliveryResult(score=score, flags=flags)
