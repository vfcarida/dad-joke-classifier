"""Tool 1: comedian profile and history from the synchronous turn mirror."""

from strands import tool

from memory.session import normalize_session_id
from tools.runtime import get_runtime


@tool
def get_comedian_profile_and_history(actor_id: str, persona_mode: str, session_id: str = "") -> dict:
    """Return the comedian's profile and earlier turns in this show session.

    Reads the synchronous turn mirror, so a callback never waits on AgentCore Memory consistency.

    Args:
        actor_id: Comedian slug (AgentCore Memory actor id).
        persona_mode: DAD_JOKE_CLUB or KEYNOTE_SENTIMENT_B2B.
        session_id: Show session id (padded to at least 33 characters).
    """
    runtime = get_runtime()
    session = normalize_session_id(session_id) if session_id else (runtime.memory.latest_session_id or "")
    turns = runtime.memory.history(session, actor_id) if session else []
    scores = [t.total_score for t in turns]
    return {
        "actor_id": actor_id,
        "persona_mode": persona_mode,
        "session_id": session,
        "jokes_told": len(turns),
        "best_score": max(scores) if scores else 0,
        "average_score": round(sum(scores) / len(scores), 1) if scores else 0.0,
        "memory_provider": runtime.memory.memory_provider,
        "history": [
            {
                "joke_id": t.joke_id,
                "joke_text": t.joke_text,
                "predicted_class": t.predicted_class,
                "total_score": t.total_score,
                "verdict_tag": t.verdict_tag,
                "persona_mode": t.persona_mode,
            }
            for t in turns
        ],
    }
