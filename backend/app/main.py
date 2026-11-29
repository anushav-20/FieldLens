import json
import logging
import time

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text

from app.core.config import settings
from app.core.db import engine
from app.routers import auth, personal, reference


class CloudJsonFormatter(logging.Formatter):
    """One JSON object per line, in the shape Google Cloud Logging parses (severity, message, httpRequest)."""

    def format(self, record):
        entry = {"severity": record.levelname, "message": record.getMessage(), "logger": record.name}
        if hasattr(record, "http"):
            entry["httpRequest"] = record.http
        return json.dumps(entry)


handler = logging.StreamHandler()
handler.setFormatter(CloudJsonFormatter() if settings.log_format == "json"
                     else logging.Formatter("%(asctime)s %(levelname)s %(name)s %(message)s"))
logging.basicConfig(level=logging.INFO, handlers=[handler], force=True)
log = logging.getLogger("fieldlens")

app = FastAPI(title="FieldLens API",
              description="Mobile-first political & climate intelligence for policy staff on the move.", version="1.0.0")
app.add_middleware(CORSMiddleware, allow_origins=settings.cors_origins, allow_credentials=False,
                   allow_methods=["GET", "POST", "PUT", "DELETE"], allow_headers=["Authorization", "Content-Type"])


@app.middleware("http")
async def request_logging(request: Request, call_next):
    start = time.perf_counter()
    response = await call_next(request)
    ms = (time.perf_counter() - start) * 1000
    response.headers["X-Content-Type-Options"] = "nosniff"
    # Latency in structured logs feeds a log-based metric / alert in Google Cloud Monitoring.
    log.log(logging.WARNING if ms > 1000 or response.status_code >= 500 else logging.INFO,
            "%s %s %s %.0fms", request.method, request.url.path, response.status_code, ms,
            extra={"http": {"requestMethod": request.method, "requestUrl": request.url.path,
                            "status": response.status_code, "latency": f"{ms / 1000:.3f}s"}})
    return response


for r in (auth.router, reference.router, personal.router):
    app.include_router(r)


@app.get("/api/health", tags=["ops"])
def health():
    """Used by Cloud Run and an uptime check in Google Cloud Monitoring."""
    with engine.connect() as conn:
        conn.execute(text("SELECT 1"))
    return {"status": "ok"}
