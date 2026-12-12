import pytest
from fastapi.testclient import TestClient

from cop_ai.score import (
    SEVERITY_AT_LIMIT,
    SEVERITY_CAPACITY_RANGE,
    SEVERITY_OFF_SEASON,
    SEVERITY_SPIKE,
)


def score_body(**overrides: object) -> dict[str, object]:
    body: dict[str, object] = {
        "producerCode": "GL-0001",
        "districtId": 0,
        "capacityKg": 500,
        "deliveryKg": 100,
        "date": "2026-06-15",
        "collectorId": "COL-01",
        "priorDeliveries": [
            {"deliveryKg": 90, "date": "2026-05-10"},
            {"deliveryKg": 110, "date": "2026-05-25"},
        ],
    }
    body.update(overrides)
    return body


def test_honest_delivery_has_no_flags(client: TestClient) -> None:
    res = client.post("/score-delivery", json=score_body())
    assert res.status_code == 200
    assert res.json() == {"score": 0.0, "flags": []}


def test_outside_harvest_months_fires(client: TestClient) -> None:
    res = client.post("/score-delivery", json=score_body(date="2026-02-10"))
    assert res.status_code == 200
    body = res.json()
    assert body["score"] == SEVERITY_OFF_SEASON
    assert [f["type"] for f in body["flags"]] == ["off_season"]
    assert "February" in body["flags"][0]["reason"]


def test_spike_above_3x_median_fires(client: TestClient) -> None:
    res = client.post(
        "/score-delivery",
        json=score_body(
            capacityKg=1000,
            deliveryKg=310,
            priorDeliveries=[
                {"deliveryKg": 80, "date": "2026-05-01"},
                {"deliveryKg": 100, "date": "2026-05-15"},
                {"deliveryKg": 120, "date": "2026-05-30"},
            ],
        ),
    )
    assert res.status_code == 200
    body = res.json()
    assert body["score"] == SEVERITY_SPIKE
    assert [f["type"] for f in body["flags"]] == ["spike"]


def test_cumulative_at_limit_fires(client: TestClient) -> None:
    res = client.post(
        "/score-delivery",
        json=score_body(
            capacityKg=500,
            deliveryKg=185,
            priorDeliveries=[{"deliveryKg": 300, "date": "2026-05-10"}],
        ),
    )
    assert res.status_code == 200
    body = res.json()
    assert body["score"] == SEVERITY_AT_LIMIT
    assert [f["type"] for f in body["flags"]] == ["at_limit"]


def test_kg_above_capacity_fires_highest_severity(client: TestClient) -> None:
    res = client.post(
        "/score-delivery",
        json=score_body(
            capacityKg=500,
            deliveryKg=550,
            priorDeliveries=[],
        ),
    )
    assert res.status_code == 200
    body = res.json()
    assert body["score"] == SEVERITY_CAPACITY_RANGE
    assert {f["type"] for f in body["flags"]} == {"at_limit", "capacity_range"}


def test_score_equals_highest_rule_severity(client: TestClient) -> None:
    res = client.post(
        "/score-delivery",
        json=score_body(
            capacityKg=1000,
            deliveryKg=350,
            date="2026-02-15",
            priorDeliveries=[{"deliveryKg": 100, "date": "2026-01-10"}],
        ),
    )
    assert res.status_code == 200
    body = res.json()
    assert {f["type"] for f in body["flags"]} == {"off_season", "spike"}
    assert body["score"] == SEVERITY_SPIKE


def test_same_input_gives_same_output(client: TestClient) -> None:
    payload = score_body(date="2026-03-01", deliveryKg=200)
    first = client.post("/score-delivery", json=payload).json()
    second = client.post("/score-delivery", json=payload).json()
    assert first == second


@pytest.mark.parametrize(
    "extra",
    [
        {"growerPhone": "+94770000000"},
        {"growerName": "S. Perera"},
        {"priorDeliveries": [{"deliveryKg": 50, "date": "2026-05-01", "secret": "x"}]},
        {"districtId": 99},
    ],
)
def test_unknown_fields_and_invalid_district_return_422(
    client: TestClient, extra: dict[str, object]
) -> None:
    res = client.post("/score-delivery", json=score_body(**extra))
    assert res.status_code == 422
