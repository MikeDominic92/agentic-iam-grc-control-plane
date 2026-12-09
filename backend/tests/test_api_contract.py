"""Frozen REST contract: shapes and seeded values every UI tab depends on."""

from __future__ import annotations

import json
from pathlib import Path

from backend.app.receipts import verify_chain

ROOT = Path(__file__).resolve().parents[2]
PROFILE_IDS = {
    "default", "conductorone-agentic-iga", "tines-grc-automation",
    "exegy-drata-compliance", "mozilla-grc-control-plane", "principal-ccm-controls",
}
EXPECTED_COUNTS = {
    "identities": 25, "human_identities": 18, "ai_agent_identities": 7, "entitlements": 60,
    "connector_logs": 14, "framework_controls": 15, "jit_requests": 10,
}
HEX64 = set("0123456789abcdef")


def is_hex64(value: str) -> bool:
    return isinstance(value, str) and len(value) == 64 and set(value) <= HEX64


def test_health_contract(client):
    body = client.get("/api/health").json()
    assert body["status"] == "ok"
    assert body["service"] == "AegisJIT"
    assert body["version"] == "1.0.0"
    assert body["llm_mode"] == "mock"
    assert body["db_mode"] in {"sqlite", "postgresql"}
    assert body["seed"] == 20261207
    assert body["default_profile"] == "conductorone-agentic-iga"
    assert body["counts"] == EXPECTED_COUNTS
    assert body["receipt_chain"]["valid"] is True
    assert body["receipt_chain"]["count"] == 4
    assert is_hex64(body["receipt_chain"]["head_hash"])


def test_profiles_files_and_endpoint(client):
    files = {p.stem for p in (ROOT / "profiles").glob("*.json")}
    assert files == PROFILE_IDS
    body = client.get("/api/profiles").json()
    assert body["default_profile"] == "conductorone-agentic-iga"
    assert {p["id"] for p in body["profiles"]} == PROFILE_IDS
    required = {"id", "name", "archetype", "target_companies", "tagline", "primary_workflow", "default_tab",
                "featured_jit_request_id", "featured_connector_log_id", "featured_frameworks", "kri_focus",
                "banner_metric", "guided_tour_highlights"}
    for p in body["profiles"]:
        assert required <= set(p), p["id"]
        assert p["default_tab"] in {"entitlements", "jit", "connectors", "crosswalk", "architecture"}
        assert set(p["banner_metric"]) >= {"label", "value", "status"}
        assert p["banner_metric"]["status"] in {"pass", "warn", "block"}
        assert len(p["guided_tour_highlights"]) == 4
        for step in p["guided_tour_highlights"]:
            assert {"step", "title", "tab", "detail"} <= set(step)


def test_profile_featured_ids_exist(client):
    ids = client.get("/api/identities").json()
    jit_ids = {j["id"] for j in ids["jit_requests"]}
    conn_ids = {c["id"] for c in client.get("/api/connectors").json()["connectors"]}
    for p in client.get("/api/profiles").json()["profiles"]:
        assert p["featured_jit_request_id"] in jit_ids
        assert p["featured_connector_log_id"] in conn_ids


def test_demo_reset_is_deterministic(client):
    first = client.post("/api/demo/reset").json()
    client.post("/api/jit/evaluate", json={"identity_id": "id-ag-01", "provider": "AWS IAM",
                                            "target_resource": "x", "requested_scope": "*:*",
                                            "duration_hours": 1, "justification": "t"})
    second = client.post("/api/demo/reset").json()
    assert first["status"] == "reset" and first["seed"] == 20261207
    assert first["counts"] == EXPECTED_COUNTS
    assert first["receipt_chain"] == second["receipt_chain"]
    assert second["receipt_chain"]["count"] == 4


