# BLUEPRINT.md: AegisJIT Technical Specification

## 1. Database Schema (SQLite + PostgreSQL 16 Compatible)

Tables created deterministically by `backend/app/db.py` and seeded by `scripts/seed_synthetic.py` (`seed=20261207`):
`identities`, `entitlements`, `connector_sync_logs`, `jit_access_requests`, `sod_policy_rules`, `framework_controls`, `control_crosswalk`, `evidence_bundles`, `audit_receipts`.

## 2. Core Backend Services

* `services/connector_debugger.py`: Inspects synthetic Okta, Entra ID, AWS IAM, and Drata/SCIM connector logs isolating OAuth scope denials, expired tokens, pagination cutoffs, and IAM explicit denies.
* `services/jit_governor.py`: Evaluates time-bound JIT access for humans and AI agent principals enforcing least privilege, Separation of Duties (SoD), `<= 4h` expiry, and human approver chains.
* `services/framework_crosswalk.py`: Deterministic crosswalk mapping controls across OSCAL NIST 800-53, SOC 2 CC6/CC7, ISO 27001, ISO 42001, EU AI Act, and OWASP Agentic Top 10.
* `services/evidence_collector.py`: Packages continuous access reviews, freshness checks, and agent permission scopes into signed JSON and Markdown auditor evidence bundles.
* `guardrails/agentic_policy.py`: Deterministically blocks standing wildcard (`*:*`) grants, cross-tenant token reuse, expired-evidence questionnaire claims, and unapproved escalations.

## 3. Synthetic Seed and Statistical Evaluation Harness

* **Synthetic Seed:** 25 synthetic identities (18 human users, 7 AI agent principals), 60 entitlements across Okta/Entra/AWS IAM, 14 connector sync payloads, 15 OSCAL NIST 800-53 mapped controls, Drata drift fixtures, and 10 JIT access requests (seed=20261207).
* **Golden Eval Suite (`evals/golden.jsonl`, 60 cases):** 15 JIT least-privilege and SoD policy decisions, 15 connector HTTP/OAuth/IAM fault diagnoses, 15 multi-framework crosswalk exact-match checks, 15 OWASP Agentic wildcard/refusal checks.
* **Mandatory Thresholds:** `policy_accuracy >= 0.98`, `wildcard_escalation_leak_rate == 0.00`, `crosswalk_exact_match >= 0.96`, `evidence_schema_validity == 1.00`. Computes Brier Skill Score and Wilson 95% confidence intervals.
