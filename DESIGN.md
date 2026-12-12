# Aegis design guide for Phase 7

Aegis shows who holds access, which requests break policy, and whether the audit receipts still verify.
The landing page lets visitors test one request. The console opens the Access Risk Ledger with a short
guide and four live cards. Select a guardrail to read its rule, proof, and counterexample in the Inspector.

The landing page and console share the Executive Midnight dark default and an Arctic Slate light toggle.
Both routes honor `?theme=light` and `?theme=dark` and keep the chosen theme across reloads.
`tokens.json` defines the design tokens (W3C DTCG 2025.10). The app uses them through
`frontend/src/styles/tokens.css`.

## Public landing page

`/` opens the public workbench. The headline reads "Stop employees and AI bots from getting full admin keys."
Phase 7 retires the metallic vault imagery, the audit chain image plates, and the `VaultStage3D` WebGL
canvas. Visitors can now change a request, watch a short example, and inspect the receipts directly.

### Live Access-Request Gate

The workbench starts locked on a wildcard request. IAM reports `EXPLICIT_DENY` and Cedar reports
`DENY`. Applying the fix scopes the request and both verdicts change to `ALLOW`. Selecting the
duration scenario locks the gate again. Expand the code summary to edit the live policy in a textarea.

The Blast Radius Map starts with principal `ag-02`. Simulate a one-hour grant to see how many
wildcards the change removes and compare reachable zones and estimated risk before and after the fix.

### 30-second Keynote Video Theater (`#pitch`)

A local poster stays visible until the viewer starts playback with the native video controls.
The browser can choose WebM or MP4. A WebVTT track supplies captions. All media comes from
`/media/` on the same origin. Playback never starts automatically.

### Proof Ledger and audit chapters

The Proof Ledger (`#proof`) reads its figures from `claims.json`. The three chapters in `#chapters`
let visitors check a rule, reconstruct past access, and verify the evidence.

1. **Rule Explorer.** Select `SOD-002` to see why every elevation expires within four hours.
2. **Bitemporal Replay.** Valid time (L) selects when access was in effect. Ledger sequence (K)
   limits the evidence to receipts recorded by that point. At sequence zero the chain starts with
   a hash of 64 zeroes.
3. **Live SVG Audit Receipt Chain.** `AuditChainSvg` draws three interactive receipt buttons from
   the live chain. Recompute the SHA-256 chain to see the verification time and the result,
   `VERIFIED` or `BROKEN`.

### Console navigation

The main action opens `/console`. Six preset links open the console with the selected profile.
Root links with `profile`, `tab` or `folder` also open the console. The **Aegis** home link in the
rail or mobile drawer returns to `/`. Its accessible name is "Aegis IAM control plane home" in the
expanded view and "Aegis home" in the collapsed rail.

## 1. Console typography

Self-hosted through `@fontsource-variable/*@5.3.1` (latin subset, `font-display: swap`). No CDN requests, no
other families.

| Role | Family | Setting |
| :--- | :--- | :--- |
| Headings, brand lockup, card titles, big numerals | Instrument Sans Variable | weight `600`, `letter-spacing: -0.02em` |
| UI, labels, body, tables, pills | IBM Plex Sans Variable | `13px` to `14px`, `line-height: 1.5`, weight `400` / `500` / `600` |
| IAM JSON, ARNs, TTLs, SHA-256 digests, rule ids, counts in chips | Fira Code Variable | `12px` to `12.5px`, `font-feature-settings: "liga" 0, "calt" 0`, `tabular-nums` |

Ligatures stay off in code so `=>`, `!=`, and `*:*` render exactly as typed. Numerals in every table, meter,
and stat use `tabular-nums` so columns never jitter while data refreshes.

## 2. Palettes

### Executive Midnight (dark default)

| Token | Hex | Role |
| :--- | :--- | :--- |
| `--canvas` | `#090E1A` | App canvas |
| `--surface` | `#111827` | Cards, sidebar, drawer, popovers |
| `--sunken` | `#0D1424` | Table headers, code wells, inputs |
| `--ink` | `#E5EAF2` | Primary text |
| `--muted` | `#94A3B8` | Secondary text |
| `--rule` | `#1F2A3C` | 1px borders (decorative) |
| `--edge` | `#5B6B82` | Control boundaries (3:1 UI) |
| `--accent` | `#60A5FA` | Primary CTA fill, active navigation, focus ring, links |
| `--on-accent` | `#090E1A` | Primary CTA text |
| `--crimson` / `--crimson-ink` | `#DC2626` / `#F87171` | Wildcard exposure |
| `--amber` / `--amber-ink` | `#D97706` / `#FBBF24` | Standing admin, drift |
| `--emerald` / `--emerald-ink` | `#059669` / `#34D399` | Verified chain |

