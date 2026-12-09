"""AegisJIT FastAPI application: REST API plus the built SPA from ``frontend/dist``."""

from __future__ import annotations

import json
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Literal, Optional

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse
from pydantic import BaseModel, Field

from . import SEED, SERVICE_NAME, VERSION
from .config import EVALS_DIR, FRONTEND_DIST, Settings, get_settings
from .db import Database
from .errors import GuardrailRejection, InvalidRequestError, NotFoundError
from .profiles import get_profile, ordered_profiles
from .receipts import chain_summary, verify_chain
from .seed import ensure_seeded, seed_database, table_counts
from .services.connector_debugger import debug_connector, list_connectors
from .services.evidence_collector import export_evidence
from .services.framework_crosswalk import build_crosswalk
from .services.identity_graph import build_identities_view
from .services.jit_governor import decide_request, evaluate_request


# ------------------------------------------------------------------------------ request models
class JitEvaluateIn(BaseModel):
    request_id: Optional[str] = None
    identity_id: str
    provider: str
    target_resource: str
    requested_scope: str
    duration_hours: float
    justification: str = ""
    ticket_ref: Optional[str] = None
    tenant_id: Optional[str] = None
    token_tenant_id: Optional[str] = None
    evidence_expired: bool = False
    approver_email: Optional[str] = None


class JitDecideIn(BaseModel):
    request_id: str
    decision: Literal["approve", "deny"]
    approver_email: str = Field(min_length=3)
    note: Optional[str] = None
    approved_duration_hours: Optional[float] = None


class ConnectorDebugIn(BaseModel):
    log_id: Optional[str] = None
    connector_name: Optional[str] = None
    provider: Optional[str] = None
    http_status: Optional[int] = None
    payload: Optional[dict[str, Any]] = None


class EvidenceExportIn(BaseModel):
    profile_id: Optional[str] = None
    frameworks: Optional[list[str]] = None
    include_expired_override: bool = False


# ------------------------------------------------------------------------------ eval scorecard
def load_eval_scorecard() -> dict[str, Any]:
    latest = EVALS_DIR / "results" / "latest.json"
    if latest.exists():
        data = json.loads(latest.read_text(encoding="utf-8"))
        data.setdefault("source", "evals/results/latest.json")
        return data
    import importlib.util

    spec = importlib.util.spec_from_file_location("aegisjit_run_eval", EVALS_DIR / "run_eval.py")
    if spec is None or spec.loader is None:  # pragma: no cover
        raise HTTPException(status_code=503, detail="eval harness unavailable")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    data = module.run_suite()
    data["source"] = "computed_on_demand"
    return data


