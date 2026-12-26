"""
Lightweight, in-memory selective rate limiting & request guard middleware.

Design goals:
- Zero external dependencies (safe for Railway / single-worker Uvicorn).
- High limits on normal read/write endpoints so shared campus Wi-Fi (NAT),
  dashboard bursts, and solver polling are NEVER falsely blocked.
- Strict limits on heavy/sensitive endpoints (solver generation, bulk uploads,
  credential updates) to protect server RAM and prevent abuse.
"""
import time
import hashlib
from collections import defaultdict, deque
from fastapi import Request
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware

# (path_prefix, http_methods, max_requests, window_seconds)
STRICT_RULES = [
    ("/schedule/generate",              {"GET", "POST"}, 8,  60),
    ("/coordinator/schedule/generate",  {"POST"},        8,  60),
    ("/load-plan/suggest",              {"POST"},        8,  60),
    ("/coordinator/load-plan/suggest",  {"POST"},        8,  60),
    ("/faculty/upload",                 {"POST"},        12, 60),
    ("/courses/upload",                 {"POST"},        12, 60),
    ("/faculty/credentials",            {"PUT", "POST"}, 15, 60),
    ("/faculty/role",                   {"POST"},        20, 60),
    ("/super-admin/accounts",           {"POST", "PATCH", "DELETE"}, 20, 60),
]

# Generous baseline for all other endpoints (supports multiple users behind campus NAT + polling)
GENERAL_LIMIT = 360   # requests per minute per client key
GENERAL_WINDOW = 60   # seconds


def _client_key(request: Request) -> str:
    """Prefer a hash of the Bearer token (per-user) so users sharing campus Wi-Fi
    don't share a single bucket; fall back to client IP when unauthenticated."""
    auth_hdr = request.headers.get("authorization", "")
    if auth_hdr.startswith("Bearer ") and len(auth_hdr) > 20:
        digest = hashlib.sha256(auth_hdr.encode("utf-8")).hexdigest()[:16]
        return f"u:{digest}"
    xff = request.headers.get("x-forwarded-for")
    ip = xff.split(",")[0].strip() if xff else (request.client.host if request.client else "unknown")
    return f"ip:{ip}"


class SecurityAndRateLimitMiddleware(BaseHTTPMiddleware):
    def __init__(self, app):
        super().__init__(app)
        self._buckets: dict[str, deque[float]] = defaultdict(deque)
        self._last_gc = time.monotonic()

    def _hit(self, key: str, limit: int, window: int) -> tuple[bool, int]:
        now = time.monotonic()
        # Periodic cleanup so memory never grows unbounded
        if now - self._last_gc > 300:
            stale = [k for k, dq in self._buckets.items() if not dq or now - dq[-1] > 120]
            for k in stale:
                del self._buckets[k]
            self._last_gc = now

        dq = self._buckets[key]
        cutoff = now - window
        while dq and dq[0] < cutoff:
            dq.popleft()
        if len(dq) >= limit:
            retry_after = max(1, int(window - (now - dq[0])))
            return False, retry_after
        dq.append(now)
        return True, 0

    async def dispatch(self, request: Request, call_next):
        # Always allow CORS preflight & health checks
        if request.method == "OPTIONS" or request.url.path in ("/", "/health"):
            return await call_next(request)

        # Basic payload size guard (15 MB max to accommodate large Excel imports / schedules)
        cl = request.headers.get("content-length")
        if cl and cl.isdigit() and int(cl) > 15 * 1024 * 1024:
            return JSONResponse(status_code=413, content={"detail": "Request payload too large."})

        client = _client_key(request)
        path = request.url.path
        method = request.method.upper()

        # 1. Check strict endpoint rules first
        for prefix, methods, limit, window in STRICT_RULES:
            if method in methods and path.startswith(prefix):
                ok, retry = self._hit(f"strict:{prefix}:{client}", limit, window)
                if not ok:
                    return JSONResponse(
                        status_code=429,
                        headers={"Retry-After": str(retry)},
                        content={"detail": f"Too many requests. Please wait {retry}s and try again."},
                    )
                break

        # 2. General baseline protection
        ok, retry = self._hit(f"gen:{client}", GENERAL_LIMIT, GENERAL_WINDOW)
        if not ok:
            return JSONResponse(
                status_code=429,
                headers={"Retry-After": str(retry)},
                content={"detail": f"Rate limit exceeded. Please wait {retry}s and try again."},
            )

        response = await call_next(request)
        # Standard defensive security headers
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        return response
