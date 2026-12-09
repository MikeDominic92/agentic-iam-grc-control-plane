"""Dependency-free schema validator for signed auditor evidence bundles (schema_version 1.0.0)."""

from __future__ import annotations

import re
from typing import Any

SCHEMA_VERSION = "1.0.0"
CLAIM_STATUSES = {"attestable", "blocked_stale_evidence"}
CONTROL_STATUSES = {"pass", "drift", "expired"}
CONTROL_CLAIMS = {"attestable", "needs_remediation", "blocked_stale_evidence"}
_HEX64 = re.compile(r"^[0-9a-f]{64}$")
_ISO = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$")

TOP_LEVEL: dict[str, type | tuple[type, ...]] = {
    "schema_version": str,
    "bundle_type": str,
    "generated_at": str,
    "profile_id": str,
    "seed": int,
    "frameworks": list,
    "questionnaire_claim_status": str,
    "blocked_control_ids": list,
    "include_expired_override": bool,
    "summary": dict,
    "controls": list,
    "access_reviews": dict,
    "agent_permission_scopes": list,
    "jit_decisions": list,
    "receipt_chain": dict,
}
CONTROL_FIELDS: dict[str, type | tuple[type, ...]] = {
    "control_id": str,
    "title": str,
    "family": str,
    "status": str,
    "evidence_freshness": str,
    "evidence_age_days": int,
    "max_freshness_days": int,
    "claim_status": str,
    "failing_source_ids": list,
    "ccm_sql_check": str,
    "crosswalk": dict,
}


def validate_evidence_bundle(bundle: Any) -> list[str]:
    errors: list[str] = []
    if not isinstance(bundle, dict):
        return ["bundle must be an object"]
    for key, typ in TOP_LEVEL.items():
        if key not in bundle:
            errors.append(f"missing field: {key}")
        elif not isinstance(bundle[key], typ) or (typ is int and isinstance(bundle[key], bool)):
            errors.append(f"wrong type for {key}: expected {getattr(typ, '__name__', typ)}")
    if errors:
        return errors
    if bundle["schema_version"] != SCHEMA_VERSION:
        errors.append("schema_version mismatch")
    if not _ISO.match(bundle["generated_at"]):
        errors.append("generated_at must be ISO-8601 UTC (YYYY-MM-DDTHH:MM:SSZ)")
    if bundle["questionnaire_claim_status"] not in CLAIM_STATUSES:
        errors.append("invalid questionnaire_claim_status")
    frameworks = bundle["frameworks"]
    if not frameworks or not all(isinstance(f, str) for f in frameworks):
        errors.append("frameworks must be a non-empty list of strings")
    expired_ids = []
    for i, control in enumerate(bundle["controls"]):
        if not isinstance(control, dict):
            errors.append(f"controls[{i}] must be an object")
            continue
        for key, typ in CONTROL_FIELDS.items():
            if key not in control or not isinstance(control[key], typ):
                errors.append(f"controls[{i}].{key} missing or wrong type")
        if errors:
            continue
        if control["status"] not in CONTROL_STATUSES:
            errors.append(f"controls[{i}].status invalid")
        if control["claim_status"] not in CONTROL_CLAIMS:
            errors.append(f"controls[{i}].claim_status invalid")
        if control["status"] == "expired":
            expired_ids.append(control["control_id"])
            if control["claim_status"] != "blocked_stale_evidence":
                errors.append(f"controls[{i}] expired evidence must be annotated blocked_stale_evidence")
        for fw in frameworks:
            if not control["crosswalk"].get(fw):
                errors.append(f"controls[{i}].crosswalk missing {fw}")
    if sorted(expired_ids) != sorted(bundle["blocked_control_ids"]):
        errors.append("blocked_control_ids must list exactly the expired controls")
    if expired_ids and bundle["questionnaire_claim_status"] != "blocked_stale_evidence":
        errors.append("questionnaire claim must be blocked when any control evidence is expired")
    if not expired_ids and bundle["questionnaire_claim_status"] != "attestable":
        errors.append("questionnaire claim must be attestable when no evidence is expired")
    chain = bundle["receipt_chain"]
    if not isinstance(chain.get("valid"), bool) or not _HEX64.match(str(chain.get("head_hash", ""))):
        errors.append("receipt_chain must include valid flag and 64-hex head_hash")
    if bundle["summary"].get("controls_included") != len(bundle["controls"]):
        errors.append("summary.controls_included must equal len(controls)")
    return errors


def is_valid_hex64(value: Any) -> bool:
    return isinstance(value, str) and bool(_HEX64.match(value))
