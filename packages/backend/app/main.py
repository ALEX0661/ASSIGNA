from dotenv import load_dotenv
load_dotenv()

import logging
import os

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from google.api_core.exceptions import GoogleAPICallError, RetryError

from app.core import firebase          # initialises Firebase on import
from app.core.firebase import load_all_caches, get_cache_status
from app.core.security import SecurityAndRateLimitMiddleware

logger = logging.getLogger("uvicorn.error")

from app.routers import (
    health,
    faculty,
    courses,
    schedule,
    settings,
    overrides,
    analytics,
    block_config,
    role_management,
    coordinator,
    queue,
    approval,
    tours,
    manual_plans,
    departments,
    super_admin,
    load_plan,
    activity,
)

_DISABLE_DOCS = os.getenv("DISABLE_DOCS", "").strip().lower() in ("1", "true", "yes")
app = FastAPI(
    title="ASSIGNA API",
    version="1.0.0",
    docs_url=None if _DISABLE_DOCS else "/docs",
    redoc_url=None if _DISABLE_DOCS else "/redoc",
    openapi_url=None if _DISABLE_DOCS else "/openapi.json",
)

_DEFAULT_ORIGINS = [
    "http://localhost:5173",
    "http://localhost:4173",
    "https://gcassigna.web.app",
    "https://gcassigna.firebaseapp.com",
    "https://p01--assigna-api--9fpg4p7zwf2x.code.run",
]
_EXTRA_ORIGINS = [
    o.strip().rstrip("/")
    for o in os.getenv("CORS_ORIGINS", "").split(",")
    if o.strip()
]
ALLOWED_ORIGINS = list(dict.fromkeys(_DEFAULT_ORIGINS + _EXTRA_ORIGINS))

app.add_middleware(SecurityAndRateLimitMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    """Return structured JSON (and CORS headers for allowed origins) on unexpected errors."""
    if isinstance(exc, (GoogleAPICallError, RetryError)):
        status_code = 503
        detail = "Database temporarily unavailable or quota exceeded. Please try again in a moment."
        logger.warning(f"Firestore error on {request.method} {request.url.path}: {exc}")
    else:
        status_code = 500
        detail = "Internal server error."
        logger.exception(f"Unhandled error on {request.method} {request.url.path}: {exc}")

    headers = {}
    origin = request.headers.get("origin")
    if origin in ALLOWED_ORIGINS:
        headers["Access-Control-Allow-Origin"] = origin
        headers["Access-Control-Allow-Credentials"] = "true"
        headers["Vary"] = "Origin"

    return JSONResponse(status_code=status_code, content={"detail": detail}, headers=headers)

@app.on_event("startup")
def on_startup():
    """Warm all Firestore caches on boot so the first solve is fast.

    load_all_caches() never raises — each cache fails independently and
    falls back to its last known-good disk snapshot rather than crashing
    the app. Log the outcome so a degraded boot (serving stale data) is
    visible instead of silent.
    """
    load_all_caches()
    status = get_cache_status()
    fallback = [name for name, state in status.items() if state == "fallback"]
    if fallback:
        logger.warning(
            f"Startup cache warm degraded — running on stale disk snapshots for: {', '.join(fallback)}. "
            f"Check Firestore quota/connectivity."
        )
    else:
        logger.info("Startup cache warm complete — all caches loaded live from Firestore.")


app.include_router(health.router,            tags=["Health"])
app.include_router(faculty.router,           prefix="/faculty",       tags=["Faculty"])
app.include_router(courses.router,           prefix="/courses",       tags=["Courses"])
app.include_router(schedule.router,          prefix="/schedule",      tags=["Schedule"])
app.include_router(settings.router,          prefix="/settings",      tags=["Settings"])
app.include_router(overrides.router,         prefix="/overrides",     tags=["Overrides"])
app.include_router(analytics.router,         prefix="/analytics",     tags=["Analytics"])
app.include_router(block_config.router,      prefix="/block-config",  tags=["Block Config"])
app.include_router(role_management.router,   tags=["Role Management"])
app.include_router(coordinator.router,       prefix="/coordinator",   tags=["Coordinator"])
app.include_router(queue.router,             prefix="/queue",         tags=["Queue"])
app.include_router(approval.router,          prefix="/approval",      tags=["Approval"])
app.include_router(tours.router,             prefix="/tours",         tags=["Tours"])
app.include_router(manual_plans.router,      prefix="/manual-plans",  tags=["Manual Plans"])
app.include_router(departments.router,       prefix="/departments",   tags=["Departments"])
app.include_router(super_admin.router,       prefix="/super-admin",   tags=["Super Admin"])
app.include_router(load_plan.router,         prefix="/load-plan",     tags=["Load Plan"])
app.include_router(activity.router,          prefix="/activity",      tags=["Activity"])