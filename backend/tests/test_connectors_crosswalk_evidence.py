"""Connector debugger, framework crosswalk, stale evidence auto-block, and evidence export schema."""

from __future__ import annotations

import pytest

from backend.app.services.evidence_schema import validate_evidence_bundle
from backend.app.util import canonical_json, sha256_hex

FAULTS = {
    "conn-01": "pagination_cutoff", "conn-02": "oauth_scope_denied", "conn-03": "iam_explicit_deny",
    "conn-04": "idp_403_handoff", "conn-05": "expired_token", "conn-06": "rate_limit_429",
    "conn-07": "cross_tenant_mismatch", "conn-08": "schema_drift",
}
FRAMEWORKS = ["NIST 800-53", "SOC 2", "ISO 27001", "ISO 42001", "EU AI Act", "OWASP Agentic"]


def test_connectors_list_profile_first(client):
    body = client.get("/api/connectors?profile=conductorone-agentic-iga").json()
    assert body["profile_id"] == "conductorone-agentic-iga"
    assert len(body["connectors"]) == 14
    flags = [c["profile_relevant"] for c in body["connectors"]]
    assert flags == sorted(flags, reverse=True)  # relevant first
    featured = client.get("/api/profiles").json()["profiles"]
    feat = next(p for p in featured if p["id"] == "conductorone-agentic-iga")["featured_connector_log_id"]
    assert body["connectors"][0]["id"] == feat


@pytest.mark.parametrize("log_id,category", sorted(FAULTS.items()))
def test_seeded_connector_diagnosis(client, log_id, category):
    body = client.post("/api/connectors/debug", json={"log_id": log_id}).json()
    assert body["fault_category"] == category
    assert body["log_id"] == log_id
    assert body["safe_for_auto_fix"] is False
    assert body["human_gate_note"] == "Remediation plan generated. Live connector edits require explicit human approval."
    for key in ("connector_name", "provider", "http_status", "severity", "summary", "root_cause",
                "evidence_fields", "remediation_steps", "mapped_controls"):
        assert key in body
    assert body["remediation_steps"] and body["mapped_controls"]


def test_healthy_connectors(client):
    healthy = [c for c in client.get("/api/connectors").json()["connectors"] if c["fault_category"] == "healthy"]
    assert len(healthy) >= 3
    body = client.post("/api/connectors/debug", json={"log_id": healthy[0]["id"]}).json()
    assert body["fault_category"] == "healthy"


def test_adhoc_payload_diagnosis(client):
    body = client.post("/api/connectors/debug", json={"http_status": 429, "provider": "Okta",
                                                     "payload": {"headers": {"Retry-After": "30"}}}).json()
    assert body["fault_category"] == "rate_limit_429"
    body = client.post("/api/connectors/debug", json={"http_status": 403, "provider": "AWS IAM",
                                                     "payload": {"tenant_id": "t-a", "token_tenant_id": "t-b"}}).json()
    assert body["fault_category"] == "cross_tenant_mismatch"


def test_connector_debug_errors(client):
    assert client.post("/api/connectors/debug", json={"log_id": "conn-99"}).status_code == 404
    assert client.post("/api/connectors/debug", json={}).status_code == 400


def test_crosswalk_contract(client):
    body = client.get("/api/crosswalk?profile=exegy-drata-compliance").json()
    assert body["profile_id"] == "exegy-drata-compliance"
    assert body["frameworks"] == FRAMEWORKS
    assert body["summary"] == {
        "total_controls": 15, "passing_controls": 10, "drifting_controls": 3,
        "expired_evidence_controls": 2, "questionnaire_auto_blocked": True, "coverage_pct": 100.0,
    }
    assert len(body["controls"]) == 15
    for c in body["controls"]:
        for key in ("control_id", "title", "family", "status", "evidence_freshness", "evidence_age_days",
                    "max_freshness_days", "drata_check", "ccm_sql_check", "failing_source_ids", "crosswalk"):
            assert key in c
        assert set(c["crosswalk"]) == set(FRAMEWORKS)
        assert c["crosswalk"]["NIST 800-53"] == c["control_id"]
        assert c["ccm_sql_check"].lstrip().upper().startswith("SELECT")
        if c["status"] == "expired":
            assert c["evidence_freshness"] == "expired"
            assert c["evidence_age_days"] > c["max_freshness_days"]


def test_crosswalk_known_mappings(client):
    controls = {c["control_id"]: c for c in client.get("/api/crosswalk").json()["controls"]}
    assert controls["AC-6"]["crosswalk"] == {
        "NIST 800-53": "AC-6", "SOC 2": "CC6.3", "ISO 27001": "A.8.2", "ISO 42001": "A.6.2.4",
        "EU AI Act": "Art. 14", "OWASP Agentic": "ASI02",
    }
    assert controls["AC-6"]["status"] == "drift"
    assert "id-ag-01" in controls["AC-6"]["failing_source_ids"]


def test_evidence_export_auto_blocks_stale_claims(client):
    body = client.post("/api/evidence/export", json={"profile_id": "tines-grc-automation"}).json()
    assert body["bundle_id"].startswith("evb-")
    assert body["schema_version"] == "1.0.0"
    assert body["questionnaire_claim_status"] == "blocked_stale_evidence"
    assert sorted(body["blocked_control_ids"]) == ["AU-6", "SA-9"]
    assert body["controls_included"] == 15
    assert body["bundle_sha256"] == sha256_hex(canonical_json(body["json_bundle"]))
    assert validate_evidence_bundle(body["json_bundle"]) == []
    assert body["markdown_report"].startswith("# AegisJIT Signed Auditor Evidence Pack")
    assert body["receipt"]["event_type"] == "evidence_exported"
    assert body["receipt_chain"]["valid"] is True
    assert body["receipt_chain"]["head_hash"] == body["receipt"]["receipt_hash"]


def test_evidence_export_framework_subset(client):
    body = client.post("/api/evidence/export", json={"frameworks": ["SOC 2", "ISO 42001"]}).json()
    assert body["json_bundle"]["frameworks"] == ["SOC 2", "ISO 42001"]
    for c in body["json_bundle"]["controls"]:
        assert set(c["crosswalk"]) == {"SOC 2", "ISO 42001"}


def test_evidence_export_override_still_annotated(client):
    body = client.post("/api/evidence/export", json={"include_expired_override": True}).json()
    assert body["questionnaire_claim_status"] == "blocked_stale_evidence"
    stale = [c for c in body["json_bundle"]["controls"] if c["control_id"] in body["blocked_control_ids"]]
    assert stale and all(c["stale_evidence_attached"] is True for c in stale)


def test_evidence_export_rejects_unknown_framework(client):
    assert client.post("/api/evidence/export", json={"frameworks": ["Made Up"]}).status_code == 400


def test_schema_validator_catches_bad_bundles(client):
    good = client.post("/api/evidence/export", json={}).json()["json_bundle"]
    assert validate_evidence_bundle(good) == []
    assert validate_evidence_bundle("nope")
    broken = dict(good)
    broken.pop("controls")
    assert validate_evidence_bundle(broken)
    wrong = dict(good, schema_version="9.9.9")
    assert validate_evidence_bundle(wrong)
