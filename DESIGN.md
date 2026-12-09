# DESIGN.md: AegisJIT Visual, Interaction, and Accessibility Contract

## 1. Identity: Precision Security Console

AegisJIT reads like a security operations instrument, not a demo template. Cool ash-slate surfaces, a deep
forest-emerald accent (OKLCH hue `158`), a single crimson for risk, 1px hairlines, and angular 2px/4px
geometry. Every metric, scope, TTL, and SHA-256 hash is set in IBM Plex Mono with `tabular-nums`.

**Explicit bans (`REFLEX = 0`):** no warm cream canvas, no Inter, no round pill chips or filter capsules,
no glass behind reading surfaces, no glass inside glass, no neon glow, no cards inside cards, no muddy black
drop shadows in light mode, no `transition: all`, no raw hex colors outside `tokens.json` and
`frontend/src/styles/tokens.css`, no punctuation dashes in visible UI copy, no lab or seed metadata on the
main canvas (it lives in the frosted **Audit & Lab** popover).

## 2. Stack Lock

* React `19.3.1` + Vite `8.4.2` + TypeScript strict + Tailwind CSS `4.3.5`.
* Single headless primitive base: `@base-ui/react` (Tabs, Popover, ToggleGroup, Dialog). Never mix Radix or React Aria.
* Icons: `lucide-react`.
* Fonts: **IBM Plex Sans** (UI) and **IBM Plex Mono** (scopes, policies, metrics, hashes), self-hosted through
  `@fontsource/ibm-plex-sans` and `@fontsource/ibm-plex-mono` imported in `frontend/src/main.tsx`. Zero CDN requests.

## 3. Palette and Materiality

Token source of truth: `frontend/src/styles/tokens.css`, mirrored in `tokens.json` (W3C DTCG).

| Role | Light | Dark |
| :--- | :--- | :--- |
| Canvas | `oklch(0.968 0.005 230)` mineral slate | `oklch(0.132 0.012 242)` slate obsidian |
| Panel | `oklch(0.996 0.002 230)` | `oklch(0.162 0.013 242)` canvas + 3% L, ring + 1px top rim `oklch(1 0 0 / 0.08)` |
| Popover (solid) | `oklch(0.998 0.002 230)` | `oklch(0.192 0.014 242)` canvas + 6% L |
| Code and policy well | `oklch(0.945 0.006 230)` | `oklch(0.108 0.011 242)` |
| Hairline | `oklch(0.865 0.009 230)` | `oklch(0.275 0.014 242)` |
| Ink | `oklch(0.175 0.015 240)` slate black | `oklch(0.945 0.006 235)` |
| Accent | `oklch(0.425 0.125 158)` forest emerald | ink `oklch(0.775 0.13 158)`, solid `oklch(0.475 0.11 158)` |
| Risk | `oklch(0.465 0.175 24)` crimson | `oklch(0.775 0.135 24)` |

Geometry: `--radius-sm: 2px` (tags, gauges), `--radius-md: 4px` and `--radius-lg: 4px` (controls, panels),
`--radius-track: 6px` for segmented tracks. Radii are concentric: `outer = inner + padding`, so a 6px track with
2px padding holds a 4px active segment. No corner is pinched.

### 3.1 Surface physics

* **Light elevation (matte panels):** a 3 layer translucent ring and slate tinted ambient shadow replace the
  opaque hairline border:
  `0 0 0 1px var(--ring-subtle), 0 1px 2px -1px var(--shadow-tint-sm), 0 4px 14px -4px var(--shadow-tint-md), inset 0 1px 0 var(--specular-top)`.
  Shadow tints sit on slate hue `205`, never pure black.
* **Dark elevation:** an OKLCH lightness ladder (canvas `0.132`, panel `+0.03`, popover `+0.06`, hover `+0.08`)
  with `0 0 0 1px oklch(1 0 0 / 0.08), inset 0 1px 0 oklch(1 0 0 / 0.08)`. No drop shadows on panels.
* **Tactile controls:** primary buttons carry `inset 0 1px 0 var(--btn-rim)` and a vertical tonal fill whose top
  is 6% brighter via `color-mix(in oklch, ...)`. `:active` sinks `translateY(1px)` in `90ms` with a constant
  shadow list length. No scale on press. Every `:hover` lives inside `@media (hover: hover) and (pointer: fine)`.
* **Optical spacing:** leading icon buttons trim 2px from the icon side. Related controls sit `6px to 12px` apart,
  major groups `20px to 24px`.
