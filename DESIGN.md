# DESIGN.md: Cryptographic Vault Monograph and Risk Ledger

AegisJIT is set like a cryptography monograph that happens to be interactive: a quiet archival page, one
cobalt accent, rules stated as numbered theorem blocks, and every hash, ARN, and policy in a monospace face
with tabular figures. The reading surface is matte. Only the command bar and its floating layers are glass.

Token source of truth: `tokens.json` (W3C DTCG 2025.10), mirrored into the frontend stylesheet one to one.

## 1. Typography

Self-hosted through `@fontsource-variable/*@5.3.1` (latin subset, `font-display: swap`). No CDN requests.

| Role | Family | Setting |
| :--- | :--- | :--- |
| Headings, folder names, control titles | Instrument Sans (`@fontsource-variable/instrument-sans`) | weight `600`, `letter-spacing: -0.02em` |
| Body, ledger rows, verdict prose | IBM Plex Sans (`@fontsource-variable/ibm-plex-sans`) | `13.5px` to `14px`, `line-height: 1.5` |
| IAM JSON, ARNs, OSCAL ids, SHA-256 digests, Terraform | Fira Code (`@fontsource-variable/fira-code`) | `12.5px`, `font-feature-settings: "liga" 0, "calt" 0`, `font-variant-numeric: tabular-nums` |

Ligatures are off in code so `=>`, `!=`, and `*:*` render exactly as typed. Headlines use one family and one
weight; emphasis comes from size, never from a second face. There are no uppercase mono kickers above
headings; small caps are reserved for theorem labels (`RULE SOD-001`) and the `COPIED` annotation.

## 2. Palettes

### Light, default: Archival Vault

| Token | Hex | Role |
| :--- | :--- | :--- |
| `--bg` | `#FAFBFA` | Page and proof canvas |
| `--rail` | `#EFF2F1` | Folder rail |
| `--surface` | `#FFFFFF` | Inspector drawer, editors, popovers |
| `--ink` | `#11181C` | Primary text |
| `--muted` | `#4F5B62` | Secondary text, metadata |
| `--rule` | `#D6DDDC` | 1px hairlines and separators |
| `--accent` | `#1B4BD6` | Vault cobalt: primary action, links, focus ring |
| `--on-accent` | `#FFFFFF` | Text on accent |
| `--proof-hl` | `#FEF08A` | Flat proof highlight (winning statement), with `#11181C` ink |
| `--deny` | `#B42318` | `EXPLICIT_DENY`, blocked rules |
| `--allow` | `#067647` | `ALLOW`, passing controls |
| `--warn` | `#9A3412` | `INDETERMINATE`, stale evidence |

### Dark: Obsidian Vault

| Token | Hex | Role |
| :--- | :--- | :--- |
| `--bg` | `#0D1114` | Page and proof canvas |
| `--rail` | `#141A1F` | Folder rail |
| `--surface` | `#1A2229` | Inspector drawer, editors, popovers |
| `--ink` | `#E6EDF3` | Primary text |
| `--muted` | `#9BA8B4` | Secondary text, metadata |
| `--rule` | `#2A353F` | 1px hairlines and separators |
| `--accent` | `#79A8FF` | Primary action, links, focus ring |
| `--on-accent` | `#0D1114` | Text on accent |
| `--proof-hl` | `#3B3414` | Flat proof highlight, with `#E6EDF3` ink |
| `--deny` | `#FCA5A5` | `EXPLICIT_DENY`, blocked rules |
| `--allow` | `#6EE7B7` | `ALLOW`, passing controls |
| `--warn` | `#FCD34D` | `INDETERMINATE`, stale evidence |

No gradients, no glow, no purple. A single accent per theme; status colors appear only on verdicts.

### 2.1 Measured contrast (WCAG 2.x relative luminance)

Computed from the hex values above with the WCAG 2.2 formula, rounded to two decimals.

| Pair | Light | Dark | Requirement |
| :--- | ---: | ---: | :--- |
| ink on bg | 17.28 | 16.05 | 4.5 text |
| ink on rail | 15.92 | 14.84 | 4.5 text |
| ink on surface | 17.93 | 13.62 | 4.5 text |
| muted on bg | 6.74 | 7.81 | 4.5 text |
| muted on rail | 6.20 | 7.23 | 4.5 text |
| muted on surface | 6.99 | 6.63 | 4.5 text |
| accent on bg (links, focus ring) | 6.69 | 8.00 | 4.5 text, 3.0 UI |
| accent on surface | 6.94 | 6.79 | 4.5 text |
| on-accent on accent (primary button) | 6.94 | 8.00 | 4.5 text |
| ink on proof-hl | 15.41 | 10.53 | 4.5 text |
| muted on proof-hl | 6.00 | 5.13 | 4.5 text |
| deny on bg | 6.34 | 9.99 | 4.5 text |
| deny on surface | 6.57 | 8.48 | 4.5 text |
| allow on bg | 5.49 | 12.44 | 4.5 text |
| allow on surface | 5.69 | 10.56 | 4.5 text |
| warn on bg | 7.04 | 13.15 | 4.5 text |
| warn on surface | 7.31 | 11.16 | 4.5 text |
| rule on bg | 1.33 | 1.52 | decorative only |
| rule on surface | 1.38 | 1.29 | decorative only |

