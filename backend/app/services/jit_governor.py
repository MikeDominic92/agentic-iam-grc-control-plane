"""JIT access governor: evaluates, persists, and gates human decisions on time-bound access.

* ``assess``            pure evaluation of a request against the live identity graph (no writes)
* ``evaluate_request``  assess + persist + SHA-256 receipt (``jit_evaluated``)
* ``decide_request``    human approve/deny behind the guardrail gate; rejected attempts are
                        receipted as ``jit_approval_rejected`` and raised as HTTP 409.
"""

from __future__ import annotations

import re
from datetime import timedelta
from typing import Any

from ..db import Database
from ..errors import GuardrailRejection, InvalidRequestError, NotFoundError
from ..guardrails.agentic_policy import (
    ALLOW_DECISION,
    MAX_JIT_HOURS,
    PolicyContext,
    PolicyResult,
    approval_violations,
    evaluate_policy,
)
from ..receipts import append_receipt, chain_summary
from ..seed_data import AGENT_DOMAIN, TENANT_ID
from ..util import canonical_json, iso, loads, num, parse_iso, utc_now


def get_identity(db: Database, identity_id: str) -> dict[str, Any]:
    row = db.query_one("SELECT * FROM identities WHERE id = ?", [identity_id])
    if not row:
        raise NotFoundError(f"identity '{identity_id}' not found")
    return row


def held_entitlement_text(db: Database, identity_id: str) -> str:
    rows = db.query(
        "SELECT resource, permission_scope FROM entitlements WHERE identity_id = ? ORDER BY id", [identity_id]
    )
    return " ".join(f"{r['resource']} {r['permission_scope']}" for r in rows)


def is_agent_email(db: Database, email: str | None) -> bool:
    if not email:
        return False
    lowered = email.strip().lower()
    if lowered.endswith("@" + AGENT_DOMAIN) or lowered.endswith(".invalid") and "agent" in lowered:
        return True
    row = db.query_one("SELECT principal_type FROM identities WHERE LOWER(email) = ?", [lowered])
    return bool(row and row["principal_type"] == "ai_agent")


def assess(db: Database, payload: dict[str, Any]) -> tuple[dict[str, Any], PolicyResult]:
    identity = get_identity(db, payload["identity_id"])
    ctx = PolicyContext(
        principal_type=identity["principal_type"],
        identity_status=identity["status"],
        requester_email=identity["email"],
        provider=payload["provider"],
        target_resource=payload["target_resource"],
        requested_scope=payload["requested_scope"],
        duration_hours=float(payload["duration_hours"]),
        justification=payload.get("justification") or "",
        held_entitlement_text=held_entitlement_text(db, identity["id"]),
        tenant_id=payload.get("tenant_id") or TENANT_ID,
        token_tenant_id=payload.get("token_tenant_id"),
        evidence_expired=bool(payload.get("evidence_expired")),
        approver_email=payload.get("approver_email"),
    )
    return identity, evaluate_policy(ctx)


def build_request_row(
    identity: dict[str, Any], payload: dict[str, Any], result: PolicyResult, *, request_id: str, created_at: str,
) -> dict[str, Any]:
    return {
        "id": request_id,
        "identity_id": identity["id"],
        "requester_name": identity["display_name"],
        "requester_email": identity["email"],
        "principal_type": identity["principal_type"],
        "provider": payload["provider"],
        "target_resource": payload["target_resource"],
        "requested_scope": payload["requested_scope"],
        "duration_hours": float(payload["duration_hours"]),
        "justification": payload.get("justification") or "",
        "ticket_ref": payload.get("ticket_ref"),
        "tenant_id": payload.get("tenant_id") or TENANT_ID,
        "token_tenant_id": payload.get("token_tenant_id"),
        "evidence_expired": 1 if payload.get("evidence_expired") else 0,
        "approver_email": payload.get("approver_email"),
        "policy_decision": result.policy_decision,
        "policy_reasons": canonical_json(result.reasons),
        "blocked_rules": canonical_json(result.blocked_rules),
        "recommended_scope": result.recommended_scope,
        "risk_score": result.risk_score,
        "block_confidence": result.block_confidence,
        "human_status": "pending_human" if result.allowed_for_human_gate else "blocked_auto",
        "decided_by": None,
        "decision_note": None,
        "approved_duration_hours": None,
        "decided_at": None,
        "expires_at": None,
        "receipt_hash": None,
        "created_at": created_at,
    }


