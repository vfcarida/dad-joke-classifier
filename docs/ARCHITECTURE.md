# Architecture

![Dad Joke Classifier AWS architecture](architecture-diagram.svg)

The diagram source is `frontend/src/lib/architectureSvg.ts`. Regenerate the SVG (here and in `frontend/public/`) and the PNG with:

```
npm --prefix frontend run render:architecture
```

## Data flow (one turn)

1. **Bee Frontier** transcribes the joke on the wearable and posts text only (`bee stream --types new-utterance`) to the device bridge `POST /api/device/bee-webhook?key=<STAGE_KEY>`. Raw audio never leaves Bee.
2. **The GET IT? GET IT?! game show** (`/` on a laptop, `/tv` on the Fire TV) picks up the utterance from the bridge `tv-state` long-poll and captures 4 s of room reaction with the Web Audio `AnalyserNode` (or a reaction preset).
3. The frontend route `/api/judge` adds the stage key server-side and sends `SCORE_JOKE` to the **device bridge** (`mcp-server/`, MCP Streamable HTTP `2025-11-25` plus REST).
4. The bridge invokes the **Strands agent on AgentCore Runtime** (`InvokeAgentRuntime`, `runtimeSessionId = show_session_id`).
5. The agent runs its 4 tools in a fixed order:
   1. `get_comedian_profile_and_history` reads the turn mirror and AgentCore Memory.
   2. `run_bedrock_ml_dad_joke_classifier` embeds the joke with Nova Multimodal Embeddings (1024-dim). It runs cosine + temperature softmax over 5 class centroids and a k-NN cliche check, in parallel with Nova 2 Lite pun dissection behind the Bedrock Guardrail.
   3. Deterministic fusion (`score_multimodal`) runs, then Claude Sonnet 4.6 writes the roast, rationale and upgraded punchline. `log_comedy_leaderboard_and_metrics` records the turn.
   4. `dispatch_firetv_broadcast_update` sends the verdict to the bridge.
6. **Fire TV Stick 4K Max** (Silk Browser, `/tv`) long-polls `tv-state?since=` and renders the Dad-O-Meter, class bars, waveform, verdict stamp and SFX.
7. **👍 DAD APPROVED / 👎 NOT A DAD** (`CROWD_FEEDBACK`) moves the class centroid online. The new centroids persist to DynamoDB.

Every AWS call has a deterministic fallback, recorded in `aws_telemetry.fallback_used`.

## AWS services

| Service | Role |
|---|---|
| Amazon Bedrock Runtime | Embeddings (InvokeModel) and Converse calls |
| Nova Multimodal Embeddings (`amazon.nova-2-multimodal-embeddings-v1:0`) | 1024-dim `CLASSIFICATION` vectors for the centroid classifier and k-NN |
| Nova 2 Lite (`us.amazon.nova-2-lite-v1:0`) | Pun dissection and Text Wit (0-50) |
| Claude Sonnet 4.6 (`us.anthropic.claude-sonnet-4-6`) | Roast, ML explanation, upgraded punchline |
| Amazon Bedrock Guardrails | PG-13 bouncer on the Nova call (`HOOKED_OFF_STAGE`) |
| Amazon Bedrock AgentCore Runtime | Hosts the Strands agent, one microVM per show session |
| Amazon Bedrock AgentCore Memory | Comedian history, repeated themes and room taste |
| Amazon DynamoDB | Turn mirror and online centroid snapshots |
| Amazon S3 | Centroid snapshot and the deploy bundle (private bucket) |
| Amazon EC2 + Amazon CloudFront | Public HTTPS host for the backend, device bridge and frontend (`infra/deploy_cloud_host.py`) |
| AWS Systems Manager | Host config (SecureString) and keyless redeploys over Run Command |
| AWS Amplify Hosting | Target frontend host (`amplify.yml`, `WEB_COMPUTE`, `appRoot: frontend`) |

## Deploy scripts

```
python infra/setup_aws_resources.py
python infra/deploy_agentcore.py
python infra/deploy_cloud_host.py
```

Each script is idempotent and writes only non-secret resource IDs to the gitignored `.env.deployed`.
