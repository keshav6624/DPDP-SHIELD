import logging
import time
from collections import OrderedDict, deque
from uuid import uuid4

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from starlette.exceptions import HTTPException

from . import auth, workspace
from .store import get_engine

app = FastAPI(title="DPDP Shield", version="1.0", docs_url=None, redoc_url=None, openapi_url=None)
prefix = "/api/v1"
for router in (auth.router, workspace.root, workspace.router):
    app.include_router(router, prefix=prefix)
logger = logging.getLogger("uvicorn.error")
buckets = OrderedDict()


def error(req, status, msg, fields=None):
    return JSONResponse(
        status_code=status,
        content={
            "code": {
                401: "unauthenticated",
                403: "forbidden",
                404: "not_found",
                409: "conflict",
                412: "stale",
                422: "invalid",
                429: "rate_limited",
            }.get(status, "error"),
            "message": msg,
            "fields": fields or {},
            "request_id": str(req.state.request_id),
        },
    )


@app.middleware("http")
async def guard(req: Request, next_call):
    req.state.request_id = uuid4()
    start = time.monotonic()
    res = None
    if req.method not in ("GET", "HEAD", "OPTIONS") and req.headers.get("origin") != auth.origin:
        res = error(req, 403, "The request origin could not be verified.")
    if (
        req.method not in ("GET", "HEAD")
        and req.headers.get("content-type", "").split(";")[0] != "application/json"
    ):
        res = error(req, 422, "Use an application/json request.")
    # One API process behind the local reverse proxy. Never trust forwarded client IP.
    login = req.url.path == prefix + "/login"
    key = (req.client.host if req.client else "local", login)
    bucket = buckets.setdefault(key, deque())
    buckets.move_to_end(key)
    while len(buckets) > 2048:
        buckets.popitem(last=False)
    while bucket and bucket[0] < start - 60:
        bucket.popleft()
    if len(bucket) >= (30 if login else 2400):
        res = error(req, 429, "Too many requests. Try again in a minute.")
    if res is None:
        bucket.append(start)
    if res is None:
        try:
            res = await next_call(req)
        except Exception:
            res = error(req, 500, "The operation could not be completed.")
    res.headers.update(
        {
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
            "X-Request-ID": str(req.state.request_id),
            "Referrer-Policy": "no-referrer",
        }
    )
    if auth.production:
        res.headers["Strict-Transport-Security"] = "max-age=31536000"
    template = getattr(req.scope.get("route"), "path", "unmatched")
    logger.info(
        "%s %s %s %.0fms", req.state.request_id, template, res.status_code, 1000 * (time.monotonic() - start)
    )
    return res


@app.exception_handler(HTTPException)
async def handled(req, exc):
    return error(req, exc.status_code, str(exc.detail))


@app.exception_handler(RequestValidationError)
async def invalid(req, exc):
    return error(
        req,
        422,
        "Check the highlighted fields.",
        {
            str(e["loc"][-1])[:64]: "Invalid or unsupported value."
            for e in exc.errors()
            if e["type"] != "extra_forbidden"
        },
    )


@app.exception_handler(IntegrityError)
async def conflict(req, exc):
    return error(req, 409, "The change conflicts with an existing record.")


@app.get("/health/live")
def live():
    return {"status": "live"}


@app.get("/health/ready")
def ready():
    with get_engine().connect() as db:
        db.execute(text("SELECT 1 FROM workspaces LIMIT 1"))
    return {"status": "ready"}


from . import evidence, incidents, notices, rights, scans  # noqa: E402

for domain in (
    scans.router,
    notices.router,
    notices.customer,
    rights.router,
    rights.customer,
    incidents.router,
    evidence.router,
):
    app.include_router(domain, prefix=prefix)
