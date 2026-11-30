"""Builds the display-ready Fire TV frame (DevicePayload) from a judged turn."""

from contract_bridge import HUMOR_CLASSES, PERSONA_PROFILES, SCORING_RULES, DevicePayload
from narrative import clip, vibe_label


def build_device_payload(
    *,
    joke_id: str,
    persona_mode: str,
    input_source: str,
    comedian_name: str,
    verdict_tag: str,
    total_score: int,
    sfx_cue: str,
    crowd_vibe: str,
    peak_db: float,
    awkward_silence_seconds: float,
    class_probabilities: dict[str, float],
    waveform_samples: list[float],
    guardrail_blocked: bool,
    local_bouncer: bool,
) -> DevicePayload:
    profile = PERSONA_PROFILES[persona_mode]
    if guardrail_blocked and local_bouncer:
        headline = profile["local_bouncer_headline"]
        subheadline = f"{comedian_name} | ejected by the stage-safe bouncer"
    elif guardrail_blocked:
        headline = profile["verdict_headlines"]["HOOKED_OFF_STAGE"]
        subheadline = f"{comedian_name} | ejected by Amazon Bedrock Guardrails"
    else:
        headline = profile["verdict_headlines"][verdict_tag]
        subheadline = f"{comedian_name} | {total_score}/100 | {vibe_label(persona_mode, crowd_vibe)}"
    return DevicePayload(
        joke_id=joke_id,
        persona_mode=persona_mode,
        stage_status=SCORING_RULES["stage_status_by_verdict"][verdict_tag],
        input_source=input_source,
        headline=clip(headline, 80) or verdict_tag,
        subheadline=clip(subheadline, 160) or "",
        verdict_tag=verdict_tag,
        total_score=total_score,
        sfx_cue=sfx_cue,
        spotlight_color=SCORING_RULES["spotlight_color_by_verdict"][verdict_tag],
        crowd_vibe=crowd_vibe,
        peak_db=peak_db,
        awkward_silence_seconds=awkward_silence_seconds,
        class_bars=[
            {
                "humor_class": c,
                "display_label": profile["class_display_labels"][c],
                "percent": round(100 * float(class_probabilities[c]), 1),
            }
            for c in HUMOR_CLASSES
        ],
        waveform_samples=list(waveform_samples),
    )
