"""Deterministic synthetic seed (seed=20261207) for all nine AegisJIT tables.

Seeding twice into fresh databases yields byte-identical rows and an identical
genesis-to-head SHA-256 receipt chain: every timestamp is an offset from the fixed
SEED_EPOCH and the only randomness comes from ``random.Random(20261207)``.
"""

from __future__ import annotations

import random
from datetime import timedelta
from typing import Any

from . import SEED
from .db import TABLE_ORDER, Database
from .guardrails.agentic_policy import SOD_RULES, is_wildcard_scope
from .receipts import append_receipt, chain_summary
from .seed_data import (
    AGENTS,
    CONNECTOR_LOGS,
    CONTROLS,
    ENTITLEMENTS,
    FRAMEWORKS,
    HUMANS,
    JIT_REQUESTS,
    TENANT_ID,
)
from .services.connector_debugger import diagnose
from .services.jit_governor import assess, build_request_row
from .util import SEED_EPOCH, canonical_json, iso, sha256_hex

SCHEMA_VERSION = "1.0.0"
SEED_ACTOR = "system:seed-20261207"


def table_counts(db: Database) -> dict[str, int]:
    return {
        "identities": db.count("identities"),
        "human_identities": int(db.scalar("SELECT COUNT(*) AS n FROM identities WHERE principal_type = 'human'") or 0),
        "ai_agent_identities": int(db.scalar("SELECT COUNT(*) AS n FROM identities WHERE principal_type = 'ai_agent'") or 0),
        "entitlements": db.count("entitlements"),
        "connector_logs": db.count("connector_sync_logs"),
        "framework_controls": db.count("framework_controls"),
        "jit_requests": db.count("jit_access_requests"),
    }


_PK = {"framework_controls": "control_id", "audit_receipts": "seq"}


def table_digest(db: Database, table: str) -> str:
    rows = db.query(f"SELECT * FROM {table} ORDER BY {_PK.get(table, 'id')}")
    return sha256_hex(canonical_json(rows))


def _identity_risk(identity: dict[str, Any], ents: list[dict[str, Any]]) -> int:
    score = 25 if identity["principal_type"] == "ai_agent" else 12
    for e in ents:
        score += {"wildcard": 40, "admin": 8, "write": 3, "read": 1}[e["privilege_level"]]
        if e["is_standing"] and e["privilege_level"] in ("admin", "wildcard"):
            score += 10
    if identity["principal_type"] == "ai_agent" and any(e["is_wildcard"] for e in ents):
        score += 12  # agentic wildcard multiplier: autonomous loop plus unbounded scope
    if identity["status"] in ("terminated", "suspended"):
        score += 30 if ents else 8
    if identity["principal_type"] == "human" and identity["status"] == "active" and not identity["mfa_enabled"]:
        score += 15
    return max(1, min(99, score))


def _drift(identity: dict[str, Any], level: str, standing: bool, wildcard: bool) -> tuple[bool, str | None]:
    if identity["status"] in ("terminated", "suspended"):
        return True, f"Principal {identity['status']} on {(identity['terminated_at'] or '')[:10] or 'record'} but entitlement is still active (joiner-mover-leaver drift)."
    if wildcard:
        return True, "Standing wildcard grant violates least privilege (SOD-001, NIST AC-6, OWASP ASI02)."
    if standing and level == "admin":
        return True, "Standing admin role without JIT expiry (NIST AC-3, SOC 2 CC6.1)."
    return False, None


