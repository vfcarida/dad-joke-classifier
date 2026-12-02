"""Layer B: deterministic multimodal acoustic + text fusion.

Every constant comes from contracts/api-contract.json -> x-scoring-rules. Nothing here calls a
model, so identical inputs always produce identical scores, verdicts and SFX cues.
"""

import math
import operator
import re
from dataclasses import dataclass
from typing import Any

from contract_bridge import AcousticTelemetry, SCORING_RULES

_RULES = SCORING_RULES
_OPS = {"==": operator.eq, ">=": operator.ge, "<=": operator.le, ">": operator.gt, "<": operator.lt}


def round_half_up(x: float) -> int:
    """floor(x + 0.5); never Python's banker's rounding."""
    return math.floor(x + 0.5)


def clamp(x: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, x))


def as_telemetry(telemetry: AcousticTelemetry | dict[str, Any]) -> AcousticTelemetry:
    return telemetry if isinstance(telemetry, AcousticTelemetry) else AcousticTelemetry.model_validate(telemetry)


def derive_crowd_vibe(telemetry: AcousticTelemetry | dict[str, Any]) -> str:
    t = as_telemetry(telemetry)
    for rule in _RULES["crowd_vibe_rules"]:
        if rule["operator"] == "otherwise" or _OPS[rule["operator"]](getattr(t, rule["feature"]), rule["value"]):
            return rule["crowd_vibe"]
    raise AssertionError("crowd_vibe_rules must end with an 'otherwise' rule")


def room_acoustic_score(telemetry: AcousticTelemetry | dict[str, Any]) -> tuple[str, int]:
    """Returns (crowd_vibe, room_acoustic_score 0-50) from all six acoustic features."""
    t = as_telemetry(telemetry)
    r = _RULES["room_acoustic_score"]
    vibe = derive_crowd_vibe(t)
    loudness = clamp(
        (r["peak_weight"] * t.peak_db + r["avg_weight"] * t.avg_db - r["loudness_pivot_db"]) / r["loudness_divisor"],
        0,
        r["loudness_bonus_max"],
    )
    bursts = min(t.laugh_burst_count, r["burst_bonus_max"]) * r["burst_points_per_laugh"]
    groan = t.groan_energy * r["groan_bonus_max"]
    silence = t.awkward_silence_seconds * r["silence_penalty_per_second"]
    raw = r["base_by_crowd_vibe"][vibe] + loudness + bursts + groan - silence
    return vibe, int(clamp(round_half_up(raw), 0, r["max"]))


def deterministic_text_wit(dad_joke_probability: float, cliche_similarity: float, joke_text: str) -> int:
    """Stage-safe text wit (0-50) used only when Nova 2 Lite is unavailable."""
    w = _RULES["deterministic_text_wit"]
    raw = (
        w["base"]
        + w["dad_joke_probability_weight"] * dad_joke_probability
        - w["cliche_similarity_weight"] * cliche_similarity
        + (w["question_answer_bonus"] if "?" in joke_text else 0)
    )
    return int(clamp(round_half_up(raw), 0, 50))


@dataclass(frozen=True)
class MultimodalScore:
    total_score: int
    verdict_tag: str
    sfx_cue: str
    spotlight_color: str
    stage_status: str
    crowd_vibe: str
    room_acoustic_score: int
    cliche_penalty: int
    groan_honor_bonus: int
    claude_upgrade: bool


def _matches(rule: dict[str, Any], facts: dict[str, Any]) -> bool:
    return all(_OPS[c["op"]](facts[c["field"]], c["value"]) for c in rule["when_all"])


def verdict_for(facts: dict[str, Any]) -> tuple[str, str]:
    """(verdict_tag, sfx_cue) from the first matching x-scoring-rules.verdict_ladder rule.

    `facts` holds guardrail_blocked, room_acoustic_score, text_wit_score, crowd_vibe,
    dad_joke_probability, total_score and awkward_silence_seconds. The ladder ends with an
    unconditional rule, so a verdict always exists.
    """
    rule = next(r for r in _RULES["verdict_ladder"] if _matches(r, facts))
    return rule["verdict_tag"], rule["sfx_cue"]


def score_multimodal(
    *,
    dad_joke_probability: float,
    text_wit_score: int,
    acoustic_telemetry: AcousticTelemetry | dict[str, Any],
    is_cliche_repeat: bool,
    repeated_theme: bool,
    guardrail_blocked: bool,
) -> MultimodalScore:
    t = as_telemetry(acoustic_telemetry)
    vibe, room = room_acoustic_score(t)
    ts = _RULES["total_score"]
    w = ts["weights"]
    penalty = ts["cliche_penalty"] if (is_cliche_repeat or repeated_theme) else 0
    honor = (
        ts["groan_honor_bonus"]
        if vibe == "COLLECTIVE_DAD_GROAN" and dad_joke_probability >= ts["groan_honor_dad_joke_probability_min"]
        else 0
    )
    if guardrail_blocked:
        total, penalty, honor = 0, 0, 0
    else:
        raw = round_half_up(
            w["dad_joke_probability"] * dad_joke_probability
            + w["text_wit_score"] * text_wit_score
            + w["room_acoustic_score"] * room
        )
        total = int(clamp(raw - penalty + honor, 0, 100))

    facts = {
        "guardrail_blocked": guardrail_blocked,
        "room_acoustic_score": room,
        "text_wit_score": text_wit_score,
        "crowd_vibe": vibe,
        "dad_joke_probability": dad_joke_probability,
        "total_score": total,
        "awkward_silence_seconds": t.awkward_silence_seconds,
    }
    verdict, sfx_cue = verdict_for(facts)
    routing = _RULES["routing"]
    upgrade = not guardrail_blocked and (
        is_cliche_repeat or repeated_theme or total < routing["claude_upgrade_total_score_below"]
    )
    return MultimodalScore(
        total_score=total,
        verdict_tag=verdict,
        sfx_cue=sfx_cue,
        spotlight_color=_RULES["spotlight_color_by_verdict"][verdict],
        stage_status=_RULES["stage_status_by_verdict"][verdict],
        crowd_vibe=vibe,
        room_acoustic_score=room,
        cliche_penalty=penalty,
        groan_honor_bonus=honor,
        claude_upgrade=upgrade,
    )


_SANITIZE = re.compile(r"[^A-Za-z0-9]+")


def sanitize_model_id(model_id: str) -> str:
    """Windows-safe file/key fragment for a model id (':' and '.' are not allowed everywhere)."""
    return _SANITIZE.sub("_", model_id).strip("_")
