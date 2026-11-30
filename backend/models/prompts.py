"""System and user prompts for the two Bedrock models. Facts go in as JSON; answers come back as tools."""

import json
from typing import Any

from contract_bridge import PERSONA_PROFILES

NOVA_SYSTEM_PROMPT = (
    "You are a precise comedy linguist. Dissect the joke you are given: setup, punchline, and the exact "
    "phrase where the double meaning pivots. Score text-only wit from 0 to 50 with the rubric in the schema. "
    "Be strict: recycled internet classics score 20 or less, and insults without wordplay score 10 or less. "
    "Judge only the text. Always answer through the provided tool."
)


def nova_user_prompt(joke_text: str, persona_mode: str) -> str:
    context = "a keynote line from a conference talk" if persona_mode == "KEYNOTE_SENTIMENT_B2B" else "a dad joke"
    return f"Dissect {context}:\n<joke>{joke_text}</joke>"


def claude_system_prompt(persona_mode: str) -> str:
    voice = PERSONA_PROFILES[persona_mode]["narrator_voice"]
    return (
        f"{voice}\n"
        "Rules: stay PG-13 and playful, never use profanity, never insult identity or appearance, and never "
        "invent statistics: only use numbers that appear in the facts JSON. Keep the roast to 3 sentences "
        "and the ML rationale to 2 sentences. Answer only through the provided tool."
    )


def claude_user_prompt(facts: dict[str, Any]) -> str:
    want_upgrade = bool(facts.get("want_upgrade"))
    has_memory = bool(facts.get("memory", {}).get("earlier_jokes"))
    return (
        "Facts from the Dad Joke Classifier engine (JSON):\n"
        f"{json.dumps(facts, ensure_ascii=False, indent=1)}\n\n"
        f"- upgraded_punchline: {'write one sharper punchline' if want_upgrade else 'must be null'}.\n"
        f"- memory_callback_note: {'one sentence calling back to the earlier jokes listed in memory' if has_memory else 'must be null'}.\n"
        "- ml_rationale: explain how the 1024-dim embedding classifier, the k-NN cliche detector and the "
        "room acoustics combined into the total score and verdict."
    )
