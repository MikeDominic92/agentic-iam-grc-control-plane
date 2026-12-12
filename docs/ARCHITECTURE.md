# Architecture

The browser engine runs the static demo locally and applies the six AegisJIT guardrails.
The FastAPI backend is the reference implementation that the golden evals and the API tests run against.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./arch-dark.png">
  <img alt="AegisJIT data flow from identity graph to signed evidence pack" src="./arch-light.png" width="760">
</picture>

```mermaid
flowchart LR
    A["Identity and connector fixtures (Okta, Entra ID, AWS IAM)"] --> B["Connector drift diagnosis"]
    A --> C["Human and AI agent entitlement graph"]
    C --> D["Policy evaluator and SoD guardrails (SOD-001 to SOD-006)"]
    D --> E["Human approver gate (max 4h JIT)"]
    E --> F["SHA-256 receipt chain"]
    B --> G["Framework crosswalk (NIST 800-53, SOC 2, ISO 27001, ISO 42001, EU AI Act, OWASP)"]
    F --> G
    G --> H["Signed evidence pack (JSON, Markdown, ZIP)"]
```

## Browser engine (static demo)

The interface is organized as a vault: a pinned left folder rail, a sticky `/` command bar, a 68ch proof
canvas, and a slide-over Inspector drawer on the right.

| Folder | What it holds |
| :--- | :--- |
| Access Risk Ledger | Every human and AI agent principal with entitlements, wildcard grants, standing admin roles, and leaver drift |
| JIT Approval Desk | Pending requests, the human approver gate, live expiry countdowns, and revocations |
| Policy and SoD Evaluator | Editable Identity Policy, Permissions Boundary, SCP/RCP, Resource, and Session documents plus the test tuple, evaluated on every keystroke |
| Connector Drift | Connector sync logs with the diagnosed fault, evidence, and a copyable fix command |
| OSCAL Evidence Packs | Control crosswalk, evidence freshness, and the `Export Signed ZIP` action |

The **Audit Receipts** seal at the bottom of the rail recomputes the SHA-256 chain from genesis
(`prev_hash = "0" * 64`) and reports the head hash. Selecting any identity, rule, or connector opens the
Inspector drawer with the least-privilege diff (`- *:*` against the scoped replacement), the winning
statement path (`Policy -> Sid -> matched pattern`), and copyable JSON, AWS CLI, and Terraform blocks.

### Evaluator Scope & Subset Qualifications

The static demo implements two deterministic TypeScript subsets. It runs neither the full AWS IAM policy
engine nor the full Cedar runtime.

**AWS IAM.** [iamEvaluator.ts](../frontend/src/lib/iamEvaluator.ts) evaluates six policy layers
(`identity`, `boundary`, `scp`, `rcp`, `resource`, `session`). It matches `Action` and `NotAction` globs
case-insensitively and `Resource` and `NotResource` globs case-sensitively. Only `Version: 2012-10-17`
expands variables such as `${aws:username}`. The older `2008-10-17` version treats them literally.

Supported condition operators are `Bool`, `StringEquals`, `StringNotEquals`, `StringLike`, `ArnLike`,
`NumericLessThan`, `NumericLessThanEquals`, and `IpAddress` (IPv4). An unsupported operator such as
`ForAnyValue:*` or `*IfExists` makes the affected match indeterminate. When the decision depends on
that condition, the evaluator reports `INDETERMINATE` and names the operator. If malformed JSON in an
enabled identity, resource, or session policy contains a recognized raw wildcard such as `Action:*` or
`*:*`, guardrail `SOD-001` fails closed with `EXPLICIT_DENY`.

**Cedar.** [cedarEvaluator.ts](../frontend/src/lib/cedarEvaluator.ts) evaluates `permit` and `forbid`
statements against structured `(principal, action, resource, context)` tuples. It supports direct ID
comparisons, list membership, and `when` and `unless` conditions. A matching permit is required.
A matching forbid, evaluation error, or guardrail violation denies the request. The guardrails check
that a supplied duration is positive and at most four hours and enforce separation of duties by
rejecting self-approval and conflicting permissions. Full Cedar entity-hierarchy schemas and partial
evaluation are outside the scope of the static browser engine.

