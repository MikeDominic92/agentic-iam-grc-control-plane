# DESIGN.md: AegisJIT Visual, Interaction, and Accessibility Contract

## 1. Identity: Precision Security Console

AegisJIT reads like a security operations instrument, not a demo template. Cool ash-slate surfaces, a deep
forest-emerald accent (OKLCH hue `158`), a single crimson for risk, 1px hairlines, and angular 2px/4px
geometry. Every metric, scope, TTL, and SHA-256 hash is set in IBM Plex Mono with `tabular-nums`.

**Explicit bans (`REFLEX = 0`):** no warm cream canvas, no Inter, no round pill chips or filter capsules,
no frosted glass, no neon glow, no nested card shadows, no raw hex colors outside `tokens.json` and
`frontend/src/styles/tokens.css`, no punctuation dashes in visible UI copy.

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
| Panel | `oklch(0.996 0.002 230)` | `oklch(0.172 0.013 242)` + 1px top highlight `oklch(1 0 0 / 0.08)` |
| Code and policy well | `oklch(0.945 0.006 230)` | `oklch(0.108 0.011 242)` |
| Hairline | `oklch(0.865 0.009 230)` | `oklch(0.275 0.014 242)` |
| Ink | `oklch(0.175 0.015 240)` slate black | `oklch(0.945 0.006 235)` |
| Accent | `oklch(0.425 0.125 158)` forest emerald | ink `oklch(0.775 0.13 158)`, solid `oklch(0.475 0.11 158)` |
| Risk | `oklch(0.465 0.175 24)` crimson | `oklch(0.775 0.135 24)` |

Geometry: `--radius-sm: 2px` (tags, gauges), `--radius-md: 4px` and `--radius-lg: 4px` (controls, panels).
Elevation is hairline only in light mode; dark mode uses the 1px top highlight. Popovers alone get one soft drop.

## 4. Layout

1. **Command strip:** Shield mark + `AegisJIT`, workspace selector, quick search trigger (`/`), one quiet
   **Audit & Lab** popover (90s Guided Tour, Eval Status, Reset Workspace, seed and engine status), theme toggle.
2. **Numbered view rail:** `01 Entitlement Graph`, `02 JIT Approval Desk`, `03 Connector Debugger`,
   `04 Crosswalk & Evidence`, `05 Architecture`.
3. **Security posture ledger:** one hairline-divided strip (Identities, Entitlements, Wildcard Grants, Standing
   Admins, Terminated Active, Drift Findings). Nonzero risk cells carry a 2px left severity rule and filter the
   identity list on click.
4. **Split inspector:** dense list on the left, inspector on the right with a `0..100` hairline risk gauge,
   2px square tags, and a side-by-side requested vs least-privilege policy diff.

## 5. Operator Workflows

* **Policy diff + artifacts:** every wildcard grant and JIT request renders removed (`-`) vs added (`+`)
  actions, resource scoping, and TTL expiry, with `Copy Least-Privilege IAM JSON`, `Copy AWS CLI / Terraform Scope`,
  and `Export Evidence Bundle JSON` (SHA-256 bundle hash, receipt link, framework mapping).
* **Test Custom Policy Request:** pick any principal, type any scope and TTL minutes, and watch the deterministic
  engine refuse with SOD/NIST/OWASP citations and a least-privilege replacement, or route to the bounded human gate.
* **Connector remediation copy:** `Copy Fix Command / API Check` and `Copy Evidence Summary`.
* **Keyboard:** `j` / `k` step identities, `/` focuses search (ignored while typing).

## 6. Accessibility and Viewport Floor (`FLOOR = 0`)

WCAG 2.2 AA `>= 4.5:1` text and `>= 3:1` UI contrast in light and dark; `>= 44x44px` touch targets at
`<= 768px`; zero horizontal overflow across `320x728`, `390x844`, `768x1024`, `1440x900`; zero clipped header
controls; visible `:focus-visible` rings; full `prefers-reduced-motion` support; zero console errors.
