# DESIGN.md: Cloud IAM and Agentic JIT Control Plane

AegisJIT is an operator console for identity risk: who holds what, which AI agents hold too much, which
guardrails refused what, and whether the evidence chain still verifies. The first screen answers those four
questions as live telemetry and puts the identity risk ledger directly underneath, above the fold. Rule text,
proofs, and counterexamples live one click away in the Inspector drawer, never as paragraphs on the canvas.

Token source of truth: `tokens.json` (W3C DTCG 2025.10), mirrored one to one into
`frontend/src/styles/tokens.css`.

## 1. Typography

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

### Light, default: Arctic Slate

| Token | Hex | Role |
| :--- | :--- | :--- |
| `--canvas` | `#F4F7FB` | App canvas behind cards |
| `--surface` | `#FFFFFF` | Cards, sidebar, drawer, popovers |
| `--sunken` | `#F8FAFC` | Table headers, code wells, inputs |
| `--ink` | `#0F172A` | Primary text |
| `--muted` | `#475569` | Secondary text, metadata, column heads |
| `--rule` | `#E2E8F0` | 1px card borders and row separators (decorative) |
| `--edge` | `#7C8BA1` | Input and control boundaries (3:1 UI) |
| `--accent` | `#1B4BD6` | Vault Cobalt: primary CTA, active nav, focus ring, links |
| `--on-accent` | `#FFFFFF` | Text on cobalt |
| `--crimson` / `--crimson-ink` | `#DC2626` / `#B91C1C` | Wildcard exposure, terminated but active, blocked verdicts |
| `--amber` / `--amber-ink` | `#D97706` / `#B45309` | Standing admin, drift, expiring evidence |
| `--emerald` / `--emerald-ink` | `#059669` / `#047857` | Verified chain, ALLOW, passing controls |

### Dark: Deep Midnight Vault

| Token | Hex | Role |
| :--- | :--- | :--- |
| `--canvas` | `#0A0F1C` | App canvas |
| `--surface` | `#111827` | Cards, sidebar, drawer, popovers |
| `--sunken` | `#0D1424` | Table headers, code wells, inputs |
| `--ink` | `#E5EAF2` | Primary text |
| `--muted` | `#94A3B8` | Secondary text |
| `--rule` | `#1F2A3C` | 1px borders (decorative) |
| `--edge` | `#5B6B82` | Control boundaries (3:1 UI) |
| `--accent` | `#60A5FA` | Cobalt in the dark |
| `--on-accent` | `#0A0F1C` | Text on cobalt |
| `--crimson` / `--crimson-ink` | `#DC2626` / `#F87171` | Wildcard exposure |
| `--amber` / `--amber-ink` | `#D97706` / `#FBBF24` | Standing admin, drift |
| `--emerald` / `--emerald-ink` | `#059669` / `#34D399` | Verified chain |

The `*` fill hues (`--crimson`, `--amber`, `--emerald`) paint meters, gauge arcs, status dots, and heatmap
cells. Any text in a status color uses the matching `*-ink` token, which clears 4.5:1 on both surfaces. No
purple, no violet, no gradients on text, no glow.

### 2.1 Measured contrast (WCAG 2.2 relative luminance)

| Pair | Light | Dark | Requirement |
| :--- | ---: | ---: | :--- |
| ink on canvas | 16.61 | 15.83 | 4.5 text |
| ink on surface | 17.85 | 14.68 | 4.5 text |
| muted on canvas | 7.05 | 7.46 | 4.5 text |
| muted on surface | 7.58 | 6.92 | 4.5 text |
| muted on sunken | 7.24 | 7.17 | 4.5 text |
| accent on surface | 6.94 | 6.98 | 4.5 text, 3.0 UI |
| on-accent on accent | 6.94 | 7.52 | 4.5 text |
| crimson-ink on surface | 6.47 | 6.41 | 4.5 text |
| amber-ink on surface | 5.02 | 10.63 | 4.5 text |
| emerald-ink on surface | 5.48 | 9.23 | 4.5 text |
| edge on surface | 3.46 | 3.27 | 3.0 UI |
| rule on surface | 1.23 | 1.23 | decorative only |

## 3. Layout topology