# ------------------------------------------------------------------------------ app factory
def create_app(database_url: str | None = None, frontend_dist: Path | None = None) -> FastAPI:
    settings: Settings = get_settings(database_url)
    dist = frontend_dist if frontend_dist is not None else FRONTEND_DIST

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        db = Database(settings.database_url)
        db.create_schema()
        ensure_seeded(db)
        app.state.db = db
        try:
            yield
        finally:
            db.close()

    app = FastAPI(
        title="AegisJIT API",
        version=VERSION,
        description="Agentic IAM, JIT access governance, and multi-framework GRC control plane (mock mode, zero keys).",
        lifespan=lifespan,
    )
    app.state.settings = settings
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["http://127.0.0.1:5173", "http://localhost:5173", "http://127.0.0.1:3000", "http://localhost:3000"],
        allow_methods=["GET", "POST"],
        allow_headers=["*"],
    )

    def db_of(request: Request) -> Database:
        return request.app.state.db

    @app.exception_handler(NotFoundError)
    async def _not_found(_: Request, exc: NotFoundError):
        return JSONResponse(status_code=404, content={"detail": {"error": "not_found", "message": str(exc)}})

    @app.exception_handler(InvalidRequestError)
    async def _invalid(_: Request, exc: InvalidRequestError):
        return JSONResponse(status_code=400, content={"detail": {"error": "invalid_request", "message": str(exc)}})

    @app.exception_handler(GuardrailRejection)
    async def _guardrail(_: Request, exc: GuardrailRejection):
        return JSONResponse(status_code=409, content={"detail": exc.detail})

    # -------------------------------------------------------------------------- endpoints
    @app.get("/api/health")
    def health(request: Request) -> dict[str, Any]:
        db = db_of(request)
        return {
            "status": "ok",
            "service": SERVICE_NAME,
            "version": VERSION,
            "llm_mode": settings.llm_mode,
            "db_mode": settings.db_mode,
            "seed": SEED,
            "default_profile": settings.default_profile,
            "receipt_chain": chain_summary(db),
            "counts": table_counts(db),
        }

    @app.get("/api/profiles")
    def profiles() -> dict[str, Any]:
        return {"default_profile": settings.default_profile, "profiles": ordered_profiles()}

    @app.post("/api/demo/reset")
    def demo_reset(request: Request) -> dict[str, Any]:
        return seed_database(db_of(request))

    @app.get("/api/identities")
    def identities(request: Request, profile: Optional[str] = Query(default=None)) -> dict[str, Any]:
        return build_identities_view(db_of(request), get_profile(profile, settings.default_profile))

    @app.post("/api/jit/evaluate")
    def jit_evaluate(body: JitEvaluateIn, request: Request) -> dict[str, Any]:
        return evaluate_request(db_of(request), body.model_dump())

    @app.post("/api/jit/decide")
    def jit_decide(body: JitDecideIn, request: Request) -> dict[str, Any]:
        return decide_request(db_of(request), body.model_dump())

    @app.get("/api/connectors")
    def connectors(request: Request, profile: Optional[str] = Query(default=None)) -> dict[str, Any]:
        prof = get_profile(profile, settings.default_profile)
        focus = list(prof.get("focus", {}).get("connector_ids", []))
        featured = prof.get("featured_connector_log_id")
        if featured:
            focus = [featured] + [c for c in focus if c != featured]
        return {
            "profile_id": prof["id"],
            "featured_connector_log_id": featured,
            "connectors": list_connectors(db_of(request), focus),
        }

    @app.post("/api/connectors/debug")
    def connectors_debug(body: ConnectorDebugIn, request: Request) -> dict[str, Any]:
        return debug_connector(db_of(request), body.model_dump())

    @app.get("/api/crosswalk")
    def crosswalk(request: Request, profile: Optional[str] = Query(default=None)) -> dict[str, Any]:
        return build_crosswalk(db_of(request), get_profile(profile, settings.default_profile))

    @app.post("/api/evidence/export")
    def evidence_export(body: EvidenceExportIn, request: Request) -> dict[str, Any]:
        prof = get_profile(body.profile_id, settings.default_profile)
        return export_evidence(db_of(request), prof, body.frameworks, body.include_expired_override)

    @app.get("/api/evals/latest")
    def evals_latest() -> dict[str, Any]:
        return load_eval_scorecard()

    @app.get("/api/receipts/verify")
    def receipts_verify(request: Request) -> dict[str, Any]:
        return verify_chain(db_of(request), include_receipts=True)

    @app.api_route("/api/{rest:path}", methods=["GET", "POST", "PUT", "PATCH", "DELETE"], include_in_schema=False)
    def api_not_found(rest: str):
        return JSONResponse(status_code=404, content={"detail": {"error": "not_found", "message": f"/api/{rest} is not an AegisJIT endpoint"}})

    # -------------------------------------------------------------------------- SPA
    @app.get("/{full_path:path}", include_in_schema=False)
    def spa(full_path: str):
        index = dist / "index.html"
        if not index.exists():
            return HTMLResponse(
                "<!doctype html><title>AegisJIT API</title><h1>AegisJIT API is running</h1>"
                "<p>Build the UI with <code>npm --prefix frontend run build</code> to serve it here. "
                "API docs: <a href=\"/docs\">/docs</a>, health: <a href=\"/api/health\">/api/health</a>.</p>"
            )
        if full_path:
            root = dist.resolve()
            candidate = (root / full_path).resolve()
            if candidate.is_file() and (candidate == root or root in candidate.parents):
                return FileResponse(candidate)
        return FileResponse(index)

    return app


app = create_app()
