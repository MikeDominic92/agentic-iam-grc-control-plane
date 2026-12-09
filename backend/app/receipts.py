"""SHA-256 hash-chained audit receipts (genesis = 64 zeros).

receipt_hash = SHA-256(canonical_json({seq, event_type, actor, target_id,
payload_sha256, prev_hash, created_at})). Verification recomputes every
payload digest and every link from genesis to head, so editing any stored
field (payload, actor, timestamps, ordering) breaks the chain.
"""

from __future__ import annotations

from typing import Any

from .db import Database
from .util import canonical_json, iso, loads, sha256_hex, utc_now

GENESIS_HASH = "0" * 64


def compute_receipt_hash(
    *, seq: int, event_type: str, actor: str, target_id: str | None,
    payload_sha256: str, prev_hash: str, created_at: str,
) -> str:
    material = {
        "seq": seq,
        "event_type": event_type,
        "actor": actor,
        "target_id": target_id,
        "payload_sha256": payload_sha256,
        "prev_hash": prev_hash,
        "created_at": created_at,
    }
    return sha256_hex(canonical_json(material))


def serialize_receipt(row: dict[str, Any], include_payload: bool = True) -> dict[str, Any]:
    out = {
        "seq": int(row["seq"]),
        "event_type": row["event_type"],
        "actor": row["actor"],
        "target_id": row["target_id"],
        "payload_sha256": row["payload_sha256"],
        "prev_hash": row["prev_hash"],
        "receipt_hash": row["receipt_hash"],
        "created_at": row["created_at"],
    }
    if include_payload:
        out["payload"] = loads(row["payload"], {})
    return out


def append_receipt(
    db: Database, *, event_type: str, actor: str, target_id: str | None,
    payload: dict[str, Any], created_at: str | None = None,
) -> dict[str, Any]:
    with db.transaction():
        head = db.query_one("SELECT seq, receipt_hash FROM audit_receipts ORDER BY seq DESC LIMIT 1")
        seq = int(head["seq"]) + 1 if head else 1
        prev_hash = head["receipt_hash"] if head else GENESIS_HASH
        payload_text = canonical_json(payload)
        payload_sha = sha256_hex(payload_text)
        stamp = created_at or iso(utc_now())
        receipt_hash = compute_receipt_hash(
            seq=seq, event_type=event_type, actor=actor, target_id=target_id,
            payload_sha256=payload_sha, prev_hash=prev_hash, created_at=stamp,
        )
        row = {
            "seq": seq,
            "event_type": event_type,
            "actor": actor,
            "target_id": target_id,
            "payload": payload_text,
            "payload_sha256": payload_sha,
            "prev_hash": prev_hash,
            "receipt_hash": receipt_hash,
            "created_at": stamp,
        }
        db.insert("audit_receipts", row)
    return serialize_receipt(row)


def verify_chain(db: Database, include_receipts: bool = False) -> dict[str, Any]:
    rows = db.query("SELECT * FROM audit_receipts ORDER BY seq ASC")
    prev = GENESIS_HASH
    valid = True
    first_invalid_seq: int | None = None
    failure_reason: str | None = None
    for expected_seq, row in enumerate(rows, start=1):
        seq = int(row["seq"])
        recomputed_payload = sha256_hex(row["payload"])
        recomputed = compute_receipt_hash(
            seq=seq, event_type=row["event_type"], actor=row["actor"], target_id=row["target_id"],
            payload_sha256=recomputed_payload, prev_hash=prev, created_at=row["created_at"],
        )
        problem = None
        if seq != expected_seq:
            problem = "sequence gap or reorder"
        elif row["prev_hash"] != prev:
            problem = "prev_hash does not link to previous receipt"
        elif recomputed_payload != row["payload_sha256"]:
            problem = "payload digest mismatch (payload was modified)"
        elif recomputed != row["receipt_hash"]:
            problem = "receipt hash mismatch (receipt fields were modified)"
        if problem and valid:
            valid = False
            first_invalid_seq = seq
            failure_reason = problem
        prev = row["receipt_hash"]
    summary: dict[str, Any] = {
        "valid": valid,
        "count": len(rows),
        "head_hash": rows[-1]["receipt_hash"] if rows else GENESIS_HASH,
    }
    if not valid:
        summary["first_invalid_seq"] = first_invalid_seq
        summary["failure_reason"] = failure_reason
    if include_receipts:
        summary["genesis_hash"] = GENESIS_HASH
        summary["verified_at"] = iso(utc_now())
        summary["receipts"] = [serialize_receipt(r) for r in rows]
    return summary


def chain_summary(db: Database) -> dict[str, Any]:
    full = verify_chain(db)
    return {"valid": full["valid"], "count": full["count"], "head_hash": full["head_hash"]}
