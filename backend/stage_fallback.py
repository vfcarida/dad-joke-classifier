"""Stage-safe replay of contracts/seed-data.json fixtures (RUNTIME_FIXTURE).

Used for DEMO_OFFLINE_FALLBACK=true and as the last-resort net when a turn fails unexpectedly.
Replays are always flagged with RUNTIME_FIXTURE in aws_telemetry.fallback_used.
"""

import copy
import uuid
from typing import Any

from contract_bridge import SEED, AgentInvocationRequest, AgentInvocationResponse
from device import build_device_payload
from models.guardrail_policy import LocalGuardrailPolicy

_FALLBACKS = SEED["stage_safe_fallbacks"]
_POLICY = LocalGuardrailPolicy()
HECKLER_SCENARIO = "s3-t1-heckler"


def _pick(request: AgentInvocationRequest) -> tuple[dict[str, Any], bool]:
    """Returns (fixture response, is_generic) following stage_safe_fallbacks.lookup_rule."""
    by_scenario = _FALLBACKS["by_scenario"]
    if _POLICY.evaluate(request.joke_text).blocked:
        return next(iter(by_scenario[HECKLER_SCENARIO].values())), False
    if request.scenario_id and request.scenario_id in by_scenario:
        options = by_scenario[request.scenario_id]
        vibe = request.acoustic_telemetry.crowd_vibe
        return options.get(vibe) or next(iter(options.values())), False
    return _FALLBACKS["generic_live"]["response"], True


def replay_fixture(request: AgentInvocationRequest, extra_fallbacks: list[str] | None = None) -> AgentInvocationResponse:
    fixture, generic = _pick(request)
    data = copy.deepcopy(fixture)
    judgement = data["joke_judgement"]
    joke_id = f"replay-{uuid.uuid4().hex[:12]}"
    judgement["joke_id"] = joke_id
    if generic:
        judgement["comedian_name"] = request.comedian_name
        judgement["joke_text"] = request.joke_text
    blocked = judgement["verdict_tag"] == "HOOKED_OFF_STAGE"
    if blocked:
        judgement["comedian_name"] = request.comedian_name
    data["session_id"] = request.session_id
    data["device_payload"] = build_device_payload(
        joke_id=joke_id,
        persona_mode=request.persona_mode,
        input_source=request.input_source,
        comedian_name=judgement["comedian_name"],
        verdict_tag=judgement["verdict_tag"],
        total_score=judgement["total_score"],
        sfx_cue=judgement["sfx_cue"],
        crowd_vibe=data["device_payload"]["crowd_vibe"],
        peak_db=request.acoustic_telemetry.peak_db,
        awkward_silence_seconds=request.acoustic_telemetry.awkward_silence_seconds,
        class_probabilities=judgement["ml_classification"]["class_probabilities"],
        waveform_samples=request.acoustic_telemetry.waveform_samples,
        guardrail_blocked=blocked,
        local_bouncer=blocked,
    ).model_dump(mode="json")
    telemetry = data["aws_telemetry"]
    telemetry["fallback_used"] = list(dict.fromkeys(["RUNTIME_FIXTURE", *telemetry["fallback_used"], *(extra_fallbacks or [])]))
    return AgentInvocationResponse.model_validate(data)