`--rule` is a decorative separator and never the only boundary of an interactive control. Inputs and buttons
carry a `--muted` or `--accent` edge, both above 3:1 in each theme.

## 3. Layout topology

```text
+--------------+---------------------------------------------------------------+
| folder rail  |  sticky "/" command bar  (glass)        [Block Wildcard] [...] |
| 220px        +-------------------------------------------+-------------------+
|              |                                           |                   |
| Access Risk  |      68ch proof monograph canvas          |  Inspector drawer |
|  Ledger      |                                           |  (slide-over,     |
| JIT Approval |      RULE SOD-001  theorem block          |   frosted header) |
|  Desk        |      verdict, trace, least-privilege diff |                   |
| Policy and   |                                           |                   |
|  SoD Eval.   |                                           |                   |
| Connector    |                                           |                   |
|  Drift       |                                           |                   |
| OSCAL Evid.  |                                           |                   |
|  Packs       |                                           |                   |
|              |                                           |                   |
| [Audit       |                                           |                   |
|  Receipts]   |                                           |                   |
+--------------+-------------------------------------------+-------------------+
```

1. **Folder rail (pinned left, 220px, collapsible).** Workspace preset selector at the top, then five
   folders: Access Risk Ledger, JIT Approval Desk, Policy and SoD Evaluator, Connector Drift, OSCAL Evidence
   Packs. The Audit Receipts seal sits at the bottom and shows chain status and head hash. No top tab bar.
   Folder switching is instant (`0ms`); there is no cross-fade.
2. **Sticky `/` command bar.** Pressing `/` focuses the filter for identities, policies, and connectors. The
   right side holds the cobalt golden-path action `Block Wildcard *:* -> Scope 1h JIT`, `Verify Chain`,
   `Export Signed ZIP`, and the `⋯` utility popover (Reset Demo, Export State, Import State, theme).
3. **Proof monograph canvas.** Prose and ledgers are capped at `68ch`. Tables use 1px `--rule` hairlines and
   whitespace, never nested cards.
4. **Theorem blocks for SOD-001 to SOD-006.** Modeled on IACR monograph typesetting: a `2px` solid left rule
   in `--ink`, a small-caps label (`RULE SOD-001`), the invariant in body text, and the matched evidence in Fira
   Code. The winning statement gets a flat `--proof-hl` background with no border radius and no shadow.
5. **Inspector drawer (slide-over right).** Opens from any identity, rule, or connector. Shows the
   least-privilege diff (`- *:*` against the scoped replacement), the `Policy -> Sid -> matched pattern` path,
   and copyable JSON, AWS CLI, and Terraform blocks.
6. **`COPIED` margin annotation.** Copying a policy or digest prints a small-caps `COPIED` note in the right
   margin beside the copied line for 1.6s. No toast, no snackbar.
7. **Honest footer.** Plain DOM text: runs locally in your browser, synthetic seed 20261207, state persists in
   this browser profile until reset or evicted, full FastAPI + PostgreSQL 16 stack in the repo.

## 4. Material and geometry

- **Glass is chrome only.** The sticky command bar, the drawer header, and the utility popover use
  `backdrop-filter: blur(16px) saturate(170%)` (with the `-webkit-` prefix) over a tinted `--surface` at high
  alpha and a 1px top rim. Nothing else is glass: tables, editors, diffs, receipts, and theorem blocks are
  matte. No glass on glass.
- **Matte fallback.** Under `prefers-reduced-transparency: reduce`, `prefers-contrast: more`, or a browser
  without `backdrop-filter`, every glass layer switches to opaque `--surface` with `backdrop-filter: none`.
- **Chamfered corners.** Controls and panels use a `4px` chamfer (`corner-shape: bevel` with `border-radius: 4px`);
  engines without `corner-shape` render a plain 4px radius. No pills.
- **Shadows.** Light mode uses a 1px `--rule` ring and at most one low, ink-tinted shadow on floating layers.
  Dark mode uses surface steps instead of drop shadows.

## 5. Motion

- `150ms cubic-bezier(0.23, 1, 0.32, 1)` on named properties only (`translate`, `opacity`,
  `background-color`, `border-color`, `color`). Never `transition: all`.
- Drawer slide-over and popover open use the same curve. Folder switching is `0ms`.
- `:active` on buttons sinks 1px. No scale on press. Hover styles live inside
  `@media (hover: hover) and (pointer: fine)`.
- `prefers-reduced-motion: reduce` removes all motion; state changes still happen instantly.
- No pulsing status dots. A status lamp lights only for a live, mutable state.

## 6. Accessibility floor

- WCAG 2.2 AA: text at or above 4.5:1 and UI at or above 3:1 in both themes (see 2.1).
- Targets at least 24x24px on desktop and 44x44px at 768px and below.
- Verdict regions use `aria-live="polite"`; parse failures render `role="alert"`.
- Editors bind `onInput`, with `spellcheck={false}` and `autoComplete="off"`.
- The sticky command bar never covers a focused element (`scroll-margin-top` on focus targets).
- Layout uses `100svh`; zero horizontal overflow at 360x800, 390x844, and 1440x900.
