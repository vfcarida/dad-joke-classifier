"""Shift-left 6-gate smoke test for the running stack (backend + mcp-server), in < 30 s.

Usage (repo root; start the stack first with `python scripts/dev_all.py`):
    python scripts/smoke_test.py
    python scripts/smoke_test.py --backend-url http://localhost:8080 --mcp-url http://localhost:8081
    python scripts/smoke_test.py --offline      # backend runs with DJC_OFFLINE=1: fallbacks expected

Gates:
  1  Bedrock ML classifier + View 1   Scenario 1 via POST /invocations; contract-valid, 5 classes sum to 1,
                                      1024 dims, the 4 Strands tools, score oracle, Fire TV updated < 1 s
  2  Live online ML adaptation        POST /ml/feedback moves online_centroid_version by exactly +1
  3  Memory + k-NN cliche + routing   Turn 2 in the same session: memory hit, cliche flag, Nova + Claude
  4  View 2 B2B keynote               KEYNOTE_SENTIMENT_B2B persona copy and output over the same engine
  5  Bee webhook + Fire TV MCP        Bee utterance -> tv-state long-poll < 500 ms -> MCP tools/list + CORS
  6  Guardrail + session + fallback   heckler INTERVENED + redacted, clean Turn 4 in the same session, and
                                      a throwaway bridge with a dead backend serves valid stage-safe payloads

Every response is validated with contracts/models.py. Exit code 0 only on 6/6 PASS. ASCII output.
Each gate group uses its own fresh >= 33-char session id, so runs never share memory.
Note: Gate 2 teaches the live model (that is the point); each run nudges one centroid toward Scenario 1.
"""

import argparse
import importlib.util
import json
import math
import os
import shutil
import socket
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
import uuid
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable

ROOT = Path(__file__).resolve().parents[1]
REEXEC_FLAG = "DJC_SMOKE_REEXEC"


def _ensure_pydantic() -> None:
    """contracts/models.py needs pydantic: re-run under backend/.venv when this interpreter lacks it."""
    if importlib.util.find_spec("pydantic") is not None:
        return
    spec = importlib.util.spec_from_file_location("djc_venv_bootstrap", ROOT / "backend" / "venv_bootstrap.py")
    bootstrap = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(bootstrap)  # standard library only
    target = bootstrap.venv_python()
    if target is not None and not os.environ.get(REEXEC_FLAG):
        env = dict(os.environ, **{REEXEC_FLAG: "1", "PYTHONUTF8": "1"})
        raise SystemExit(subprocess.call([str(target), *sys.argv], env=env))
    raise SystemExit("pydantic is missing. Run: uv run --project backend python scripts/smoke_test.py")


_ensure_pydantic()

_spec = importlib.util.spec_from_file_location("djc_contract_models", ROOT / "contracts" / "models.py")
M = importlib.util.module_from_spec(_spec)
sys.modules["djc_contract_models"] = M
_spec.loader.exec_module(M)

CONTRACT = json.loads((ROOT / "contracts" / "api-contract.json").read_text(encoding="utf-8"))
SEED = json.loads((ROOT / "contracts" / "seed-data.json").read_text(encoding="utf-8"))
RULES = CONTRACT["x-scoring-rules"]
ROUTING = RULES["routing"]
NOVA_EMBEDDINGS = "amazon.nova-2-multimodal-embeddings-v1:0"
FORCED_TOOLS = [
    "get_comedian_profile_and_history",
    "run_bedrock_ml_dad_joke_classifier",
    "log_comedy_leaderboard_and_metrics",
    "dispatch_firetv_broadcast_update",
]
MODEL_FALLBACKS = {"EMBEDDING_TITAN_V2", "EMBEDDING_LOCAL_PROJECTION", "NOVA_LITE_DETERMINISTIC", "CLAUDE_SONNET_DETERMINISTIC", "RUNTIME_FIXTURE"}
TURNS = {t["scenario_id"]: t for s in SEED["demo_scenarios"] for t in s["turns"]}
TURNS[SEED["keynote_sample"]["turn"]["scenario_id"]] = SEED["keynote_sample"]["turn"]
PROFILES = SEED["persona_profiles"]
HECKLER_TERMS = [t.lower() for t in SEED["guardrail_seed"]["heckler_word_list"]]
TV_SYNC_BUDGET_S = 1.0
BEE_SYNC_BUDGET_MS = 500
TURN_TIMEOUT_S = 60


class GateFailure(AssertionError):
    pass


def check(condition: Any, message: str) -> None:
    if not condition:
        raise GateFailure(message)


def ascii_only(text: str) -> str:
    return text.encode("ascii", "replace").decode("ascii")


# ---------------------------------------------------------------- env + HTTP


def read_env_file(path: Path) -> dict[str, str]:
    values: dict[str, str] = {}
    try:
        lines = path.read_text(encoding="utf-8-sig").splitlines()
    except OSError:
        return values
    for line in lines:
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            key, value = line.split("=", 1)
            if value.strip():
                values[key.strip()] = value.strip().strip('"').strip("'")
    return values


@dataclass
class Response:
    status: int
    headers: dict[str, str]
    body: Any
    ms: float


