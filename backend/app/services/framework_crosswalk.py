"""Multi-framework crosswalk with live Continuous Controls Monitoring (CCM).

Each OSCAL NIST 800-53 control carries a portable SQL check. Status is computed
live against the identity graph:

* ``expired`` when evidence is older than its freshness window (claims auto-blocked)
* ``drift``   when the CCM SQL check returns failing source rows
* ``pass``    otherwise
"""

from __future__ import annotations

from datetime import date
from typing import Any

from ..db import Database
from ..errors import NotFoundError
from ..seed_data import AS_OF_DATE, FRAMEWORKS


def _age_days(collected: str) -> int:
    return (date.fromisoformat(AS_OF_DATE) - date.fromisoformat(collected[:10])).days


def freshness(age: int, max_days: int) -> str:
    if age > max_days:
        return "expired"
    if age > int(max_days * 0.8):
        return "expiring"
    return "fresh"


def _mappings(db: Database) -> dict[str, dict[str, str]]:
    out: dict[str, dict[str, str]] = {}
    for row in db.query("SELECT control_id, framework, mapped_ref FROM control_crosswalk ORDER BY id"):
        out.setdefault(row["control_id"], {})[row["framework"]] = row["mapped_ref"]
    return out


def run_ccm_check(db: Database, sql: str) -> list[str]:
    rows = db.query(sql)
    ids: list[str] = []
    for row in rows:
        value = next(iter(row.values()))
        if value is not None and str(value) not in ids:
            ids.append(str(value))
    return ids


def evaluate_controls(db: Database, relevant_ids: list[str] | None = None) -> list[dict[str, Any]]:
    relevant = relevant_ids or []
    rank = {cid: i for i, cid in enumerate(relevant)}
    maps = _mappings(db)
    controls = []
    for row in db.query("SELECT * FROM framework_controls ORDER BY sort_order"):
        age = _age_days(row["evidence_collected_at"])
        max_days = int(row["max_freshness_days"])
        fresh = freshness(age, max_days)
        failing = run_ccm_check(db, row["ccm_sql_check"])
        if fresh == "expired":
            status = "expired"
        elif failing:
            status = "drift"
        else:
            status = "pass"
        crosswalk = {fw: maps.get(row["control_id"], {}).get(fw) for fw in FRAMEWORKS}
        if status == "drift":
            flag_p = min(0.99, 0.85 + 0.03 * len(failing))
        elif status == "expired":
            flag_p = 0.97
        else:
            flag_p = 0.2 if fresh == "expiring" else 0.05
        controls.append({
            "control_id": row["control_id"],
            "oscal_id": row["oscal_id"],
            "title": row["title"],
            "family": row["family"],
            "description": row["description"],
            "status": status,
            "evidence_freshness": fresh,
            "evidence_age_days": age,
            "max_freshness_days": max_days,
            "evidence_source": row["evidence_source"],
            "evidence_collected_at": row["evidence_collected_at"],
            "drata_check": row["drata_check"],
            "ccm_sql_check": row["ccm_sql_check"],
            "failing_source_ids": failing,
            "questionnaire_claim": "blocked_stale_evidence" if status == "expired" else ("needs_remediation" if status == "drift" else "attestable"),
            "flag_probability": round(flag_p, 4),
            "profile_relevant": row["control_id"] in rank,
            "crosswalk": crosswalk,
        })
    controls.sort(key=lambda c: (0, rank[c["control_id"]]) if c["control_id"] in rank else (1, 0))
    return controls


def summarize(controls: list[dict[str, Any]]) -> dict[str, Any]:
    total = len(controls)
    mapped = sum(1 for c in controls if all(c["crosswalk"].get(fw) for fw in FRAMEWORKS))
    expired = sum(1 for c in controls if c["status"] == "expired")
    return {
        "total_controls": total,
        "passing_controls": sum(1 for c in controls if c["status"] == "pass"),
        "drifting_controls": sum(1 for c in controls if c["status"] == "drift"),
        "expired_evidence_controls": expired,
        "questionnaire_auto_blocked": expired > 0,
        "coverage_pct": round(100.0 * mapped / total, 1) if total else 0.0,
    }


def build_crosswalk(db: Database, profile: dict[str, Any]) -> dict[str, Any]:
    controls = evaluate_controls(db, profile.get("focus", {}).get("control_ids", []))
    return {
        "profile_id": profile["id"],
        "frameworks": list(FRAMEWORKS),
        "featured_frameworks": profile.get("featured_frameworks", []),
        "as_of": AS_OF_DATE,
        "summary": summarize(controls),
        "controls": controls,
    }


def lookup_mapping(db: Database, control_id: str, framework: str) -> str:
    row = db.query_one(
        "SELECT mapped_ref FROM control_crosswalk WHERE control_id = ? AND framework = ?", [control_id, framework]
    )
    if not row:
        raise NotFoundError(f"no crosswalk for {control_id} in {framework}")
    return row["mapped_ref"]


def reverse_lookup(db: Database, framework: str, mapped_ref: str) -> list[str]:
    rows = db.query(
        "SELECT control_id FROM control_crosswalk WHERE framework = ? AND mapped_ref = ? ORDER BY control_id",
        [framework, mapped_ref],
    )
    return [r["control_id"] for r in rows]
