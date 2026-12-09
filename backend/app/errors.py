"""Domain exceptions mapped to HTTP status codes by the API layer."""

from __future__ import annotations

from typing import Any


class NotFoundError(Exception):
    """Requested entity does not exist (HTTP 404)."""


class InvalidRequestError(Exception):
    """Request is well-formed JSON but semantically unusable (HTTP 400)."""


class GuardrailRejection(Exception):
    """A guardrail refused a state change (HTTP 409). Carries a JSON-safe detail payload."""

    def __init__(self, detail: dict[str, Any]):
        super().__init__(detail.get("message", "guardrail rejection"))
        self.detail = detail
