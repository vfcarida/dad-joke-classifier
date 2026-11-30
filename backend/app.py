"""Amazon Bedrock AgentCore Runtime entrypoint (`agentcore deploy`, `agentcore dev`).

Body: AgentCoreInvocationPayload {"action": "JUDGE_JOKE" | "ONLINE_FEEDBACK", ...}, or a bare
AgentInvocationRequest. Invalid input returns an ErrorResponse body instead of raising.
"""

import logging
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from bedrock_agentcore.runtime import BedrockAgentCoreApp  # noqa: E402
from pydantic import ValidationError  # noqa: E402

from agent import format_validation_error, get_engine  # noqa: E402

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
app = BedrockAgentCoreApp()


@app.entrypoint
def invoke(payload, context=None):  # noqa: ANN001 - signature required by BedrockAgentCoreApp
    if not isinstance(payload, dict):
        return {"error_code": "INVALID_REQUEST", "message": "payload must be a JSON object"}
    try:
        return get_engine().handle_invocation(payload, via_agentcore=True)
    except ValidationError as exc:
        return format_validation_error(exc)


if __name__ == "__main__":
    app.run()
