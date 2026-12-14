from fastapi.testclient import TestClient


def test_health(client: TestClient) -> None:
    res = client.get("/health")
    assert res.status_code == 200
    assert res.json() == {"status": "ok"}


def test_model_info(client: TestClient) -> None:
    res = client.get("/model-info")
    assert res.status_code == 200
    assert res.json() == {
        "service": "cop-ai",
        "version": "0.1.0",
        "rulebooks": [
            {"id": "cinnamon_rulebook.v1", "product": "cinnamon", "version": 1},
            {"id": "pepper_rulebook.v1", "product": "pepper", "version": 1},
        ],
        "capacityThresholds": {"minRatio": 0.5, "maxRatio": 1.6},
        "anomalyModel": None,
    }
