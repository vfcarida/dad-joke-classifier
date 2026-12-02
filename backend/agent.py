"""ComedyJudgeAgent: the Strands agent that judges one turn end to end.

Order per turn (x-scoring-rules.routing.order):
  1. get_comedian_profile_and_history            (Strands tool, synchronous turn mirror)
  2. run_bedrock_ml_dad_joke_classifier          (Strands tool, Bedrock embeddings + NumPy)
     in parallel with Nova 2 Lite pun dissection  (guardrail attached)
  3. score_multimodal                             (deterministic acoustic + text fusion)
  4. Claude Sonnet 4.6 roast + ML rationale       (skipped when the guardrail blocks)
  5. log_comedy_leaderboard_and_metrics          (Strands tool, mirror + DynamoDB)
  6. dispatch_firetv_broadcast_update            (Strands tool, non-blocking mcp-server POST)

Tools are invoked by code through `agent.tool.<name>(...)` (forced, typed, never chosen by an LLM).
"""

import json
import logging
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from typing import Any

from pydantic import ValidationError
from strands import Agent
from strands.models import BedrockModel

from config import Settings
from contract_bridge import (
    PERSONA_PROFILES,
    SEED,
    AgentCoreInvocationPayload,
    AgentInvocationRequest,
    AgentInvocationResponse,
    AwsTelemetry,
    JokeJudgementResult,
    OnlineFeedbackRequest,
    OnlineFeedbackResponse,
    SCORING_RULES,
)
from device import build_device_payload
from memory.session import TurnMemory, TurnRecord, normalize_session_id, now_ms
from ml.classifier import DadJokeClassifier, score_multimodal
from ml.embeddings import LOCAL_MODEL_ID, TRANSIENT_AWS_ERRORS
from ml.fusion import MultimodalScore, deterministic_text_wit
from models.router import CLAUDE_MODEL_ID, MODEL_CLIENT_CONFIG, NOVA_LITE_MODEL_ID, ClaudeOutcome, ModelRouter, NovaOutcome
from narrative import (
    clip,
    deterministic_memory_note,
    deterministic_rationale,
    deterministic_roast,
    deterministic_upgrade,
)
from stage_fallback import replay_fixture
from tools import ALL_TOOLS, TOOL_ORDER
from tools.firetv_dispatch import dispatch_client
from tools.runtime import ToolRuntime, set_runtime

log = logging.getLogger("djc.agent")
REDACTED_TEXT = SCORING_RULES["redacted_joke_text"]
FIXTURE_INPUTS = SEED["stage_safe_fallbacks"].get("fixture_inputs", {})
FIXTURE_RESPONSES = SEED["stage_safe_fallbacks"]["by_scenario"]


class ToolFailed(RuntimeError):
    pass


class TransientAwsFailure(RuntimeError):
    """A Bedrock call hit a network/throttling error on a seeded demo scenario turn."""

    def __init__(self, codes: list[str], fallback_used: list[str]) -> None:
        super().__init__(", ".join(codes))
        self.fallback_used = fallback_used


def _tool_json(result: dict[str, Any]) -> dict[str, Any]:
    """Decode a direct Strands tool result (our own JSON, never LLM prose)."""
    if result.get("status") != "success":
        raise ToolFailed(" ".join(c.get("text", "") for c in result.get("content", [])))
    for block in result.get("content", []):
        if "json" in block:
            return block["json"]
        if "text" in block:
            return json.loads(block["text"])
    raise ToolFailed("empty tool result")


def prepare_raw_request(raw: dict[str, Any]) -> dict[str, Any]:
    """Pad short session ids deterministically before strict contract validation."""
    data = dict(raw)
    data["session_id"] = normalize_session_id(data.get("session_id"))
    return data


