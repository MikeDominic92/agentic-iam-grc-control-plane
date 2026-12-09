"""Signed auditor evidence pack builder (JSON + Markdown).

Packages live CCM control results, continuous access review facts, AI agent
permission scopes, and the JIT decision ledger. Questionnaire claims are
auto-blocked whenever any included control has expired evidence; the
``include_expired_override`` flag only attaches stale artifacts for auditor
context, annotated ``blocked_stale_evidence``. It can never unblock a claim.
"""

from __future__ import annotations

import hashlib
import hmac
import os
import secrets
from typing import Any

from .. import SEED
from ..db import Database
from ..errors import InvalidRequestError
from ..receipts import append_receipt, chain_summary
from ..seed_data import FRAMEWORKS
from ..util import canonical_json, iso, loads, sha256_hex, utc_now
from .evidence_schema import SCHEMA_VERSION, validate_evidence_bundle
from .framework_crosswalk import evaluate_controls, summarize

SIGNING_KEY_ID = "aegisjit-mock-hmac-k1"


def _signing_key() -> bytes:
    # Mock-mode demo key. Production deployments inject EVIDENCE_SIGNING_KEY from a secrets manager.
    return (os.getenv("EVIDENCE_SIGNING_KEY") or "aegisjit-local-demo-signing-material").encode("utf-8")


def sign_bundle(bundle_sha256: str) -> dict[str, str]:
    mac = hmac.new(_signing_key(), bundle_sha256.encode("utf-8"), hashlib.sha256).hexdigest()
    return {"alg": "HMAC-SHA256", "key_id": SIGNING_KEY_ID, "value": mac}


def verify_signature(bundle_sha256: str, signature: dict[str, str]) -> bool:
    return hmac.compare_digest(sign_bundle(bundle_sha256)["value"], signature.get("value", ""))


def _access_review_facts(db: Database) -> dict[str, Any]:
    q = db.scalar
    return {
        "total_identities": int(q("SELECT COUNT(*) AS n FROM identities") or 0),
        "ai_agent_identities": int(q("SELECT COUNT(*) AS n FROM identities WHERE principal_type = 'ai_agent'") or 0),
        "total_entitlements": int(q("SELECT COUNT(*) AS n FROM entitlements") or 0),
        "wildcard_entitlements": int(q("SELECT COUNT(*) AS n FROM entitlements WHERE is_wildcard = 1") or 0),
        "standing_admin_entitlements": int(q("SELECT COUNT(*) AS n FROM entitlements WHERE is_standing = 1 AND privilege_level IN ('admin', 'wildcard')") or 0),
        "terminated_with_active_access": [r["id"] for r in db.query(
            "SELECT DISTINCT i.id FROM identities i JOIN entitlements e ON e.identity_id = i.id "
            "WHERE i.status IN ('terminated', 'suspended') ORDER BY i.id")],
    }


def _agent_scopes(db: Database) -> list[dict[str, Any]]:
    rows = db.query(
        "SELECT i.id AS identity_id, i.display_name, i.owner_email, e.provider, e.resource, e.permission_scope, "
        "e.privilege_level, e.is_wildcard FROM identities i JOIN entitlements e ON e.identity_id = i.id "
        "WHERE i.principal_type = 'ai_agent' ORDER BY i.id, e.id"
    )
    return [{**r, "is_wildcard": bool(r["is_wildcard"])} for r in rows]


def _jit_ledger(db: Database) -> list[dict[str, Any]]:
    rows = db.query(
        "SELECT id, identity_id, principal_type, requested_scope, duration_hours, policy_decision, blocked_rules, "
        "human_status, decided_by, expires_at, receipt_hash FROM jit_access_requests ORDER BY id"
    )
    out = []
    for r in rows:
        d = dict(r)
        d["blocked_rules"] = loads(d["blocked_rules"], [])
        d["duration_hours"] = float(d["duration_hours"])
        out.append(d)
    return out


def render_markdown(bundle: dict[str, Any], bundle_sha256: str, signature: dict[str, str]) -> str:
    lines = [
        "# AegisJIT Signed Auditor Evidence Pack",
        "",
        f"* Profile: `{bundle['profile_id']}`",
        f"* Generated: {bundle['generated_at']}",
        f"* Schema version: {bundle['schema_version']}",
        f"* Frameworks: {', '.join(bundle['frameworks'])}",
        f"* Questionnaire claim status: **{bundle['questionnaire_claim_status']}**",
        f"* Bundle SHA-256: `{bundle_sha256}`",
        f"* Signature ({signature['alg']}, {signature['key_id']}): `{signature['value']}`",
        f"* Receipt chain head: `{bundle['receipt_chain']['head_hash']}` (valid: {str(bundle['receipt_chain']['valid']).lower()}, receipts: {bundle['receipt_chain']['count']})",
        "",
    ]
    if bundle["blocked_control_ids"]:
        lines += [
            "> Questionnaire claims are auto-blocked. Evidence for "
            + ", ".join(bundle["blocked_control_ids"])
            + " is past its freshness window and is annotated `blocked_stale_evidence`.",
            "",
        ]
    header = "| Control | Title | Status | Evidence age | Claim | " + " | ".join(bundle["frameworks"]) + " |"
    lines += ["## Control Results", "", header, "|" + " --- |" * (5 + len(bundle["frameworks"]))]
    for c in bundle["controls"]:
        maps = " | ".join(c["crosswalk"].get(fw, "") for fw in bundle["frameworks"])
        lines.append(
            f"| {c['control_id']} | {c['title']} | {c['status']} | {c['evidence_age_days']}d / {c['max_freshness_days']}d | {c['claim_status']} | {maps} |"
        )
    ar = bundle["access_reviews"]
    lines += [
        "",
        "## Continuous Access Review",
        "",
        f"* Identities: {ar['total_identities']} ({ar['ai_agent_identities']} AI agents)",
        f"* Entitlements: {ar['total_entitlements']} (wildcard: {ar['wildcard_entitlements']}, standing admin: {ar['standing_admin_entitlements']})",
        f"* Terminated or suspended principals with active access: {', '.join(ar['terminated_with_active_access']) or 'none'}",
        "",
        "## JIT Decision Ledger",
        "",
        "| Request | Principal | Scope | Hours | Policy decision | Human status |",
        "| --- | --- | --- | --- | --- | --- |",
    ]
    for j in bundle["jit_decisions"]:
        lines.append(
            f"| {j['id']} | {j['identity_id']} ({j['principal_type']}) | `{j['requested_scope']}` | {j['duration_hours']:g} | {j['policy_decision']} | {j['human_status']} |"
        )
    lines += ["", "Verify integrity: recompute SHA-256 over the canonical JSON bundle and call `GET /api/receipts/verify`.", ""]
    return "\n".join(lines)


