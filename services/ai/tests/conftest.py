import pytest
from fastapi.testclient import TestClient

from cop_ai.api import create_app


@pytest.fixture
def client() -> TestClient:
    return TestClient(create_app())


def capacity_body(**overrides: object) -> dict[str, object]:
    body: dict[str, object] = {
        "product": "cinnamon",
        "districtId": 0,
        "landSizeAcres": 2,
        "claimedCapacityKg": 500,
    }
    body.update(overrides)
    return body