```text
+-------------------+----------------------------------------------------------------------+
| AegisJIT  [mark]  |  [/ Filter identities, agents, ARNs...]   [Block Wildcard *:* -> 1h] |
|                   |                              [Verify Chain] [Export Signed ZIP] [..] |
| Workspace profile +----------------------------------------------------------------------+
| [Agentic IGA   v] |  Access Risk Ledger                         profile headline         |
|                   |  +-----------+ +-----------+ +-----------------+ +----------------+  |
| Access Risk    25 |  | Exposure  | | 25 ids    | | 6/6 invariants  | | 11/11 receipts |  |
| JIT Approval    3 |  |  gauge 54 | | split bar | | SOD-001 .. 006  | | Ed25519  [ZIP] |  |
| Policy & SoD    4 |  +-----------+ +-----------+ +-----------------+ +----------------+  |
| Connector Drift 9 |  +----------------------------------------------------------------+  |
| OSCAL Evidence 15 |  | Identity & AI Agent Risk Ledger   [All 25][Agents 7][*:* 3]... |  |
|                   |  | avatar  name        status  grants  *:*   risk meter  [Inspect]|  |
| +---------------+ |  | ...                                                            |  |
| | VERIFIED      | |  +----------------------------------------------------------------+  |
| | 11 links      | |                                                                      |
| | Ed25519       | |                                         Inspector drawer slides over |
+-------------------+----------------------------------------------------------------------+
```

1. **Control plane sidebar, 244px.** Brand lockup (vault shield mark plus `AegisJIT`), the workspace profile
   selector (a styled native select, so `?profile=` stays in sync and keyboard behavior is native), five views
   with live count pills, and the Cryptographic Chain Health card pinned to the bottom with an emerald status
   dot, link count, head hash, and signing algorithm. Collapsible to a 68px icon rail.
2. **Sticky command bar, 60px.** `/` focuses the filter. Primary cobalt CTA `Block Wildcard *:* -> Scope 1h
   JIT`, secondary `Verify Chain` and `Export Signed ZIP`, the utilities popover, and the theme toggle.
3. **Posture telemetry strip.** Four cards in one row at 1440px, two by two at tablet, stacked on phones:
   exposure gauge, identity split bar, guardrail chips, evidence chain. Every number is computed from the
   loaded workspace; nothing is decorative.
4. **Guardrail chips replace theorem paragraphs.** `SOD-001` to `SOD-006` render as compact chips with a
   live count (`3 blocked`, `2 drift`, or `holds`). Selecting one opens the formal statement, counterexample,
   and framework references in the Inspector.
5. **Risk ledger above the fold.** Filter pills with counts, sortable columns (`aria-sort`), principal badge
   (human or agent), status pill, grant count, crimson wildcard chip, horizontal risk meter, and an
   `Inspect & Scope` action that opens the least-privilege diff.
6. **Inspector drawer.** Slide-over from the right, 600px. Glass header, matte body.
7. **Honest footer.** Plain text: runs locally in your browser, synthetic seed 20261207, state persists in
   this browser profile until reset or evicted, full FastAPI and PostgreSQL 16 stack in the repo.

Desktop uses a `100dvh` app shell: the sidebar is pinned at viewport height and the command bar is sticky.
At `960px` and below the sidebar becomes a slide-over drawer opened from the command bar, every interactive
target grows to at least 44 by 44px, and the ledger collapses to stacked rows.

## 4. Material, depth, and geometry

- **Cards.** `--surface` fill, `1px --rule` border, `12px` radius. Light mode adds a two-layer ambient shadow
  (`0 1px 2px` and `0 8px 24px -12px`, both slate at low alpha). Dark mode replaces drop shadow with an
  `inset 0 1px 0 rgba(255,255,255,0.05)` rim highlight.
- **Controls.** `8px` radius, `--edge` boundary on inputs, pills at full radius for filters, counts, and status.
- **Glass is chrome only.** The command bar, drawer header, and utilities popover use
  `backdrop-filter: blur(16px) saturate(160%)` over a high-alpha tint. Cards, tables, editors, diffs, and
  prose are always matte. Under `prefers-reduced-transparency: reduce`, `prefers-contrast: more`, or without
  `backdrop-filter`, glass becomes an opaque `--surface`.
- **Visualizations.** The exposure gauge is a 270 degree SVG arc; the identity split, risk meters, and
  heatmap use flat fills from the status hues. Color is never the only channel: every arc, bar, and cell also
  carries a number or word.

## 5. Motion

- `180ms cubic-bezier(0.16, 1, 0.3, 1)` (ease out) on named properties only: `background-color`,
  `border-color`, `color`, `box-shadow`, `opacity`, `translate`. Never `transition: all`.
- Drawer slide-over and popover open use the same curve. View switches are instant.
- Hover styles live inside `@media (hover: hover) and (pointer: fine)`. `:active` sinks 1px.
- `prefers-reduced-motion: reduce` sets every duration to zero; state changes still happen.

## 6. Accessibility floor

- WCAG 2.2 AA: text at or above 4.5:1, UI boundaries at or above 3:1 in both themes (see 2.1).
- Targets at least 24 by 24px on desktop and 44 by 44px at 960px and below.
- Sortable headers are buttons inside `th[aria-sort]`. Filter pills are `aria-pressed` toggles.
- Verdict regions use `aria-live="polite"`; parse failures render `role="alert"`.
- The sticky command bar never covers a focused element (`scroll-margin-top`).
- Zero horizontal overflow at 360x800, 390x844, and 1440x900 in both themes.
