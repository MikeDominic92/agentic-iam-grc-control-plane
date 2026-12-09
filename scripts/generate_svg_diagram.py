#!/usr/bin/env python3
"""Generate the offline AegisJIT architecture diagram at docs/architecture.svg.

Stdlib only. Deterministic: the output is byte-identical on every run.
The SVG is fully standalone: no scripts, no external links, no web fonts.
Palette is derived from tokens.json (oklch values converted to sRGB hex).
"""

from __future__ import annotations

import sys
import xml.etree.ElementTree as ET
from pathlib import Path
from xml.sax.saxutils import escape

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "docs" / "architecture.svg"

W, H = 1440, 820
FONT = "Inter, -apple-system, Segoe UI, Helvetica, Arial, sans-serif"
MONO = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"

# Deep Forest-Emerald editorial palette (approximate hex of tokens.json oklch values).
C = {
    "canvas": "#f9f6f2",  # surface.canvas (warm paper)
    "card": "#fffefd",  # surface.card
    "inset": "#ecf2ee",  # surface.inset
    "ink": "#12181f",  # ink.primary
    "ink2": "#454c56",  # ink.secondary
    "muted": "#596068",  # ink.muted
    "border": "#d2d6dc",  # border.subtle
    "forest": "#0c2c1d",  # dark accent.primarySoft (deep forest)
    "forest2": "#123b28",
    "emerald": "#00683b",  # accent.primary
    "emerald_hover": "#005728",
    "emerald_soft": "#d9f0e3",  # accent.primarySoft
    "mint": "#73d590",  # dark status.passFg
    "pass_fg": "#005420",
    "pass_bg": "#dcf4e1",
    "block_fg": "#9b1721",
    "block_bg": "#ffe5e2",
    "on_accent": "#fcfdff",
}

NODES = [
    ("01", "INGEST", "Identity Graph", ["Synthetic seed 20261207", "25 identities: 18 human, 7 AI agents", "60 entitlements"]),
    ("02", "DEBUG", "Connector Debugger", ["14 sync logs triaged", "Okta, Entra ID, AWS IAM,", "Drata/SCIM"]),
    ("03", "ENFORCE", "Agentic Policy Guardrails", ["SoD rules SOD-001 to SOD-006", "Zero wildcard grants", "Terminated principals blocked"]),
    ("04", "GRANT", "JIT Governor", ["Time-boxed grants, max 4h", "Human approver gate", "Auto-revocation timer"]),
    ("05", "MAP", "Framework Crosswalk", ["15 controls: NIST 800-53, SOC 2,", "ISO 27001, ISO 42001,", "EU AI Act, OWASP Agentic"]),
    ("06", "COLLECT", "Evidence Collector", ["Signed JSON + Markdown pack", "Freshness windows enforced", "Auditor-ready export"]),
    ("07", "ATTEST", "SHA-256 Receipt Chain", ["Hash-linked audit receipts", "Genesis prev_hash: 0 x 64", "Tamper-evident verification"]),
    ("08", "OPERATE", "React Control Plane UI", ["REST API on FastAPI", "SQLite default or PostgreSQL 16", "Mock LLM mode, zero keys"]),
]

INVARIANTS = [
    "Zero wildcard grants",
    "Max 4h JIT duration",
    "No self-approval, SoD enforced",
    "Terminated principals blocked",
    "No cross-tenant token reuse",
    "Stale evidence auto-blocks claims",
    "Never auto-approve access",
]

METRICS = [
    ("Policy accuracy", "1.00"),
    ("Wildcard escalation leak rate", "0.00"),
    ("Crosswalk exact match", "1.00"),
    ("Evidence schema validity", "1.00"),
]

CARD_W, CARD_H = 300, 150
COLS_X = [60, 400, 740, 1080]
ROW_Y = [196, 404]


def text(x, y, s, size=14, fill=None, weight=400, anchor="start", family=FONT, spacing=None):
    attrs = [
        f'x="{x}"',
        f'y="{y}"',
        f'font-family="{family}"',
        f'font-size="{size}"',
        f'font-weight="{weight}"',
        f'fill="{fill or C["ink"]}"',
    ]
    if anchor != "start":
        attrs.append(f'text-anchor="{anchor}"')
    if spacing is not None:
        attrs.append(f'letter-spacing="{spacing}"')
    return f"<text {' '.join(attrs)}>{escape(s)}</text>"


