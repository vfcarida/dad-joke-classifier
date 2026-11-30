"""Tool 3: record the judged turn and return the live leaderboard."""

from strands import tool

from memory.session import TurnRecord, normalize_session_id, now_ms
from tools.runtime import get_runtime


@tool
def log_comedy_leaderboard_and_metrics(
    actor_id: str,
    persona_mode: str,
    comedian_name: str,
    total_score: int,
    dad_joke_probability: float,
    verdict_tag: str,
    predicted_class: str,
    session_id: str = "",
    joke_id: str = "",
    joke_text: str = "",
) -> dict:
    """Write the turn to the synchronous mirror (and DynamoDB when configured) and rank comedians.

    Args:
        actor_id: Comedian slug.
        persona_mode: DAD_JOKE_CLUB or KEYNOTE_SENTIMENT_B2B.
        comedian_name: Display name of the comedian.
        total_score: Final 0-100 score.
        dad_joke_probability: 0-100 dad-family probability mass from the classifier.
        verdict_tag: Contract VerdictTag.
        predicted_class: Contract HumorClass predicted by the classifier.
        session_id: Show session id.
        joke_id: Id of the judged joke.
        joke_text: Joke text as stored (already redacted when the guardrail blocked it).
    """
    runtime = get_runtime()
    session = normalize_session_id(session_id)
    wrote_dynamodb = runtime.memory.record(
        TurnRecord(
            session_id=session,
            actor_id=actor_id,
            comedian_name=comedian_name,
            persona_mode=persona_mode,
            joke_id=joke_id,
            joke_text=joke_text,
            predicted_class=predicted_class,
            total_score=int(total_score),
            dad_joke_probability=float(dad_joke_probability),
            verdict_tag=verdict_tag,
            recorded_at_ms=now_ms(),
        )
    )
    board = runtime.memory.leaderboard(session)
    return {
        "session_id": session,
        "recorded": True,
        "wrote_dynamodb": wrote_dynamodb,
        "memory_provider": runtime.memory.memory_provider,
        "leaderboard": [entry.model_dump(mode="json") for entry in board],
    }
