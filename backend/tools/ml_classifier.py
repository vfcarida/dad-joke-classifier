"""Tool 2: the Amazon Bedrock embedding ML classifier + k-NN cliche detector + room acoustics."""

from strands import tool

from ml.classifier import room_acoustic_score
from tools.runtime import get_runtime


@tool
def run_bedrock_ml_dad_joke_classifier(
    joke_text: str, comedian_name: str, acoustic_telemetry: dict, session_id: str = ""
) -> dict:
    """Classify a joke with 1024-dim Bedrock embeddings and score the room reaction.

    Cosine similarity to 5 class centroids with temperature softmax, k-NN cliche detection over the
    labeled corpus plus this session's jokes, and the deterministic 0-50 room acoustic score.

    Args:
        joke_text: The joke as transcribed by Bee Frontier or typed by the judge.
        comedian_name: Display name of the comedian.
        acoustic_telemetry: AcousticTelemetry contract object from the 4-second room meter.
        session_id: Show session id; enables the session part of the k-NN index.
    """
    runtime = get_runtime()
    core = runtime.classifier.classify(joke_text, session_id=session_id or None)
    crowd_vibe, room = room_acoustic_score(acoustic_telemetry)
    summary = core.summary()
    summary.update(comedian_name=comedian_name, crowd_vibe=crowd_vibe, acoustic_feature_score=room)
    return summary
