"""Deterministic identity and compliance connector sync debugger.

Diagnoses a connector sync log from its HTTP status and raw payload signals only
(never from a pre-assigned label). Rules run in a fixed priority order; the first
rule whose evidence matches wins. Remediation is always a plan: live connector
edits require an explicit human approval.
"""

from __future__ import annotations

import json
from typing import Any, Callable

from ..db import Database
from ..errors import InvalidRequestError, NotFoundError
from ..util import loads

HUMAN_GATE_NOTE = "Remediation plan generated. Live connector edits require explicit human approval."

FAULT_CATALOG: dict[str, dict[str, Any]] = {
    "cross_tenant_mismatch": {
        "severity": "critical",
        "summary": "Token from another tenant was replayed against this connector.",
        "mapped_controls": ["IA-5", "AC-3"],
        "remediation": [
            "Quarantine the connector credential and stop the sync job.",
            "Re-issue a credential scoped to the configured tenant only.",
            "Add a tenant claim assertion to the connector token validation step.",
            "Review audit receipts for any data returned before the mismatch was caught.",
        ],
    },
    "rate_limit_429": {
        "severity": "medium",
        "summary": "Provider throttled the sync; the dataset is partial until the backlog drains.",
        "mapped_controls": ["CA-7", "SI-4"],
        "remediation": [
            "Honor the Retry-After header with exponential backoff and jitter.",
            "Switch to delta queries so each run requests only changed records.",
            "Lower page concurrency for this tenant and schedule off-peak full syncs.",
            "Mark downstream control tests as provisional until the run completes.",
        ],
    },
    "expired_token": {
        "severity": "medium",
        "summary": "Connector credential expired; no records were collected in this window.",
        "mapped_controls": ["IA-5", "CA-7"],
        "remediation": [
            "Rotate the connector credential through the secrets manager.",
            "Replace the static API token with an OAuth client credential that auto-refreshes.",
            "Add an expiry alert at 14 and 3 days before rotation is due.",
            "Re-run the sync for the gap window and attach the run receipt as evidence.",
        ],
    },
    "iam_explicit_deny": {
        "severity": "high",
        "summary": "An explicit Deny in an organization guardrail policy overrides the connector role's Allow.",
        "mapped_controls": ["AC-3", "AC-6"],
        "remediation": [
            "Identify the denying policy (service control policy or permission boundary) from the error message.",
            "Request a narrowly scoped exception for the read-only action, not a broader Allow on the role.",
            "Keep the deny in place for every other principal and action.",
            "Re-run the collector and confirm the missing inventory now appears.",
        ],
    },
    "oauth_scope_denied": {
        "severity": "high",
        "summary": "Connector token lacks the OAuth scopes the endpoint requires.",
        "mapped_controls": ["AC-6", "CA-7"],
        "remediation": [
            "Compare granted scopes against the required scopes listed in evidence.",
            "Request admin consent for the missing read-only scopes only.",
            "Do not grant write or wildcard scopes to fix a read failure.",
            "Re-run the sync and verify record counts match the source of truth.",
        ],
    },
    "idp_403_handoff": {
        "severity": "high",
        "summary": "Tokens are minted by a new IdP issuer after a partner handoff and the connector still trusts the old one.",
        "mapped_controls": ["IA-2", "SA-9"],
        "remediation": [
            "Confirm the handoff change record and the new issuer URL with the identity team.",
            "Register the new issuer and signing keys in the connector trust configuration.",
            "Remove trust for the retired issuer once the cutover window closes.",
            "Re-run the evidence sync and attach the successful run to the vendor review.",
        ],
    },
    "pagination_cutoff": {
        "severity": "high",
        "summary": "Sync stopped before the last page; records past the cutoff are invisible to access reviews.",
        "mapped_controls": ["AC-2", "CA-7"],
        "remediation": [
            "Follow the next link or cursor until the provider stops returning one.",
            "Remove or raise the hard max_pages limit for full reconciliations.",
            "Alert whenever records_received is lower than the provider totalResults.",
            "Re-run the reconciliation and re-check terminated users past the old cutoff.",
        ],
    },
    "schema_drift": {
        "severity": "medium",
        "summary": "Provider response schema changed; mapped fields are missing so control owners went blank.",
        "mapped_controls": ["CM-8", "CA-7"],
        "remediation": [
            "Diff the received schema version against the pinned mapping.",
            "Map renamed fields explicitly and fail closed on unknown required fields.",
            "Backfill the affected control test rows after the mapping update.",
            "Pin the schema version in contract tests so the next drift fails in CI.",
        ],
    },
    "healthy": {
        "severity": "info",
        "summary": "Sync completed with full record parity and no fault signals.",
        "mapped_controls": ["CA-7"],
        "remediation": ["No action required. Keep monitoring record parity on the next run."],
    },
}