* **Motion:** `140ms to 200ms cubic-bezier(0.23, 1, 0.32, 1)` on named properties only (`transform`, `opacity`,
  `box-shadow`, `background-color`, `border-color`, `color`). Tab switches never fade. `prefers-reduced-motion`
  collapses all motion.

### 3.2 Optical glass: chrome only

**Glass is chrome, reading stays matte.** The `.glass` material applies to exactly three places:

1. The sticky slate command bar (`.glass-chrome`).
2. Floating layers: the **Audit & Lab** popover, the **90 Second Guided Tour** dialog, and the **Eval Status**
   drawer (`.glass-float`). Their reading content sits on matte inset or panel surfaces inside, never on a second
   glass layer.
3. Nothing else. Tables, policy diffs, logs, payload editors, forms, and the receipt ledger are always matte.

| Layer | Light | Dark |
| :--- | :--- | :--- |
| Chrome tint | `oklch(0.985 0.004 230 / 0.82)` | `oklch(0.162 0.013 242 / 0.78)` |
| Popover tint | `oklch(0.992 0.003 230 / 0.86)` | `oklch(0.192 0.014 242 / 0.80)` |
| Filter | `blur(16px) saturate(175%)` (with `-webkit-` prefix) | same |
| Specular rim | `inset 0 1px 0 oklch(1 0 0 / 0.85)` + `inset 0 -1px 0` slate `/ 0.10` | `oklch(1 0 0 / 0.10)` + obsidian `/ 0.6` |
| Sheen | `linear-gradient(180deg, oklch(1 0 0 / 0.24) 0%, transparent 55%)` | `oklch(1 0 0 / 0.06)` |
| Ambient wash | `radial-gradient(ellipse 80% 220px at 50% -40px, oklch(0.62 0.12 158 / 0.05), transparent 72%)` | emerald `/ 0.06` |

The tint alphas keep slate ink above `4.5:1` over any scrolled content. Under `prefers-reduced-transparency: reduce`,
`prefers-contrast: more`, or a browser without `backdrop-filter`, every glass layer switches to opaque
`--surface-chrome-solid` with `backdrop-filter: none`.

## 4. Layout

1. **Command strip:** Shield mark + `AegisJIT`, workspace selector, quick search trigger (`/`), one quiet
   **Audit & Lab** popover (90s Guided Tour, Eval Status, Reset Workspace, seed and engine status), theme toggle.
2. **Numbered view rail:** `01 Entitlement Graph`, `02 JIT Approval Desk`, `03 Connector Debugger`,
   `04 Crosswalk & Evidence`, `05 Architecture`.
   On phones the five views form a concentric segmented track (6px track, 2px padding, 4px segments) whose
   active segment is a raised matte key with a specular top edge.
3. **Security posture ledger:** one hairline-divided strip (Identities, Entitlements, Wildcard Grants, Standing
   Admins, Terminated Active, Drift Findings). Nonzero risk cells carry a 2px left severity rule and filter the
   identity list on click.
4. **Split inspector:** dense list on the left, inspector on the right with a `0..100` hairline risk gauge,
   2px square tags, and a side-by-side requested vs least-privilege policy diff.

## 5. Operator Workflows

* **Policy diff + artifacts:** every wildcard grant and JIT request renders removed (`-`, struck through, crimson
  gutter rule) vs added (`+`, emerald gutter rule) actions, resource scoping, and TTL expiry, with `Copy Least-Privilege IAM JSON`, `Copy AWS CLI / Terraform Scope`,
  and `Export Evidence Bundle JSON` (SHA-256 bundle hash, receipt link, framework mapping).
* **Test Custom Policy Request:** pick any principal, type any scope and TTL minutes, and watch the deterministic
  engine refuse with SOD/NIST/OWASP citations and a least-privilege replacement, or route to the bounded human gate.
* **Connector remediation copy:** `Copy Fix Command / API Check` and `Copy Evidence Summary`.
* **Keyboard:** `j` / `k` step identities, `/` focuses search (ignored while typing).

## 6. Accessibility and Viewport Floor (`FLOOR = 0`)

WCAG 2.2 AA `>= 4.5:1` text and `>= 3:1` UI contrast in light and dark; `>= 44x44px` touch targets at
`<= 768px`; zero horizontal overflow across `320x728`, `390x844`, `768x1024`, `1440x900`; zero clipped header
controls; visible `:focus-visible` rings; full `prefers-reduced-motion` support; zero console errors.
