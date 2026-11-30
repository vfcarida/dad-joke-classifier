"""Deterministic, persona-aware narrative used when Claude Sonnet 4.6 is unavailable.

Also used to write the `ml_rationale` of seed-data stage-safe fixtures, so live fallbacks and
replays read the same way. No model calls, no randomness.
"""

from contract_bridge import PERSONA_PROFILES

REDACTED_TEXT_LIMIT = 400


def clip(text: str | None, limit: int) -> str | None:
    if text is None:
        return None
    text = " ".join(str(text).split())
    if not text:
        return None
    return text if len(text) <= limit else text[: limit - 3].rstrip() + "..."


def class_label(persona_mode: str, humor_class: str) -> str:
    return PERSONA_PROFILES[persona_mode]["class_display_labels"][humor_class]


def vibe_label(persona_mode: str, crowd_vibe: str) -> str:
    return PERSONA_PROFILES[persona_mode]["crowd_vibe_display_labels"][crowd_vibe]


def ordinal(n: int) -> str:
    suffix = "th" if 10 <= n % 100 <= 20 else {1: "st", 2: "nd", 3: "rd"}.get(n % 10, "th")
    return f"{n}{suffix}"


def deterministic_rationale(
    *,
    persona_mode: str,
    embedding_model_id: str,
    predicted_class: str,
    class_probability: float,
    dad_joke_probability: float,
    cliche_similarity: float,
    is_cliche_repeat: bool,
    crowd_vibe: str,
    room_acoustic_score: int,
    text_wit_score: int,
    cliche_penalty: int,
    groan_honor_bonus: int,
    total_score: int,
    guardrail_blocked: bool,
) -> str:
    if guardrail_blocked:
        return "Amazon Bedrock Guardrails blocked this input before scoring, so the turn scores 0 and the text is redacted. The embedding classifier and room meter still ran; their numbers are shown for transparency."
    adjustments = ""
    if cliche_penalty:
        adjustments += f" - {cliche_penalty} repeat"
    if groan_honor_bonus:
        adjustments += f" + {groan_honor_bonus} groan honor"
    space = "stage-safe replay" if embedding_model_id.startswith("fixture.") else embedding_model_id
    text = (
        f"1024-dim embeddings ({space}) put this {round(100 * class_probability)}% "
        f"{class_label(persona_mode, predicted_class)} (dad-family mass {dad_joke_probability:.0f}%). "
        f"k-NN: {cliche_similarity:.0f}% similar to a known joke{' (cliche)' if is_cliche_repeat else ''}. "
        f"Room: {vibe_label(persona_mode, crowd_vibe)} {room_acoustic_score}/50. "
        f"Fusion 0.4 x ML + 0.6 x wit {text_wit_score} + 0.6 x room{adjustments} = {total_score}."
    )
    return clip(text, REDACTED_TEXT_LIMIT) or "Deterministic fusion of embedding classifier and room acoustics."


def deterministic_roast(
    *, persona_mode: str, comedian_name: str, verdict_tag: str, predicted_class: str, class_probability: float,
    crowd_vibe: str, guardrail_blocked: bool, local_bouncer: bool,
) -> str:
    profile = PERSONA_PROFILES[persona_mode]
    if guardrail_blocked:
        return profile["local_bouncer_roast"] if local_bouncer else profile["guardrail_roast"]
    pct = round(100 * class_probability)
    label = class_label(persona_mode, predicted_class)
    vibe = vibe_label(persona_mode, crowd_vibe).lower()
    if persona_mode == "KEYNOTE_SENTIMENT_B2B":
        return clip(
            f"{comedian_name}: the room answered with {vibe}, and the classifier reads the line as {pct}% {label}. "
            f"Verdict: {profile['verdict_headlines'][verdict_tag].title()}. Keep lines like this near the top of the talk.",
            600,
        ) or label
    return clip(
        f"{comedian_name}, my embedding classifier is {pct}% sure that was {label}, and the room gave you {vibe}. "
        f"Our writers' room is buffering, so this roast comes from the stage-safe scorer: "
        f"{profile['verdict_headlines'][verdict_tag].title()}.",
        600,
    ) or label


def deterministic_memory_note(
    *, source: str, comedian_name: str, nth: int, persona_mode: str, predicted_class: str,
    repeated_theme: bool, penalty: int,
) -> str:
    """Callback note. `source` names the memory that produced the facts (honest provider label)."""
    label = class_label(persona_mode, predicted_class)
    if repeated_theme:
        text = f"{source}: {ordinal(nth)} joke from {comedian_name} tonight, and another {label} in a row!"
    else:
        text = f"{source}: {ordinal(nth)} joke from {comedian_name} tonight, switching it up with {label}."
    if penalty:
        text += f" Repeat-theme penalty: -{penalty}."
    return clip(text, 300) or text


def deterministic_upgrade(*, persona_mode: str) -> str:
    if persona_mode == "KEYNOTE_SENTIMENT_B2B":
        return "Lead with the customer pain in five words, then land the launch in one sentence."
    return "Same setup, sharper twist: swap the expected word for an AWS service the whole room has been paged by."