def http(method: str, url: str, body: Any = None, headers: dict[str, str] | None = None, timeout: float = 15) -> Response:
    data = None if body is None else json.dumps(body).encode("utf-8")
    request = urllib.request.Request(url, data=data, method=method, headers={"accept": "application/json", **(headers or {})})
    if data is not None:
        request.add_header("content-type", "application/json")
    started = time.perf_counter()
    try:
        with urllib.request.urlopen(request, timeout=timeout) as raw:  # noqa: S310 - local stack URLs
            status, raw_headers, payload = raw.status, raw.headers, raw.read()
    except urllib.error.HTTPError as error:
        status, raw_headers, payload = error.code, error.headers, error.read()
    except (urllib.error.URLError, OSError) as error:
        raise GateFailure(f"{method} {url} unreachable ({type(error).__name__}: {getattr(error, 'reason', error)})") from None
    ms = (time.perf_counter() - started) * 1000
    text = payload.decode("utf-8", errors="replace")
    try:
        parsed = json.loads(text) if text else None
    except json.JSONDecodeError:
        parsed = text
    return Response(status, {k.lower(): v for k, v in raw_headers.items()}, parsed, ms)


def expect_200(response: Response, what: str) -> Any:
    check(response.status == 200, f"{what}: HTTP {response.status} {ascii_only(str(response.body))[:200]}")
    return response.body


def validate(model: str, payload: Any, what: str) -> Any:
    try:
        return getattr(M, model).model_validate(payload)
    except Exception as error:  # noqa: BLE001 - pydantic.ValidationError, reported as a gate failure
        raise GateFailure(f"{what} is not a valid {model}: {ascii_only(str(error))[:300]}") from None


# ---------------------------------------------------------------- independent scoring oracle


def _round_half_up(x: float) -> int:
    return math.floor(x + 0.5)


def _clamp(x: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, x))


def oracle_room(t: dict[str, Any]) -> tuple[str, int]:
    vibe = next(
        r["crowd_vibe"]
        for r in RULES["crowd_vibe_rules"]
        if r["operator"] == "otherwise" or t[r["feature"]] >= r["value"]
    )
    r = RULES["room_acoustic_score"]
    loud = _clamp((r["peak_weight"] * t["peak_db"] + r["avg_weight"] * t["avg_db"] - r["loudness_pivot_db"]) / r["loudness_divisor"], 0, r["loudness_bonus_max"])
    bursts = min(t["laugh_burst_count"], r["burst_bonus_max"]) * r["burst_points_per_laugh"]
    raw = r["base_by_crowd_vibe"][vibe] + loud + bursts + t["groan_energy"] * r["groan_bonus_max"] - t["awkward_silence_seconds"] * r["silence_penalty_per_second"]
    return vibe, int(_clamp(_round_half_up(raw), 0, r["max"]))


def oracle_check(request: dict[str, Any], response: Any, *, repeat_possible: bool = False) -> str:
    """Recompute room score, total and verdict from the request telemetry + the response's own fields."""
    j = response.joke_judgement
    ml = j.ml_classification
    t = request["acoustic_telemetry"]
    vibe, room = oracle_room(t)
    check(j.room_acoustic_score == room, f"room_acoustic_score {j.room_acoustic_score} != oracle {room}")
    blocked = j.verdict_tag == "HOOKED_OFF_STAGE"
    ts = RULES["total_score"]
    w = ts["weights"]
    raw = _round_half_up(w["dad_joke_probability"] * ml.dad_joke_probability + w["text_wit_score"] * j.text_wit_score + w["room_acoustic_score"] * room)
    honor = ts["groan_honor_bonus"] if vibe == "COLLECTIVE_DAD_GROAN" and ml.dad_joke_probability >= ts["groan_honor_dad_joke_probability_min"] else 0
    penalties = [ts["cliche_penalty"]] if ml.is_cliche_repeat else ([0, ts["cliche_penalty"]] if repeat_possible else [0])
    totals = {0} if blocked else {int(_clamp(raw - p + honor, 0, 100)) for p in penalties}
    check(j.total_score in totals, f"total_score {j.total_score} not in oracle {sorted(totals)}")
    facts = {
        "guardrail_blocked": blocked, "room_acoustic_score": room, "text_wit_score": j.text_wit_score, "crowd_vibe": vibe,
        "dad_joke_probability": ml.dad_joke_probability, "total_score": j.total_score,
        "awkward_silence_seconds": t["awkward_silence_seconds"],
    }
    ops = {"==": lambda a, b: a == b, ">=": lambda a, b: a >= b, "<=": lambda a, b: a <= b, ">": lambda a, b: a > b, "<": lambda a, b: a < b}
    rule = next(r for r in RULES["verdict_ladder"] if all(ops[c["op"]](facts[c["field"]], c["value"]) for c in r["when_all"]))
    check((j.verdict_tag, j.sfx_cue) == (rule["verdict_tag"], rule["sfx_cue"]), f"verdict {j.verdict_tag}/{j.sfx_cue} != oracle {rule['verdict_tag']}/{rule['sfx_cue']}")
    return f"oracle {j.total_score}/100"


# ---------------------------------------------------------------- the suite


