# Aegis (AegisJIT)

Blocks risky admin requests from employees and AI agents, with 1-hour teammate-approved access.

**[▶ Live Demo (No Login)](https://aegisjit-flagship-26.netlify.app)** · **[▶ 30-sec video](https://aegisjit-flagship-26.netlify.app/#pitch)** · [30-Second Browser Test](#30-second-browser-test) · [3-Minute Local Verification](#3-minute-local-verification) · [Architecture](docs/ARCHITECTURE.md)

[![Watch Aegis 30-second elevator pitch walkthrough](frontend/public/media/aegisjit-elevator-30s-poster.webp)](https://aegisjit-flagship-26.netlify.app/#pitch)

| For Hiring Managers | Summary |
| :--- | :--- |
| **Problem Solved** | Replaces permanent admin accounts and wildcard (`*:*`) keys with temporary, time-boxed access that requires blast-radius review and expires automatically (1-hour default, 4-hour policy ceiling). |
| **Technical Skills Proven** | Zero-Trust JIT IAM, deterministic AWS IAM + Cedar + Okta SoD policy gating, live blast-radius graph analysis, bitemporal `(L, K)` audit replay, and SHA-256 cryptographic approval-chain engineering. |
| **Verified Test Proof** | **`60/60` golden evals passed (Wilson 95% CI 94.0% to 100%)**, **`0.00%` wildcard escalation leak rate** (0 of 15 attempts), `100.00%` policy/crosswalk/connector/schema accuracy, and a Brier skill score of `0.9796` on the 30 policy and wildcard cases ([`claims.json`](claims.json)). |
| **Live Code Map** | [AWS IAM Evaluator](frontend/src/lib/iamEvaluator.ts) · [Cedar Engine](frontend/src/lib/cedarEvaluator.ts) · [Blast-Radius Graph](frontend/src/lib/blastRadius.ts) · [Bitemporal Replay](frontend/src/lib/bitemporalReplay.ts) · [FastAPI Guardrails](backend/app/guardrails/agentic_policy.py) · [MCP App Server](mcp-app/server.mjs) |

[![CI](https://img.shields.io/github/actions/workflow/status/MikeDominic92/agentic-iam-grc-control-plane/ci.yml?branch=main&style=flat-square&label=CI)](https://github.com/MikeDominic92/agentic-iam-grc-control-plane/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-1B4BD6?style=flat-square)](LICENSE)
[![Golden evals: 60/60](https://img.shields.io/badge/golden%20evals-60%2F60-067647?style=flat-square)](golden/results.json)
[![Live demo](https://img.shields.io/website?url=https%3A%2F%2Faegisjit-flagship-26.netlify.app&style=flat-square&label=live%20demo)](https://aegisjit-flagship-26.netlify.app)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/arch-dark.png">
  <img alt="AegisJIT data flow: identity graph and connector logs feed the policy evaluator and SOD-001 to SOD-006 guardrails, a human approver gate issues bounded JIT grants, and every decision lands in a SHA-256 receipt chain and a signed OSCAL evidence pack" src="./docs/arch-light.png" width="760">
</picture>

> [!NOTE]
> The live demo runs entirely in your browser on synthetic RFC 2606 data (seed `20261207`, no login, no API keys, no network calls). The FastAPI + SQLite/PostgreSQL 16 backend and its test suite live in this repo. The browser signing key proves integrity, not identity.

## 30-Second Browser Test

1. Open the [live demo](https://aegisjit-flagship-26.netlify.app) (seeded, no login). Click `Apply 1-hour read-only grant` on the landing radial gate, or click `Open live console` (`/console`) and click `Block Wildcard *:* -> Scope 1h JIT` in the sticky command bar. The Inspector drawer shows the `EXPLICIT_DENY` verdict citing `SOD-001` and the 1-hour least-privilege diff.
2. Open the `Policy & SoD Evaluator` view in the left sidebar and edit the Identity Policy JSON so a statement reads `"Action": "*"` (or type a raw `Action:*`). The verdict flips live to `EXPLICIT_DENY` citing `SOD-001`, with the winning statement marked.
3. Press `F5`. Your edits, JIT approvals, and the SHA-256 receipt chain persist. Open the utility menu (the `⋯` button in the command bar) and click `Reset Demo` to restore seed `20261207`.

## 3-Minute Local Verification

```bash
git clone https://github.com/MikeDominic92/agentic-iam-grc-control-plane.git && cd agentic-iam-grc-control-plane
python -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt
pytest -q                                   # API contract, guardrails, 409 paths, receipts, claims parity
python evals/run_eval.py                    # 60 golden cases; writes golden/results.json
python scripts/check_confidentiality.py     # emails, key material, attribution footers
npm --prefix frontend ci
npm --prefix frontend run test:unit         # IAM, Cedar, and blast-radius checks
npm --prefix frontend run build             # typecheck + Vite build, zero sourcemaps
npm --prefix frontend run test:e2e          # Playwright against the browser build
docker compose up --build                   # optional: PostgreSQL 16 + API :8000 + web :3000
```

Expected output:

```text
108 passed
AegisJIT golden eval: 60/60 passed
  wildcard_escalation_leak_rate    0.0000  (n=15, 95% CI 0.0000 to 0.2039)
confidentiality scan PASS: 0 hit(s)
```

`make verify` runs the Python checks, the claims parity check, frontend typechecking, Vitest, and the production build.
The table below is generated from `golden/results.json` by `scripts/sync_claims.py` (`make claims`), and CI fails if it drifts.

<!-- metrics:start -->
| Claim | Value |
| --- | --- |
| `eval_pass` | 60/60 |
| `total_cases` | 60 |
| `wildcard_escalation_leak_rate` | 0.00% |
| `policy_accuracy` | 100.00% |
| `connector_diagnosis_accuracy` | 100.00% |
| `crosswalk_exact_match` | 100.00% |
| `evidence_schema_validity` | 100.00% |
| `overall_accuracy` | 100.00% |
| `brier_skill_score` | 0.9796 |
<!-- metrics:end -->

## Engineering Decisions and Tradeoffs

Rejected alternatives:

- **Policy evaluator only in the backend.** A reviewer on a static host could not edit IAM JSON and watch the verdict change. The evaluator runs in the browser; the FastAPI guardrails stay authoritative for the API and the golden evals.
- **A third-party AWS policy simulator API.** It needs network egress and real credentials. The demo ships with `connect-src 'self'` and zero keys, so evaluation is local and deterministic.
- **ECDSA as the primary signature.** ECDSA signatures are randomized, so two exports of the same state would produce different ZIP bytes. Ed25519 is deterministic and is the primary scheme; ECDSA P-256 is used only on engines without Ed25519 in WebCrypto.
- **Compressed ZIP entries.** Entries are stored uncompressed so the offline `verify.html` inside the bundle can parse the archive with zero dependencies.

Failure modes found and closed:

1. AWS matches `Action` case-insensitively but `Resource` case-sensitively. Applying one rule to both either leaks access (a deny on `s3:GetObject` missing `S3:GetObject`) or over-denies (a deny on `arn:aws:s3:::Logs/*` also catching `arn:aws:s3:::logs/*`). The matcher keeps the two comparisons separate.
2. Unsupported condition operators (for example `ForAnyValue:` set operators or any `...IfExists` variant) return `INDETERMINATE` instead of a guessed allow or deny.
3. Malformed policy JSON that still contains a raw `Action:*` token fails closed to `EXPLICIT_DENY` (SOD-001), while a `role="alert"` parse diagnostic explains why the document did not parse.
4. `indexedDB.deleteDatabase()` stalls while another tab holds a connection. `Reset Demo` closes its own handle first, every other tab closes its handle from the `versionchange` (blocking) callback so the delete completes, and then `BroadcastChannel('aegisjit-sync')` tells the other tabs to load the seed.
5. The signed evidence ZIP is byte-identical for identical inputs: every entry is stored with the fixed timestamp 2026-12-07 00:00:00 (ZIP stores local wall-clock time, so the writer cancels the timezone offset), `manifest.json` is RFC 8785 (JCS) canonical JSON, and Ed25519 signatures are deterministic.

More detail, including the CSP and build choices, is in [docs/DECISIONS.md](docs/DECISIONS.md).

## Reference

### Guardrail invariants

| Rule | Blocks | Decision |
| --- | --- | --- |
| SOD-001 | Wildcard scopes or resources (`*`, `*:*`, `iam:*`, `s3:*`, `admin:*`, `Action:*`, `FullAdmin`) | `BLOCKED_WILDCARD` |
| SOD-002 | Duration `<= 0h` or `> 4h` | `BLOCKED_DURATION` |
| SOD-003 | Toxic role combinations and self-approval | `BLOCKED_SOD` |
| SOD-004 | Terminated or suspended principals | `BLOCKED_TERMINATED` |
| SOD-005 | Cross-tenant token reuse | `BLOCKED_CROSS_TENANT` |
| SOD-006 | Expired evidence behind questionnaire claims | `BLOCKED_EXPIRED_EVIDENCE` |

A request that clears every rule becomes `ALLOW_PENDING_HUMAN`. Approving a policy-blocked request, approving
more than 4 hours, self-approval, or approval by an AI agent returns HTTP `409` and writes a
`jit_approval_rejected` receipt.

### REST API

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/health` | Service status, seed, counts, receipt chain head |
| GET | `/api/profiles` | Six domain presets (`profiles/*.json`, see [docs/TARGETS.md](docs/TARGETS.md)) |
| POST | `/api/demo/reset` | Drop and deterministically reseed |
| GET | `/api/identities?profile=` | Identities, entitlements, JIT queue, SoD rules, KRI summary |
| POST | `/api/jit/evaluate` | Evaluate a JIT request through the guardrails |
| POST | `/api/jit/decide` | Human approve or deny (409 on guardrail violation) |
| GET | `/api/connectors?profile=` | 14 connector sync logs, preset-relevant first |
| POST | `/api/connectors/debug` | Diagnose a log id or ad hoc payload |
| GET | `/api/crosswalk?profile=` | 15 controls mapped across six frameworks |
| POST | `/api/evidence/export` | Signed auditor evidence pack |
| GET | `/api/evals/latest` | Golden eval scorecard with Wilson 95% CIs |
| GET | `/api/receipts/verify` | Recompute every receipt hash from genesis |

`python run.py` serves the API and, when built, the SPA from `frontend/dist` on `http://127.0.0.1:8000`.
Interactive OpenAPI docs live at `/docs`. SQLite is the default (`DATABASE_URL=sqlite:///./aegisjit_demo.db`);
a `postgresql://` URL switches to PostgreSQL 16 through `psycopg` with the same nine tables.

### Repository layout

```text
backend/app/        FastAPI app, db layer, seed, services, guardrails
backend/tests/      pytest suite, including claims and clean-room parity
frontend/           Vite + React browser engine (policy evaluator, receipts, signed ZIP)
e2e/                Playwright specs
evals/              golden.jsonl, run_eval.py, results/
golden/             mirrored golden cases and results.json (claims source)
profiles/           six domain presets
scripts/            seed, confidentiality scan, slop gate, claims sync, diagram tooling
docs/               architecture, decisions, presets, security notes, diagrams
claims.json         every metric shown in this README and in the UI
```

See [SECURITY.md](SECURITY.md) and [DATA_PROVENANCE.md](DATA_PROVENANCE.md) for scope and data sources.
Licensed under [MIT](LICENSE).