The primary CTA pairs a `#60A5FA` fill with `#090E1A` text for **7.58:1** contrast.
Use Electric Cobalt (`#3B82F6`) for graphical strokes. It clears 3:1 against both the
`#090E1A` canvas and the `#111827` surface.

### Arctic Slate (light toggle)

| Token | Hex | Role |
| :--- | :--- | :--- |
| `--canvas` | `#F4F7FB` | App canvas behind cards |
| `--surface` | `#FFFFFF` | Cards, sidebar, drawer, popovers |
| `--sunken` | `#F8FAFC` | Table headers, code wells, inputs |
| `--ink` | `#0F172A` | Primary text |
| `--muted` | `#475569` | Secondary text, metadata, column heads |
| `--rule` | `#E2E8F0` | 1px card borders and row separators (decorative) |
| `--edge` | `#7C8BA1` | Input and control boundaries (3:1 UI) |
| `--accent` | `#1B4BD6` | Primary CTA, active nav, focus ring, links |
| `--on-accent` | `#FFFFFF` | Text on cobalt |
| `--crimson` / `--crimson-ink` | `#DC2626` / `#B91C1C` | Wildcard exposure, terminated but active, blocked verdicts |
| `--amber` / `--amber-ink` | `#D97706` / `#B45309` | Standing admin, drift, expiring evidence |
| `--emerald` / `--emerald-ink` | `#059669` / `#047857` | Verified chain, ALLOW, passing controls |

The `*` fill hues (`--crimson`, `--amber`, `--emerald`) paint meters, gauge arcs, status dots, and heatmap
cells. Any text in a status color uses the matching `*-ink` token, which clears 4.5:1 on both surfaces. No
purple, no violet, no gradients on text, no glow.

### 2.1 Measured contrast (WCAG 2.2 relative luminance)

| Pair | Light | Dark | Requirement |
| :--- | ---: | ---: | :--- |
| ink on canvas | 16.61 | 15.96 | 4.5 text |
| ink on surface | 17.85 | 14.68 | 4.5 text |
| muted on canvas | 7.05 | 7.52 | 4.5 text |
| muted on surface | 7.58 | 6.92 | 4.5 text |
| muted on sunken | 7.24 | 7.17 | 4.5 text |
| accent on surface | 6.94 | 6.98 | 4.5 text, 3.0 UI |
| on-accent on accent | 6.94 | 7.58 | 4.5 text |
| crimson-ink on surface | 6.47 | 6.41 | 4.5 text |
| amber-ink on surface | 5.02 | 10.63 | 4.5 text |
| emerald-ink on surface | 5.48 | 9.23 | 4.5 text |
| edge on surface | 3.46 | 3.27 | 3.0 UI |
| rule on surface | 1.23 | 1.23 | decorative only |

## 3. Layout topology

```text
+-------------------+----------------------------------------------------------------------+
| Aegis     [mark]  |  [/ Filter identities, agents, ARNs...]   [Block Wildcard *:* -> 1h] |
|                   |                              [Verify Chain] [Export Signed ZIP] [..] |
| Workspace profile +----------------------------------------------------------------------+
| [Agentic IGA   v] |  Access Risk Ledger                         profile headline         |
|                   |  [1. Blast Radius] [2. Block *:*] [3. Replay (L, K)]     [30s guide] |
|                   |  +-----------+ +-----------+ +-----------------+ +----------------+  |
| Access Risk    25 |  | Exposure  | | 25 ids    | | 6/6 invariants  | | 11/11 receipts |  |
| JIT Approval    3 |  |  gauge 54 | | split bar | | SOD-001 .. 006  | | Ed25519  [ZIP] |  |
| Policy & SoD    4 |  +-----------+ +-----------+ +-----------------+ +----------------+  |
| Connector Drift 9 |  +----------------------------------------------------------------+  |
| OSCAL Evidence 15 |  | Identity & AI Agent Risk Ledger   [All 25][Agents 7][*:* 3]... |  |
|                   |  | avatar  name        status  grants  *:*   risk meter  [Inspect]|  |
| +---------------+ |  | ...                                                            |  |
| | VERIFIED      | |  +----------------------------------------------------------------+  |
| | 11 links      | |  Blast Radius     Owner -> Principal -> Grants -> Targets and SoD    |
| | Ed25519       | |                                         Inspector drawer slides over |
+-------------------+----------------------------------------------------------------------+
```

1. **Control plane sidebar, 244px.** Brand lockup (shield mark plus `Aegis`), the workspace profile
   selector (a styled native select, so `?profile=` stays in sync and keyboard behavior is native), five views
   with live count pills, and the Cryptographic Chain Health card pinned to the bottom with an emerald status
   dot, link count, head hash, and signing algorithm. Collapsible to a 68px icon rail.
