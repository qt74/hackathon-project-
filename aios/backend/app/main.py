"""FastAPI application."""
from __future__ import annotations

import logging
import time
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from .config import get_settings
from .db import db_health, init_schema, recover_stale_runs
from .routers import auth, data, intel, me, ops, org, work
from .tools.registry import ApprovalRequired, NotConfigured, ToolDenied, ToolError

log = logging.getLogger("aios")
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")

API_DESCRIPTION = """\
The backend of an AI company operating system: 53 specialised agents under a
central orchestrator (the Brain), with persistent business memory, an
evidence-gated competitive intelligence engine, a content factory that stops at
every paid gate, enforced spend limits and a full audit trail.

Two things to know before reading any number this API returns:

* **`data_quality` is on everything.** `actual`, `estimate`, `target`,
  `unavailable`, or `seed_sample` (demonstration data loaded at setup — not real
  trading data). Nothing is presented as measured unless it was.
* **Nothing irreversible happens without an approval.** Spending, publishing,
  advertising, price changes, customer messages and deletions all raise an
  approval record and stop.
"""


@asynccontextmanager
async def lifespan(app: FastAPI):
    s = get_settings()
    problems = s.validate_runtime()
    if problems:
        for p in problems:
            log.error("CONFIGURATION PROBLEM: %s", p)
        if s.env == "prod":
            raise RuntimeError(f"refusing to start in prod with: {problems}")
    init_schema()
    try:
        recovered = recover_stale_runs()
        if any(recovered.values()):
            log.warning("recovered orphaned work: %s", recovered)
    except Exception as exc:  # pragma: no cover
        log.warning("stale-run recovery skipped: %s", exc)
    log.info(
        "started env=%s providers=%s scheduler=%s",
        s.env, s.configured_providers() or ["offline-only"], s.scheduler_enabled,
    )
    yield


def create_app() -> FastAPI:
    s = get_settings()
    app = FastAPI(
        title=s.app_name,
        description=API_DESCRIPTION,
        version="1.0.0",
        lifespan=lifespan,
        docs_url="/api/docs",
        redoc_url=None,
        openapi_url="/api/openapi.json",
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=s.cors_origin_list,
        allow_credentials=False,
        allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type"],
        max_age=600,
    )

    @app.middleware("http")
    async def add_headers(request: Request, call_next):
        started = time.perf_counter()
        response = await call_next(request)
        response.headers["X-Response-Time-ms"] = f"{(time.perf_counter() - started) * 1000:.1f}"
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["X-Frame-Options"] = "DENY"
        return response

    @app.exception_handler(ApprovalRequired)
    async def _approval(request: Request, exc: ApprovalRequired):
        return JSONResponse(
            status_code=status.HTTP_402_PAYMENT_REQUIRED,
            content={"error": "approval_required", "kind": exc.kind, "detail": str(exc)},
        )

    @app.exception_handler(NotConfigured)
    async def _notconf(request: Request, exc: NotConfigured):
        return JSONResponse(
            status_code=status.HTTP_501_NOT_IMPLEMENTED,
            content={"error": "not_configured", "provider": exc.provider,
                     "required_env": exc.required_env, "detail": str(exc)},
        )

    @app.exception_handler(ToolDenied)
    async def _denied(request: Request, exc: ToolDenied):
        return JSONResponse(
            status_code=status.HTTP_403_FORBIDDEN,
            content={"error": "denied", "detail": str(exc)},
        )

    @app.exception_handler(ToolError)
    async def _toolerr(request: Request, exc: ToolError):
        return JSONResponse(
            status_code=status.HTTP_400_BAD_REQUEST,
            content={"error": "tool_error", "detail": str(exc)},
        )

    @app.exception_handler(RequestValidationError)
    async def _validation(request: Request, exc: RequestValidationError):
        # pydantic puts the original exception object in ``ctx``, which is not
        # JSON-serialisable. Flatten it to its message so a bad request gets a
        # 422 with a readable reason instead of a 500.
        detail = []
        for err in exc.errors():
            row = {
                "type": err.get("type"),
                "loc": [str(x) for x in err.get("loc", [])],
                "msg": str(err.get("msg", "")),
            }
            ctx = err.get("ctx") or {}
            if "error" in ctx:
                row["reason"] = str(ctx["error"])
            detail.append(row)
        return JSONResponse(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            content={"error": "validation_error", "detail": detail},
        )

    @app.get("/api/health", tags=["system"])
    def health():
        db = db_health()
        s2 = get_settings()
        return {
            "ok": db["ok"],
            "database": db,
            "env": s2.env,
            "providers_configured": s2.configured_providers(),
            "running_offline": not s2.configured_providers(),
            "emergency_stop": s2.emergency_stop,
        }

    for r in (auth.router, org.router, work.router, intel.router, data.router,
              ops.router, me.router):
        app.include_router(r, prefix=s.api_prefix)
    return app


app = create_app()
