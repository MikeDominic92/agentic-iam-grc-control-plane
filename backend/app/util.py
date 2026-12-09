"""Small deterministic helpers: canonical JSON, SHA-256, and UTC timestamps."""

from __future__ import annotations

import hashlib
import json
from datetime import datetime, timezone
from typing import Any

# Every seeded record is stamped relative to this fixed instant so double seeds hash identically.
SEED_EPOCH = datetime(2026, 12, 7, 9, 0, 0, tzinfo=timezone.utc)


def canonical_json(obj: Any) -> str:
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False, default=str)


def sha256_hex(text: str | bytes) -> str:
    data = text.encode("utf-8") if isinstance(text, str) else text
    return hashlib.sha256(data).hexdigest()


def iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def utc_now() -> datetime:
    return datetime.now(timezone.utc).replace(microsecond=0)


def parse_iso(value: str) -> datetime:
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def loads(value: Any, default: Any = None) -> Any:
    if value is None or value == "":
        return default
    if isinstance(value, (dict, list)):
        return value
    return json.loads(value)


def num(value: Any) -> int | float | None:
    """Render whole-number floats as ints so JSON shows 2 rather than 2.0."""
    if value is None:
        return None
    f = float(value)
    return int(f) if f.is_integer() else f
