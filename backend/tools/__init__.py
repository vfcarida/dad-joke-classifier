"""The 4 forced, typed Strands tools. Code invokes them every turn; the LLM never picks them."""

from tools.comedian_profile import get_comedian_profile_and_history
from tools.firetv_dispatch import dispatch_firetv_broadcast_update
from tools.leaderboard import log_comedy_leaderboard_and_metrics
from tools.ml_classifier import run_bedrock_ml_dad_joke_classifier

ALL_TOOLS = [
    get_comedian_profile_and_history,
    run_bedrock_ml_dad_joke_classifier,
    log_comedy_leaderboard_and_metrics,
    dispatch_firetv_broadcast_update,
]
TOOL_ORDER = [t.tool_name for t in ALL_TOOLS]

__all__ = ["ALL_TOOLS", "TOOL_ORDER"] + TOOL_ORDER
