"""SHA-256 receipt chain integrity, tamper detection, and deterministic seeding."""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

from backend.app.db import TABLE_ORDER, Database
from backend.app.receipts import verify_chain
from backend.app.seed import full_digest, seed_database, table_counts

ROOT = Path(__file__).resolve().parents[2]


def test_all_nine_tables_exist(db):
    assert len(TABLE_ORDER) == 9
    for table in TABLE_ORDER:
        assert db.table_exists(table)


def test_seed_counts(db):
    assert table_counts(db) == {
        "identities": 25, "human_identities": 18, "ai_agent_identities": 7, "entitlements": 60,
        "connector_logs": 14, "framework_controls": 15, "jit_requests": 10,
    }
    assert db.count("sod_policy_rules") == 6
    assert db.count("control_crosswalk") == 15 * 6


def test_double_seed_identical(tmp_path):
    results = []
    for name in ("a.db", "b.db"):
        d = Database(f"sqlite:///{tmp_path / name}")
        seed_database(d)
        results.append((full_digest(d), verify_chain(d)["head_hash"]))
        d.close()
    assert results[0] == results[1]


def test_reseed_same_db_identical(db):
    first = (full_digest(db), verify_chain(db)["head_hash"])
    seed_database(db)
    assert (full_digest(db), verify_chain(db)["head_hash"]) == first


def test_chain_valid_from_genesis(db):
    chain = verify_chain(db, include_receipts=True)
    assert chain["valid"] is True
    assert chain["genesis_hash"] == "0" * 64
    receipts = chain["receipts"]
    assert receipts[0]["prev_hash"] == "0" * 64
    for prev, cur in zip(receipts, receipts[1:]):
        assert cur["prev_hash"] == prev["receipt_hash"]
        assert cur["seq"] == prev["seq"] + 1


def test_tamper_payload_detected(db):
    seq = db.query("SELECT seq FROM audit_receipts ORDER BY seq")[1]["seq"]
    db.execute("UPDATE audit_receipts SET actor = ? WHERE seq = ?", ["attacker@evil.invalid", seq])
    assert verify_chain(db)["valid"] is False


def test_tamper_hash_detected(db):
    db.execute("UPDATE audit_receipts SET receipt_hash = ? WHERE seq = (SELECT MAX(seq) FROM audit_receipts)", ["f" * 64])
    assert verify_chain(db)["valid"] is False


def test_tamper_via_api_detected(client, db_url):
    client.post("/api/evidence/export", json={})
    d = Database(db_url)
    try:
        d.execute("UPDATE audit_receipts SET event_type = ? WHERE seq = 1", ["forged"])
    finally:
        d.close()
    body = client.get("/api/receipts/verify").json()
    assert body["valid"] is False
    assert client.get("/api/health").json()["receipt_chain"]["valid"] is False
    assert client.post("/api/demo/reset").json()["receipt_chain"]["valid"] is True


def test_verify_determinism_cli():
    proc = subprocess.run([sys.executable, str(ROOT / "scripts" / "seed_synthetic.py"), "--verify-determinism"],
                          capture_output=True, text=True, cwd=ROOT, timeout=120)
    assert proc.returncode == 0, proc.stdout + proc.stderr
    assert '"deterministic": true' in proc.stdout


def test_golden_set_shape():
    import json

    lines = (ROOT / "evals" / "golden.jsonl").read_text(encoding="utf-8").splitlines()
    assert len(lines) == 60
    cats = [json.loads(line)["category"] for line in lines]
    for cat in ("jit_sod_policy", "connector_fault_diagnosis", "framework_crosswalk", "owasp_agentic_wildcard"):
        assert cats.count(cat) == 15
