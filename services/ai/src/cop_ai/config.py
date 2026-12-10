"""Service configuration, read from environment variables."""

import os
from pathlib import Path

RULEBOOK_DIR_ENV = "COP_RULEBOOK_DIR"

# src/cop_ai/config.py -> parents[4] is the repo root.
_REPO_ROOT = Path(__file__).resolve().parents[4]
DEFAULT_RULEBOOK_DIR = _REPO_ROOT / "packages" / "shared" / "src" / "rulebooks"


def rulebook_dir() -> Path:
    """Folder holding the rulebook JSON files. COP_RULEBOOK_DIR overrides the repo default."""
    value = os.environ.get(RULEBOOK_DIR_ENV)
    return Path(value) if value else DEFAULT_RULEBOOK_DIR