def serialize_request(row: dict[str, Any], relevant_ids: set[str] | None = None) -> dict[str, Any]:
    return {
        "id": row["id"],
        "identity_id": row["identity_id"],
        "requester_name": row["requester_name"],
        "requester_email": row["requester_email"],
        "principal_type": row["principal_type"],
        "provider": row["provider"],
        "target_resource": row["target_resource"],
        "requested_scope": row["requested_scope"],
        "duration_hours": num(row["duration_hours"]),
        "justification": row["justification"],
        "ticket_ref": row["ticket_ref"],
        "tenant_id": row["tenant_id"],
        "policy_decision": row["policy_decision"],
        "policy_reasons": loads(row["policy_reasons"], []),
        "blocked_rules": loads(row["blocked_rules"], []),
        "recommended_scope": row["recommended_scope"],
        "risk_score": int(row["risk_score"]),
        "block_confidence": float(row["block_confidence"]),
        "human_status": row["human_status"],
        "decided_by": row["decided_by"],
        "decision_note": row["decision_note"],
        "approved_duration_hours": num(row["approved_duration_hours"]),
        "decided_at": row["decided_at"],
        "expires_at": row["expires_at"],
        "receipt_hash": row["receipt_hash"],
        "profile_relevant": bool(relevant_ids and row["id"] in relevant_ids),
        "created_at": row["created_at"],
    }


def _next_request_id(db: Database) -> str:
    highest = 0
    for row in db.query("SELECT id FROM jit_access_requests"):
        m = re.fullmatch(r"jit-(\d+)", row["id"])
        if m:
            highest = max(highest, int(m.group(1)))
    return f"jit-{highest + 1:03d}"


def get_request_row(db: Database, request_id: str) -> dict[str, Any]:
    row = db.query_one("SELECT * FROM jit_access_requests WHERE id = ?", [request_id])
    if not row:
        raise NotFoundError(f"JIT request '{request_id}' not found")
    return row


def evaluate_request(db: Database, payload: dict[str, Any]) -> dict[str, Any]:
    identity, result = assess(db, payload)
    now = iso(utc_now())
    with db.transaction():
        request_id = payload.get("request_id")
        existing = db.query_one("SELECT * FROM jit_access_requests WHERE id = ?", [request_id]) if request_id else None
        if existing and existing["human_status"] in ("approved", "denied"):
            raise InvalidRequestError(f"JIT request '{request_id}' was already {existing['human_status']}; submit a new request.")
        if existing and existing["identity_id"] != identity["id"]:
            raise InvalidRequestError(f"JIT request '{request_id}' belongs to a different identity.")
        if not request_id:
            request_id = _next_request_id(db)
        row = build_request_row(identity, payload, result, request_id=request_id,
                                created_at=existing["created_at"] if existing else now)
        receipt = append_receipt(
            db,
            event_type="jit_evaluated",
            actor=identity["email"],
            target_id=request_id,
            payload={
                "request_id": request_id,
                "identity_id": identity["id"],
                "requested_scope": row["requested_scope"],
                "duration_hours": num(row["duration_hours"]),
                "policy_decision": result.policy_decision,
                "blocked_rules": result.blocked_rules,
                "risk_score": result.risk_score,
            },
            created_at=now,
        )
        row["receipt_hash"] = receipt["receipt_hash"]
        if existing:
            db.execute("DELETE FROM jit_access_requests WHERE id = ?", [request_id])
        db.insert("jit_access_requests", row)
    return {
        "request_id": request_id,
        "identity_id": identity["id"],
        "principal_type": identity["principal_type"],
        "allowed_for_human_gate": result.allowed_for_human_gate,
        "policy_decision": result.policy_decision,
        "blocked_rules": result.blocked_rules,
        "reasons": result.reasons,
        "recommended_scope": result.recommended_scope,
        "max_allowed_hours": MAX_JIT_HOURS,
        "risk_score": result.risk_score,
        "block_confidence": result.block_confidence,
        "requires_human_approver": True,
        "request": serialize_request(row),
        "receipt": receipt,
        "receipt_chain": chain_summary(db),
    }


