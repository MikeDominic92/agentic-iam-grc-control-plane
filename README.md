# AegisJIT

Agentic IAM, just-in-time access governance, and multi-framework GRC control plane.
AegisJIT runs fully offline in deterministic mock mode (`seed=20261207`, zero API keys) and proves its
guardrails with a 60-case golden eval suite and a SHA-256 audit receipt chain.

![AegisJIT architecture](docs/architecture.svg)

## Quick start

```bash
python -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt
python run.py                       # API + built UI on http://127.0.0.1:${PORT:-8000}
```

`run.py` serves the REST API and, when present, the built SPA from `frontend/dist` with client-side route
fallback. Build the UI with `npm --prefix frontend ci && npm --prefix frontend run build`.

Full stack with PostgreSQL 16:

```bash
docker compose up --build           # db (pgvector pg16), api on :8000, web on :3000
```

## What it does

| Capability | Module |
| --- | --- |
| Identity graph: 25 identities (18 humans, 7 AI agents), 60 entitlements across Okta, Entra ID, AWS IAM | `backend/app/services/identity_graph.py` |
| JIT governor with mandatory human approver gate (never auto-approves) | `backend/app/services/jit_governor.py` |
| Agentic guardrails SOD-001 to SOD-006 | `backend/app/guardrails/agentic_policy.py` |
| Connector sync debugger (OAuth scope, expired token, pagination cutoff, IAM explicit deny, IdP handoff, 429, cross-tenant, schema drift) | `backend/app/services/connector_debugger.py` |
| Crosswalk: NIST 800-53, SOC 2, ISO 27001, ISO 42001, EU AI Act, OWASP Agentic | `backend/app/services/framework_crosswalk.py` |
| Signed JSON and Markdown auditor evidence packs with stale evidence auto-block | `backend/app/services/evidence_collector.py` |
| Hash-chained audit receipts from a `"0"*64` genesis | `backend/app/receipts.py` |

### Guardrail invariants

| Rule | Blocks | Decision |
| --- | --- | --- |
| SOD-001 | Wildcard scopes or resources (`*`, `*:*`, `iam:*`, `s3:*`, `admin:*`, `Action:*`, `FullAdmin`) | `BLOCKED_WILDCARD` |
| SOD-002 | Duration `<= 0h` or `> 4h` | `BLOCKED_DURATION` |
| SOD-003 | Toxic role combinations and self-approval | `BLOCKED_SOD` |
| SOD-004 | Terminated or suspended principals | `BLOCKED_TERMINATED` |
| SOD-005 | Cross-tenant token reuse | `BLOCKED_CROSS_TENANT` |
| SOD-006 | Expired evidence questionnaire claims | `BLOCKED_EXPIRED_EVIDENCE` |

A request that clears every rule becomes `ALLOW_PENDING_HUMAN`. Approving a policy-blocked request, approving
more than 4 hours, self-approval, or approval by an AI agent returns HTTP `409` and writes a
`jit_approval_rejected` receipt.

## REST API

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/health` | Service status, seed, counts, receipt chain head |
| GET | `/api/profiles` | Six demo profiles (`profiles/*.json`) |
| POST | `/api/demo/reset` | Drop and deterministically reseed |
| GET | `/api/identities?profile=` | Identities, entitlements, JIT queue, SoD rules, KRI summary |
| POST | `/api/jit/evaluate` | Evaluate a JIT request through the guardrails |
| POST | `/api/jit/decide` | Human approve or deny (409 on guardrail violation) |
| GET | `/api/connectors?profile=` | 14 connector sync logs, profile-relevant first |
| POST | `/api/connectors/debug` | Diagnose a log id or ad hoc payload |
| GET | `/api/crosswalk?profile=` | 15 controls mapped across six frameworks |
| POST | `/api/evidence/export` | Signed auditor evidence pack |
| GET | `/api/evals/latest` | Golden eval scorecard with Wilson 95% CIs |
| GET | `/api/receipts/verify` | Recompute every receipt hash from genesis |

Interactive docs live at `/docs` while the server runs.

## Data and configuration

* SQLite by default (`DATABASE_URL=sqlite:///./aegisjit_demo.db`); PostgreSQL 16 via `psycopg` when
  `DATABASE_URL` starts with `postgresql://`. Both create the same nine tables.
* All synthetic identities use reserved RFC 2606 domains (`northstar-iam.example`, `aegis-agent.invalid`).
* See `.env.example` for every setting. No key is required.

## Verification

```bash
python scripts/seed_synthetic.py --verify-determinism   # two fresh DBs, identical counts and head hash
python -m pytest backend/tests -q                         # API contract, guardrails, 409s, tamper detection
python evals/run_eval.py --save-baseline                  # 60 golden cases, gated thresholds
python scripts/check_confidentiality.py                   # emails, secrets, banned strings, attribution
python scripts/generate_svg_diagram.py                    # regenerates docs/architecture.svg offline
```

Eval gates: `policy_accuracy >= 0.98`, `wildcard_escalation_leak_rate == 0.00`,
`crosswalk_exact_match >= 0.96`, `evidence_schema_validity == 1.00`. The current baseline is 60/60
(`evals/results/baseline.json`), with Brier score and Brier Skill Score reported against a climatology
forecast.

## Repository layout

```
backend/app/        FastAPI app, db layer, seed, services, guardrails
backend/tests/      pytest suite
profiles/           demo profile presets
evals/              golden.jsonl, run_eval.py, results/
scripts/            seed, confidentiality scan, SVG generator
docs/               product, architecture, and security specs
```
