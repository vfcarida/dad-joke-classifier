"""Structured-output schemas. Strands turns each into a forced tool call, so no prose is parsed.

Limits are a little looser than the API contract so a long answer is clipped by code instead of
failing validation on stage; numeric ranges match the contract exactly.
"""

from pydantic import BaseModel, Field


class PunDissection(BaseModel):
    """Linguistic dissection of one joke and its text-only wit score."""

    setup: str = Field(max_length=400, description="The setup sentence or question, verbatim or lightly trimmed.")
    punchline: str = Field(max_length=400, description="The punchline, verbatim or lightly trimmed. Empty if none.")
    pun_trigger_phrase: str = Field(
        max_length=160,
        description="The exact words where the double meaning pivots (for example 'no long-term commitment'). Empty if there is no pun.",
    )
    text_wit_score: int = Field(
        ge=0,
        le=50,
        description=(
            "Text-only wit, 0-50. 0-10: not a joke or only an insult. 11-20: weak or a recycled cliche. "
            "21-30: solid dad joke. 31-40: clever, tight double meaning. 41-50: exceptional and original."
        ),
    )


class RoastOutput(BaseModel):
    """Narrative for the stage and the AWS Live ML & Engine Inspector."""

    standup_roast: str = Field(
        max_length=700,
        description="At most 3 sentences in the narrator voice. Cite exactly one live number from the facts.",
    )
    ml_rationale: str = Field(
        max_length=480,
        description="At most 2 sentences explaining how the embedding classifier, the k-NN cliche detector and the room acoustics produced the verdict, with numbers.",
    )
    upgraded_punchline: str | None = Field(
        default=None,
        max_length=360,
        description="A sharper version of the joke, only when want_upgrade is true; otherwise null.",
    )
    memory_callback_note: str | None = Field(
        default=None,
        max_length=360,
        description="One-sentence callback to the comedian's earlier jokes when memory facts list any; otherwise null.",
    )
