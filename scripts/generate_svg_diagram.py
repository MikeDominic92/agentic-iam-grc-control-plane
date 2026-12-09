#!/usr/bin/env python3
"""Generate the AegisJIT architecture diagram in the vault palette.

Writes docs/architecture.svg (Archival Vault, light) and docs/architecture-dark.svg (Obsidian Vault).
Stdlib only and deterministic: identical inputs give byte-identical files. Metric values are read from
claims.json so the diagram never disagrees with the README. The SVG has no scripts and no external
references; font families are named and resolved by whatever page embeds it
(scripts/render_arch_png.mjs supplies the self-hosted WOFF2 files when rendering the PNGs).

Usage:
    python scripts/generate_svg_diagram.py                # both themes
    python scripts/generate_svg_diagram.py --theme dark   # one theme
"""

from __future__ import annotations

import argparse
import json
import sys
import xml.etree.ElementTree as ET
from pathlib import Path
from xml.sax.saxutils import escape

ROOT = Path(__file__).resolve().parent.parent
CLAIMS = ROOT / "claims.json"
OUTPUTS = {"light": ROOT / "docs" / "architecture.svg", "dark": ROOT / "docs" / "architecture-dark.svg"}

W, H = 1000, 660
HEAD = "'Instrument Sans', 'IBM Plex Sans', sans-serif"
BODY = "'IBM Plex Sans', 'Instrument Sans', sans-serif"
MONO = "'Fira Code', monospace"

PALETTES = {
    "light": {
        "bg": "#FAFBFA", "rail": "#EFF2F1", "surface": "#FFFFFF", "ink": "#11181C", "muted": "#4F5B62",
        "rule": "#D6DDDC", "accent": "#1B4BD6", "on_accent": "#FFFFFF", "proof_hl": "#FEF08A",
        "deny": "#B42318", "allow": "#067647",
    },
    "dark": {
        "bg": "#0D1114", "rail": "#141A1F", "surface": "#1A2229", "ink": "#E6EDF3", "muted": "#9BA8B4",
        "rule": "#2A353F", "accent": "#79A8FF", "on_accent": "#0D1114", "proof_hl": "#3B3414",
        "deny": "#FCA5A5", "allow": "#6EE7B7",
    },
}

# (title, detail lines). Snake order: row 1 left to right, row 2 right to left.
NODES = [
    ("Identity graph", ["25 principals, 7 AI agents", "60 entitlements, 3 IdPs"]),
    ("Connector drift", ["14 sync logs diagnosed", "never auto-fixed"]),
    ("Policy evaluator", ["AWS evaluation order", "guardrails SOD-001 to 006"]),
    ("Human approver gate", ["JIT grants capped at 4h", "HTTP 409 on any violation"]),
    ("Receipt chain", ["SHA-256 chain from genesis", "tamper evident"]),
    ("Framework crosswalk", ["15 controls, OSCAL ids", "6 frameworks"]),
    ("Signed evidence ZIP", ["Ed25519, JCS manifest", "offline verify.html"]),
    ("Two runtimes", ["browser engine, no egress", "FastAPI, SQLite or PG 16"]),
]
EMPHASIS = {2}  # the policy evaluator carries the accent border

RULES = [
    ("SOD-001", "no wildcard scope or resource"),
    ("SOD-002", "duration above 0h, at most 4h"),
    ("SOD-003", "no toxic pair, no self-approval"),
    ("SOD-004", "no terminated principal"),
    ("SOD-005", "no cross-tenant token reuse"),
    ("SOD-006", "no claim on expired evidence"),
]
CLAIM_ROWS = [
    ("Golden evals passed", "eval_pass"),
    ("Wildcard escalation leak rate", "wildcard_escalation_leak_rate"),
    ("Policy accuracy", "policy_accuracy"),
    ("Crosswalk exact match", "crosswalk_exact_match"),
    ("Brier skill score", "brier_skill_score"),
]

MARGIN = 36
CARD_W, CARD_H, GAP = 211, 104, 28
ROW_Y = (128, 268)
CHAMFER = 5


def text(x, y, s, size, fill, family=BODY, weight=400, anchor="start", spacing=None, variant=None):
    attrs = [f'x="{x}"', f'y="{y}"', f'font-family="{family}"', f'font-size="{size}"',
             f'font-weight="{weight}"', f'fill="{fill}"']
    if anchor != "start":
        attrs.append(f'text-anchor="{anchor}"')
    if spacing is not None:
        attrs.append(f'letter-spacing="{spacing}"')
    if variant:
        attrs.append(f'font-variant="{variant}"')
    return f"<text {' '.join(attrs)}>{escape(s)}</text>"


def bevel(x, y, w, h, c=CHAMFER):
    """Rectangle path with 45 degree chamfered corners (the CSS corner-shape: bevel look)."""
    return (f"M{x + c},{y} H{x + w - c} L{x + w},{y + c} V{y + h - c} L{x + w - c},{y + h} "
            f"H{x + c} L{x},{y + h - c} V{y + c} Z")


def node_pos(i):
    col = i if i < 4 else 7 - i
    return MARGIN + col * (CARD_W + GAP), ROW_Y[0 if i < 4 else 1]


def load_claims() -> dict[str, str]:
    return json.loads(CLAIMS.read_text(encoding="utf-8"))["claims"]