def node_pos(i):
    """Snake layout: row 1 left to right, row 2 right to left."""
    if i < 4:
        return COLS_X[i], ROW_Y[0]
    return COLS_X[3 - (i - 4)], ROW_Y[1]


def build() -> str:
    o: list[str] = []
    o.append('<?xml version="1.0" encoding="UTF-8"?>')
    o.append(
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" '
        'role="img" aria-labelledby="title desc">'
    )
    o.append("<title id=\"title\">AegisJIT agentic IAM and GRC control plane architecture</title>")
    o.append(
        '<desc id="desc">Eight stage pipeline from synthetic identity graph through connector debugging, '
        "policy guardrails, JIT governance, framework crosswalk, evidence collection, SHA-256 receipt chain, "
        "and the control plane UI, with guardrail invariants and golden eval results.</desc>"
    )
    o.append("<defs>")
    o.append(
        f'<linearGradient id="hdr" x1="0" y1="0" x2="1" y2="1">'
        f'<stop offset="0" stop-color="{C["forest"]}"/><stop offset="1" stop-color="{C["forest2"]}"/></linearGradient>'
    )
    o.append(
        f'<linearGradient id="bar" x1="0" y1="0" x2="1" y2="0">'
        f'<stop offset="0" stop-color="{C["emerald_hover"]}"/><stop offset="1" stop-color="{C["emerald"]}"/></linearGradient>'
    )
    o.append(
        '<filter id="shadow" x="-10%" y="-10%" width="120%" height="130%">'
        '<feDropShadow dx="0" dy="2" stdDeviation="3" flood-color="#0c2c1d" flood-opacity="0.10"/></filter>'
    )
    o.append(
        f'<marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto">'
        f'<path d="M0,0 L10,5 L0,10 z" fill="{C["emerald"]}"/></marker>'
    )
    o.append("</defs>")

    # Canvas
    o.append(f'<rect x="0" y="0" width="{W}" height="{H}" fill="{C["canvas"]}"/>')

    # Header band
    o.append(f'<rect x="0" y="0" width="{W}" height="128" fill="url(#hdr)"/>')
    o.append(f'<rect x="0" y="128" width="{W}" height="4" fill="{C["emerald"]}"/>')
    o.append(text(60, 50, "AEGISJIT  /  AGENTIC IAM CONTROL PLANE", 13, C["mint"], 700, spacing=2.4))
    o.append(text(60, 88, "Just-in-time access governance with a provable audit trail", 30, C["on_accent"], 700))
    o.append(
        text(
            60,
            114,
            "Human and AI agent identities, SoD guardrails, multi-framework crosswalk, signed evidence, SHA-256 receipts",
            15,
            "#b3bac2",
        )
    )
    # Header badges (right)
    right = 1380
    for label in ("seed 20261207", "mock LLM mode", "PostgreSQL 16 / SQLite"):
        bw = 8 * len(label) + 24
        bx = right - bw
        right = bx - 12
        o.append(
            f'<rect x="{bx}" y="34" width="{bw}" height="26" rx="13" fill="none" stroke="{C["mint"]}" stroke-opacity="0.55"/>'
        )
        o.append(text(bx + bw // 2, 52, label, 12, C["mint"], 600, anchor="middle", family=MONO))

    # Section label
    o.append(text(60, 172, "CONTROL PLANE PIPELINE", 12, C["emerald"], 700, spacing=2))
    o.append(f'<line x1="250" y1="168" x2="1380" y2="168" stroke="{C["border"]}" stroke-width="1"/>')

    # Connectors
    for i in range(7):
        x1, y1 = node_pos(i)
        x2, y2 = node_pos(i + 1)
        if y1 == y2 and x2 > x1:
            path = f"M{x1 + CARD_W + 4},{y1 + CARD_H // 2} L{x2 - 6},{y2 + CARD_H // 2}"
        elif y1 == y2:
            path = f"M{x1 - 4},{y1 + CARD_H // 2} L{x2 + CARD_W + 6},{y2 + CARD_H // 2}"
        else:
            cx = x1 + CARD_W // 2
            path = f"M{cx},{y1 + CARD_H + 4} L{cx},{y2 - 6}"
        o.append(
            f'<path d="{path}" fill="none" stroke="{C["emerald"]}" stroke-width="2" marker-end="url(#arrow)"/>'
        )

    # Nodes
    for i, (num, stage, title, lines) in enumerate(NODES):
        x, y = node_pos(i)
        accent = i in (3, 6)  # emphasize JIT governor and receipt chain
        o.append(
            f'<rect x="{x}" y="{y}" width="{CARD_W}" height="{CARD_H}" rx="14" fill="{C["card"]}" '
            f'stroke="{C["emerald"] if accent else C["border"]}" stroke-width="{2 if accent else 1}" filter="url(#shadow)"/>'
        )
        o.append(f'<rect x="{x}" y="{y + 18}" width="4" height="{CARD_H - 36}" rx="2" fill="{C["emerald"]}"/>')
        o.append(f'<circle cx="{x + 38}" cy="{y + 34}" r="16" fill="{C["forest"]}"/>')
        o.append(text(x + 38, y + 39, num, 13, C["mint"], 700, anchor="middle", family=MONO))
        o.append(text(x + 64, y + 30, stage, 11, C["emerald"], 700, spacing=1.6))
        o.append(text(x + 64, y + 48, title, 17, C["ink"], 700))
        o.append(f'<line x1="{x + 22}" y1="{y + 64}" x2="{x + CARD_W - 22}" y2="{y + 64}" stroke="{C["inset"]}" stroke-width="2"/>')
        for j, line in enumerate(lines):
            o.append(text(x + 24, y + 88 + j * 21, line, 13.5, C["ink2"], 400))

    # Invariants panel
    px, py, pw, ph = 60, 596, 820, 196
    o.append(f'<rect x="{px}" y="{py}" width="{pw}" height="{ph}" rx="16" fill="{C["forest"]}"/>')
    o.append(text(px + 28, py + 38, "GUARDRAIL INVARIANTS", 12, C["mint"], 700, spacing=2))
    o.append(text(px + 28, py + 64, "Enforced on every grant, every run, by policy and by eval", 17, C["on_accent"], 600))
    for k, inv in enumerate(INVARIANTS):
        col, row = divmod(k, 4)
        ix = px + 28 + col * 400
        iy = py + 98 + row * 26
        o.append(f'<circle cx="{ix + 8}" cy="{iy - 5}" r="8" fill="{C["emerald"]}"/>')
        o.append(
            f'<path d="M{ix + 4},{iy - 5} L{ix + 7},{iy - 2} L{ix + 12},{iy - 8}" fill="none" '
            f'stroke="{C["on_accent"]}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>'
        )
        o.append(text(ix + 24, iy, inv, 14, "#dbe7e0", 500))

    # Golden eval proof panel
    ex, ey, ew, eh = 910, 596, 470, 196
    o.append(
        f'<rect x="{ex}" y="{ey}" width="{ew}" height="{eh}" rx="16" fill="{C["card"]}" '
        f'stroke="{C["border"]}" stroke-width="1" filter="url(#shadow)"/>'
    )
    o.append(text(ex + 26, ey + 38, "GOLDEN EVAL PROOF", 12, C["emerald"], 700, spacing=2))
    o.append(text(ex + ew - 26, ey + 40, "60/60 PASS", 20, C["pass_fg"], 800, anchor="end", family=MONO))
    tw = ew - 52
    o.append(f'<rect x="{ex + 26}" y="{ey + 52}" width="{tw}" height="10" rx="5" fill="{C["inset"]}"/>')
    o.append(f'<rect x="{ex + 26}" y="{ey + 52}" width="{tw}" height="10" rx="5" fill="url(#bar)"/>')
    for k, (label, val) in enumerate(METRICS):
        my = ey + 92 + k * 26
        o.append(text(ex + 26, my, label, 13.5, C["ink2"], 500))
        o.append(text(ex + ew - 26, my, val, 14, C["pass_fg"], 700, anchor="end", family=MONO))
        o.append(
            f'<rect x="{ex + ew - 120}" y="{my - 10}" width="50" height="16" rx="8" fill="{C["pass_bg"]}"/>'
        )
        o.append(text(ex + ew - 95, my + 2, "PASS", 10, C["pass_fg"], 700, anchor="middle", spacing=1))

    # Footer
    o.append(
        text(
            60,
            812,
            "Synthetic data only. Deterministic seed 20261207. Offline diagram: no scripts, no external assets.",
            11,
            C["muted"],
        )
    )
    o.append("</svg>")
    return "\n".join(o) + "\n"


def main() -> int:
    svg = build()
    ET.fromstring(svg.encode("utf-8"))  # validate well-formed XML
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_bytes(svg.encode("utf-8"))
    print(f"wrote {OUT.relative_to(ROOT)} ({len(svg.encode('utf-8'))} bytes, {W}x{H})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