def _walk(obj: Any, path: str = "") -> list[tuple[str, Any]]:
    out: list[tuple[str, Any]] = []
    if isinstance(obj, dict):
        for k, v in obj.items():
            key = f"{path}.{k}" if path else str(k)
            out.append((key, v))
            out.extend(_walk(v, key))
    elif isinstance(obj, list):
        for i, v in enumerate(obj):
            out.extend(_walk(v, f"{path}[{i}]"))
    return out


def _find(payload: dict[str, Any], *names: str) -> tuple[str, Any] | None:
    wanted = {n.lower() for n in names}
    for path, value in _walk(payload):
        leaf = path.rsplit(".", 1)[-1].lower()
        if leaf in wanted:
            return path, value
    return None


def _as_set(value: Any) -> set[str]:
    if value is None:
        return set()
    if isinstance(value, str):
        return {v for v in value.replace(",", " ").split() if v}
    if isinstance(value, (list, tuple, set)):
        return {str(v) for v in value}
    return {str(value)}


def _text(log: dict[str, Any]) -> str:
    return " ".join(
        str(x) for x in (log.get("error_code"), log.get("error_message"), json.dumps(log.get("payload") or {}, sort_keys=True))
        if x
    ).lower()


Rule = Callable[[dict[str, Any], dict[str, Any], int, str], "tuple[float, list[str], str] | None"]


def _rule_cross_tenant(log, payload, status, text):
    tenant = _find(payload, "tenant_id", "tid")
    token_tenant = _find(payload, "token_tenant_id", "token_tid")
    if tenant and token_tenant and str(tenant[1]) != str(token_tenant[1]):
        return 0.97, [f"{tenant[0]}={tenant[1]}", f"{token_tenant[0]}={token_tenant[1]}"], (
            f"Token tenant '{token_tenant[1]}' does not match configured tenant '{tenant[1]}'.")
    if "tenant_mismatch" in text or "tenantmismatch" in text or "aadsts700016" in text:
        return 0.9, ["error=tenant_mismatch"], "Provider rejected the token because its tenant claim does not match."
    return None


def _rule_rate_limit(log, payload, status, text):
    retry = _find(payload, "retry-after", "retry_after", "x-rate-limit-reset")
    if status == 429 or "toomanyrequests" in text or "rate limit" in text:
        ev = [f"http_status={status}"]
        if retry:
            ev.append(f"{retry[0]}={retry[1]}")
        return 0.96 if status == 429 else 0.85, ev, "Provider returned throttling signals; the sync paused mid-run."
    return None


def _rule_expired_token(log, payload, status, text):
    markers = ("invalid_token", "token expired", "expired_token", "e0000011", "invalid token", "token has expired", "invalidauthenticationtoken")
    if status == 401 or any(m in text for m in markers):
        ev = [f"http_status={status}"]
        exp = _find(payload, "expires_at", "exp")
        if exp:
            ev.append(f"{exp[0]}={exp[1]}")
        code = _find(payload, "errorCode", "code")
        if code:
            ev.append(f"{code[0]}={code[1]}")
        return 0.94 if status == 401 else 0.82, ev, "Credential is expired or revoked, so the provider rejected authentication."
    return None


def _rule_explicit_deny(log, payload, status, text):
    if "explicit deny" in text or "explicitdeny" in text:
        msg = _find(payload, "Message", "message")
        ev = [f"http_status={status}", "error.message contains 'explicit deny'"]
        policy = _find(payload, "policy_id")
        if policy:
            ev.append(f"{policy[0]}={policy[1]}")
        return 0.97, ev, "An organization-level Deny statement blocks the action regardless of role Allows" + (
            "." if not msg else f": {str(msg[1])[:160]}")
    return None


