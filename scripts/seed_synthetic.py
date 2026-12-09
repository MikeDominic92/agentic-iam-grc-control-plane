#!/usr/bin/env python3
"""Seed AegisJIT deterministically (seed=20261207) or prove the seed is deterministic.

Usage:
    python scripts/seed_synthetic.py                       # reset + seed DATABASE_URL (default SQLite)
    python scripts/seed_synthetic.py --verify-determinism  # seed two fresh temp SQLite DBs and compare
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.app.config import DEFAULT_DATABASE_URL  # noqa: E402
from backend.app.db import Database  # noqa: E402
from backend.app.receipts import verify_chain  # noqa: E402
from backend.app.seed import full_digest, seed_database, table_counts  # noqa: E402

EXPECTED_COUNTS = {
    "identities": 25,
    "human_identities": 18,
    "ai_agent_identities": 7,
    "entitlements": 60,
    "connector_logs": 14,
    "framework_controls": 15,
    "jit_requests": 10,
}


def _seed_into(url: str) -> dict:
    db = Database(url)
    try:
        seed_database(db)
        chain = verify_chain(db)
        return {"counts": table_counts(db), "chain": chain, "digests": full_digest(db)}
    finally:
        db.close()


def verify_determinism() -> int:
    tmp = tempfile.mkdtemp(prefix="aegisjit-determinism-")
    try:
        a = _seed_into(f"sqlite:///{os.path.join(tmp, 'seed_a.db')}")
        b = _seed_into(f"sqlite:///{os.path.join(tmp, 'seed_b.db')}")
    finally:
        shutil.rmtree(tmp, ignore_errors=True)

    failures = []
    if a["counts"] != EXPECTED_COUNTS:
        failures.append(f"run A counts {a['counts']} != expected {EXPECTED_COUNTS}")
    if a["counts"] != b["counts"]:
        failures.append("table counts differ between runs")
    if not (a["chain"]["valid"] and b["chain"]["valid"]):
        failures.append("receipt chain failed verification")
    if a["chain"]["head_hash"] != b["chain"]["head_hash"]:
        failures.append("receipt head hash differs between runs")
    diff_tables = [t for t in a["digests"] if a["digests"][t] != b["digests"][t]]
    if diff_tables:
        failures.append(f"row digests differ for: {', '.join(diff_tables)}")

    report = {
        "seed": 20261207,
        "deterministic": not failures,
        "counts": a["counts"],
        "receipt_count": a["chain"]["count"],
        "head_hash_run_a": a["chain"]["head_hash"],
        "head_hash_run_b": b["chain"]["head_hash"],
        "table_digests_match": not diff_tables,
        "failures": failures,
    }
    print(json.dumps(report, indent=2))
    return 0 if not failures else 1


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--verify-determinism", action="store_true", help="seed two fresh temp SQLite DBs and assert identical counts and receipt hashes")
    parser.add_argument("--database-url", default=None, help="override DATABASE_URL")
    args = parser.parse_args()
    if args.verify_determinism:
        return verify_determinism()
    url = args.database_url or os.getenv("DATABASE_URL") or DEFAULT_DATABASE_URL
    db = Database(url)
    try:
        result = seed_database(db)
    finally:
        db.close()
    print(json.dumps(result, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