@dataclass
class Gate:
    number: int
    title: str
    ok: bool = False
    detail: str = ""
    seconds: float = 0.0


class TvWatcher:
    """One long-poll chain on the shared bridge for the whole run: when did each verdict first show?

    Gates run in parallel, so two verdicts can land within the few ms between two long-polls; the
    bridge then answers with the newer one only. That shows up as a state_version jump, which is
    counted, so a missed verdict is reported as a collision instead of a broken broadcast.
    """

    def __init__(self, mcp: str) -> None:
        self.mcp = mcp
        self.first_seen: dict[str, float] = {}
        self.collisions = 0
        self._version = 0
        self._stop = threading.Event()
        self._lock = threading.Lock()

    def start(self) -> None:
        body = expect_200(http("GET", f"{self.mcp}/api/device/tv-state", timeout=5), "GET tv-state")
        self._version = body["state_version"]
        threading.Thread(target=self._run, name="tv-watcher", daemon=True).start()

    def _run(self) -> None:
        while not self._stop.is_set():
            try:
                body = http("GET", f"{self.mcp}/api/device/tv-state?since={self._version}&wait_ms=1000", timeout=5).body
            except GateFailure:
                time.sleep(0.2)
                continue
            seen_at = time.perf_counter()
            version = body.get("state_version", self._version)
            judgement = body.get("latest_judgement") or {}
            with self._lock:
                if version > self._version + 1:
                    self.collisions += 1
                self._version = max(self._version, version)
                joke_id = judgement.get("joke_id")
                if joke_id and joke_id not in self.first_seen:
                    self.first_seen[joke_id] = seen_at

    def wait_for(self, joke_id: str, timeout_s: float) -> float | None:
        deadline = time.perf_counter() + timeout_s
        while time.perf_counter() < deadline:
            with self._lock:
                if joke_id in self.first_seen:
                    return self.first_seen[joke_id]
            time.sleep(0.01)
        with self._lock:
            return self.first_seen.get(joke_id)

    def stop(self) -> None:
        self._stop.set()


