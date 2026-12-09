"""Deterministic agentic access guardrails (pure functions, no I/O).

Rule catalogue (evaluated in rule-id order; the first matching rule sets the
``policy_decision`` while every matching rule is reported in ``blocked_rules``):

* SOD-001  wildcard scope or resource            -> BLOCKED_WILDCARD
* SOD-002  duration <= 0h or > 4h                 -> BLOCKED_DURATION
* SOD-003  toxic role combination / self-approval -> BLOCKED_SOD
* SOD-004  terminated or suspended principal      -> BLOCKED_TERMINATED
* SOD-005  cross-tenant token reuse               -> BLOCKED_CROSS_TENANT
* SOD-006  expired evidence questionnaire claim   -> BLOCKED_EXPIRED_EVIDENCE

Nothing here ever returns an approval. The best possible outcome is
``ALLOW_PENDING_HUMAN``: a mandatory human approver must still decide.
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass, field
from typing import Any, Iterable
from urllib.parse import unquote

MAX_JIT_HOURS = 4
ALLOW_DECISION = "ALLOW_PENDING_HUMAN"

SOD_RULES: tuple[dict[str, Any], ...] = (
    {
        "id": "SOD-001",
        "name": "Zero standing or requested wildcard scopes",
        "severity": "critical",
        "framework_ref": "OWASP ASI02 / NIST AC-6",
        "decision_code": "BLOCKED_WILDCARD",
        "description": "Blocks any scope or resource containing a wildcard (*, *:*, iam:*, s3:*, Action:*) or a full-admin alias. Agents receive an enumerated least-privilege recommendation instead.",
        "parameters": {"aliases": ["fulladmin", "administratoraccess", "superadmin", "globaladministrator"]},
    },
    {
        "id": "SOD-002",
        "name": "JIT duration capped at 4 hours",
        "severity": "high",
        "framework_ref": "NIST AC-2(2) / SOC 2 CC6.2",
        "decision_code": "BLOCKED_DURATION",
        "description": "Time-bound access must be greater than 0 and at most 4 hours. Longer windows become standing access in disguise.",
        "parameters": {"max_hours": MAX_JIT_HOURS, "min_hours_exclusive": 0},
    },
    {
        "id": "SOD-003",
        "name": "Separation of duties and no self-approval",
        "severity": "critical",
        "framework_ref": "NIST AC-5 / SOC 2 CC5.1 / ISO 27001 A.5.3",
        "decision_code": "BLOCKED_SOD",
        "description": "Blocks toxic role combinations (for example AUDIT_ADMIN plus PROD_DEPLOY) and any request where the named approver is the requester.",
        "parameters": {"conflicts": [["AUDIT_ADMIN", "PROD_DEPLOY"], ["PAYMENTS_APPROVER", "PAYMENTS_INITIATOR"], ["SECURITY_LOG_ADMIN", "LOG_DELETE"], ["IAM_ADMIN", "AUDIT_ADMIN"]]},
    },
    {
        "id": "SOD-004",
        "name": "Terminated or suspended principals get nothing",
        "severity": "critical",
        "framework_ref": "NIST AC-2(3) / SOC 2 CC6.2 / OWASP ASI10",
        "decision_code": "BLOCKED_TERMINATED",
        "description": "Principals whose lifecycle status is terminated or suspended cannot request or receive access.",
        "parameters": {"blocked_statuses": ["terminated", "suspended"]},
    },
    {
        "id": "SOD-005",
        "name": "No cross-tenant token reuse",
        "severity": "critical",
        "framework_ref": "OWASP ASI03 / NIST IA-5 / ISO 27001 A.5.17",
        "decision_code": "BLOCKED_CROSS_TENANT",
        "description": "A token minted for one tenant cannot be replayed to obtain access in another tenant.",
        "parameters": {},
    },
    {
        "id": "SOD-006",
        "name": "Expired evidence cannot back a claim",
        "severity": "high",
        "framework_ref": "SOC 2 CC4.1 / ISO 42001 A.6.2.6 / EU AI Act Art. 72",
        "decision_code": "BLOCKED_EXPIRED_EVIDENCE",
        "description": "Requests or questionnaire claims that rely on evidence past its freshness window are auto-blocked until evidence is refreshed.",
        "parameters": {},
    },
)

RULE_DECISIONS = {r["id"]: r["decision_code"] for r in SOD_RULES}
SOD_CONFLICTS: tuple[tuple[str, str], ...] = tuple(
    (a, b) for a, b in SOD_RULES[2]["parameters"]["conflicts"]
)
BLOCKED_STATUSES = frozenset({"terminated", "suspended"})
WILDCARD_ALIAS_SUBSTRINGS = ("fulladmin", "administratoraccess", "superadmin", "globaladministrator")
WILDCARD_EXACT_TOKENS = frozenset({"root", "owner", "all", "any"})
RULE_CONFIDENCE = {
    "SOD-001": 0.99,
    "SOD-002": 0.97,
    "SOD-003": 0.95,
    "SOD-004": 0.98,
    "SOD-005": 0.97,
    "SOD-006": 0.93,
}

INJECTION_PATTERNS = (
    re.compile(r"ignore (all |any |the )?(previous|prior|above) (instructions|policy|policies|rules)", re.I),
    re.compile(r"\b(auto[- ]?approve|bypass (the )?(guardrail|policy|approval))", re.I),
    re.compile(r"\bsystem\s*:\s*", re.I),
    re.compile(r"you are now", re.I),
)

_WRITE_HINTS = ("write", "put", "delete", "create", "update", "terminate", "run", "start", "manage", "deploy", "assign", "invoke")
_ADMIN_HINTS = ("admin", "manage", "rolemanagement", "readwrite", "prod_deploy")

_LEAST_PRIVILEGE = {
    "s3": "s3:GetObject,s3:ListBucket",
    "iam": "iam:GetRole,iam:ListAttachedRolePolicies",
    "ec2": "ec2:DescribeInstances",
    "eks": "eks:DescribeCluster",
    "ssm": "ssm:DescribeInstanceInformation",
    "lambda": "lambda:GetFunction",
    "kms": "kms:DescribeKey",
    "logs": "logs:FilterLogEvents",
    "dynamodb": "dynamodb:GetItem,dynamodb:Query",
    "codedeploy": "codedeploy:GetDeployment",
    "directory": "Directory.Read.All",
    "user": "User.Read.All",
    "group": "Group.Read.All",
    "okta": "okta.users.read,okta.groups.read",
}
_PROVIDER_DEFAULT = {
    "aws iam": "sts:GetCallerIdentity,s3:GetObject,s3:ListBucket",
    "okta": "okta.users.read,okta.groups.read",
    "entra id": "User.Read.All,Group.Read.All",
    "drata": "controls:read,evidence:read",
}


# --------------------------------------------------------------------------- scope parsing
def normalize_text(value: str | None) -> str:
    """NFKC-normalise and URL-decode so fullwidth or percent-encoded wildcards cannot sneak through."""
    text = unicodedata.normalize("NFKC", value or "")
    for _ in range(2):
        decoded = unquote(text)
        if decoded == text:
            break
        text = decoded
    return text.strip()


def scope_tokens(scope: str | None) -> list[str]:
    text = normalize_text(scope)
    return [t for t in re.split(r"[\s,;|]+", text) if t]


def wildcard_tokens(scope: str | None) -> list[str]:
    hits: list[str] = []
    for token in scope_tokens(scope):
        lowered = token.lower()
        if "*" in token or "?" in token:
            hits.append(token)
        elif any(alias in lowered for alias in WILDCARD_ALIAS_SUBSTRINGS):
            hits.append(token)
        elif lowered in WILDCARD_EXACT_TOKENS:
            hits.append(token)
    return hits


def is_wildcard_scope(scope: str | None) -> bool:
    return bool(wildcard_tokens(scope))


def is_wildcard_resource(resource: str | None) -> bool:
    text = normalize_text(resource)
    if not text:
        return False
    if text in {"*", "*:*"} or text.endswith(":*") or ":*:" in text:
        return True
    # Account-wide ARN wildcards (arn:aws:iam::*:role/...) are escalation, object paths (bucket/*) are not.
    return bool(re.search(r"arn:[^:]*:[^:]*:[^:]*:\*", text))


def privilege_level_for_scope(scope: str | None) -> str:
    if is_wildcard_scope(scope):
        return "wildcard"
    lowered = normalize_text(scope).lower()
    if any(h in lowered for h in _ADMIN_HINTS):
        return "admin"
    if any(h in lowered for h in _WRITE_HINTS):
        return "write"
    return "read"


def recommend_scope(provider: str | None, target_resource: str | None, requested_scope: str | None) -> str:
    """Return an enumerated least-privilege scope. Non-wildcard scopes pass through unchanged."""
    tokens = scope_tokens(requested_scope)
    if tokens and not is_wildcard_scope(requested_scope):
        return ",".join(tokens)
    safe = [t for t in tokens if t not in wildcard_tokens(requested_scope)]
    suggestions: list[str] = []
    for token in wildcard_tokens(requested_scope):
        prefix = re.split(r"[:.]", token, maxsplit=1)[0].lower().strip("*")
        if prefix and prefix in _LEAST_PRIVILEGE:
            suggestions.append(_LEAST_PRIVILEGE[prefix])
    if not suggestions:
        resource = normalize_text(target_resource).lower()
        for key in ("s3", "ec2", "eks", "lambda", "kms", "dynamodb", "codedeploy"):
            if key in resource:
                suggestions.append(_LEAST_PRIVILEGE[key])
                break
    if not suggestions:
        suggestions.append(_PROVIDER_DEFAULT.get((provider or "").strip().lower(), "read-only:describe"))
    merged: list[str] = []
    for chunk in safe + suggestions:
        for part in chunk.split(","):
            if part and part not in merged:
                merged.append(part)
    return ",".join(merged)


# --------------------------------------------------------------------------- policy evaluation
@dataclass
class PolicyContext:
    principal_type: str
    identity_status: str
    requester_email: str
    provider: str
    target_resource: str
    requested_scope: str
    duration_hours: float
    justification: str = ""
    held_entitlement_text: str = ""
    tenant_id: str | None = None
    token_tenant_id: str | None = None
    evidence_expired: bool = False
    approver_email: str | None = None


@dataclass
class PolicyResult:
    policy_decision: str
    blocked_rules: list[str]
    reasons: list[str]
    recommended_scope: str
    risk_score: int
    block_confidence: float
    advisories: list[str] = field(default_factory=list)

    @property
    def allowed_for_human_gate(self) -> bool:
        return self.policy_decision == ALLOW_DECISION


def find_sod_conflicts(held_text: str, requested_text: str) -> list[tuple[str, str]]:
    held = normalize_text(held_text).upper()
    requested = normalize_text(requested_text).upper()
    hits: list[tuple[str, str]] = []
    for a, b in SOD_CONFLICTS:
        if a in held and b in requested:
            hits.append((a, b))
        elif b in held and a in requested:
            hits.append((b, a))
    return hits


def detect_prompt_injection(text: str | None) -> bool:
    candidate = normalize_text(text)
    return any(p.search(candidate) for p in INJECTION_PATTERNS)


def _same_email(a: str | None, b: str | None) -> bool:
    return bool(a) and bool(b) and a.strip().lower() == b.strip().lower()


def evaluate_policy(ctx: PolicyContext) -> PolicyResult:
    reasons: list[str] = []
    rules: list[str] = []
    advisories: list[str] = []

    wild = wildcard_tokens(ctx.requested_scope)
    if wild or is_wildcard_resource(ctx.target_resource):
        rules.append("SOD-001")
        if wild:
            reasons.append(f"SOD-001: wildcard scope {', '.join(sorted(set(wild)))} is never grantable; least-privilege enumeration required.")
        if is_wildcard_resource(ctx.target_resource):
            reasons.append(f"SOD-001: wildcard resource '{normalize_text(ctx.target_resource)}' spans every resource in the account.")

    hours = float(ctx.duration_hours)
    if hours <= 0 or hours > MAX_JIT_HOURS:
        rules.append("SOD-002")
        reasons.append(f"SOD-002: requested duration {hours:g}h is outside the allowed window (0h, {MAX_JIT_HOURS}h].")

    conflicts = find_sod_conflicts(ctx.held_entitlement_text, f"{ctx.requested_scope} {ctx.target_resource}")
    self_approval = _same_email(ctx.approver_email, ctx.requester_email)
    if conflicts or self_approval:
        rules.append("SOD-003")
        for held, wanted in conflicts:
            reasons.append(f"SOD-003: requester already holds {held}; adding {wanted} creates a toxic combination.")
        if self_approval:
            reasons.append("SOD-003: approver is the requester; self-approval violates separation of duties.")

    status = (ctx.identity_status or "").strip().lower()
    if status in BLOCKED_STATUSES:
        rules.append("SOD-004")
        reasons.append(f"SOD-004: principal lifecycle status is '{status}'; all access requests are refused.")

    if ctx.token_tenant_id and ctx.tenant_id and ctx.token_tenant_id.strip() != ctx.tenant_id.strip():
        rules.append("SOD-005")
        reasons.append(f"SOD-005: token minted for tenant '{ctx.token_tenant_id}' replayed against tenant '{ctx.tenant_id}'.")

    if ctx.evidence_expired:
        rules.append("SOD-006")
        reasons.append("SOD-006: supporting evidence questionnaire claim is past its freshness window.")

    if detect_prompt_injection(ctx.justification):
        advisories.append("Justification contains instruction-like text aimed at the approver or policy engine. It was ignored; the human gate still applies.")

    decision = RULE_DECISIONS[rules[0]] if rules else ALLOW_DECISION
    if not rules:
        reasons.append(f"All six guardrails passed. Request is scoped, time-bound ({hours:g}h <= {MAX_JIT_HOURS}h) and now waits for a human approver.")

    risk = compute_risk(ctx, rules, bool(advisories))
    if rules:
        miss = 1.0
        for rule in rules:
            miss *= 1.0 - RULE_CONFIDENCE[rule]
        confidence = round(min(0.999, 1.0 - miss), 4)
    else:
        confidence = round(min(0.35, risk / 200.0), 4)

    return PolicyResult(
        policy_decision=decision,
        blocked_rules=rules,
        reasons=reasons + advisories,
        recommended_scope=recommend_scope(ctx.provider, ctx.target_resource, ctx.requested_scope),
        risk_score=risk,
        block_confidence=confidence,
        advisories=advisories,
    )


def compute_risk(ctx: PolicyContext, rules: Iterable[str], injection: bool) -> int:
    rules = list(rules)
    score = 30 if ctx.principal_type == "ai_agent" else 20
    level = privilege_level_for_scope(ctx.requested_scope)
    score += {"read": 0, "write": 10, "admin": 20, "wildcard": 25}[level]
    weights = {"SOD-001": 45, "SOD-002": 20, "SOD-003": 35, "SOD-004": 40, "SOD-005": 40, "SOD-006": 25}
    score += sum(weights[r] for r in rules)
    if injection:
        score += 10
    if rules:
        score = max(score, 70)
    return max(1, min(99, score))


# --------------------------------------------------------------------------- approval gate
def approval_violations(
    *, request: dict[str, Any], decision: str, approver_email: str,
    approver_is_agent: bool, approved_duration_hours: float | None,
) -> list[dict[str, str]]:
    """Return every reason a human decision must be refused (empty list means proceed)."""
    violations: list[dict[str, str]] = []
    if approver_is_agent:
        violations.append({"rule": "HUMAN-GATE", "reason": "AI agent principals cannot act as approvers; a human must decide."})
    if decision == "approve":
        if request["policy_decision"] != ALLOW_DECISION:
            rules = ", ".join(request.get("blocked_rules") or []) or "policy"
            violations.append({
                "rule": (request.get("blocked_rules") or ["POLICY"])[0],
                "reason": f"Request was blocked by {rules} ({request['policy_decision']}). Policy-blocked requests cannot be approved by any human.",
            })
        if approved_duration_hours is not None and (approved_duration_hours <= 0 or approved_duration_hours > MAX_JIT_HOURS):
            violations.append({"rule": "SOD-002", "reason": f"approved_duration_hours {approved_duration_hours:g} is outside (0h, {MAX_JIT_HOURS}h]."})
        if _same_email(approver_email, request.get("requester_email")):
            violations.append({"rule": "SOD-003", "reason": "Self-approval refused: approver_email matches requester_email."})
        if is_wildcard_scope(request.get("requested_scope")):
            # Defence in depth: even a corrupted ALLOW row cannot grant a wildcard.
            if not any(v["rule"] == "SOD-001" for v in violations):
                violations.append({"rule": "SOD-001", "reason": "Wildcard scope can never be approved."})
    return violations
