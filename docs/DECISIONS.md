# Engineering Decisions

Each entry records what was chosen, what was rejected, and the failure it prevents. The backend guardrails in
`backend/app/guardrails/agentic_policy.py` remain the authoritative implementation for the API and the golden
evals; the browser engine in `frontend/src/lib/` mirrors them for the static demo.

## Rejected alternatives

### 1. Policy evaluator only in the backend

Rejected. A reviewer opening the static demo has no server to call, so a backend-only evaluator would reduce
the Policy and SoD Evaluator folder to canned screenshots. The evaluator runs in the browser and reevaluates on
every keystroke (`onInput`, not `onChange`), so editing an Identity Policy to `"Action": "*"` flips the verdict
immediately. Cost: two implementations of the same rules. Mitigation: the backend owns the 60 golden cases, and
the browser build is held to the same SOD-001 to SOD-006 outcomes by the Playwright suite.

### 2. A third-party AWS policy simulator API

Rejected. Calling a hosted simulator needs network egress and real cloud credentials, both of which contradict
the clean-room scope. It would also make the demo nondeterministic and dependent on someone else's uptime. The
local evaluator follows the documented AWS evaluation order (explicit deny, RCP, SCP, resource policy, identity
policy, permissions boundary, session policy, allow) and states its limits instead of guessing (see failure
mode 2).

### 3. ECDSA as the primary signature

Rejected as primary, kept as fallback. ECDSA signatures include a random nonce, so signing the same manifest
twice yields different bytes, and the exported ZIP would never be byte-identical across runs. Ed25519 is
deterministic by construction, so identical state produces an identical `manifest.sig`. ECDSA P-256 with
SHA-256 is used only when `crypto.subtle.generateKey({ name: "Ed25519" })` is unavailable; the `kty` and
`crv` members of the bundled `pubkey.jwk` identify which algorithm signed it.

### 4. Compressed ZIP entries

Rejected. Deflate would shrink the bundle slightly but would force `verify.html` to ship an inflater. With
stored (method 0) entries, the offline verifier walks the central directory, slices each entry's bytes, hashes
them with WebCrypto, and checks the signature with zero dependencies. The bundle is small enough that the size
difference does not matter.

## Failure modes found and closed

### 1. Action and Resource case rules differ

AWS compares `Action` and `NotAction` case-insensitively but `Resource` and `NotResource` case-sensitively.
Using one comparison for both is wrong in both directions: a case-sensitive action match lets
`S3:GetObject` slip past a deny on `s3:GetObject` (a leak), and a case-insensitive resource match lets a deny on
`arn:aws:s3:::Logs/*` also catch `arn:aws:s3:::logs/*` (an over-deny). The glob matcher takes the case mode as
an explicit input, so each call site states which rule it applies.

### 2. Unsupported condition operators

The evaluator supports `StringEquals`, `StringLike`, `ArnLike`, `Bool`, `NumericLessThan`, and `IpAddress`.
Set operators (`ForAnyValue:`, `ForAllValues:`) and `...IfExists` variants are not implemented. A statement
that uses one returns `INDETERMINATE` with the operator named in the trace, rather than silently treating the
condition as true (a leak) or false (an unexplained deny).

### 3. Malformed JSON with a wildcard inside

A half-edited policy such as `{"Effect": "Allow", Action:*` is not valid JSON, so a naive parser returns an
error and the verdict panel goes blank, which reads as "no finding". The evaluator scans the raw text for
wildcard action tokens before parsing. If the document fails to parse and contains `Action:*` or
`"Action": "*"`, the verdict fails closed to `EXPLICIT_DENY` citing SOD-001, and a `role="alert"` diagnostic
reports the parse position.

### 4. `deleteDatabase()` stalls across tabs

`indexedDB.deleteDatabase()` is blocked while any other tab holds an open connection, so Reset Demo could hang
indefinitely with two tabs open. Every tab opens the vault with an `idb` `blocking` callback that closes its
handle as soon as a `versionchange` arrives, so the delete issued by Reset proceeds. Reset closes its own handle
first, deletes the database (bounded by a 3 second guard), and then posts a message on
`BroadcastChannel('aegisjit-sync')` so the other tabs load the seed state.

### 5. Byte-identical signed evidence ZIP

Two exports of the same state must produce the same bytes, or the signature cannot be compared across machines.
Every ZIP entry is stored with the fixed timestamp 2026-12-07 00:00:00. ZIP records local wall-clock time and
fflate reads the `Date` with local getters, so the writer shifts `Date.UTC(2026, 11, 7)` by the runtime timezone
offset and every machine writes the same field bytes. `manifest.json` is `manifest.json` is RFC 8785 (JCS) canonical JSON (sorted keys, no insignificant whitespace, ECMAScript number
formatting). Combined with Ed25519 (decision 3), identical inputs yield an identical archive.

## Build and deploy choices

### Vite build with zero sourcemaps

Production builds set `build.sourcemap: false`. Sourcemaps would publish the original source tree, comments
included, from the demo host. CI fails if any `*.map` file exists in `frontend/dist`, and
`scripts/slop_gate.py` repeats the check locally.

### `connect-src 'self'` in the CSP

The demo claims it makes no network calls. `netlify.toml` enforces that with `connect-src 'self'`, so any
accidental `fetch` to a backend URL or third-party host is blocked by the browser and surfaces as a console
error that the Playwright suite fails on. Fonts are self-hosted through `@fontsource-variable` packages, so
`font-src 'self'` holds as well.

### No COOP or COEP headers

`Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` are only needed for
`SharedArrayBuffer`. Nothing in the browser engine uses it: WebCrypto, `fflate`, and IndexedDB all work without
cross-origin isolation. Adding COEP would break embeds of the demo and links opened from other origins with no
security gain for this app, so neither header is set.

### SPA fallback without `force`

The `/* -> /index.html` redirect has no `force = true`. A forced rewrite would answer requests for real static
files under `/assets/*` with `index.html` and a `text/html` MIME type.