def export_evidence(
    db: Database, profile: dict[str, Any], frameworks: list[str] | None = None, include_expired_override: bool = False,
) -> dict[str, Any]:
    chosen = list(frameworks) if frameworks else list(FRAMEWORKS)
    unknown = [f for f in chosen if f not in FRAMEWORKS]
    if unknown:
        raise InvalidRequestError(f"unknown frameworks: {', '.join(unknown)}; allowed: {', '.join(FRAMEWORKS)}")
    controls = evaluate_controls(db, profile.get("focus", {}).get("control_ids", []))
    blocked = [c["control_id"] for c in controls if c["status"] == "expired"]
    claim_status = "blocked_stale_evidence" if blocked else "attestable"
    generated_at = iso(utc_now())

    packed_controls = []
    for c in controls:
        entry = {
            "control_id": c["control_id"],
            "oscal_id": c["oscal_id"],
            "title": c["title"],
            "family": c["family"],
            "status": c["status"],
            "evidence_freshness": c["evidence_freshness"],
            "evidence_age_days": c["evidence_age_days"],
            "max_freshness_days": c["max_freshness_days"],
            "evidence_source": c["evidence_source"],
            "claim_status": c["questionnaire_claim"],
            "failing_source_ids": c["failing_source_ids"],
            "drata_check": c["drata_check"],
            "ccm_sql_check": c["ccm_sql_check"],
            "crosswalk": {fw: c["crosswalk"][fw] for fw in chosen},
        }
        if c["status"] == "expired":
            entry["stale_evidence_attached"] = bool(include_expired_override)
        packed_controls.append(entry)

    summary = summarize(controls)
    summary["controls_included"] = len(packed_controls)
    chain_before = chain_summary(db)
    bundle = {
        "schema_version": SCHEMA_VERSION,
        "bundle_type": "aegisjit.auditor_evidence_pack",
        "generated_at": generated_at,
        "profile_id": profile["id"],
        "seed": SEED,
        "frameworks": chosen,
        "questionnaire_claim_status": claim_status,
        "blocked_control_ids": blocked,
        "include_expired_override": bool(include_expired_override),
        "summary": summary,
        "controls": packed_controls,
        "access_reviews": _access_review_facts(db),
        "agent_permission_scopes": _agent_scopes(db),
        "jit_decisions": _jit_ledger(db),
        "receipt_chain": chain_before,
    }
    errors = validate_evidence_bundle(bundle)
    if errors:  # pragma: no cover - guarded by eval harness and tests
        raise RuntimeError(f"evidence bundle failed schema validation: {errors}")
    bundle_sha = sha256_hex(canonical_json(bundle))
    signature = sign_bundle(bundle_sha)
    markdown = render_markdown(bundle, bundle_sha, signature)
    bundle_id = f"evb-{bundle_sha[:8]}-{secrets.token_hex(3)}"

    with db.transaction():
        receipt = append_receipt(
            db,
            event_type="evidence_exported",
            actor="system:evidence-collector",
            target_id=bundle_id,
            payload={
                "bundle_id": bundle_id,
                "profile_id": profile["id"],
                "bundle_sha256": bundle_sha,
                "questionnaire_claim_status": claim_status,
                "blocked_control_ids": blocked,
                "frameworks": chosen,
            },
            created_at=generated_at,
        )
        db.insert("evidence_bundles", {
            "id": bundle_id,
            "profile_id": profile["id"],
            "generated_at": generated_at,
            "schema_version": SCHEMA_VERSION,
            "questionnaire_claim_status": claim_status,
            "blocked_control_ids": canonical_json(blocked),
            "controls_included": len(packed_controls),
            "bundle_sha256": bundle_sha,
            "signature": canonical_json(signature),
            "json_bundle": canonical_json(bundle),
            "markdown_report": markdown,
            "receipt_hash": receipt["receipt_hash"],
        })
    return {
        "bundle_id": bundle_id,
        "profile_id": profile["id"],
        "generated_at": generated_at,
        "schema_version": SCHEMA_VERSION,
        "questionnaire_claim_status": claim_status,
        "blocked_control_ids": blocked,
        "controls_included": len(packed_controls),
        "bundle_sha256": bundle_sha,
        "signature": signature,
        "json_bundle": bundle,
        "markdown_report": markdown,
        "receipt": receipt,
        "receipt_chain": chain_summary(db),
    }