def _rule_scope(log, payload, status, text):
    granted = _find(payload, "scp", "scope", "scopes", "granted_scopes")
    required = _find(payload, "required_scopes", "required_scope")
    if required:
        missing = sorted(_as_set(required[1]) - _as_set(granted[1] if granted else None))
        if missing:
            return 0.95, [f"http_status={status}", f"missing_scopes={','.join(missing)}",
                          f"granted_scopes={','.join(sorted(_as_set(granted[1] if granted else None)))}"], (
                f"Token is missing required scopes: {', '.join(missing)}.")
    if status == 403 and any(m in text for m in ("insufficient_scope", "invalid_scope", "authorization_requestdenied", "insufficient privileges", "consent_required")):
        return 0.85, [f"http_status={status}", "error indicates insufficient scope"], "Provider reports insufficient OAuth scope for this call."
    return None


def _rule_idp_handoff(log, payload, status, text):
    expected = _find(payload, "expected_issuer")
    actual = _find(payload, "token_issuer", "iss")
    if expected and actual and str(expected[1]) != str(actual[1]):
        ev = [f"http_status={status}", f"{expected[0]}={expected[1]}", f"{actual[0]}={actual[1]}"]
        handoff = _find(payload, "handoff_completed_at")
        if handoff:
            ev.append(f"{handoff[0]}={handoff[1]}")
        return 0.93, ev, "Token issuer changed after an IdP handoff and the connector trust store was not updated."
    if status == 403 and ("handoff" in text or "issuer" in text):
        return 0.8, [f"http_status={status}", "error references issuer or handoff"], "403 coincides with an IdP issuer change."
    return None


def _rule_pagination(log, payload, status, text):
    total = _find(payload, "totalResults", "total", "total_count")
    expected = int(log.get("records_expected") or (total[1] if total and str(total[1]).isdigit() else 0) or 0)
    received = int(log.get("records_received") or 0)
    next_link = _find(payload, "link", "next", "next_cursor", "nextLink", "@odata.nextLink")
    stopped = _find(payload, "stopped_reason")
    has_next = bool(next_link and next_link[1] and ("next" in str(next_link[1]).lower() or next_link[0].lower().endswith(("next", "nextlink", "next_cursor"))))
    early_stop = bool(stopped and str(stopped[1]).lower() not in ("complete", "completed", "done"))
    if 200 <= status < 300 and expected and received < expected and (has_next or early_stop):
        ev = [f"records_received={received}", f"records_expected={expected}"]
        if has_next:
            ev.append(f"{next_link[0]} present")
        if stopped:
            ev.append(f"{stopped[0]}={stopped[1]}")
        return 0.95, ev, f"Sync stopped at {received} of {expected} records while more pages remained."
    return None


def _rule_schema(log, payload, status, text):
    exp_v = _find(payload, "expected_version")
    got_v = _find(payload, "received_version")
    missing = _find(payload, "missing_fields")
    unexpected = _find(payload, "unexpected_fields")
    ev: list[str] = []
    if exp_v and got_v and str(exp_v[1]) != str(got_v[1]):
        ev.append(f"schema {exp_v[1]} -> {got_v[1]}")
    if missing and missing[1]:
        ev.append(f"missing_fields={','.join(map(str, missing[1]))}")
    if unexpected and unexpected[1]:
        ev.append(f"unexpected_fields={','.join(map(str, unexpected[1]))}")
    if ev:
        return 0.9, ev, "Response no longer matches the pinned schema mapping."
    return None


RULES: tuple[tuple[str, Rule], ...] = (
    ("cross_tenant_mismatch", _rule_cross_tenant),
    ("rate_limit_429", _rule_rate_limit),
    ("expired_token", _rule_expired_token),
    ("iam_explicit_deny", _rule_explicit_deny),
    ("idp_403_handoff", _rule_idp_handoff),
    ("oauth_scope_denied", _rule_scope),
    ("pagination_cutoff", _rule_pagination),
    ("schema_drift", _rule_schema),
)


