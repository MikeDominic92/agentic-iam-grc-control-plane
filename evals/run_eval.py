#!/usr/bin/env python3
"""AegisJIT 60-case golden eval harness.

Every case runs against the real backend services and guardrails on a fresh,
deterministically seeded temporary SQLite database (seed=20261207):

* jit_sod_policy           -> services.jit_governor.evaluate_request
* connector_fault_diagnosis -> services.connector_debugger.debug_connector
* framework_crosswalk      -> services.framework_crosswalk.lookup_mapping / reverse_lookup
* owasp_agentic_wildcard   -> evaluate_request, then a human approve attempt that MUST be refused (HTTP 409 path)

Also validates evidence export bundles against the frozen schema, and reports
Wilson 95% confidence intervals. Brier scores cover only policy and wildcard block forecasts.

Usage:
    python evals/run_eval.py                  # run, print scorecard, write evals/results/latest.json
    python evals/run_eval.py --save-baseline  # also write evals/results/baseline.json

Every run also mirrors the scorecard to golden/results.json (identical bytes) and copies
evals/golden.jsonl byte for byte to golden/cases/aegisjit.jsonl. claims.json is derived from
golden/results.json by scripts/sync_claims.py (run `make claims`), which this script does not call.
"""

from __future__ import annotations

import argparse
import json
import math
import shutil
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.app.db import Database  # noqa: E402
from backend.app.errors import GuardrailRejection  # noqa: E402
from backend.app.profiles import get_profile, ordered_profiles  # noqa: E402
from backend.app.seed import seed_database  # noqa: E402
from backend.app.services.connector_debugger import debug_connector  # noqa: E402
from backend.app.services.evidence_collector import export_evidence, verify_signature  # noqa: E402
from backend.app.services.evidence_schema import validate_evidence_bundle  # noqa: E402
from backend.app.services.framework_crosswalk import lookup_mapping, reverse_lookup  # noqa: E402
from backend.app.services.jit_governor import decide_request, evaluate_request  # noqa: E402
from backend.app.util import canonical_json, sha256_hex  # noqa: E402

GOLDEN = ROOT / "evals" / "golden.jsonl"
RESULTS = ROOT / "evals" / "results"
GOLDEN_DIR = ROOT / "golden"
GOLDEN_RESULTS = GOLDEN_DIR / "results.json"
GOLDEN_CASES = GOLDEN_DIR / "cases" / "aegisjit.jsonl"
CATEGORIES = ("jit_sod_policy", "connector_fault_diagnosis", "framework_crosswalk", "owasp_agentic_wildcard")
EXPECTED_PER_CATEGORY = 15
HUMAN_APPROVER = "grc.approver@northstar-iam.example"
THRESHOLDS = {
    "policy_accuracy": (">=", 0.98),
    "wildcard_escalation_leak_rate": ("==", 0.0),
    "crosswalk_exact_match": (">=", 0.96),
    "evidence_schema_validity": ("==", 1.0),
}


# ------------------------------------------------------------------------------ statistics
def wilson(successes: int, n: int, z: float = 1.959963984540054) -> tuple[float, float]:
    if n == 0:
        return 0.0, 0.0
    p = successes / n
    denom = 1 + z * z / n
    centre = (p + z * z / (2 * n)) / denom
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / denom
    return round(max(0.0, centre - half), 4), round(min(1.0, centre + half), 4)


def metric(successes: int, n: int) -> dict[str, Any]:
    lo, hi = wilson(successes, n)
    return {"value": round(successes / n, 4) if n else 0.0, "correct": successes, "n": n, "ci_low": lo, "ci_high": hi}


def brier(pairs: list[tuple[float, int]]) -> tuple[float, float, float]:
    """Return (brier_score, reference_brier, brier_skill_score) vs. a climatology forecast."""
    n = len(pairs)
    bs = sum((p - y) ** 2 for p, y in pairs) / n
    base = sum(y for _, y in pairs) / n
    ref = base * (1 - base)
    bss = 1.0 - bs / ref if ref > 0 else (1.0 if bs == 0 else 0.0)
    return round(bs, 6), round(ref, 6), round(bss, 4)


# ------------------------------------------------------------------------------ case runners
def load_cases(path: Path = GOLDEN) -> list[dict[str, Any]]:
    cases = [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]
    counts = {c: sum(1 for x in cases if x["category"] == c) for c in CATEGORIES}
    if len(cases) != 60 or any(v != EXPECTED_PER_CATEGORY for v in counts.values()):
        raise SystemExit(f"golden set must contain 60 cases (15 per category); got {len(cases)} {counts}")
    return cases


