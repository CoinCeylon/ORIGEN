import pytest
from fastapi.testclient import TestClient

from tests.conftest import capacity_body

GALLE_FLAG_REASON = (
    "Claimed 4,000 kg is 8.0× the expected 500 kg for 2 acres in Galle (expected 300–700 kg)."
)


def test_overclaim_is_flagged_with_reason(client: TestClient) -> None:
    res = client.post("/check-capacity", json=capacity_body(claimedCapacityKg=4000))
    assert res.status_code == 200
    assert res.json() == {
        "ok": False,
        "expectedRangeKg": [300, 700],
        "expectedKg": 500,
        "ratio": 8.0,
        "reasons": [GALLE_FLAG_REASON],
    }


def test_normal_claim_passes_without_reasons(client: TestClient) -> None:
    res = client.post("/check-capacity", json=capacity_body(claimedCapacityKg=520))
    body = res.json()
    assert res.status_code == 200
    assert body["ok"] is True
    assert body["reasons"] == []
    assert body["ratio"] == 1.04


def test_underclaim_is_flagged(client: TestClient) -> None:
    res = client.post("/check-capacity", json=capacity_body(claimedCapacityKg=100))
    body = res.json()
    assert body["ok"] is False
    assert body["reasons"] == [
        "Claimed 100 kg is 0.2× the expected 500 kg for 2 acres in Galle (expected 300–700 kg)."
    ]


@pytest.mark.parametrize(
    ("claimed", "ok"),
    [
        (250, True),  # exactly 0.5
        (800, True),  # exactly 1.6
        (249.99, False),  # just below 0.5
        (800.01, False),  # just above 1.6
    ],
)
def test_ratio_limits_are_inclusive(client: TestClient, claimed: float, ok: bool) -> None:
    res = client.post("/check-capacity", json=capacity_body(claimedCapacityKg=claimed))
    assert res.status_code == 200
    assert res.json()["ok"] is ok
    assert (res.json()["reasons"] == []) is ok


def test_limits_hold_for_float_unfriendly_land_size(client: TestClient) -> None:
    # Ratnapura 0.3 acres: expected = 210 * 0.3 = 63 kg; 1.6x = 100.8 kg.
    res = client.post(
        "/check-capacity",
        json=capacity_body(districtId=3, landSizeAcres=0.3, claimedCapacityKg=100.8),
    )
    assert res.json()["ok"] is True


def test_singular_acre_in_reason(client: TestClient) -> None:
    res = client.post(
        "/check-capacity", json=capacity_body(landSizeAcres=1, claimedCapacityKg=1000)
    )
    assert "for 1 acre in Galle" in res.json()["reasons"][0]


@pytest.mark.parametrize(
    ("overrides", "message"),
    [
        ({"districtId": 9}, "Unknown districtId 9"),
        ({"product": "pepper"}, "Unknown product 'pepper'"),
    ],
)
def test_unknown_product_or_district_is_422(
    client: TestClient, overrides: dict[str, object], message: str
) -> None:
    res = client.post("/check-capacity", json=capacity_body(**overrides))
    assert res.status_code == 422
    assert message in res.json()["detail"]


@pytest.mark.parametrize(
    "overrides",
    [
        {"landSizeAcres": 0},
        {"landSizeAcres": -1},
        {"claimedCapacityKg": -5},
        {"landSizeAcres": "lots"},
    ],
)
def test_bad_numbers_are_422(client: TestClient, overrides: dict[str, object]) -> None:
    res = client.post("/check-capacity", json=capacity_body(**overrides))
    assert res.status_code == 422


def test_extra_fields_like_names_are_rejected(client: TestClient) -> None:
    res = client.post("/check-capacity", json=capacity_body(growerName="someone"))
    assert res.status_code == 422


def test_camel_case_in_and_out(client: TestClient) -> None:
    res = client.post("/check-capacity", json=capacity_body())
    assert res.status_code == 200
    assert set(res.json()) == {"ok", "expectedRangeKg", "expectedKg", "ratio", "reasons"}


def test_snake_case_request_is_also_accepted(client: TestClient) -> None:
    res = client.post(
        "/check-capacity",
        json={
            "product": "cinnamon",
            "district_id": 0,
            "land_size_acres": 2,
            "claimed_capacity_kg": 500,
        },
    )
    assert res.status_code == 200
    assert "expectedRangeKg" in res.json()
