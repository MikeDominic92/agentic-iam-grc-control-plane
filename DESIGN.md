# Aegis design system

Aegis shows who holds access, which requests break policy, and whether the audit receipts still verify.
On the landing page, visitors can narrow a request and see which cloud zones it can reach. The console
opens the Access Risk Ledger. Select a guardrail to read its rule, proof, and counterexample in the Inspector.

Both routes default to True Obsidian Dark. The theme toggle switches to Pure Mercury White Light.
Both routes honor `?theme=light` and `?theme=dark` and keep the chosen theme across reloads.
`tokens.json` defines the design tokens (W3C DTCG 2025.10). The app uses them through
`frontend/src/styles/tokens.css`.

## BrandMark and favicon

The **Time-Boxed 1h Gate** uses a bespoke **Split-Keyhole Arc**. The keyhole represents access and
the arc represents the one-hour limit. Pair the mark with the Aegis name in the header and expanded
sidebar. Use the same silhouette on its own in the collapsed rail and browser favicon.

## Public landing page

### Interactive Radial Blast-Radius Hero

The headline on `/` reads "Stop employees and AI bots from getting full admin keys." The radial graph
(`lp-radial-blast`) shows the reach of the provisioning agent's request. Each of the seven cloud zones
is a button. Select a zone to inspect its access.

The workbench (`lp-workbench`) starts locked. Apply the one-hour read-only fix (`lp-apply-fix`) to
compare the two policy decisions and see how the grant changes the agent's reach.

| Request | AWS IAM | Cedar | Gate state |
| :--- | :--- | :--- | :--- |
| Full admin (`*:*`) | `EXPLICIT_DENY` | `DENY` | `locked` |
| One-hour read-only grant | `ALLOW` | `ALLOW` | `scoped` |

Selecting the duration scenario locks the gate again. Expand the code summary to edit the live policy.
The Blast Radius Map starts with principal `ag-02`. Simulate a one-hour grant to compare reachable
zones, estimated risk, and the number of wildcards removed.

### Live-Software 30s Demo Cinema (`#pitch`)

The 30-second recording shows the software in use. A local poster stays visible until the viewer
starts playback with the native controls. Captions appear below the video so they leave the controls
and policy decisions visible. The player offers WebM and MP4 sources and a WebVTT captions track.
All media comes from `/media/` on the same origin. Playback never starts automatically.

### Proof Ledger and audit chapters

The Proof Ledger (`#proof`) reads its figures from `claims.json`. The three chapters in `#chapters`
let visitors check a rule, reconstruct past access, and verify the evidence.

1. **Rule Explorer.** Select `SOD-002` to see why every elevation expires within four hours.
2. **Past access.** Use **Past access date** to see who had access on a given date.
   Use **Audit ledger step** to include only receipts recorded by that step. Move the first slider
   to the start for "Pre-leaver baseline". At step zero the page shows the first 16 digits of the
   initial hash, `0000000000000000`.
3. **Interactive SHA-256 Audit Chain.** The graph (`lp-audit-chain-svg`) presents three receipts as
   buttons. Select a receipt to inspect it. Recompute the chain to check for changes and see the
   verification time and result, `VERIFIED` or `BROKEN`.

### Console navigation and footer

The main action opens `/console`. Six preset links open the console with the selected profile.
Root links with `profile`, `tab` or `folder` also open the console. The **Aegis** home link in the
rail or mobile drawer returns to `/`. Its accessible name is "Aegis IAM control plane home" in the
expanded view and "Aegis home" in the collapsed rail.

The landing footer links to the source on [GitHub](https://github.com/MikeDominic92/agentic-iam-grc-control-plane)
and the author's [Portfolio](https://mikedominic-portfolio-26.netlify.app).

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

| Role | True Obsidian Dark (default) | Pure Mercury White Light (toggle) |
| :--- | :--- | :--- |
| Page canvas (`--canvas`) | `#09090B` | `#FFFFFF` |
| Cards, sidebar and overlays (`--surface`) | `#111114` | `#FFFFFF` |
| Inset panels, inputs and code wells (`--sunken`) | `#18181C` | `#F8F9FA` |
| Decorative hairlines (`--rule`) | `rgba(255,255,255,0.08)` | `#E5E7EB` |
| Primary CTA fill | Linear Cobalt `#2563EB` | Cobalt `#1D4ED8` |
| Primary CTA ink | `#FFFFFF` | `#FFFFFF` |
| Text links | `#60A5FA` | `#1D4ED8` |

Keep dark ledger rows desaturated. Place a `6px` status dot beside a written label so a reader
can identify the state without relying on color. Crimson marks wildcard exposure or a blocked
request, amber marks standing admin access or drift, and emerald marks a verified chain or an
allowed request. Reserve hairlines for row and panel separators. Controls need a distinct boundary.

### 2.1 Contrast

White ink on the Linear Cobalt CTA gives **5.17:1** contrast in dark mode. White ink on the
Cobalt CTA gives **6.70:1** in light mode. Both meet WCAG 2.2 AA for normal text. In dark mode,
use the lighter blue for text links so they stay legible against the canvas, cards and inset panels.

## 3. Console layout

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

1. **Control plane sidebar, 244px.** Split-Keyhole Arc and `Aegis`, the workspace profile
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
  header and utilities popover use glass. The utilities menu uses `blur(20px)`. Both overlays
  switch to an opaque `--surface` with no blur for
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

- Use at least 4.5:1 contrast for normal text and 3:1 for control boundaries in both themes.
- Targets at least 24 by 24px on desktop and 44 by 44px at 960px and below.
- Sortable headers are buttons inside `th[aria-sort]`. Filter pills are `aria-pressed` toggles.
- Verdict regions use `aria-live="polite"`. Parse failures render `role="alert"`.
- The sticky command bar never covers a focused element (`scroll-margin-top`).
- Check all eight views at each of the nine viewport sizes in both themes. No page may overflow horizontally.

| Phones | Tablet | Desktop |
| :--- | :--- | :--- |
| 320x728, 360x800, 390x844, 430x932 | 768x1024 | 1024x768, 1280x800, 1440x900, 1920x1080 |