class ComedyJudgeAgent:
    def __init__(self, settings: Settings | None = None) -> None:
        self.settings = settings or Settings.from_env()
        self.classifier = DadJokeClassifier(self.settings)
        self.memory = TurnMemory(self.settings)
        self.router = ModelRouter(self.settings, self.memory)
        self.runtime = ToolRuntime(self.settings, self.classifier, self.memory)
        set_runtime(self.runtime)
        self._pool = ThreadPoolExecutor(max_workers=8, thread_name_prefix="djc-turn")
        # Model for the per-turn tools agent. It is never prompted: tools are invoked directly.
        self._tools_model = BedrockModel(
            model_id=NOVA_LITE_MODEL_ID, region_name=self.settings.aws_region, boto_client_config=MODEL_CLIENT_CONFIG
        )
        self._latest: AgentInvocationResponse | None = None
        self._latest_lock = threading.Lock()

    # ------------------------------------------------------------------ public API

    @property
    def latest_response(self) -> AgentInvocationResponse | None:
        with self._latest_lock:
            return self._latest

    def warm_up(self) -> None:
        if self.settings.mcp_server_url:
            dispatch_client()  # pay the client setup at startup, not on the first verdict
        self.classifier.ensure_ready()

    def handle_invocation(self, payload: dict[str, Any], *, via_agentcore: bool = False) -> dict[str, Any]:
        """Dispatch an AgentCore /invocations body (or a bare AgentInvocationRequest)."""
        if "action" in payload:
            data = dict(payload)
            for key in ("judge_request", "feedback_request"):
                if isinstance(data.get(key), dict):
                    data[key] = prepare_raw_request(data[key])
            envelope = AgentCoreInvocationPayload.model_validate(data)
            if envelope.action == "ONLINE_FEEDBACK":
                return self.feedback(envelope.feedback_request).model_dump(mode="json")
            request = envelope.judge_request
        else:
            request = AgentInvocationRequest.model_validate(prepare_raw_request(payload))
        return self.judge(request, via_agentcore=via_agentcore).model_dump(mode="json")

    def feedback(self, request: OnlineFeedbackRequest | dict[str, Any]) -> OnlineFeedbackResponse:
        if isinstance(request, dict):
            request = OnlineFeedbackRequest.model_validate(prepare_raw_request(request))
        return self.classifier.update_online_centroid(request)

    def judge(self, request: AgentInvocationRequest | dict[str, Any], *, via_agentcore: bool = False) -> AgentInvocationResponse:
        if isinstance(request, dict):
            request = AgentInvocationRequest.model_validate(prepare_raw_request(request))
        if self.settings.demo_offline_fallback:
            response = replay_fixture(request)
            self._remember_replay(request, response)
            return self._publish(response)
        try:
            return self._publish(self._judge_live(request, via_agentcore=via_agentcore))
        except TransientAwsFailure as exc:
            log.warning("transient Bedrock error on scenario %s (%s); serving stage-safe replay", request.scenario_id, exc)
            response = replay_fixture(request, extra_fallbacks=exc.fallback_used)
        except Exception:  # noqa: BLE001 - the stage must never see a 500
            log.exception("turn failed; serving stage-safe replay")
            response = replay_fixture(request)
        self._remember_replay(request, response)
        return self._publish(response)

    # ------------------------------------------------------------------ the turn

    def _judge_live(self, req: AgentInvocationRequest, *, via_agentcore: bool) -> AgentInvocationResponse:
        started = time.perf_counter()
        tools_agent = Agent(
            model=self._tools_model, tools=ALL_TOOLS, record_direct_tool_call=False,
            callback_handler=None, name="djc-tools",
        )
        invoked: list[str] = []

        def call(name: str, **kwargs: Any) -> dict[str, Any]:
            invoked.append(name)
            return _tool_json(getattr(tools_agent.tool, name)(**kwargs))

        # 1. profile + history (mirror only, so Turn-2 callbacks never drop)
        mem_started = time.perf_counter()
        profile = call(
            "get_comedian_profile_and_history",
            actor_id=req.actor_id, persona_mode=req.persona_mode, session_id=req.session_id,
        )
        memory_ms = (time.perf_counter() - mem_started) * 1000
        history = profile["history"]

        # 2. Layer A classifier in parallel with Nova 2 Lite
        telemetry_dict = req.acoustic_telemetry.model_dump(mode="json")
        ml_future = self._pool.submit(
            call, "run_bedrock_ml_dad_joke_classifier",
            joke_text=req.joke_text, comedian_name=req.comedian_name,
            acoustic_telemetry=telemetry_dict, session_id=req.session_id,
        )
        nova = self.router.dissect_pun(req.session_id, req.joke_text, req.persona_mode)
        ml = ml_future.result()
        core = self.classifier.core_by_id(ml["classification_id"])
        blocked = nova.blocked

        # 3. deterministic multimodal fusion
        clean_history = [h for h in history if h["verdict_tag"] != "HOOKED_OFF_STAGE"]
        repeated_theme = any(h["predicted_class"] == ml["predicted_class"] for h in clean_history)
        fixture_inputs = FIXTURE_INPUTS.get(req.scenario_id or "", {}).get(req.acoustic_telemetry.crowd_vibe)
        if nova.dissection is not None:
            wit = nova.dissection.text_wit_score
            pun_trigger = nova.dissection.pun_trigger_phrase
        elif blocked:
            wit, pun_trigger = 0, ""
        elif fixture_inputs:
            wit, pun_trigger = fixture_inputs["text_wit_score"], fixture_inputs.get("pun_trigger_phrase", "")
        else:
            wit = deterministic_text_wit(ml["dad_joke_probability"], ml["cliche_similarity"], req.joke_text)
            pun_trigger = ""
        score = score_multimodal(
            dad_joke_probability=ml["dad_joke_probability"],
            text_wit_score=wit,
            acoustic_telemetry=req.acoustic_telemetry,
            is_cliche_repeat=ml["is_cliche_repeat"],
            repeated_theme=repeated_theme,
            guardrail_blocked=blocked,
        )
        predicted = ml["predicted_class"]
        top_probability = ml["class_probabilities"][predicted]

        # 4. Claude Sonnet 4.6 narrative
        claude = None
        if not blocked:
            facts = self._claude_facts(req, ml, score, wit, pun_trigger, repeated_theme, clean_history)
            claude = self.router.write_roast(req.session_id, req.actor_id, req.persona_mode, facts)

        # Seeded scenario + network/throttling error: serve the stage-safe replay (brief requirement).
        error_codes = [*ml.get("bedrock_errors", []), nova.error_code or "", (claude.error_code if claude else "") or ""]
        transient = [c for c in error_codes if c in TRANSIENT_AWS_ERRORS]
        if transient and req.scenario_id in FIXTURE_RESPONSES:
            partial = [*ml["fallback_used"], *nova.fallback_used, *(claude.fallback_used if claude else [])]
            raise TransientAwsFailure(transient, list(dict.fromkeys(partial)))
        narrative = self._narrative(req, ml, score, wit, repeated_theme, history, nova, claude, top_probability)
        llm_model_id = narrative.pop("_llm_model_id")
        routing_reason = narrative.pop("_routing_reason")

        # 5. leaderboard + metrics
        joke_id = f"joke-{uuid.uuid4().hex[:12]}"
        shown_text = REDACTED_TEXT if blocked else req.joke_text
        mem_started = time.perf_counter()
        board = call(
            "log_comedy_leaderboard_and_metrics",
            actor_id=req.actor_id, persona_mode=req.persona_mode, comedian_name=req.comedian_name,
            total_score=score.total_score, dad_joke_probability=ml["dad_joke_probability"],
            verdict_tag=score.verdict_tag, predicted_class=predicted,
            session_id=req.session_id, joke_id=joke_id, joke_text=shown_text,
        )
        memory_ms += (time.perf_counter() - mem_started) * 1000
        if not blocked and core is not None:
            self.classifier.remember(req.session_id, joke_id, req.joke_text, core)

        judgement = JokeJudgementResult.model_validate(
            {
                "joke_id": joke_id,
                "comedian_name": req.comedian_name,
                "joke_text": shown_text,
                "pun_trigger_phrase": clip(pun_trigger, 120) or "",
                "text_wit_score": wit,
                "room_acoustic_score": score.room_acoustic_score,
                "total_score": score.total_score,
                "verdict_tag": score.verdict_tag,
                "sfx_cue": score.sfx_cue,
                **narrative,
                "ml_classification": {
                    "embedding_model_id": ml["embedding_model_id"],
                    "vector_dimensions": ml["vector_dimensions"],
                    "dad_joke_probability": ml["dad_joke_probability"],
                    "predicted_class": predicted,
                    "class_probabilities": ml["class_probabilities"],
                    "cliche_similarity": ml["cliche_similarity"],
                    "nearest_known_joke": ml["nearest_known_joke"],
                    "is_cliche_repeat": ml["is_cliche_repeat"],
                    "acoustic_feature_score": ml["acoustic_feature_score"],
                    "online_centroid_version": ml["online_centroid_version"],
                },
                "leaderboard": board["leaderboard"],
            }
        )
        device = build_device_payload(
            joke_id=joke_id,
            persona_mode=req.persona_mode,
            input_source=req.input_source,
            comedian_name=req.comedian_name,
            verdict_tag=score.verdict_tag,
            total_score=score.total_score,
            sfx_cue=score.sfx_cue,
            crowd_vibe=score.crowd_vibe,
            peak_db=req.acoustic_telemetry.peak_db,
            awkward_silence_seconds=req.acoustic_telemetry.awkward_silence_seconds,
            class_probabilities=ml["class_probabilities"],
            waveform_samples=req.acoustic_telemetry.waveform_samples,
            guardrail_blocked=blocked,
            local_bouncer=nova.blocked_by_local_policy,
        )

        # telemetry (tool 6 is listed because it is invoked with this exact telemetry)
        fallback = [*ml["fallback_used"], *nova.fallback_used, *(claude.fallback_used if claude else [])]
        fallback += self.memory.fallback_codes()
        services = []
        if ml["embedding_model_id"] != LOCAL_MODEL_ID or nova.model_called or (claude and claude.model_called):
            services.append("AMAZON_BEDROCK_RUNTIME")
        if nova.guardrail_attached:
            services.append("AMAZON_BEDROCK_GUARDRAILS")
        if via_agentcore:
            services.append("AGENTCORE_RUNTIME")
        if claude and claude.used_agentcore_memory:
            services.append("AGENTCORE_MEMORY")
        if board.get("wrote_dynamodb"):
            services.append("AMAZON_DYNAMODB")
        invoked_final = invoked + ["dispatch_firetv_broadcast_update"]
        aws = AwsTelemetry.model_validate(
            {
                "embedding_model_id": ml["embedding_model_id"],
                "llm_model_id": llm_model_id,
                "routing_reason": routing_reason,
                "latency_ms": {
                    "embedding": int(ml["latency_ms"]),
                    "nova_lite": nova.latency_ms,
                    "claude_sonnet": claude.latency_ms if claude else 0,
                    "memory": int(memory_ms),
                    "total": int((time.perf_counter() - started) * 1000),
                },
                "tools_invoked": [t for t in TOOL_ORDER if t in invoked_final],
                "memory_provider": self.memory.memory_provider,
                "memory_hits": len(history),
                "guardrail_status": nova.guardrail_status,
                "aws_services_used": services,
                "fallback_used": list(dict.fromkeys(fallback)),
            }
        )
        response = AgentInvocationResponse(
            session_id=req.session_id, joke_judgement=judgement, device_payload=device, aws_telemetry=aws
        )

        # 6. broadcast to the Fire TV without blocking the judge response
        call(
            "dispatch_firetv_broadcast_update",
            joke_judgement=judgement.model_dump(mode="json"),
            aws_telemetry=aws.model_dump(mode="json"),
            device_payload=device.model_dump(mode="json"),
            session_id=req.session_id,
        )
        return response

    # ------------------------------------------------------------------ helpers

    def _claude_facts(
        self,
        req: AgentInvocationRequest,
        ml: dict[str, Any],
        score: MultimodalScore,
        wit: int,
        pun_trigger: str,
        repeated_theme: bool,
        clean_history: list[dict[str, Any]],
    ) -> dict[str, Any]:
        profile = PERSONA_PROFILES[req.persona_mode]
        return {
            "persona": profile["view_label"],
            "comedian_name": req.comedian_name,
            "joke_text": req.joke_text,
            "pun_trigger_phrase": pun_trigger,
            "embedding_classifier": {
                "embedding_model_id": ml["embedding_model_id"],
                "vector_dimensions": ml["vector_dimensions"],
                "predicted_class": profile["class_display_labels"][ml["predicted_class"]],
                "class_probabilities_percent": {
                    profile["class_display_labels"][k]: round(100 * v, 1) for k, v in ml["class_probabilities"].items()
                },
                "dad_joke_probability_percent": ml["dad_joke_probability"],
                "knn_cliche_similarity_percent": ml["cliche_similarity"],
                "nearest_known_joke": ml["nearest_known_joke"],
                "is_cliche_repeat": ml["is_cliche_repeat"],
            },
            "room_acoustics": {
                "crowd_vibe": profile["crowd_vibe_display_labels"][score.crowd_vibe],
                "room_acoustic_score_of_50": score.room_acoustic_score,
                "peak_db_of_100": req.acoustic_telemetry.peak_db,
                "awkward_silence_seconds": req.acoustic_telemetry.awkward_silence_seconds,
                "laugh_burst_count": req.acoustic_telemetry.laugh_burst_count,
                "groan_energy": req.acoustic_telemetry.groan_energy,
            },
            "fusion": {
                "text_wit_score_of_50": wit,
                "cliche_penalty": score.cliche_penalty,
                "groan_honor_bonus": score.groan_honor_bonus,
                "total_score_of_100": score.total_score,
                "verdict": profile["verdict_headlines"][score.verdict_tag],
            },
            "memory": {
                "repeated_theme": repeated_theme,
                "earlier_jokes": [
                    {"joke_text": h["joke_text"], "class": profile["class_display_labels"][h["predicted_class"]],
                     "total_score": h["total_score"]}
                    for h in clean_history[-3:]
                ],
            },
            "want_upgrade": score.claude_upgrade,
        }

    def _narrative(
        self,
        req: AgentInvocationRequest,
        ml: dict[str, Any],
        score: MultimodalScore,
        wit: int,
        repeated_theme: bool,
        history: list[dict[str, Any]],
        nova: NovaOutcome,
        claude: ClaudeOutcome | None,
        top_probability: float,
    ) -> dict[str, Any]:
        persona = req.persona_mode
        blocked = nova.blocked
        out = claude.output if claude else None
        # Only number-free fixture text is reused live (upgraded punchlines); roasts and notes that
        # quote numbers are always generated from this run's real values.
        fixture = FIXTURE_RESPONSES.get(req.scenario_id or "", {})
        fixture_upgrade = next(
            (r["joke_judgement"]["upgraded_punchline"] for r in fixture.values() if r["joke_judgement"]["upgraded_punchline"]),
            None,
        )

        if blocked:
            profile = PERSONA_PROFILES[persona]
            return {
                "standup_roast": profile["local_bouncer_roast"] if nova.blocked_by_local_policy else profile["guardrail_roast"],
                "ml_rationale": deterministic_rationale(
                    persona_mode=persona, embedding_model_id=ml["embedding_model_id"], predicted_class=ml["predicted_class"],
                    class_probability=top_probability, dad_joke_probability=ml["dad_joke_probability"],
                    cliche_similarity=ml["cliche_similarity"], is_cliche_repeat=ml["is_cliche_repeat"],
                    crowd_vibe=score.crowd_vibe, room_acoustic_score=score.room_acoustic_score, text_wit_score=wit,
                    cliche_penalty=0, groan_honor_bonus=0, total_score=0, guardrail_blocked=True,
                ),
                "upgraded_punchline": None,
                "memory_callback_note": profile["guardrail_memory_note"],
                "_llm_model_id": NOVA_LITE_MODEL_ID if nova.model_called else "deterministic.stage-fallback",
                "_routing_reason": (
                    "Nova 2 Lite blocked by Amazon Bedrock Guardrail; Claude Sonnet 4.6 skipped."
                    if not nova.blocked_by_local_policy
                    else "Local guardrail policy mirror blocked the input before any model call; Claude Sonnet 4.6 skipped."
                ),
            }

        roast = clip(out.standup_roast, 600) if out else None
        if not roast:
            roast = deterministic_roast(
                persona_mode=persona, comedian_name=req.comedian_name, verdict_tag=score.verdict_tag,
                predicted_class=ml["predicted_class"], class_probability=top_probability,
                crowd_vibe=score.crowd_vibe, guardrail_blocked=False, local_bouncer=False,
            )
        rationale = clip(out.ml_rationale, 400) if out else None
        if not rationale:
            rationale = deterministic_rationale(
                persona_mode=persona, embedding_model_id=ml["embedding_model_id"], predicted_class=ml["predicted_class"],
                class_probability=top_probability, dad_joke_probability=ml["dad_joke_probability"],
                cliche_similarity=ml["cliche_similarity"], is_cliche_repeat=ml["is_cliche_repeat"],
                crowd_vibe=score.crowd_vibe, room_acoustic_score=score.room_acoustic_score, text_wit_score=wit,
                cliche_penalty=score.cliche_penalty, groan_honor_bonus=score.groan_honor_bonus,
                total_score=score.total_score, guardrail_blocked=False,
            )
        upgrade = None
        if score.claude_upgrade:
            upgrade = (
                (clip(out.upgraded_punchline, 300) if out else None)
                or fixture_upgrade
                or deterministic_upgrade(persona_mode=persona)
            )
        note = None
        if history:
            note = clip(out.memory_callback_note, 300) if out else None
            note = note or deterministic_memory_note(
                source="AgentCore Memory" if self.memory.memory_provider == "AGENTCORE_MEMORY" else "Turn memory",
                comedian_name=req.comedian_name, nth=len(history) + 1, persona_mode=persona,
                predicted_class=ml["predicted_class"], repeated_theme=repeated_theme,
                penalty=score.cliche_penalty if repeated_theme else 0,
            )

        claude_ok = out is not None
        parts = [
            "Nova 2 Lite: pun dissection + wit" if nova.dissection is not None else "Nova 2 Lite unavailable: deterministic wit",
            f"guardrail {nova.guardrail_status}",
        ]
        reasons = [r for r, on in (("is_cliche_repeat", ml["is_cliche_repeat"]), ("repeated_theme", repeated_theme),
                                   ("total_score<60", score.total_score < 60)) if on]
        if claude_ok:
            parts.append("Claude Sonnet 4.6: " + ("roast + rationale + upgrade (" + ", ".join(reasons) + ")" if score.claude_upgrade else "roast + rationale"))
        else:
            parts.append("Claude Sonnet 4.6 unavailable: deterministic narrative")
        llm = CLAUDE_MODEL_ID if claude_ok else "deterministic.stage-fallback"
        return {
            "standup_roast": roast,
            "ml_rationale": rationale,
            "upgraded_punchline": upgrade,
            "memory_callback_note": note,
            "_llm_model_id": llm,
            "_routing_reason": clip("; ".join(parts) + ".", 300),
        }

    def _remember_replay(self, request: AgentInvocationRequest, response: AgentInvocationResponse) -> None:
        j = response.joke_judgement
        self.runtime.last_dispatch = {"dispatched": False, "mode": "skipped", "reason": "stage-safe replay"}
        self.memory.record(
            TurnRecord(
                session_id=request.session_id, actor_id=request.actor_id, comedian_name=j.comedian_name,
                persona_mode=request.persona_mode, joke_id=j.joke_id, joke_text=j.joke_text,
                predicted_class=j.ml_classification.predicted_class, total_score=j.total_score,
                dad_joke_probability=j.ml_classification.dad_joke_probability, verdict_tag=j.verdict_tag,
                recorded_at_ms=now_ms(),
            )
        )

    def _publish(self, response: AgentInvocationResponse) -> AgentInvocationResponse:
        with self._latest_lock:
            self._latest = response
        return response


_ENGINE: ComedyJudgeAgent | None = None
_ENGINE_LOCK = threading.Lock()


def get_engine() -> ComedyJudgeAgent:
    global _ENGINE
    with _ENGINE_LOCK:
        if _ENGINE is None:
            _ENGINE = ComedyJudgeAgent()
        return _ENGINE


def format_validation_error(exc: ValidationError) -> dict[str, str]:
    first = exc.errors()[0] if exc.errors() else {"loc": (), "msg": str(exc)}
    where = ".".join(str(p) for p in first.get("loc", ())) or "body"
    return {"error_code": "INVALID_REQUEST", "message": clip(f"{where}: {first.get('msg', 'invalid')}", 300) or "invalid"}


__all__ = ["ComedyJudgeAgent", "get_engine", "format_validation_error", "prepare_raw_request"]
