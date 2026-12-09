# PRODUCT.md: AegisJIT

## 1. Purpose

AegisJIT (`agentic-iam-grc-control-plane`) stops wildcard and toxic access grants before a human approver ever
sees them, issues bounded just-in-time access for humans and AI agents, and turns every decision into
verifiable evidence: a SHA-256 receipt chain and a signed, byte-identical evidence ZIP mapped to NIST SP
800-53 (OSCAL) and five other frameworks.

It runs in two modes that enforce the same rules:

- **Browser engine** (the live demo): no login, no keys, no network calls, synthetic seed `20261207`, state
  kept in this browser profile.
- **FastAPI backend** (this repo): SQLite by default or PostgreSQL 16, a REST API, 100 pytest tests, and the
  60-case golden eval suite.

## 2. Who it is for

Reviewers who need to see, in under a minute, that an access control plane refuses the dangerous request,
explains why in terms of a named rule, and proposes the narrowest grant that still does the job.

## 3. Core workflow

1. **Access Risk Ledger.** Every principal, its entitlements, standing wildcards, and leaver drift.
2. **Policy and SoD Evaluator.** Edit IAM and Okta policy JSON and watch the verdict recompute per keystroke.
3. **JIT Approval Desk.** Approve or deny bounded requests; anything over 4 hours, self-approved, approved by
   an agent, or blocked by policy is refused.
4. **Connector Drift.** Diagnose broken identity and evidence syncs without auto-fixing them.
5. **OSCAL Evidence Packs.** Export a signed ZIP with an offline `verify.html`.
6. **Audit Receipts.** Recompute the hash chain from genesis at any time.

## 4. Domain presets

Six declarative presets (`profiles/*.json`) change what is surfaced first, never the rules. Open one with
`?profile=<slug>`; the full table is in [docs/TARGETS.md](docs/TARGETS.md).

| Preset slug | Domain archetype |
| :--- | :--- |
| `default` | Reference workspace |
| `conductorone-agentic-iga` | Agentic identity governance |
| `tines-grc-automation` | Security workflow GRC automation |
| `exegy-drata-compliance` | Compliance automation administration |
| `mozilla-grc-control-plane` | Enterprise security GRC |
| `principal-ccm-controls` | Continuous controls monitoring |

## 5. Invariants

- **No keys to boot.** `python run.py` (SQLite) or `docker compose up --build` (PostgreSQL 16) in mock mode.
- **Synthetic only.** RFC 2606 domains (`.example`, `.invalid`), fictional names, seed `20261207`.
- **Never auto-approve.** Every grant passes a human; guardrail refusals return HTTP 409 and write a receipt.
- **Gated evals.** `policy_accuracy >= 0.98`, `wildcard_escalation_leak_rate == 0.00`,
  `crosswalk_exact_match >= 0.96`, `evidence_schema_validity == 1.00`.
- **One source for numbers.** Every metric in the README and the UI comes from `claims.json`, which is derived
  from `golden/results.json`.
