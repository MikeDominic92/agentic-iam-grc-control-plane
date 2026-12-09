# Build Plan

The technical plan AegisJIT is built against. [ARCHITECTURE.md](ARCHITECTURE.md) explains how the pieces fit;
this file lists what each layer must contain.

## 1. Data model (SQLite and PostgreSQL 16)

`backend/app/db.py` creates nine tables and `scripts/seed_synthetic.py` fills them from seed `20261207`:
`identities`, `entitlements`, `connector_sync_logs`, `jit_access_requests`, `sod_policy_rules`,
`framework_controls`, `control_crosswalk`, `evidence_bundles`, `audit_receipts`.

## 2. Backend services

- `services/connector_debugger.py`: isolates OAuth scope denials, expired tokens, pagination cutoffs, IAM
  explicit denies, IdP issuer handoffs, HTTP 429 throttling, cross-tenant tokens, and schema drift in synthetic
  Okta, Entra ID, AWS IAM, and SCIM connector logs.
- `services/jit_governor.py`: evaluates time-bound access for humans and AI agents, enforcing least privilege,
  separation of duties, a 4 hour ceiling, and a human approver.
- `services/framework_crosswalk.py`: maps 15 NIST SP 800-53 controls (OSCAL ids) to SOC 2, ISO 27001,
  ISO 42001, EU AI Act, and OWASP agentic references.
- `services/evidence_collector.py`: packages access reviews, freshness checks, and agent scopes into signed
  JSON and Markdown evidence packs.
- `guardrails/agentic_policy.py`: blocks wildcard grants, out-of-range durations, toxic combinations and
  self-approval, terminated principals, cross-tenant token reuse, and claims that rest on expired evidence.

## 3. Browser engine

- IAM policy evaluator following the AWS evaluation order, with honest `INDETERMINATE` results.
- Okta group rule parsing and a toxic-pair SoD matrix.
- Versioned `localStorage` preferences and an `idb` store for edits, decisions, receipts, and the signing key.
- Deterministic signed evidence ZIP with an offline `verify.html`.

## 4. Evaluation

- `evals/golden.jsonl`: 60 cases, 15 each for JIT and SoD policy, connector diagnosis, crosswalk lookup, and
  agentic wildcard escalation.
- Gates: `policy_accuracy >= 0.98`, `wildcard_escalation_leak_rate == 0.00`, `crosswalk_exact_match >= 0.96`,
  `evidence_schema_validity == 1.00`. Wilson 95% intervals and a Brier Skill Score against climatology are
  reported alongside.
- `golden/results.json` feeds `claims.json`, which feeds the README and the UI.

## 5. Release gates

`make verify` (pytest, evals, confidentiality scan, claims check, frontend typecheck and build), `make slop`
(copy and asset gate), `make e2e` (Playwright), and gitleaks over the full history in CI.
