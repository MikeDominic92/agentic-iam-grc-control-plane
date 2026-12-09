#!/usr/bin/env python3
"""Derive claims.json and the README metrics block from golden/results.json (stdlib only).

claims.json is the single source for every metric shown in README.md and in the UI
(the frontend renders each claim into a `data-claim="<key>"` element whose text equals the value).

Usage:
    python scripts/sync_claims.py           # write claims.json and rewrite the README metrics block
    python scripts/sync_claims.py --check   # exit 1 on drift, write nothing
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
RESULTS = ROOT / "golden" / "results.json"
CLAIMS = ROOT / "claims.json"
README = ROOT / "README.md"

SCHEMA = "aegisjit.claims/v1"
SEED = 20261207
SOURCE = "golden/results.json"
START = "<!-- metrics:start -->"
END = "<!-- metrics:end -->"
BLOCK_RE = re.compile(re.escape(START) + r".*?" + re.escape(END), re.DOTALL)

PERCENT_METRICS = (
    "wildcard_escalation_leak_rate",
    "policy_accuracy",
    "connector_diagnosis_accuracy",
    "crosswalk_exact_match",
    "evidence_schema_validity",
    "overall_accuracy",
)
CLAIM_ORDER = ("eval_pass", "total_cases", *PERCENT_METRICS, "brier_skill_score")


def percent(value: float) -> str:
    return f"{value * 100:.2f}%"


def compute_claims(results: dict[str, Any]) -> dict[str, str]:
    """Map a golden scorecard to display strings. Pure function of the metric values."""
    claims: dict[str, str] = {
        "eval_pass": f"{int(results['passed_cases'])}/{int(results['total_cases'])}",
        "total_cases": str(int(results["total_cases"])),
    }
    for name in PERCENT_METRICS:
        claims[name] = percent(float(results[name]["value"]))
    claims["brier_skill_score"] = f"{float(results['brier_skill_score']):.4f}"
    return {key: claims[key] for key in CLAIM_ORDER}


def build_document(results: dict[str, Any]) -> dict[str, Any]:
    return {
        "schema": SCHEMA,
        "seed": int(results.get("seed", SEED)),
        "source": SOURCE,
        "suite": str(results["suite"]),
        "claims": compute_claims(results),
    }


def render_claims(doc: dict[str, Any]) -> str:
    return json.dumps(doc, indent=2, sort_keys=True, ensure_ascii=False) + "\n"


def render_block(claims: dict[str, str]) -> str:
    rows = [START, "| Claim | Value |", "| --- | --- |"]
    rows += [f"| `{key}` | {claims[key]} |" for key in CLAIM_ORDER]
    rows.append(END)
    return "\n".join(rows)


def rewrite_readme(text: str, block: str) -> str:
    if not BLOCK_RE.search(text):
        raise SystemExit(f"README.md is missing the {START} / {END} markers")
    return BLOCK_RE.sub(lambda _m: block, text, count=1)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--check", action="store_true", help="exit 1 if claims.json or README.md drifted")
    args = parser.parse_args(argv)

    if not RESULTS.is_file():
        print(f"error: {RESULTS.relative_to(ROOT)} not found; run python evals/run_eval.py first", file=sys.stderr)
        return 2
    results = json.loads(RESULTS.read_text(encoding="utf-8"))
    doc = build_document(results)
    claims_text = render_claims(doc)
    readme_text = README.read_text(encoding="utf-8")
    new_readme = rewrite_readme(readme_text, render_block(doc["claims"]))

    if args.check:
        drift = []
        if not CLAIMS.is_file() or CLAIMS.read_text(encoding="utf-8") != claims_text:
            drift.append("claims.json")
        if new_readme != readme_text:
            drift.append("README.md metrics block")
        if drift:
            print("claims drift: " + ", ".join(drift) + " (run: python scripts/sync_claims.py)")
            return 1
        print(f"claims in sync: {len(doc['claims'])} claims match {SOURCE}")
        return 0

    CLAIMS.write_text(claims_text, encoding="utf-8")
    if new_readme != readme_text:
        README.write_text(new_readme, encoding="utf-8")
    print(f"wrote claims.json and README.md metrics block ({len(doc['claims'])} claims from {SOURCE})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