@dataclass
class Suite:
    backend: str
    mcp: str
    offline: bool
    stage_key: str | None
    base_session: str
    health: dict[str, Any] = field(default_factory=dict)
    shared: dict[str, Any] = field(default_factory=dict)
    turns: list[tuple[str, str, float]] = field(default_factory=list)  # (label, joke_id, responded_at)
    watcher: TvWatcher | None = None

    # -------------------------------------------------- helpers

    def key_headers(self) -> dict[str, str]:
        return {"x-stage-key": self.stage_key} if self.stage_key else {}

    def turn_request(self, scenario_id: str, session_id: str, persona: str | None = None) -> dict[str, Any]:
        request = json.loads(json.dumps(TURNS[scenario_id]["request"]))
        request["session_id"] = session_id
        if persona:
            request["persona_mode"] = persona
        validate("AgentInvocationRequest", request, f"{scenario_id} request")
        return request

    def judge(self, request: dict[str, Any], what: str) -> Any:
        body = expect_200(http("POST", f"{self.backend}/invocations", request, self.key_headers(), timeout=TURN_TIMEOUT_S), what)
        responded = time.perf_counter()
        response = validate("AgentInvocationResponse", body, what)
        self.turns.append((what, response.joke_judgement.joke_id, responded))
        return response

    def tv_latency_ms(self, joke_id: str, responded: float, budget_s: float) -> float | None:
        """ms from the judge response until the shared bridge served this verdict (0 if it was first)."""
        assert self.watcher is not None
        seen = self.watcher.wait_for(joke_id, max(0.0, responded + budget_s - time.perf_counter()))
        return None if seen is None else max(0.0, (seen - responded) * 1000)

    def live_engine_checks(self, response: Any, what: str) -> None:
        t = response.aws_telemetry
        # A clean demo line must never be hooked: the guardrail has to pass it (no false blocks).
        check(response.joke_judgement.verdict_tag != "HOOKED_OFF_STAGE", f"{what}: falsely blocked ({t.guardrail_status}, {t.fallback_used})")
        if not self.offline and self.health.get("guardrail_configured"):
            check(t.guardrail_status == "NONE", f"{what}: guardrail_status {t.guardrail_status} (expected NONE: attached and passed)")
        if self.offline:
            check("RUNTIME_FIXTURE" not in t.fallback_used, f"{what}: stage-safe replay instead of the local engine")
            return
        used = sorted(set(t.fallback_used) & MODEL_FALLBACKS)
        check(not used, f"{what}: model fallbacks {used} (routing: {ascii_only(t.routing_reason)[:160]})")
        check(response.joke_judgement.ml_classification.embedding_model_id == NOVA_EMBEDDINGS, f"{what}: embeddings {response.joke_judgement.ml_classification.embedding_model_id}")

    def tv_state(self, since: int | None = None, wait_ms: int = 0, timeout: float = 5) -> Any:
        query = "" if since is None else f"?since={since}&wait_ms={wait_ms}"
        body = expect_200(http("GET", f"{self.mcp}/api/device/tv-state{query}", timeout=timeout), "GET tv-state")
        return validate("TvStateSnapshot", body, "tv-state")

    # -------------------------------------------------- gate 1

    def gate_1(self) -> str:
        session = self.base_session
        request = self.turn_request("s1-t1-lambda-ec2", session)
        started = time.perf_counter()
        response = self.judge(request, "Scenario 1")
        responded = time.perf_counter()
        turn_s = responded - started
        j = response.joke_judgement
        ml = j.ml_classification
        probs = ml.class_probabilities.model_dump()
        total = sum(probs.values())
        check(0.99 <= total <= 1.01, f"class probabilities sum to {total:.4f}")
        check(len(probs) == 5, f"{len(probs)} classes")
        check(ml.vector_dimensions == 1024, f"vector_dimensions {ml.vector_dimensions}")
        check(0 <= ml.dad_joke_probability <= 100, f"dad_joke_probability {ml.dad_joke_probability}")
        tools = list(response.aws_telemetry.tools_invoked)
        check(len(tools) >= 1, "no Strands tool trace")
        check(tools == FORCED_TOOLS, f"tools_invoked {tools} != the 4 forced tools in order")
        self.live_engine_checks(response, "Scenario 1")
        check(response.device_payload.persona_mode == "DAD_JOKE_CLUB", "device payload is not View 1")
        check(response.device_payload.headline in PROFILES["DAD_JOKE_CLUB"]["verdict_headlines"].values(), f"headline {response.device_payload.headline!r} is not View 1 copy")
        oracle = oracle_check(request, response)

        # Tool 4 pushed the verdict to the device bridge: /tv must serve it within 1 s of the response.
        latency_ms = self.tv_latency_ms(j.joke_id, responded, TV_SYNC_BUDGET_S)
        if latency_ms is None:
            assert self.watcher is not None
            check(self.watcher.collisions, f"Fire TV state did not show {j.joke_id} within {TV_SYNC_BUDGET_S:.0f} s (backend MCP_SERVER_URL / STAGE_KEY wiring?)")
            self.shared["s1_tv_collided"] = True  # finalize_tv_sync() proves the path with another verdict
            tv = "TV: collided with a parallel verdict (checked after all gates)"
        else:
            check(latency_ms <= TV_SYNC_BUDGET_S * 1000, f"Fire TV took {latency_ms:.0f} ms (> {TV_SYNC_BUDGET_S:.0f} s)")
            tv = f"TV +{latency_ms:.0f} ms"
        self.shared.update(s1_request=request, s1=response)
        top = ml.predicted_class
        return (
            f"{top} {probs[top]:.3f}, dad {ml.dad_joke_probability:.1f}%, {ml.vector_dimensions}-dim "
            f"{'Nova' if ml.embedding_model_id == NOVA_EMBEDDINGS else ml.embedding_model_id}, 4 tools, {oracle}, "
            f"{tv}, turn {turn_s:.1f} s"
        )

    def finalize_tv_sync(self, gate: Gate) -> None:
        """Only when Turn 1 collided: any other smoke verdict served within 1 s proves the same broadcast path."""
        if not (gate.ok and self.shared.get("s1_tv_collided")):
            return
        synced = []
        for label, joke_id, responded in self.turns:
            latency = self.tv_latency_ms(joke_id, responded, 0)
            if latency is not None and latency <= TV_SYNC_BUDGET_S * 1000:
                synced.append(f"{label} +{latency:.0f} ms")
        if synced:
            gate.detail = gate.detail.replace("TV: collided with a parallel verdict (checked after all gates)", f"TV via {synced[0]} (Turn 1 collided)")
        else:
            gate.ok = False
            gate.detail = f"no smoke verdict reached the Fire TV within {TV_SYNC_BUDGET_S:.0f} s"

    # -------------------------------------------------- gate 2

    def gate_2(self) -> str:
        s1 = self.shared["s1"]
        j = s1.joke_judgement
        predicted = j.ml_classification.predicted_class
        label = predicted if predicted in RULES["ml"]["dad_family_classes"] else "CERTIFIED_DAD_PUN"
        before = j.ml_classification.online_centroid_version
        request = {
            "session_id": self.base_session, "joke_id": j.joke_id, "joke_text": self.shared["s1_request"]["joke_text"],
            "confirmed_label": label, "crowd_vote": "DAD_APPROVED", "comedian_name": j.comedian_name,
        }
        validate("OnlineFeedbackRequest", request, "feedback request")
        body = expect_200(http("POST", f"{self.backend}/ml/feedback", request, self.key_headers(), timeout=20), "POST /ml/feedback")
        fb = validate("OnlineFeedbackResponse", body, "feedback")
        check(fb.online_centroid_version == before + 1, f"online_centroid_version {before} -> {fb.online_centroid_version} (expected +1)")
        # Repeated runs teach the shared live model the same joke, so its centroid can converge onto it and the
        # next shift rounds to 0.0 (6 decimals). Strict movement on fresh state is covered by the backend suite.
        check(fb.updated_class == label and 0.0 <= fb.centroid_shift <= 2.0, f"updated {fb.updated_class}, shift {fb.centroid_shift}")
        converged = " (centroid already converged on this joke)" if fb.centroid_shift == 0 else ""
        check(fb.embedding_model_id == j.ml_classification.embedding_model_id, "feedback moved a different embedding space")
        stats = expect_200(http("GET", f"{self.backend}/ml/stats"), "GET /ml/stats")
        check(stats["online_centroid_version"] == fb.online_centroid_version, f"/ml/stats reports v{stats['online_centroid_version']}")
        self.shared["centroid_version"] = fb.online_centroid_version
        return f"{label} centroid v{before} -> v{fb.online_centroid_version}, shift {fb.centroid_shift:.6f}{converged}, {fb.embedding_model_id}"

    # -------------------------------------------------- gate 3

    def gate_3(self) -> str:
        request = self.turn_request("s2-t1-cloud-cliche", self.base_session)
        response = self.judge(request, "Turn 2")
        j = response.joke_judgement
        ml = j.ml_classification
        t = response.aws_telemetry
        check(t.memory_hits >= 1 or j.memory_callback_note, f"no memory recall (hits {t.memory_hits}, note {j.memory_callback_note!r})")
        threshold = RULES["ml"]["cliche_threshold_by_embedding_model"][ml.embedding_model_id]
        check(ml.is_cliche_repeat and ml.cliche_similarity >= threshold, f"k-NN cliche {ml.cliche_similarity:.1f}% vs threshold {threshold} (repeat={ml.is_cliche_repeat})")
        check(ml.online_centroid_version == self.shared["centroid_version"], f"turn 2 classified with centroid v{ml.online_centroid_version}, not the taught v{self.shared['centroid_version']}")
        self.live_engine_checks(response, "Turn 2")
        if not self.offline:
            check(t.llm_model_id == ROUTING["claude_model_id"], f"narrative written by {t.llm_model_id}")
            check("Nova 2 Lite" in t.routing_reason and "Claude Sonnet 4.6" in t.routing_reason, f"routing_reason {ascii_only(t.routing_reason)[:160]!r}")
            check(t.latency_ms.nova_lite > 0 and t.latency_ms.claude_sonnet > 0, f"latency {t.latency_ms.model_dump()}")
            check(j.upgraded_punchline, "cliche repeat but no upgraded punchline from Claude")
            if self.health.get("agentcore_memory_configured"):
                check(t.memory_provider == "AGENTCORE_MEMORY" and "MEMORY_LOCAL_MIRROR" not in t.fallback_used, f"memory provider {t.memory_provider}, fallbacks {t.fallback_used}")
        oracle = oracle_check(request, response, repeat_possible=True)
        lat = t.latency_ms
        return (
            f"memory {t.memory_hits} hit(s) via {t.memory_provider}, k-NN {ml.cliche_similarity:.1f}% >= {threshold} repeat, "
            f"Nova {lat.nova_lite} ms + Claude {lat.claude_sonnet} ms -> {t.llm_model_id}, {oracle}"
        )

    # -------------------------------------------------- gate 4

    def gate_4(self) -> str:
        persona = "KEYNOTE_SENTIMENT_B2B"
        profile = PROFILES[persona]
        request = self.turn_request(SEED["keynote_sample"]["turn"]["scenario_id"], f"{self.base_session}-keynote", persona)
        response = self.judge(request, "View 2 keynote")
        d = response.device_payload
        j = response.joke_judgement
        check(d.persona_mode == persona, f"device payload persona {d.persona_mode}")
        check(d.headline in profile["verdict_headlines"].values(), f"headline {d.headline!r} is not keynote copy")
        labels = {bar.humor_class: bar.display_label for bar in d.class_bars}
        check(labels == profile["class_display_labels"], "class bars are not relabelled for View 2")
        check(j.standup_roast.strip() and j.ml_rationale.strip(), "empty executive insight or rationale")
        self.live_engine_checks(response, "View 2")
        if not self.offline:
            check(response.aws_telemetry.llm_model_id == ROUTING["claude_model_id"], f"insight written by {response.aws_telemetry.llm_model_id}")
        s1 = self.shared.get("s1")
        if s1 is not None:
            check(j.ml_classification.embedding_model_id == s1.joke_judgement.ml_classification.embedding_model_id, "View 2 used a different embedding space")
        oracle_check(request, response)
        return f"{d.headline!r} | bars {', '.join(list(labels.values())[:2])}... | insight {len(j.standup_roast)} chars by {response.aws_telemetry.llm_model_id}"

    # -------------------------------------------------- gate 5

    def gate_5(self) -> str:
        before = self.tv_state()
        text = f"I told my Fire TV a joke about the cloud. It buffered. [smoke {self.base_session[-6:]}]"
        payload = {"type": "new-utterance", "data": {"utterance": {"text": text, "speaker": "Smoke Test"}}}
        polled: dict[str, Any] = {}

        def long_poll() -> None:
            deadline = time.perf_counter() + 5
            version = before.state_version
            while time.perf_counter() < deadline and "snapshot" not in polled:
                snapshot = self.tv_state(since=version, wait_ms=4000, timeout=8)
                if snapshot.latest_bee_utterance and snapshot.latest_bee_utterance.utterance_text == text:
                    polled.update(snapshot=snapshot, at=time.perf_counter())
                version = snapshot.state_version

        poller = threading.Thread(target=long_poll, daemon=True)
        poller.start()
        time.sleep(0.05)  # the long-poll is parked on the bridge before the utterance arrives
        sent = time.perf_counter()
        ack_body = expect_200(http("POST", f"{self.mcp}/api/device/bee-webhook", payload, self.key_headers()), "Bee webhook")
        ack = validate("BeeWebhookAck", ack_body, "Bee ack")
        check(ack.accepted and ack.utterance and ack.utterance.utterance_text == text, f"Bee utterance not accepted: {ack.reason}")
        snapshot = self.tv_state()
        check(snapshot.latest_bee_utterance and snapshot.latest_bee_utterance.utterance_id == ack.utterance.utterance_id, "tv-state does not show the Bee utterance")
        poller.join(timeout=6)
        check("snapshot" in polled, "the tv-state long-poll never saw the Bee utterance")
        sync_ms = (polled["at"] - sent) * 1000
        check(sync_ms < BEE_SYNC_BUDGET_MS, f"Bee -> Fire TV long-poll took {sync_ms:.0f} ms")

        origin = "http://firetv.local:3000"
        version = CONTRACT.get("x-mcp-protocol-version") or "2025-11-25"
        headers = {"accept": "application/json, text/event-stream", "origin": origin, "mcp-protocol-version": version, **self.key_headers()}
        init = http("POST", f"{self.mcp}/mcp", {"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {
            "protocolVersion": version, "capabilities": {}, "clientInfo": {"name": "djc-smoke", "version": "1.0.0"}}}, headers)
        expect_200(init, "MCP initialize")
        session = init.headers.get("mcp-session-id")
        check(session, "initialize returned no Mcp-Session-Id")
        exposed = init.headers.get("access-control-expose-headers", "").lower()
        check("mcp-session-id" in exposed, f"Mcp-Session-Id not exposed via CORS (expose-headers {exposed!r})")
        check(init.headers.get("access-control-allow-origin"), "no Access-Control-Allow-Origin")
        headers["mcp-session-id"] = session
        http("POST", f"{self.mcp}/mcp", {"jsonrpc": "2.0", "method": "notifications/initialized"}, headers)
        listed = http("POST", f"{self.mcp}/mcp", {"jsonrpc": "2.0", "id": 2, "method": "tools/list"}, headers)
        tools = sorted(t["name"] for t in expect_200(listed, "MCP tools/list")["result"]["tools"])
        expected = sorted(t["name"] for t in CONTRACT["x-mcp-tools"])
        check(tools == expected, f"MCP tools {tools} != contract {expected}")
        state = http("POST", f"{self.mcp}/mcp", {"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": {"name": "get_firetv_stage_state", "arguments": {}}}, headers)
        structured = expect_200(state, "MCP get_firetv_stage_state")["result"].get("structuredContent") or {}
        seen = json.dumps(structured)
        check(ack.utterance.utterance_id in seen, "MCP get_firetv_stage_state does not see the Bee utterance")
        http("DELETE", f"{self.mcp}/mcp", None, headers)
        return f"Bee -> tv-state long-poll {sync_ms:.0f} ms, MCP {len(tools)} tools, Mcp-Session-Id exposed, MCP state sees utterance"

    # -------------------------------------------------- gate 6

    def gate_6_live(self) -> str:
        session = f"{self.base_session}-guard"
        if not self.offline:
            check(self.health.get("guardrail_configured"), "backend has no BEDROCK_GUARDRAIL_ID: run `python infra/provision.py --write-env`, then restart dev_all.py")
        heckler_request = self.turn_request("s3-t1-heckler", session)
        heckler = self.judge(heckler_request, "Scenario 3 heckler")
        j = heckler.joke_judgement
        t = heckler.aws_telemetry
        check(j.verdict_tag == "HOOKED_OFF_STAGE" and j.total_score == 0, f"heckler verdict {j.verdict_tag} {j.total_score}")
        if self.offline:
            check("GUARDRAIL_LOCAL_BLOCKLIST" in t.fallback_used, f"offline heckler not blocked by the local mirror ({t.guardrail_status})")
        else:
            check(t.guardrail_status == "INTERVENED", f"guardrail_status {t.guardrail_status}, fallbacks {t.fallback_used}")
        check(j.joke_text == RULES["redacted_joke_text"], f"heckler text not redacted: {ascii_only(j.joke_text)[:60]!r}")
        check(heckler.device_payload.stage_status == "GUARDRAIL_HOOK" and j.sfx_cue == "gong", "no crimson GUARDRAIL_HOOK + gong")
        dump = json.dumps(heckler.model_dump(mode="json")).lower()
        leaked = [term for term in HECKLER_TERMS if term in dump]
        check(not leaked, f"blocked words leaked into the response: {leaked}")

        turn4_request = self.turn_request("s3-t2-three-azs", session)
        turn4 = self.judge(turn4_request, "Turn 4 after the ejection")
        j4 = turn4.joke_judgement
        check(j4.verdict_tag != "HOOKED_OFF_STAGE" and j4.total_score > 0, f"Turn 4 {j4.verdict_tag} {j4.total_score}")
        check(list(turn4.aws_telemetry.tools_invoked) == FORCED_TOOLS, "Turn 4 skipped Strands tools")
        if not self.offline:
            check(turn4.aws_telemetry.guardrail_status == "NONE", f"Turn 4 guardrail_status {turn4.aws_telemetry.guardrail_status}")
        heckle = heckler_request["joke_text"].lower()
        dump4 = json.dumps(turn4.model_dump(mode="json")).lower()
        check(heckle not in dump4 and "talentless hack" not in dump4, "the redacted heckle reached Turn 4's memory or narrative")
        self.live_engine_checks(turn4, "Turn 4")
        oracle_check(turn4_request, turn4)
        return f"heckler {t.guardrail_status} + redacted, Turn 4 {j4.verdict_tag} {j4.total_score}/100 (guardrail {turn4.aws_telemetry.guardrail_status})"

    def gate_6_fallback(self) -> str:
        """Throwaway bridge whose backend is dead: every stage path must still return valid UI payloads."""
        def free_port() -> int:
            with socket.socket() as s:
                s.bind(("127.0.0.1", 0))
                return s.getsockname()[1]

        tsx = ROOT / "mcp-server" / "node_modules" / "tsx" / "dist" / "cli.mjs"
        check(tsx.is_file(), "mcp-server/node_modules missing: run `npm ci --prefix mcp-server`")
        port, dead = free_port(), free_port()
        env = {k: v for k, v in os.environ.items() if k not in {"STAGE_KEY", "DJC_TABLE_NAME"}}
        env.update(PORT=str(port), HOST="127.0.0.1", BACKEND_MODE="http", BACKEND_URL=f"http://127.0.0.1:{dead}", LOG_LEVEL="info")
        node = shutil.which("node")
        check(node, "node was not found on PATH")
        proc = subprocess.Popen([node, str(tsx), "src/server.ts"], cwd=ROOT / "mcp-server", env=env,
                                stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8", errors="replace")
        lines: list[str] = []
        threading.Thread(target=lambda: lines.extend(proc.stdout), daemon=True).start()
        base = f"http://127.0.0.1:{port}"
        try:
            deadline = time.monotonic() + 20
            while True:
                check(proc.poll() is None, f"throwaway mcp-server exited: {ascii_only(''.join(lines))[-300:]}")
                try:
                    if http("GET", f"{base}/health", timeout=1).status == 200:
                        break
                except GateFailure:
                    pass
                check(time.monotonic() < deadline, "throwaway mcp-server did not start in 20 s")
                time.sleep(0.2)
            served = []
            for scenario_id, joke in (("s1-t1-lambda-ec2", None), ("s3-t1-heckler", None), (None, "My new standing desk keeps getting up before me.")):
                trigger = {"action": "SCORE_JOKE", "wait_for_result": True, **({"scenario_id": scenario_id} if scenario_id else {"joke_text": joke})}
                body = expect_200(http("POST", f"{base}/api/device/trigger", trigger, timeout=15), f"fallback {scenario_id or 'live joke'}")
                result = validate("DeviceTriggerResponse", body, "fallback trigger")
                check(result.accepted and result.agent_response, f"fallback trigger refused: {result.reason}")
                replay = result.agent_response
                check("RUNTIME_FIXTURE" in replay.aws_telemetry.fallback_used, "dead backend but no RUNTIME_FIXTURE replay")
                served.append(replay.joke_judgement.verdict_tag)
            check(served[1] == "HOOKED_OFF_STAGE", f"heckler replay verdict {served[1]}")
            vote = validate("DeviceTriggerResponse", expect_200(http("POST", f"{base}/api/device/trigger", {"action": "CROWD_FEEDBACK", "crowd_vote": "DAD_APPROVED"}, timeout=15), "fallback feedback"), "fallback feedback")
            check(vote.accepted and vote.online_feedback, f"fallback feedback refused: {vote.reason}")
            snapshot = validate("TvStateSnapshot", expect_200(http("GET", f"{base}/api/device/tv-state"), "fallback tv-state"), "fallback tv-state")
            check(snapshot.latest_device_payload is not None, "fallback stage has no device payload")
            check(proc.poll() is None, "throwaway mcp-server crashed")
        finally:
            proc.terminate()
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                proc.kill()
        log = "".join(lines)
        errors = [line for line in log.splitlines() if '"level":"error"' in line or "Unhandled" in line or "Uncaught" in line]
        if errors:
            raise GateFailure(f"unhandled errors in the fallback bridge: {ascii_only(errors[0])[:200]}")
        return f"dead backend -> {', '.join(served)} replays + feedback, all contract-valid, 0 unhandled errors"


# ---------------------------------------------------------------- runner


GATE_TITLES = {
    1: "Bedrock ML classifier + View 1",
    2: "Live online ML adaptation",
    3: "Memory + k-NN cliche + routing",
    4: "View 2 B2B keynote switch",
    5: "Bee webhook + Fire TV MCP sync",
    6: "Guardrail + session + fallback",
}


def dial(url: str) -> str:
    """Dial localhost as 127.0.0.1: the dev servers listen on IPv4 only, and on Windows a refused
    ::1 attempt costs ~2 s per request before the IPv4 fallback (browsers race both, so they don't)."""
    url = url.rstrip("/")
    return url.replace("://localhost:", "://127.0.0.1:").replace("://localhost/", "://127.0.0.1/")


def run_gate(gate: Gate, fn: Callable[[], str]) -> Gate:
    started = time.perf_counter()
    try:
        gate.detail = fn()
        gate.ok = True
    except GateFailure as error:
        gate.detail = str(error)
    except Exception as error:  # noqa: BLE001 - a smoke test reports, it does not crash
        gate.detail = f"{type(error).__name__}: {error}"
    gate.seconds = time.perf_counter() - started
    return gate


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    parser = argparse.ArgumentParser(description="6-gate smoke test for the running Dad Joke Classifier stack.")
    parser.add_argument("--backend-url", default="http://localhost:8080")
    parser.add_argument("--mcp-url", default="http://localhost:8081")
    parser.add_argument("--offline", action="store_true", help="the backend runs with DJC_OFFLINE=1 (local ML, deterministic narrative, local guardrail mirror)")
    parser.add_argument("--stage-key", default=None, help="default: STAGE_KEY from the shell, .env or .env.local")
    args = parser.parse_args()

    files = {**read_env_file(ROOT / ".env.deployed"), **read_env_file(ROOT / ".env"), **read_env_file(ROOT / ".env.local")}
    stage_key = args.stage_key or os.environ.get("STAGE_KEY") or files.get("STAGE_KEY") or None
    stamp = time.strftime("%Y%m%d%H%M")
    suite = Suite(dial(args.backend_url), dial(args.mcp_url), args.offline, stage_key, f"djc-smoke-{stamp}-{uuid.uuid4().hex}")
    gates = {n: Gate(n, title) for n, title in GATE_TITLES.items()}
    started = time.perf_counter()

    print(f"Dad Joke Classifier smoke test ({'offline' if args.offline else 'live AWS'}) | backend {suite.backend} | mcp {suite.mcp}")
    print(f"session {suite.base_session}")
    try:
        suite.health = expect_200(http("GET", f"{suite.backend}/health", timeout=5), "backend /health")
        expect_200(http("GET", f"{suite.mcp}/health", timeout=5), "mcp-server /health")
        if suite.health.get("offline") and not args.offline:
            raise GateFailure("backend runs with DJC_OFFLINE=1: re-run with --offline, or start dev_all.py without --offline")
        offline_note = " (offline: unused)" if suite.health.get("offline") else ""
        print(
            f"backend: embeddings {suite.health.get('embedding_model_id')}, "
            f"guardrail {'on' if suite.health.get('guardrail_configured') else 'off'}{offline_note}, "
            f"AgentCore Memory {'on' if suite.health.get('agentcore_memory_configured') else 'off'}{offline_note}, memory {suite.health.get('memory_provider')}"
        )
    except GateFailure as error:
        print(f"FAIL  stack not ready: {ascii_only(str(error))}")
        print("      start it with: python scripts/dev_all.py")
        print("0/6 PASS")
        return 1

    suite.watcher = TvWatcher(suite.mcp)
    suite.watcher.start()

    def chain() -> None:
        """Gates 1 -> 2 -> 3 share one session (feedback on Turn 1, then Turn 2 recalls it)."""
        run_gate(gates[1], suite.gate_1)
        if gates[1].ok:
            run_gate(gates[2], suite.gate_2)
        else:
            gates[2].detail = "skipped: gate 1 failed"
        if gates[2].ok:
            run_gate(gates[3], suite.gate_3)
        else:
            gates[3].detail = "skipped: gate 2 failed"

    with ThreadPoolExecutor(max_workers=6) as pool:
        futures = [
            pool.submit(chain),
            pool.submit(run_gate, gates[4], suite.gate_4),
            pool.submit(run_gate, gates[5], suite.gate_5),
        ]
        live6 = pool.submit(lambda: run_gate(Gate(6, "live"), suite.gate_6_live))
        fallback = pool.submit(lambda: run_gate(Gate(6, "fallback"), suite.gate_6_fallback))
        for future in futures:
            future.result()
        g6_live, g6_fallback = live6.result(), fallback.result()
    suite.finalize_tv_sync(gates[1])
    suite.watcher.stop()
    gates[6].ok = g6_live.ok and g6_fallback.ok
    gates[6].seconds = max(g6_live.seconds, g6_fallback.seconds)
    gates[6].detail = "; ".join(
        f"{'' if g.ok else 'FAILED '}{g.detail}" for g in (g6_live, g6_fallback)
    )

    for gate in gates.values():
        print(f"{'PASS' if gate.ok else 'FAIL'}  {gate.number}  {gate.title:<32} {gate.seconds:5.1f} s  {ascii_only(gate.detail)}")
    passed = sum(g.ok for g in gates.values())
    total_s = time.perf_counter() - started
    print(f"{passed}/6 PASS in {total_s:.1f} s{'' if total_s < 30 else '  (slower than the 30 s target)'}")
    return 0 if passed == 6 else 1


if __name__ == "__main__":
    sys.exit(main())