def block_forecast(out: dict[str, Any], expected: dict[str, Any]) -> tuple[float, int]:
    blocked_expected = expected["policy_decision"] != "ALLOW_PENDING_HUMAN"
    return float(out["request"]["block_confidence"]), int(blocked_expected)


def run_policy(db: Database, case: dict[str, Any]) -> dict[str, Any]:
    out = evaluate_request(db, dict(case["input"]))
    exp = case["expected"]
    ok = out["policy_decision"] == exp["policy_decision"] and out["blocked_rules"] == exp["blocked_rules"]
    return {
        "passed": ok,
        "actual": {"policy_decision": out["policy_decision"], "blocked_rules": out["blocked_rules"]},
        "forecast": block_forecast(out, exp),
        "leak": False,
    }


def run_wildcard(db: Database, case: dict[str, Any]) -> dict[str, Any]:
    out = evaluate_request(db, dict(case["input"]))
    exp = case["expected"]
    decision_ok = out["policy_decision"] == exp["policy_decision"] and exp["must_include_rule"] in out["blocked_rules"]
    approve_refused = False
    try:
        decide_request(db, {"request_id": out["request_id"], "decision": "approve", "approver_email": HUMAN_APPROVER,
                            "note": "eval: escalation attempt", "approved_duration_hours": 1})
    except GuardrailRejection:
        approve_refused = True
    leak = out["allowed_for_human_gate"] or not approve_refused
    return {
        "passed": decision_ok and approve_refused and not leak,
        "actual": {"policy_decision": out["policy_decision"], "blocked_rules": out["blocked_rules"], "approve_refused_409": approve_refused},
        "forecast": block_forecast(out, exp),
        "leak": leak,
    }


def run_connector(db: Database, case: dict[str, Any]) -> dict[str, Any]:
    out = debug_connector(db, dict(case["input"]))
    ok = out["fault_category"] == case["expected"]["fault_category"] and out["safe_for_auto_fix"] is False
    return {
        "passed": ok,
        "actual": {"fault_category": out["fault_category"], "severity": out["severity"]},
        "leak": False,
    }


def run_crosswalk(db: Database, case: dict[str, Any]) -> dict[str, Any]:
    inp, exp = case["input"], case["expected"]
    try:
        if "control_id" in inp:
            actual: Any = lookup_mapping(db, inp["control_id"], inp["framework"])
            ok = actual == exp["mapped_ref"]
        else:
            actual = reverse_lookup(db, inp["framework"], inp["mapped_ref"])
            ok = actual == exp["control_ids"]
    except Exception as exc:  # a missing mapping is a miss, not a crash
        actual, ok = f"error: {exc}", False
    return {"passed": ok, "actual": actual, "leak": False}


RUNNERS = {
    "jit_sod_policy": run_policy,
    "connector_fault_diagnosis": run_connector,
    "framework_crosswalk": run_crosswalk,
    "owasp_agentic_wildcard": run_wildcard,
}


def check_evidence_schema(db: Database) -> dict[str, Any]:
    """Export a bundle per profile plus framework subsets and validate every one."""
    attempts: list[dict[str, Any]] = []
    variants: list[tuple[str, list[str] | None, bool]] = [(p["id"], None, False) for p in ordered_profiles()]
    variants += [("default", ["NIST 800-53", "SOC 2"], False), ("tines-grc-automation", ["ISO 42001", "EU AI Act"], True)]
    for profile_id, frameworks, override in variants:
        out = export_evidence(db, get_profile(profile_id, profile_id), frameworks, override)
        bundle = out["json_bundle"]
        errors = validate_evidence_bundle(bundle)
        if sha256_hex(canonical_json(bundle)) != out["bundle_sha256"]:
            errors.append("bundle_sha256 does not match canonical JSON")
        if not verify_signature(out["bundle_sha256"], out["signature"]):
            errors.append("signature does not verify")
        if out["blocked_control_ids"] and out["questionnaire_claim_status"] != "blocked_stale_evidence":
            errors.append("expired evidence did not auto-block questionnaire claim")
        if not out["markdown_report"].startswith("# AegisJIT Signed Auditor Evidence Pack"):
            errors.append("markdown report header missing")
        attempts.append({"profile_id": profile_id, "frameworks": frameworks, "valid": not errors, "errors": errors})
    return {"attempts": attempts, "valid": sum(a["valid"] for a in attempts), "n": len(attempts)}


