# Architecture

AegisJIT has two runtimes that enforce the same rules. The browser engine powers the static demo with no server.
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

### Policy evaluation order

1. Any explicit `Deny` in any layer returns `EXPLICIT_DENY`.
2. Resource control policy must allow.
3. Service control policy must allow.
4. A same-account resource policy allow is unioned in.
5. The identity policy must allow, otherwise `IMPLICIT_DENY`.
6. The permissions boundary intersects the identity allow.
7. The session policy intersects the result.
8. `ALLOW`.

`Action` and `NotAction` match case-insensitively, `Resource` and `NotResource` case-sensitively. Unsupported
condition operators return `INDETERMINATE`. Wildcard tokens in a document that fails to parse fail closed to
`EXPLICIT_DENY` (SOD-001). See [DECISIONS.md](DECISIONS.md) for the reasoning.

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

`backend/tests/test_claims_and_cleanroom.py` fails if any of these drift apart.

## Diagrams

`scripts/generate_svg_diagram.py` writes `docs/architecture.svg` and `docs/architecture-dark.svg`
deterministically. `node scripts/render_arch_png.mjs` renders both through Playwright Chromium with the
self-hosted fonts into `docs/arch-light.png` and `docs/arch-dark.png`.
