"""Human and AI agent entitlement graph view with KRI summary."""

from __future__ import annotations

from typing import Any

from ..db import Database
from ..guardrails.agentic_policy import SOD_RULES
from .jit_governor import serialize_request


def serialize_entitlement(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": row["id"],
        "provider": row["provider"],
        "resource": row["resource"],
        "permission_scope": row["permission_scope"],
        "privilege_level": row["privilege_level"],
        "is_standing": bool(row["is_standing"]),
        "is_wildcard": bool(row["is_wildcard"]),
        "granted_at": row["granted_at"],
        "expires_at": row["expires_at"],
        "last_used_at": row["last_used_at"],
        "drift_flag": bool(row["drift_flag"]),
        "drift_reason": row["drift_reason"],
    }


def kri_summary(db: Database) -> dict[str, int]:
    q = lambda sql: int(db.scalar(sql) or 0)  # noqa: E731
    return {
        "total_identities": q("SELECT COUNT(*) AS n FROM identities"),
        "human_count": q("SELECT COUNT(*) AS n FROM identities WHERE principal_type = 'human'"),
        "ai_agent_count": q("SELECT COUNT(*) AS n FROM identities WHERE principal_type = 'ai_agent'"),
        "total_entitlements": q("SELECT COUNT(*) AS n FROM entitlements"),
        "wildcard_entitlements": q("SELECT COUNT(*) AS n FROM entitlements WHERE is_wildcard = 1"),
        "standing_admin_count": q("SELECT COUNT(*) AS n FROM entitlements WHERE is_standing = 1 AND privilege_level IN ('admin', 'wildcard')"),
        "terminated_active_drift_count": q(
            "SELECT COUNT(DISTINCT i.id) AS n FROM identities i JOIN entitlements e ON e.identity_id = i.id "
            "WHERE i.status IN ('terminated', 'suspended')"),
        "pending_jit_count": q("SELECT COUNT(*) AS n FROM jit_access_requests WHERE human_status = 'pending_human'"),
    }


def sod_rules(db: Database) -> list[dict[str, Any]]:
    rows = db.query("SELECT id, name, severity, framework_ref, decision_code, description FROM sod_policy_rules ORDER BY id")
    return rows or [
        {k: r[k] for k in ("id", "name", "severity", "framework_ref", "decision_code", "description")} for r in SOD_RULES
    ]


def build_identities_view(db: Database, profile: dict[str, Any]) -> dict[str, Any]:
    focus = profile.get("focus", {})
    relevant_ids = focus.get("identity_ids", [])
    rank = {iid: i for i, iid in enumerate(relevant_ids)}
    ents_by_identity: dict[str, list[dict[str, Any]]] = {}
    for row in db.query("SELECT * FROM entitlements ORDER BY id"):
        ents_by_identity.setdefault(row["identity_id"], []).append(serialize_entitlement(row))
    identities = []
    for row in db.query("SELECT * FROM identities ORDER BY id"):
        identities.append({
            "id": row["id"],
            "principal_type": row["principal_type"],
            "display_name": row["display_name"],
            "email": row["email"],
            "title": row["title"],
            "department": row["department"],
            "status": row["status"],
            "owner_email": row["owner_email"],
            "tenant_id": row["tenant_id"],
            "risk_score": int(row["risk_score"]),
            "mfa_enabled": bool(row["mfa_enabled"]),
            "terminated_at": row["terminated_at"],
            "last_login_at": row["last_login_at"],
            "profile_relevant": row["id"] in rank,
            "entitlements": ents_by_identity.get(row["id"], []),
        })
    # Profile focus first (in declared order), then AI agents, then highest risk.
    identities.sort(key=lambda i: (0, rank[i["id"]], 0) if i["id"] in rank else (1, 0 if i["principal_type"] == "ai_agent" else 1, -i["risk_score"]))
    jit_rel = set(focus.get("jit_request_ids", []))
    if profile.get("featured_jit_request_id"):
        jit_rel.add(profile["featured_jit_request_id"])
    jit = [serialize_request(r, jit_rel) for r in db.query("SELECT * FROM jit_access_requests ORDER BY created_at, id")]
    featured = profile.get("featured_jit_request_id")
    jit.sort(key=lambda j: (0 if j["id"] == featured else 1 if j["profile_relevant"] else 2))
    return {
        "profile": profile,
        "summary": kri_summary(db),
        "identities": identities,
        "jit_requests": jit,
        "sod_rules": sod_rules(db),
    }