def seed_database(db: Database) -> dict[str, Any]:
    """Drop, recreate, and deterministically seed every table. Returns counts plus receipt chain."""
    rng = random.Random(SEED)
    db.drop_schema()
    db.create_schema()

    people = HUMANS + AGENTS
    by_id = {p["id"]: p for p in people}

    # ---------------------------------------------------------------- entitlements (pre-compute)
    ent_rows: list[dict[str, Any]] = []
    ents_by_identity: dict[str, list[dict[str, Any]]] = {}
    for n, (iid, provider, resource, scope, level, standing, exp_h) in enumerate(ENTITLEMENTS, start=1):
        identity = by_id[iid]
        wildcard = is_wildcard_scope(scope)
        if wildcard != (level == "wildcard"):
            raise AssertionError(f"seed fixture inconsistency for {iid} {scope}")
        drift, reason = _drift(identity, level, standing, wildcard)
        granted = SEED_EPOCH - timedelta(days=rng.randint(20, 540))
        row = {
            "id": f"ent-{n:03d}",
            "identity_id": iid,
            "provider": provider,
            "resource": resource,
            "permission_scope": scope,
            "privilege_level": level,
            "is_standing": 1 if standing else 0,
            "is_wildcard": 1 if wildcard else 0,
            "granted_at": iso(granted),
            "expires_at": iso(SEED_EPOCH + timedelta(hours=exp_h)) if exp_h else None,
            "last_used_at": iso(SEED_EPOCH - timedelta(hours=rng.randint(1, 720))),
            "drift_flag": 1 if drift else 0,
            "drift_reason": reason,
        }
        ent_rows.append(row)
        ents_by_identity.setdefault(iid, []).append(row)

    # ---------------------------------------------------------------- identities
    identity_rows: list[dict[str, Any]] = []
    for p in people:
        manager = by_id.get(p["manager"]) if p["manager"] else None
        ents = ents_by_identity.get(p["id"], [])
        last_login = SEED_EPOCH - timedelta(minutes=rng.randint(5, 4320))
        if p["terminated_at"]:
            last_login = SEED_EPOCH - timedelta(days=rng.randint(10, 18))
        identity_rows.append({
            "id": p["id"],
            "principal_type": p["principal_type"],
            "display_name": p["display_name"],
            "email": p["email"],
            "title": p["title"],
            "department": p["department"],
            "status": p["status"],
            "owner_email": manager["email"] if manager else None,
            "tenant_id": TENANT_ID,
            "mfa_enabled": 1 if p["mfa_enabled"] else 0,
            "risk_score": _identity_risk(
                p, [{**e, "is_standing": bool(e["is_standing"]), "is_wildcard": bool(e["is_wildcard"])} for e in ents]
            ),
            "terminated_at": p["terminated_at"],
            "last_login_at": iso(last_login),
            "created_at": iso(SEED_EPOCH - timedelta(days=rng.randint(60, 1200))),
        })

    with db.transaction():
        db.insert_many("identities", identity_rows)
        db.insert_many("entitlements", ent_rows)

        # ------------------------------------------------------------ connector logs
        conn_rows = []
        for i, log in enumerate(CONNECTOR_LOGS):
            diag = diagnose(log)
            if diag["fault_category"] == "healthy":
                sync_status = "succeeded"
            elif 200 <= log["http_status"] < 300:
                sync_status = "degraded"
            else:
                sync_status = "failed"
            conn_rows.append({
                "id": log["id"],
                "connector_name": log["connector_name"],
                "provider": log["provider"],
                "endpoint": log["endpoint"],
                "http_status": log["http_status"],
                "sync_status": sync_status,
                "records_expected": log["records_expected"],
                "records_received": log["records_received"],
                "error_code": log["error_code"],
                "error_message": log["error_message"],
                "payload": canonical_json(log["payload"]),
                "tenant_id": TENANT_ID,
                "observed_at": iso(SEED_EPOCH - timedelta(minutes=(14 - i) * 9 + rng.randint(0, 4))),
            })
        db.insert_many("connector_sync_logs", conn_rows)

        # ------------------------------------------------------------ SoD rules
        db.insert_many("sod_policy_rules", [
            {
                "id": r["id"], "name": r["name"], "severity": r["severity"], "framework_ref": r["framework_ref"],
                "decision_code": r["decision_code"], "description": r["description"],
                "parameters": canonical_json(r["parameters"]),
            }
            for r in SOD_RULES
        ])

        # ------------------------------------------------------------ controls + crosswalk
        control_rows, cross_rows = [], []
        for order, c in enumerate(CONTROLS, start=1):
            control_rows.append({
                "control_id": c["control_id"],
                "oscal_id": c["control_id"].lower(),
                "catalog": "NIST SP 800-53 Rev. 5 (OSCAL)",
                "title": c["title"],
                "family": c["family"],
                "description": c["description"],
                "drata_check": c["drata_check"],
                "ccm_sql_check": c["ccm_sql_check"],
                "evidence_source": c["evidence_source"],
                "evidence_collected_at": c["evidence_collected_at"],
                "max_freshness_days": c["max_freshness_days"],
                "sort_order": order,
            })
            mapping = {"NIST 800-53": c["control_id"], **c["map"]}
            for fw in FRAMEWORKS:
                cross_rows.append({
                    "id": f"{c['control_id']}::{fw}",
                    "control_id": c["control_id"],
                    "framework": fw,
                    "mapped_ref": mapping[fw],
                    "rationale": f"NIST {c['control_id']} {c['title']} satisfies {fw} {mapping[fw]} for identity and agent access.",
                })
        db.insert_many("framework_controls", control_rows)
        db.insert_many("control_crosswalk", cross_rows)

    # ---------------------------------------------------------------- receipts 1 to 3
    stamp = lambda minutes: iso(SEED_EPOCH + timedelta(minutes=minutes))  # noqa: E731
    append_receipt(db, event_type="seed_initialized", actor=SEED_ACTOR, target_id="schema", created_at=stamp(0), payload={
        "seed": SEED, "schema_version": SCHEMA_VERSION, "tables": list(TABLE_ORDER),
    })
    append_receipt(db, event_type="identity_graph_loaded", actor=SEED_ACTOR, target_id="identities", created_at=stamp(1), payload={
        "identities": len(identity_rows), "entitlements": len(ent_rows),
        "identities_sha256": table_digest(db, "identities"), "entitlements_sha256": table_digest(db, "entitlements"),
    })
    append_receipt(db, event_type="controls_crosswalk_loaded", actor=SEED_ACTOR, target_id="framework_controls", created_at=stamp(2), payload={
        "framework_controls": len(control_rows), "crosswalk_rows": len(cross_rows), "connector_logs": len(conn_rows),
        "framework_controls_sha256": table_digest(db, "framework_controls"),
        "control_crosswalk_sha256": table_digest(db, "control_crosswalk"),
        "connector_sync_logs_sha256": table_digest(db, "connector_sync_logs"),
        "sod_policy_rules_sha256": table_digest(db, "sod_policy_rules"),
    })

    # ---------------------------------------------------------------- JIT backlog through live guardrails
    jit_rows = []
    for spec in JIT_REQUESTS:
        payload = {k: v for k, v in spec.items() if k != "offset_minutes"}
        identity, result = assess(db, payload)
        jit_rows.append(build_request_row(identity, payload, result, request_id=spec["id"],
                                          created_at=iso(SEED_EPOCH - timedelta(minutes=180 - spec["offset_minutes"]))))
    db.insert_many("jit_access_requests", jit_rows)
    backlog = append_receipt(db, event_type="jit_backlog_evaluated", actor=SEED_ACTOR, target_id="jit_access_requests", created_at=stamp(3), payload={
        "decisions": [
            {"id": r["id"], "policy_decision": r["policy_decision"], "human_status": r["human_status"],
             "blocked_rules": r["blocked_rules"], "risk_score": r["risk_score"]}
            for r in jit_rows
        ],
        "jit_access_requests_sha256": table_digest(db, "jit_access_requests"),
    })
    db.execute("UPDATE jit_access_requests SET receipt_hash = ?", [backlog["receipt_hash"]])

    return {"status": "reset", "seed": SEED, "receipt_chain": chain_summary(db), "counts": table_counts(db)}


def ensure_seeded(db: Database) -> bool:
    """Create schema and seed on first boot. Returns True when a fresh seed was written."""
    if all(db.table_exists(t) for t in TABLE_ORDER) and db.count("identities") > 0:
        return False
    seed_database(db)
    return True


def full_digest(db: Database) -> dict[str, str]:
    return {t: table_digest(db, t) for t in TABLE_ORDER}