2. **Sticky command bar, 60px.** `/` focuses the filter. Primary cobalt CTA `Block Wildcard *:* -> Scope 1h
   JIT`, secondary `Verify Chain` and `Export Signed ZIP`, the utilities popover, and the theme toggle.
3. **Executive guide and posture.** The guide below the header can focus Blast Radius, load the
   wildcard example in the evaluator, or open audit replay. The separate posture strip displays exposure,
   identities, guardrails, and evidence in four columns above 1360px, two above 720px, and one below.
4. **Guardrail chips replace theorem paragraphs.** `SOD-001` to `SOD-006` render as compact chips with a
   live count (`3 blocked`, `2 drift`, or `holds`). Selecting one opens the formal statement, counterexample,
   and framework references in the Inspector.
5. **Risk ledger and Blast Radius.** The sortable ledger follows the four cards. At 1440x900 the first
   identity row fits above the fold. Filter by segment or use `Inspect & Scope` to review the policy diff.
   Below the ledger, follow a principal's grants to targets and SoD checks or simulate a 1h scope to
   compare reach and risk.
6. **Policy & SoD Evaluator.** Jump pills lead to AWS IAM, Cedar Policy, and Okta SoD in that order.
   Cedar can reuse the IAM test request and compare verdicts.
7. **Architecture & Audit Proof.** Bitemporal replay follows the header. Valid time (L) selects access
   at a point in time. Ledger sequence (K) limits the receipts used as proof. Control flow, verified
   claims, and the full receipt chain follow.
8. **Inspector drawer.** Slide-over from the right, 600px. Glass header, matte body.
9. **Footer.** The app runs locally in your browser with synthetic seed 20261207. State stays in this
   browser profile until reset or eviction. The repo includes the FastAPI and PostgreSQL 16 stack.

The desktop sidebar fills the viewport height and the command bar stays pinned. At 960px and below,
the sidebar becomes a drawer and the ledger keeps identity, status, risk, and Inspect. Pills wrap and
grow from a 32px minimum height to at least 44px. At 640px and below, the filter moves to a second
row. Wide graphs and tables scroll within their panels. On phones, Okta logins wrap to keep at least
one rule visible beside each user.

## 4. Material, depth, and geometry

- **Cards.** `--surface` fill, `1px --rule` border, `12px` radius. Light mode adds a two-layer ambient shadow
  (`0 1px 2px` and `0 8px 24px -12px`, both slate at low alpha). Dark mode replaces drop shadow with an
  `inset 0 1px 0 rgba(255,255,255,0.05)` rim highlight.
- **Controls.** `8px` radius, `--edge` boundary on inputs, pills at full radius for filters, counts, and status.
- **Glass is limited to overlays.** The command bar and all content inside `main` stay matte. The drawer
  header and utilities popover use glass. They switch to an opaque `--surface` for
  `prefers-reduced-transparency: reduce`, `prefers-contrast: more`, or browsers without `backdrop-filter`.
- **Visualizations.** The exposure gauge uses a 270 degree SVG arc. The identity split, risk meters, and
  heatmap use flat fills from the status hues. Each arc, bar, and cell pairs color with a number or word.

## 5. Motion

- `180ms cubic-bezier(0.16, 1, 0.3, 1)` (ease out) applies only to `background-color`,
  `border-color`, `color`, `box-shadow`, `opacity`, `translate`. Never `transition: all`.
- Drawer slide-over and popover open use the same curve. View switches are instant.
- Hover styles live inside `@media (hover: hover) and (pointer: fine)`. `:active` sinks 1px.
- `prefers-reduced-motion: reduce` sets durations to zero and moves focus to Blast Radius without smooth scrolling.

## 6. Accessibility floor

- Both themes meet WCAG 2.2 AA with at least 4.5:1 for text and 3:1 for UI boundaries (see 2.1).
- Targets at least 24 by 24px on desktop and 44 by 44px at 960px and below.
- Sortable headers are buttons inside `th[aria-sort]`. Filter pills are `aria-pressed` toggles.
- Verdict regions use `aria-live="polite"`. Parse failures render `role="alert"`.
- The sticky command bar never covers a focused element (`scroll-margin-top`).
- The nine-device matrix requires zero horizontal page overflow from 320px to 1920px in both Light and Dark.

| Phones | Tablet | Desktop |
| :--- | :--- | :--- |
| 320x728, 360x800, 390x844, 430x932 | 768x1024 | 1024x768, 1280x800, 1440x900, 1920x1080 |
