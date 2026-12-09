"""Shared fixtures: every test gets a fresh, deterministically seeded SQLite database."""

from __future__ import annotations

import os
import sys
import warnings
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

warnings.filterwarnings("ignore", category=DeprecationWarning)
os.environ.setdefault("APP_LLM_MODE", "mock")

from fastapi.testclient import TestClient  # noqa: E402

from backend.app.db import Database  # noqa: E402
from backend.app.main import create_app  # noqa: E402
from backend.app.seed import seed_database  # noqa: E402


def _test_url(tmp_path: Path) -> str:
    """Use DATABASE_URL when it points at PostgreSQL (CI parity job); otherwise a temp SQLite file."""
    url = os.getenv("DATABASE_URL", "")
    if url.startswith(("postgresql://", "postgres://")):
        return url
    return f"sqlite:///{tmp_path / 'aegisjit_test.db'}"


@pytest.fixture()
def db_url(tmp_path: Path) -> str:
    return _test_url(tmp_path)


@pytest.fixture()
def db(db_url: str):
    database = Database(db_url)
    database.create_schema()
    seed_database(database)
    try:
        yield database
    finally:
        database.close()


@pytest.fixture()
def client(db_url: str, tmp_path: Path):
    app = create_app(db_url, frontend_dist=tmp_path / "no-dist")
    with TestClient(app) as c:
        c.post("/api/demo/reset")
        yield c


@pytest.fixture()
def spa_client(db_url: str, tmp_path: Path):
    dist = tmp_path / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text("<!doctype html><div id=root>AegisJIT SPA</div>", encoding="utf-8")
    (dist / "assets" / "app.js").write_text("console.log('ok')", encoding="utf-8")
    app = create_app(db_url, frontend_dist=dist)
    with TestClient(app) as c:
        yield c


def jit_payload(**overrides):
    body = {
        "identity_id": "id-hu-04",
        "provider": "AWS IAM",
        "target_resource": "aws-account:security-tooling",
        "requested_scope": "securityhub:GetFindings",
        "duration_hours": 2,
        "justification": "Investigate finding INC-2207",
        "ticket_ref": "CHG-5001",
    }
    body.update(overrides)
    return body
