"""Ownership, blast radius, and receipt ordering across JIT and evidence operations."""

from datetime import timedelta

import pytest

from backend.app.profiles import get_profile
from backend.app.receipts import verify_chain
from backend.app.services.evidence_collector import verify_signature
from backend.app.services.identity_graph import build_identities_view
from backend.app.util import parse_iso

from .conftest import jit_payload


def test_every_agent_has_an_active_human_owner(db):
    identities = build_identities_view(db, get_profile(None))["identities"]
    active_humans = {
        identity["email"] for identity in identities
        if identity["principal_type"] == "human" and identity["status"] == "active"
    }
    agents = [identity for identity in identities if identity["principal_type"] == "ai_agent"]
    assert len(agents) == 7
    for agent in agents:
        assert agent["owner_email"], agent["id"]
        assert agent["owner_email"] in active_humans, agent["id"]


def test_seeded_blast_radius_matches_graph_summary(db):
    view = build_identities_view(db, get_profile(None))
    wildcards = sorted(
        (identity["id"], grant["permission_scope"])
        for identity in view["identities"]
        for grant in identity["entitlements"]
        if grant["is_wildcard"]
    )
    assert view["summary"]["wildcard_entitlements"] == len(wildcards) == 4
    assert wildcards == [
        ("id-ag-01", "*:*"),
        ("id-ag-02", "s3:*"),
        ("id-ag-06", "Directory.*"),
        ("id-hu-02", "iam:*"),
    ]

    drift = {
        identity["id"]: identity["entitlements"] for identity in view["identities"]
        if identity["status"] == "terminated" and identity["entitlements"]
    }
    assert view["summary"]["terminated_active_drift_count"] == len(drift) == 2
    assert set(drift) == {"id-hu-16", "id-hu-17"}
    for identity_id, grants in drift.items():
        assert all(grant["drift_flag"] for grant in grants), identity_id


def _assert_concrete_recommendation(evaluation):
    assert evaluation["policy_decision"] == "BLOCKED_WILDCARD"
    recommendation = evaluation["recommended_scope"]
    assert recommendation and recommendation.strip()
    assert "*" not in recommendation


def test_seeded_wildcard_requests_have_concrete_recommendations(db):
    requests = build_identities_view(db, get_profile(None))["jit_requests"]
    wildcards = [row for row in requests if "*" in row["requested_scope"]]
    assert wildcards
    for row in wildcards:
        _assert_concrete_recommendation(row)


@pytest.mark.parametrize("scope", ["*:*", "iam:*"])
def test_wildcard_evaluation_recommends_concrete_scope(db, client, scope):
    payload = jit_payload(identity_id="id-ag-01", requested_scope=scope)
    response = client.post("/api/jit/evaluate", json=payload)
    assert response.status_code == 200, response.text
    result = response.json()
    _assert_concrete_recommendation(result)

    requests = build_identities_view(db, get_profile(None))["jit_requests"]
    stored = next(row for row in requests if row["id"] == result["request_id"])
    assert stored["recommended_scope"] == result["recommended_scope"]


def _verified_receipts(db):
    chain = verify_chain(db, include_receipts=True)
    assert chain["valid"] is True, chain
    previous_hash = "0" * 64
    for seq, receipt in enumerate(chain["receipts"], start=1):
        assert receipt["seq"] == seq
        assert receipt["prev_hash"] == previous_hash
        previous_hash = receipt["receipt_hash"]
    return chain["receipts"]


@pytest.mark.parametrize("hours", [2, 4])
def test_jit_approval_appends_consecutive_receipts_and_bounds_expiry(db, client, hours):
    seed = _verified_receipts(db)
    response = client.post("/api/jit/evaluate", json=jit_payload(duration_hours=hours))
    assert response.status_code == 200, response.text
    evaluation = response.json()
    assert evaluation["policy_decision"] == "ALLOW_PENDING_HUMAN"
    request_id = evaluation["request_id"]
    evaluated = evaluation["receipt"]
    assert evaluated["event_type"] == "jit_evaluated"
    assert evaluated["target_id"] == request_id
    assert _verified_receipts(db) == seed + [evaluated]

    response = client.post("/api/jit/decide", json={
        "request_id": request_id,
        "decision": "approve",
        "approved_duration_hours": hours,
        "approver_email": "grc.approver@northstar-iam.example",
    })
    assert response.status_code == 200, response.text
    approval = response.json()
    assert approval["status"] == "approved"
    decided = approval["receipt"]
    assert decided["event_type"] == "jit_decision"
    assert decided["target_id"] == request_id
    assert _verified_receipts(db) == seed + [evaluated, decided]

    request = approval["request"]
    assert decided["created_at"] == request["decided_at"]
    assert decided["payload"]["expires_at"] == request["expires_at"] == approval["expires_at"]
    decided_at = parse_iso(request["decided_at"])
    expires_at = parse_iso(request["expires_at"])
    assert parse_iso(evaluated["created_at"]) <= decided_at
    assert decided_at < expires_at <= decided_at + timedelta(hours=4)
    assert expires_at - decided_at == timedelta(hours=hours)


def test_signed_evidence_appends_one_receipt_and_reset_restores_seed(db, client):
    seed = _verified_receipts(db)
    assert len(seed) == 4
    response = client.post("/api/evidence/export", json={})
    assert response.status_code == 200, response.text
    export = response.json()
    assert verify_signature(export["bundle_sha256"], export["signature"])
    receipt = export["receipt"]
    assert receipt["event_type"] == "evidence_exported"
    assert receipt["target_id"] == export["bundle_id"]
    assert receipt["payload"]["bundle_sha256"] == export["bundle_sha256"]
    assert _verified_receipts(db) == seed + [receipt]

    response = client.post("/api/demo/reset")
    assert response.status_code == 200, response.text
    assert response.json()["receipt_chain"]["count"] == 4
    assert _verified_receipts(db) == seed
