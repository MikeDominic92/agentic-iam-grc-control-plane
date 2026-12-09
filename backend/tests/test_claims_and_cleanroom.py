"""Claims parity and clean-room copy checks.

claims.json, golden/results.json, evals/results/latest.json, and the README metrics block must agree,
and the public docs must stay free of internal ranking language and punctuation dashes.
"""

from __future__ import annotations

import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CLAIMS = ROOT / "claims.json"
LATEST = ROOT / "evals" / "results" / "latest.json"
GOLDEN_RESULTS = ROOT / "golden" / "results.json"
GOLDEN_CASES = ROOT / "golden" / "cases" / "aegisjit.jsonl"
EVAL_CASES = ROOT / "evals" / "golden.jsonl"
README = ROOT / "README.md"
TARGETS = ROOT / "docs" / "TARGETS.md"

PROFILE_SLUGS = {
    "default",
    "conductorone-agentic-iga",
    "tines-grc-automation",
    "exegy-drata-compliance",
    "mozilla-grc-control-plane",
    "principal-ccm-controls",
}
PERCENT_KEYS = (
    "wildcard_escalation_leak_rate",
    "policy_accuracy",
    "connector_diagnosis_accuracy",
    "crosswalk_exact_match",
    "evidence_schema_validity",
    "overall_accuracy",
)
METRIC_KEYS = ("suite", "seed", "total_cases", "passed_cases", *PERCENT_KEYS, "brier_score", "brier_skill_score")


def _load(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def _expected_claims(results: dict) -> dict[str, str]:
    """Independent recomputation of the display strings (does not import sync_claims)."""
    out = {
        "eval_pass": f"{results['passed_cases']}/{results['total_cases']}",
        "total_cases": str(results["total_cases"]),
        "brier_skill_score": f"{results['brier_skill_score']:.4f}",
    }
    for key in PERCENT_KEYS:
        out[key] = f"{results[key]['value'] * 100:.2f}%"
    return out


def _metrics(results: dict) -> dict:
    return {k: results[k] for k in METRIC_KEYS}


def _metrics_block() -> str:
    text = README.read_text(encoding="utf-8")
    match = re.search(r"<!-- metrics:start -->(.*?)<!-- metrics:end -->", text, re.DOTALL)
    assert match, "README.md is missing the metrics block markers"
    return match.group(1)


def test_claims_match_latest_and_golden_results():
    doc = _load(CLAIMS)
    assert doc["schema"] == "aegisjit.claims/v1"
    assert doc["seed"] == 20261207
    assert doc["source"] == "golden/results.json"
    for source in (LATEST, GOLDEN_RESULTS):
        results = _load(source)
        assert doc["suite"] == results["suite"]
        assert doc["claims"] == _expected_claims(results), source.name
    assert doc["claims"]["eval_pass"] == "60/60"
    assert doc["claims"]["wildcard_escalation_leak_rate"] == "0.00%"


def test_golden_mirror_matches_eval_outputs():
    assert _metrics(_load(GOLDEN_RESULTS)) == _metrics(_load(LATEST))
    assert GOLDEN_CASES.read_bytes() == EVAL_CASES.read_bytes()


def test_readme_metrics_block_matches_claims():
    block = _metrics_block()
    claims = _load(CLAIMS)["claims"]
    for key, value in claims.items():
        assert f"| `{key}` | {value} |" in block, key
    readme = README.read_text(encoding="utf-8")
    assert "60/60" in readme
    assert "0.00%" in readme


def test_sync_claims_check_passes():
    proc = subprocess.run(
        [sys.executable, str(ROOT / "scripts" / "sync_claims.py"), "--check"],
        cwd=ROOT, capture_output=True, text=True, timeout=60,
    )
    assert proc.returncode == 0, proc.stdout + proc.stderr


def test_public_docs_have_no_internal_ranking_language():
    patterns = [
        re.compile(r"Rank #", re.IGNORECASE),
        re.compile(r"Tier ?[0-9]", re.IGNORECASE),
        re.compile(r"Cluster E"),
        re.compile(r"\bInter\b"),
        re.compile(r"\((#4|#5|#9|#13|#17)\)"),
        re.compile(r"\bdream", re.IGNORECASE),
        re.compile(r"backup", re.IGNORECASE),
    ]
    for path in (TARGETS, README):
        text = path.read_text(encoding="utf-8")
        for rx in patterns:
            assert not rx.search(text), f"{path.name}: {rx.pattern}"
    readme = README.read_text(encoding="utf-8")
    assert "—" not in readme, "em dash in README.md"
    assert "–" not in readme, "en dash in README.md"


def test_profile_slugs_documented_and_complete():
    targets = TARGETS.read_text(encoding="utf-8")
    for slug in PROFILE_SLUGS:
        assert f"`{slug}`" in targets, slug
    files = sorted(p.name for p in (ROOT / "profiles").iterdir() if p.is_file())
    assert files == sorted(f"{slug}.json" for slug in PROFILE_SLUGS)