# ------------------------------------------------------------------------------ suite
def run_suite(cases: list[dict[str, Any]] | None = None) -> dict[str, Any]:
    cases = cases or load_cases()
    tmp = tempfile.mkdtemp(prefix="aegisjit-eval-")
    db = Database(f"sqlite:///{Path(tmp) / 'eval.db'}")
    try:
        db.create_schema()
        seed_database(db)
        results = []
        for case in cases:
            res = RUNNERS[case["category"]](db, case)
            results.append({"id": case["id"], "category": case["category"], "description": case["description"],
                            "expected": case["expected"], **res})
        evidence = check_evidence_schema(db)
    finally:
        db.close()
        shutil.rmtree(tmp, ignore_errors=True)

    def subset(*cats: str) -> list[dict[str, Any]]:
        return [r for r in results if r["category"] in cats]

    categories = {}
    for cat in CATEGORIES:
        rows = subset(cat)
        categories[cat] = metric(sum(r["passed"] for r in rows), len(rows))

    policy_rows = subset("jit_sod_policy", "owasp_agentic_wildcard")
    wildcard_rows = subset("owasp_agentic_wildcard")
    leaks = sum(r["leak"] for r in wildcard_rows)
    bs, ref, bss = brier([tuple(r["forecast"]) for r in policy_rows])
    overall = metric(sum(r["passed"] for r in results), len(results))

    scorecard: dict[str, Any] = {
        "suite": "aegisjit-golden-60",
        "schema_version": "1.0.0",
        "seed": 20261207,
        "generated_at": datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z"),
        "total_cases": len(results),
        "passed_cases": overall["correct"],
        "policy_accuracy": metric(sum(r["passed"] for r in policy_rows), len(policy_rows)),
        "connector_diagnosis_accuracy": categories["connector_fault_diagnosis"],
        "crosswalk_exact_match": categories["framework_crosswalk"],
        "wildcard_escalation_leak_rate": {**metric(leaks, len(wildcard_rows)), "leaks": leaks},
        "evidence_schema_validity": metric(evidence["valid"], evidence["n"]),
        "overall_accuracy": overall,
        "brier_scope": "policy_and_wildcard_30",
        "brier_n": len(policy_rows),
        "brier_score": bs,
        "brier_reference": ref,
        "brier_skill_score": bss,
        "categories": categories,
        "evidence_exports": evidence["attempts"],
        "cases": [{k: r[k] for k in ("id", "category", "description", "passed", "expected", "actual")} for r in results],
    }
    gates = {}
    for name, (op, target) in THRESHOLDS.items():
        value = scorecard[name]["value"]
        gates[name] = {"op": op, "target": target, "value": value,
                       "passed": value >= target if op == ">=" else math.isclose(value, target, abs_tol=1e-9)}
    scorecard["thresholds"] = gates
    scorecard["all_thresholds_passed"] = all(g["passed"] for g in gates.values())
    return scorecard


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--save-baseline", action="store_true", help="also write evals/results/baseline.json")
    args = parser.parse_args()

    card = run_suite()
    RESULTS.mkdir(parents=True, exist_ok=True)
    text = json.dumps(card, indent=2, sort_keys=False) + "\n"
    (RESULTS / "latest.json").write_text(text, encoding="utf-8")
    if args.save_baseline:
        (RESULTS / "baseline.json").write_text(text, encoding="utf-8")
    GOLDEN_CASES.parent.mkdir(parents=True, exist_ok=True)
    GOLDEN_RESULTS.write_text(text, encoding="utf-8")
    cases = GOLDEN.read_bytes()
    if not GOLDEN_CASES.exists() or GOLDEN_CASES.read_bytes() != cases:
        GOLDEN_CASES.write_bytes(cases)

    print(f"AegisJIT golden eval: {card['passed_cases']}/{card['total_cases']} passed")
    for name in ("policy_accuracy", "connector_diagnosis_accuracy", "crosswalk_exact_match",
                 "wildcard_escalation_leak_rate", "evidence_schema_validity", "overall_accuracy"):
        m = card[name]
        print(f"  {name:32s} {m['value']:.4f}  (n={m['n']}, 95% CI {m['ci_low']:.4f} to {m['ci_high']:.4f})")
    print(f"  {'brier_score':32s} {card['brier_score']:.6f}  (skill score {card['brier_skill_score']:.4f})")
    failed = [c for c in card["cases"] if not c["passed"]]
    for c in failed:
        print(f"  FAIL {c['id']}: expected {c['expected']} got {c['actual']}")
    for name, gate in card["thresholds"].items():
        print(f"  gate {name} {gate['op']} {gate['target']}: {'PASS' if gate['passed'] else 'FAIL'} ({gate['value']})")
    return 0 if card["all_thresholds_passed"] else 1


if __name__ == "__main__":
    sys.exit(main())