### IAM policy evaluation order

1. Any explicit `Deny` in an enabled layer returns `EXPLICIT_DENY`.
2. The resource control policy must allow the request if enabled.
3. The service control policy must allow the request if enabled.
4. Check for a same-account resource policy grant.
5. Require an identity policy grant or the resource grant from step 4.
6. Intersect that grant with the permissions boundary if enabled.
7. Intersect the result with the session policy if enabled.
8. Return `ALLOW` before applying the AegisJIT guardrails.

### Persistence

- `localStorage` holds one versioned key with small preferences and is validated on read; a parse error or
  schema mismatch falls back to the seed.
- IndexedDB (`idb`) holds policy edits, JIT decisions, the receipt chain (written with `durability: 'strict'`),
  and the non-extractable signing key.
- Reset Demo, Export State, and Import State live in the utility popover. Reset closes its own handle and
  deletes the database; other tabs release theirs from the `versionchange` callback, then
  `BroadcastChannel('aegisjit-sync')` tells them to load the seed.

### Signed evidence ZIP

`Export Signed ZIP` packs `manifest.json` (RFC 8785 canonical JSON with SHA-256 of every input), `manifest.sig`,
`pubkey.jwk`, the input documents, and a standalone `verify.html`. Entries are stored uncompressed with a
fixed mtime, so identical state produces an identical archive.

## Backend (reference implementation)

| Module | Responsibility |
| :--- | :--- |
| `backend/app/services/identity_graph.py` | 25 identities (18 humans, 7 AI agents) and 60 entitlements across Okta, Entra ID, and AWS IAM |
| `backend/app/guardrails/agentic_policy.py` | SOD-001 to SOD-006 |
| `backend/app/services/jit_governor.py` | Request evaluation and the human approver gate; refusals return HTTP 409 |
| `backend/app/services/connector_debugger.py` | Fault diagnosis for OAuth scope, expired token, pagination cutoff, IAM explicit deny, IdP handoff, HTTP 429, cross-tenant, and schema drift |
| `backend/app/services/framework_crosswalk.py` | 15 controls mapped across six frameworks, each with a portable SQL check |
| `backend/app/services/evidence_collector.py` | Signed JSON and Markdown evidence packs; stale evidence blocks questionnaire claims |
| `backend/app/receipts.py` | Hash-chained audit receipts and chain verification |

SQLite is the default store; a `postgresql://` `DATABASE_URL` switches to PostgreSQL 16 with the same nine
tables. `docker compose up --build` starts PostgreSQL 16, the API on `:8000`, and the web build on `:3000`.

## Proof pipeline

```text
evals/golden.jsonl -> evals/run_eval.py -> evals/results/latest.json
                                        -> golden/results.json, golden/cases/aegisjit.jsonl
golden/results.json -> scripts/sync_claims.py -> claims.json, README metrics block
```

Overall accuracy covers all 60 golden cases. The Brier score and skill score use the 30 policy and
wildcard cases, comparing `block_confidence` with the expected block decision. The reference forecast
is the observed block rate in those same 30 cases. Connector and crosswalk checks measure correctness
separately.

`backend/tests/test_claims_and_cleanroom.py` checks the mirrored results, claims, and README metrics.
`make verify` also runs the [browser evaluator tests](../frontend/src/lib/__tests__/evaluators.test.ts)
with Vitest before the frontend build.

## Diagrams

`scripts/generate_svg_diagram.py` writes `docs/architecture.svg` and `docs/architecture-dark.svg`
deterministically. `node scripts/render_arch_png.mjs` renders both through Playwright Chromium with the
self-hosted fonts into `docs/arch-light.png` and `docs/arch-dark.png`.
