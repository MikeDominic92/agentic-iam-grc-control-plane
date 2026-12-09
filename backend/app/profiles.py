"""Declarative scenario profiles loaded from ``profiles/*.json`` (zero code forks)."""

from __future__ import annotations

import json
from functools import lru_cache
from typing import Any

from .config import DEFAULT_PROFILE_ID, PROFILES_DIR

PROFILE_ORDER = (
    "conductorone-agentic-iga",
    "tines-grc-automation",
    "exegy-drata-compliance",
    "mozilla-grc-control-plane",
    "principal-ccm-controls",
    "default",
)
REQUIRED_FIELDS = (
    "id", "name", "archetype", "target_companies", "tagline", "primary_workflow", "default_tab",
    "featured_jit_request_id", "featured_connector_log_id", "featured_frameworks", "kri_focus",
    "banner_metric", "guided_tour_highlights",
)
VALID_TABS = {"entitlements", "jit", "connectors", "crosswalk", "architecture"}


@lru_cache(maxsize=1)
def load_profiles() -> dict[str, dict[str, Any]]:
    profiles: dict[str, dict[str, Any]] = {}
    for path in sorted(PROFILES_DIR.glob("*.json")):
        data = json.loads(path.read_text(encoding="utf-8"))
        missing = [f for f in REQUIRED_FIELDS if f not in data]
        if missing:
            raise ValueError(f"profile {path.name} missing fields: {missing}")
        if data["default_tab"] not in VALID_TABS:
            raise ValueError(f"profile {path.name} has invalid default_tab")
        profiles[data["id"]] = data
    return profiles


def ordered_profiles() -> list[dict[str, Any]]:
    profiles = load_profiles()
    ordered = [profiles[p] for p in PROFILE_ORDER if p in profiles]
    ordered += [p for pid, p in profiles.items() if pid not in PROFILE_ORDER]
    return ordered


def get_profile(profile_id: str | None, default_id: str = DEFAULT_PROFILE_ID) -> dict[str, Any]:
    """Resolve a profile id. Unknown or empty ids fall back to the configured default preset."""
    profiles = load_profiles()
    if profile_id and profile_id in profiles:
        return profiles[profile_id]
    if default_id in profiles:
        return profiles[default_id]
    return profiles[DEFAULT_PROFILE_ID]