def build(theme: str, claims: dict[str, str]) -> str:
    c = PALETTES[theme]
    o: list[str] = ['<?xml version="1.0" encoding="UTF-8"?>']
    o.append(f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" '
             'role="img" aria-labelledby="title desc">')
    o.append('<title id="title">AegisJIT architecture</title>')
    o.append('<desc id="desc">Identity graph and connector logs feed the policy evaluator and SoD guardrails. '
             "A human approver gate issues bounded JIT grants. Every decision is written to a SHA-256 receipt "
             "chain, mapped across frameworks, and exported as a signed evidence ZIP. "
             f"Golden evals {escape(claims['eval_pass'])}, wildcard escalation leak rate "
             f"{escape(claims['wildcard_escalation_leak_rate'])}.</desc>")
    o.append("<defs>")
    o.append(f'<marker id="arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" '
             f'orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="{c["accent"]}"/></marker>')
    o.append("</defs>")
    o.append(f'<rect x="0" y="0" width="{W}" height="{H}" fill="{c["bg"]}"/>')

    # Title block
    o.append(text(MARGIN, 56, "AegisJIT", 30, c["ink"], HEAD, 600, spacing=-0.6))
    o.append(text(MARGIN, 84, "Refuse the dangerous grant, bound the safe one, receipt every decision.",
                  16, c["muted"]))
    o.append(text(W - MARGIN, 56, "seed 20261207", 14, c["muted"], MONO, anchor="end"))
    o.append(f'<line x1="{MARGIN}" y1="104" x2="{W - MARGIN}" y2="104" stroke="{c["rule"]}" stroke-width="1"/>')

    # Connectors
    for i in range(len(NODES) - 1):
        x1, y1 = node_pos(i)
        x2, y2 = node_pos(i + 1)
        mid1, mid2 = y1 + CARD_H // 2, y2 + CARD_H // 2
        if y1 == y2 and x2 > x1:
            d = f"M{x1 + CARD_W + 2},{mid1} L{x2 - 3},{mid2}"
        elif y1 == y2:
            d = f"M{x1 - 2},{mid1} L{x2 + CARD_W + 3},{mid2}"
        else:
            cx = x1 + CARD_W // 2
            d = f"M{cx},{y1 + CARD_H + 2} L{cx},{y2 - 3}"
        o.append(f'<path d="{d}" fill="none" stroke="{c["accent"]}" stroke-width="1.5" marker-end="url(#arrow)"/>')

    # Stage cards
    for i, (title, lines) in enumerate(NODES):
        x, y = node_pos(i)
        strong = i in EMPHASIS
        o.append(f'<path d="{bevel(x, y, CARD_W, CARD_H)}" fill="{c["surface"]}" '
                 f'stroke="{c["accent"] if strong else c["rule"]}" stroke-width="{2 if strong else 1}"/>')
        o.append(text(x + 18, y + 34, title, 17.5, c["accent"] if strong else c["ink"], HEAD, 600, spacing=-0.36))
        for k, line in enumerate(lines):
            o.append(text(x + 18, y + 62 + k * 22, line, 13.5, c["muted"]))

    # Theorem blocks: guardrail invariants
    ty = 416
    o.append(text(MARGIN, ty, "Guardrail invariants", 18, c["ink"], HEAD, 600, spacing=-0.36))
    for k, (rule_id, claim) in enumerate(RULES):
        col, row = divmod(k, 3)
        bx = MARGIN + col * 276
        by = ty + 22 + row * 52
        o.append(f'<rect x="{bx}" y="{by}" width="2" height="40" fill="{c["ink"]}"/>')
        o.append(text(bx + 14, by + 15, f"Rule {rule_id}", 13, c["muted"], BODY, 600,
                      spacing=0.5, variant="all-small-caps"))
        o.append(text(bx + 14, by + 35, claim, 14.5, c["ink"]))

    # Proof ledger from claims.json
    px = 640
    pw = W - MARGIN - px
    o.append(text(px, ty, "Proof ledger", 18, c["ink"], HEAD, 600, spacing=-0.36))
    o.append(text(px + pw, ty, "claims.json", 13, c["muted"], MONO, anchor="end"))
    for k, (label, key) in enumerate(CLAIM_ROWS):
        ry = ty + 22 + k * 30
        o.append(f'<line x1="{px}" y1="{ry}" x2="{px + pw}" y2="{ry}" stroke="{c["rule"]}" stroke-width="1"/>')
        if key == "wildcard_escalation_leak_rate":
            o.append(f'<rect x="{px + pw - 66}" y="{ry + 5}" width="66" height="21" fill="{c["proof_hl"]}"/>')
        o.append(text(px, ry + 21, label, 14.5, c["ink"]))
        o.append(text(px + pw - 6, ry + 21, claims[key], 14, c["ink"], MONO, 500, anchor="end"))

    o.append(text(MARGIN, H - 22, "Synthetic data only. RFC 2606 domains. Values generated from golden/results.json.",
                  13, c["muted"]))
    o.append("</svg>")
    return "\n".join(o) + "\n"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--theme", choices=("light", "dark", "both"), default="both")
    args = parser.parse_args(argv)
    claims = load_claims()
    themes = ("light", "dark") if args.theme == "both" else (args.theme,)
    for theme in themes:
        svg = build(theme, claims)
        ET.fromstring(svg.encode("utf-8"))  # well-formed XML or raise
        out = OUTPUTS[theme]
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_bytes(svg.encode("utf-8"))
        print(f"wrote {out.relative_to(ROOT)} ({len(svg.encode('utf-8'))} bytes, {W}x{H}, {theme})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
