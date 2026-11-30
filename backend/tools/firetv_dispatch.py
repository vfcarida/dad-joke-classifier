"""Tool 4: push the judged turn to the Fire TV through mcp-server, without blocking the response."""

import logging
import threading
import time

import httpx
from strands import tool

from contract_bridge import TvStateUpdateRequest
from tools.runtime import get_runtime

log = logging.getLogger("djc.firetv")
DISPATCH_TIMEOUT_SECONDS = 2.0

# One pooled, thread-safe client for every broadcast. Building an httpx.Client loads the CA bundle
# (~0.5 s, up to ~2 s under turn load), which alone would blow the < 1 s Fire TV sync budget.
_CLIENT: httpx.Client | None = None
_CLIENT_LOCK = threading.Lock()


def dispatch_client() -> httpx.Client:
    global _CLIENT
    with _CLIENT_LOCK:
        if _CLIENT is None:
            _CLIENT = httpx.Client(timeout=DISPATCH_TIMEOUT_SECONDS)
        return _CLIENT


def _post(url: str, body: dict, headers: dict[str, str], record: dict) -> None:
    started = time.perf_counter()
    try:
        response = dispatch_client().post(url, json=body, headers=headers)
        record.update(status_code=response.status_code, ok=response.is_success)
    except httpx.HTTPError as exc:
        record.update(ok=False, error=type(exc).__name__)
        log.warning("Fire TV dispatch failed: %s", type(exc).__name__)
    record["latency_ms"] = int((time.perf_counter() - started) * 1000)


@tool
def dispatch_firetv_broadcast_update(
    joke_judgement: dict, aws_telemetry: dict, device_payload: dict | None = None, session_id: str = ""
) -> dict:
    """Broadcast the verdict to the Fire TV via POST {MCP_SERVER_URL}/api/device/tv-state.

    The HTTP call runs on a daemon thread with a 2-second timeout, so the judge response never waits.

    Args:
        joke_judgement: JokeJudgementResult contract object.
        aws_telemetry: AwsTelemetry contract object.
        device_payload: DevicePayload contract object for the 10-foot frame.
        session_id: Show session id.
    """
    runtime = get_runtime()
    base = runtime.settings.mcp_server_url
    if not base:
        result = {"dispatched": False, "mode": "skipped", "reason": "MCP_SERVER_URL not set"}
        runtime.last_dispatch = result
        return result
    if device_payload is None:
        result = {"dispatched": False, "mode": "skipped", "reason": "device_payload missing"}
        runtime.last_dispatch = result
        return result
    update = TvStateUpdateRequest.model_validate(
        {
            "agent_response": {
                "session_id": session_id,
                "joke_judgement": joke_judgement,
                "device_payload": device_payload,
                "aws_telemetry": aws_telemetry,
            }
        }
    )
    headers = {"x-stage-key": runtime.settings.stage_key} if runtime.settings.stage_key else {}
    url = f"{base}/api/device/tv-state"
    record = {"dispatched": True, "mode": "async", "target": url, "joke_id": joke_judgement.get("joke_id")}
    runtime.last_dispatch = record
    # Drop only top-level nulls: nested nullable fields (upgraded_punchline, ...) are required keys.
    body = {k: v for k, v in update.model_dump(mode="json").items() if v is not None}
    threading.Thread(target=_post, args=(url, body, headers, record), daemon=True).start()
    return {k: v for k, v in record.items()}