def test_identities_contract(client):
    body = client.get("/api/identities?profile=conductorone-agentic-iga").json()
    assert body["profile"]["id"] == "conductorone-agentic-iga"
    assert body["summary"] == {
        "total_identities": 25, "human_count": 18, "ai_agent_count": 7, "total_entitlements": 60,
        "wildcard_entitlements": 4, "standing_admin_count": 6, "terminated_active_drift_count": 2,
        "pending_jit_count": 6,
    }
    assert len(body["identities"]) == 25
    assert sum(len(i["entitlements"]) for i in body["identities"]) == 60
    ident_keys = {"id", "principal_type", "display_name", "email", "department", "status", "owner_email",
                  "risk_score", "mfa_enabled", "profile_relevant", "entitlements"}
    ent_keys = {"id", "provider", "resource", "permission_scope", "privilege_level", "is_standing",
                "is_wildcard", "expires_at", "drift_flag", "drift_reason"}
    for ident in body["identities"]:
        assert ident_keys <= set(ident)
        if ident["principal_type"] == "ai_agent":
            assert ident["email"].endswith(".invalid")
            assert ident["owner_email"].endswith(".example")
        else:
            assert ident["email"].endswith(".example")
        for ent in ident["entitlements"]:
            assert ent_keys <= set(ent)
    assert len(body["jit_requests"]) == 10
    jit_keys = {"id", "identity_id", "requester_name", "requester_email", "principal_type", "provider",
                "target_resource", "requested_scope", "duration_hours", "justification", "ticket_ref",
                "policy_decision", "policy_reasons", "blocked_rules", "recommended_scope", "risk_score",
                "human_status", "decided_by", "decision_note", "expires_at", "receipt_hash",
                "profile_relevant", "created_at"}
    for j in body["jit_requests"]:
        assert jit_keys <= set(j)
    assert [r["id"] for r in body["sod_rules"]] == [f"SOD-00{i}" for i in range(1, 7)]
    for r in body["sod_rules"]:
        assert {"id", "name", "severity", "framework_ref", "description"} <= set(r)


def test_identities_featured_request_first(client):
    for pid in ("conductorone-agentic-iga", "tines-grc-automation"):
        body = client.get(f"/api/identities?profile={pid}").json()
        featured = body["profile"]["featured_jit_request_id"]
        assert body["jit_requests"][0]["id"] == featured
        assert body["jit_requests"][0]["profile_relevant"] is True


def test_seeded_jit_wildcard_request_is_blocked(client):
    body = client.get("/api/identities").json()
    jit1 = next(j for j in body["jit_requests"] if j["id"] == "jit-001")
    assert jit1["policy_decision"] == "BLOCKED_WILDCARD"
    assert jit1["blocked_rules"][0] == "SOD-001"
    assert jit1["human_status"] == "blocked_auto"
    assert "*" not in jit1["recommended_scope"]


def test_unknown_profile_falls_back_to_default(client):
    body = client.get("/api/identities?profile=does-not-exist").json()
    assert body["profile"]["id"] == "conductorone-agentic-iga"


def test_unknown_api_route_is_json_404(client):
    r = client.get("/api/nope")
    assert r.status_code == 404
    assert r.json()["detail"]["error"] == "not_found"


def test_receipts_verify_endpoint(client):
    body = client.get("/api/receipts/verify").json()
    assert body["valid"] is True
    assert body["count"] == 4 == len(body["receipts"])
    assert body["genesis_hash"] == "0" * 64
    assert body["receipts"][0]["prev_hash"] == "0" * 64
    assert body["head_hash"] == body["receipts"][-1]["receipt_hash"]
    assert "verified_at" in body


def test_evals_latest_endpoint(client):
    body = client.get("/api/evals/latest").json()
    for key in ("policy_accuracy", "connector_diagnosis_accuracy", "crosswalk_exact_match",
                "wildcard_escalation_leak_rate", "evidence_schema_validity", "overall_accuracy",
                "brier_score", "brier_skill_score", "categories"):
        assert key in body
    for key in ("ci_low", "ci_high", "n"):
        assert key in body["overall_accuracy"]
    assert body["wildcard_escalation_leak_rate"]["value"] == 0.0
    assert body["overall_accuracy"]["n"] == 60


def test_spa_fallback_and_static(spa_client):
    assert "AegisJIT SPA" in spa_client.get("/").text
    assert "AegisJIT SPA" in spa_client.get("/crosswalk/deep/link").text
    assert spa_client.get("/assets/app.js").text == "console.log('ok')"
    assert spa_client.get("/api/health").json()["status"] == "ok"
    assert "AegisJIT SPA" in spa_client.get("/../../etc/passwd").text


def test_root_without_dist_explains_build(client):
    r = client.get("/")
    assert r.status_code == 200
    assert "AegisJIT API is running" in r.text


def test_chain_valid_after_mixed_activity(client, db_url):
    client.post("/api/jit/evaluate", json={"identity_id": "id-hu-04", "provider": "AWS IAM",
                                            "target_resource": "aws-account:security-tooling",
                                            "requested_scope": "securityhub:GetFindings", "duration_hours": 1,
                                            "justification": "t"})
    client.post("/api/evidence/export", json={})
    body = client.get("/api/receipts/verify").json()
    assert body["valid"] is True and body["count"] == 6
    assert json.dumps(body)  # serialisable