def diagnose(log: dict[str, Any]) -> dict[str, Any]:
    payload = log.get("payload") or {}
    if isinstance(payload, str):
        payload = loads(payload, {})
    status = int(log.get("http_status") or 200)
    text = _text({**log, "payload": payload})

    category, confidence, evidence, root_cause = "healthy", 0.9, [f"http_status={status}"], "No fault signals detected."
    for name, rule in RULES:
        hit = rule(log, payload, status, text)
        if hit:
            confidence, evidence, root_cause = hit
            category = name
            break
    else:
        if status >= 400:
            # Unknown error class: still not healthy. Treat as scope denial (most common 4xx) with low confidence.
            category, confidence = ("oauth_scope_denied", 0.55) if status == 403 else ("expired_token", 0.5) if status == 401 else ("schema_drift", 0.5)
            evidence = [f"http_status={status}", "no specific signature matched"]
            root_cause = "HTTP error without a recognised signature; manual triage recommended."
        else:
            received, expected = log.get("records_received"), log.get("records_expected")
            if received is not None and expected:
                evidence.append(f"records_received={received}/{expected}")

    info = FAULT_CATALOG[category]
    return {
        "log_id": log.get("id"),
        "connector_name": log.get("connector_name"),
        "provider": log.get("provider"),
        "http_status": status,
        "fault_category": category,
        "severity": info["severity"],
        "summary": info["summary"],
        "root_cause": root_cause,
        "evidence_fields": evidence,
        "remediation_steps": list(info["remediation"]),
        "mapped_controls": list(info["mapped_controls"]),
        "confidence": confidence,
        "safe_for_auto_fix": False,
        "human_gate_note": HUMAN_GATE_NOTE,
    }


def serialize_log(row: dict[str, Any]) -> dict[str, Any]:
    out = {
        "id": row["id"],
        "connector_name": row["connector_name"],
        "provider": row["provider"],
        "endpoint": row["endpoint"],
        "http_status": int(row["http_status"]),
        "sync_status": row["sync_status"],
        "records_expected": int(row["records_expected"]),
        "records_received": int(row["records_received"]),
        "error_code": row["error_code"],
        "error_message": row["error_message"],
        "payload": loads(row["payload"], {}),
        "tenant_id": row["tenant_id"],
        "observed_at": row["observed_at"],
    }
    return out


def list_connectors(db: Database, relevant_ids: list[str]) -> list[dict[str, Any]]:
    rows = [serialize_log(r) for r in db.query("SELECT * FROM connector_sync_logs ORDER BY id")]
    rank = {cid: i for i, cid in enumerate(relevant_ids)}
    out = []
    for log in rows:
        diag = diagnose(log)
        log["fault_category"] = diag["fault_category"]
        log["severity"] = diag["severity"]
        log["profile_relevant"] = log["id"] in rank
        out.append(log)
    out.sort(key=lambda c: (0, rank[c["id"]]) if c["id"] in rank else (1, c["id"]))
    return out


def debug_connector(db: Database, request: dict[str, Any]) -> dict[str, Any]:
    log: dict[str, Any] = {}
    if request.get("log_id"):
        row = db.query_one("SELECT * FROM connector_sync_logs WHERE id = ?", [request["log_id"]])
        if not row:
            raise NotFoundError(f"connector log '{request['log_id']}' not found")
        log = serialize_log(row)
    elif request.get("payload") is None and request.get("http_status") is None:
        raise InvalidRequestError("Provide log_id or an http_status/payload to diagnose.")
    for key in ("connector_name", "provider", "http_status", "payload"):
        if request.get(key) is not None:
            log[key] = request[key]
    if not request.get("log_id"):
        # Ad hoc payloads do not carry record counts unless the caller supplies them in the payload.
        payload = log.get("payload") or {}
        log.setdefault("records_expected", (payload.get("records_expected") if isinstance(payload, dict) else None))
        log.setdefault("records_received", (payload.get("records_received") if isinstance(payload, dict) else None))
        log.setdefault("connector_name", "Ad hoc connector payload")
        log.setdefault("provider", "Unknown")
    return diagnose(log)