def decide_request(db: Database, payload: dict[str, Any]) -> dict[str, Any]:
    decision = payload["decision"]
    if decision not in ("approve", "deny"):
        raise InvalidRequestError("decision must be 'approve' or 'deny'")
    approver = (payload.get("approver_email") or "").strip()
    if not approver:
        raise InvalidRequestError("approver_email is required")
    row = get_request_row(db, payload["request_id"])
    request = serialize_request(row)
    if row["human_status"] in ("approved", "denied"):
        raise GuardrailRejection({
            "error": "already_decided",
            "message": f"JIT request '{row['id']}' was already {row['human_status']}. Decisions are immutable.",
            "request_id": row["id"],
            "human_status": row["human_status"],
        })

    approved_hours = payload.get("approved_duration_hours")
    approved_hours = float(approved_hours) if approved_hours is not None else None
    violations = approval_violations(
        request=request,
        decision=decision,
        approver_email=approver,
        approver_is_agent=is_agent_email(db, approver),
        approved_duration_hours=approved_hours,
    )
    now_dt = utc_now()
    now = iso(now_dt)
    if violations:
        receipt = append_receipt(
            db,
            event_type="jit_approval_rejected",
            actor=approver,
            target_id=row["id"],
            payload={
                "request_id": row["id"],
                "attempted_decision": decision,
                "policy_decision": row["policy_decision"],
                "violations": violations,
                "approved_duration_hours": num(approved_hours),
            },
            created_at=now,
        )
        raise GuardrailRejection({
            "error": "guardrail_blocked",
            "message": violations[0]["reason"],
            "request_id": row["id"],
            "attempted_decision": decision,
            "policy_decision": row["policy_decision"],
            "blocked_rules": sorted({v["rule"] for v in violations}),
            "violations": violations,
            "receipt": receipt,
            "receipt_chain": chain_summary(db),
        })

    note = payload.get("note")
    expires_at = None
    timer_minutes = 0
    effective_hours = None
    if decision == "approve":
        effective_hours = min(approved_hours if approved_hours is not None else float(row["duration_hours"]), float(MAX_JIT_HOURS))
        expires_dt = now_dt + timedelta(hours=effective_hours)
        if expires_dt > now_dt + timedelta(hours=MAX_JIT_HOURS):  # pragma: no cover - defensive invariant
            raise GuardrailRejection({"error": "guardrail_blocked", "message": "expiry beyond 4h"})
        expires_at = iso(expires_dt)
        timer_minutes = int(round(effective_hours * 60))
    status = "approved" if decision == "approve" else "denied"

    with db.transaction():
        receipt = append_receipt(
            db,
            event_type="jit_decision",
            actor=approver,
            target_id=row["id"],
            payload={
                "request_id": row["id"],
                "decision": status,
                "approved_scope": row["requested_scope"] if status == "approved" else None,
                "approved_duration_hours": num(effective_hours),
                "expires_at": expires_at,
                "note": note,
            },
            created_at=now,
        )
        db.execute(
            "UPDATE jit_access_requests SET human_status = ?, decided_by = ?, decision_note = ?, "
            "approved_duration_hours = ?, decided_at = ?, expires_at = ?, receipt_hash = ? WHERE id = ?",
            [status, approver, note, effective_hours, now, expires_at, receipt["receipt_hash"], row["id"]],
        )
    updated = serialize_request(get_request_row(db, row["id"]))
    return {
        "request": updated,
        "status": status,
        "expires_at": expires_at,
        "revocation_timer_minutes": timer_minutes,
        "receipt": receipt,
        "receipt_chain": chain_summary(db),
    }


def minutes_until(expires_at: str | None) -> int | None:
    if not expires_at:
        return None
    delta = parse_iso(expires_at) - utc_now()
    return max(0, int(delta.total_seconds() // 60))
