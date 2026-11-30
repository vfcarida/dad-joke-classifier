"""FastAPI HTTP server for local development and the Judge Control Center (no login walls).

Run from the repo root (any Python 3.12; re-runs under backend/.venv if needed):
    python backend/server.py
or:
    uv run --project backend uvicorn server:app --app-dir backend --port 8080
"""

import hmac
import logging
import os
import sys
import threading
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent))

if __name__ == "__main__":
    from venv_bootstrap import ensure_backend_env

    ensure_backend_env()  # `python backend/server.py` re-runs under backend/.venv when deps are missing

from config import BACKEND_DIR, Settings, load_env_file  # noqa: E402

load_env_file(BACKEND_DIR / ".env.local")

from fastapi import Body, Depends, FastAPI, Header, Query, Request  # noqa: E402
from fastapi.exceptions import RequestValidationError  # noqa: E402
from fastapi.middleware.cors import CORSMiddleware  # noqa: E402
from fastapi.responses import JSONResponse  # noqa: E402
from pydantic import ValidationError  # noqa: E402

from agent import format_validation_error, get_engine, prepare_raw_request  # noqa: E402
from contract_bridge import CONTRACT_VERSION, SEED, OnlineFeedbackRequest  # noqa: E402
from memory.session import normalize_session_id  # noqa: E402

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
log = logging.getLogger("djc.server")


@asynccontextmanager
async def lifespan(_: FastAPI):
    engine = get_engine()
    if not engine.settings.stage_key:
        log.warning("STAGE_KEY is not set: POST /invocations and /ml/feedback are open (local dev only)")
    threading.Thread(target=engine.warm_up, name="djc-ml-warmup", daemon=True).start()
    yield


class StageKeyRejected(Exception):
    pass


def require_stage_key(x_stage_key: str | None = Header(default=None)) -> None:
    """Write routes (Bedrock spend, online learning) need the shared stage key once STAGE_KEY is set."""
    expected = get_engine().settings.stage_key
    if expected and not hmac.compare_digest((x_stage_key or "").encode("utf-8"), expected.encode("utf-8")):
        raise StageKeyRejected


app = FastAPI(title="Dad Joke Classifier Backend", version=CONTRACT_VERSION, lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=list(Settings.from_env().cors_origins),
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "x-stage-key"],
)


def _error(status: int, code: str, message: str) -> JSONResponse:
    return JSONResponse(status_code=status, content={"error_code": code, "message": message[:300]})


@app.exception_handler(ValidationError)
async def _pydantic_error(_: Request, exc: ValidationError) -> JSONResponse:
    return JSONResponse(status_code=422, content=format_validation_error(exc))


@app.exception_handler(RequestValidationError)
async def _request_error(_: Request, exc: RequestValidationError) -> JSONResponse:
    return _error(422, "INVALID_REQUEST", str(exc.errors()[:1]))


@app.exception_handler(StageKeyRejected)
async def _stage_key_rejected(_: Request, __: StageKeyRejected) -> JSONResponse:
    return _error(401, "UNAUTHORIZED", "missing or invalid x-stage-key")


@app.exception_handler(Exception)
async def _unexpected(_: Request, exc: Exception) -> JSONResponse:
    log.exception("unhandled error")
    return _error(500, "INTERNAL_ERROR", type(exc).__name__)


@app.get("/health")
def health() -> dict[str, Any]:
    engine = get_engine()
    s = engine.settings
    return {
        "status": "ok",
        "contract_version": CONTRACT_VERSION,
        "embedding_model_id": engine.classifier.active_model_id,
        "offline": s.offline,
        "demo_offline_fallback": s.demo_offline_fallback,
        "guardrail_configured": bool(s.guardrail_id),
        "agentcore_memory_configured": bool(s.memory_id),
        "memory_provider": engine.memory.memory_provider,
    }


@app.post("/invocations", dependencies=[Depends(require_stage_key)])
def invocations(payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    return get_engine().handle_invocation(payload)


@app.post("/ml/feedback", dependencies=[Depends(require_stage_key)])
def ml_feedback(payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    request = OnlineFeedbackRequest.model_validate(prepare_raw_request(payload))
    return get_engine().feedback(request).model_dump(mode="json")


@app.get("/ml/stats")
def ml_stats() -> dict[str, Any]:
    return get_engine().classifier.stats().model_dump(mode="json")


@app.get("/scenarios")
def scenarios() -> dict[str, Any]:
    return {
        "demo_session": SEED["demo_session"],
        "demo_scenarios": SEED["demo_scenarios"],
        "keynote_sample": SEED["keynote_sample"],
        "acoustic_presets": SEED["acoustic_presets"],
    }


@app.get("/leaderboard")
def leaderboard(session_id: str | None = Query(default=None)) -> list[dict[str, Any]]:
    engine = get_engine()
    session = normalize_session_id(session_id) if session_id else engine.memory.latest_session_id
    return [entry.model_dump(mode="json") for entry in engine.memory.leaderboard(session)]


@app.get("/telemetry/latest", response_model=None)
def telemetry_latest() -> dict[str, Any] | JSONResponse:
    latest = get_engine().latest_response
    if latest is None:
        return _error(404, "NO_TURN_YET", "No turn has been judged yet.")
    return latest.model_dump(mode="json")


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host=os.environ.get("HOST", "127.0.0.1"), port=int(os.environ.get("PORT", "8080")))
