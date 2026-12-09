import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from cop_ai.api import create_app
from cop_ai.config import DEFAULT_RULEBOOK_DIR, rulebook_dir
from cop_ai.rulebook import RulebookError

TEST_RULEBOOK = {
    "product": "testleaf",
    "version": 3,
    "lossAllowanceBp": 500,
    "districts": [{"id": 0, "name": "Testland"}],
    "aiYieldRefKgPerAcre": [{"district": 0, "low": 100, "high": 300}],
}


def test_default_rulebook_dir_is_in_the_repo() -> None:
    assert (DEFAULT_RULEBOOK_DIR / "cinnamon.v1.json").is_file()


def test_rulebook_dir_comes_from_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    (tmp_path / "testleaf.v3.json").write_text(json.dumps(TEST_RULEBOOK), encoding="utf-8")
    monkeypatch.setenv("COP_RULEBOOK_DIR", str(tmp_path))
    assert rulebook_dir() == tmp_path

    client = TestClient(create_app())
    info = client.get("/model-info").json()
    assert info["rulebooks"] == [
        {"id": "testleaf_rulebook.v3", "product": "testleaf", "version": 3}
    ]

    res = client.post(
        "/check-capacity",
        json={"product": "testleaf", "districtId": 0, "landSizeAcres": 1, "claimedCapacityKg": 200},
    )
    assert res.json()["ok"] is True
    assert res.json()["expectedRangeKg"] == [100, 300]


def test_missing_rulebook_dir_fails_at_startup(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("COP_RULEBOOK_DIR", str(tmp_path / "nope"))
    with pytest.raises(RulebookError, match="not found"):
        create_app()
