---
inclusion: always
---

# Bedrock ML & AWS Standards

- **Region:** `us-east-1`. Credentials come from the default AWS CLI profile / IAM role only.
- **Clients:** create clients with `botocore.config.Config(connect_timeout=3, read_timeout=20, retries={"max_attempts": 2, "mode": "adaptive"})`.
- **Converse:** ALWAYS set `maxTokens` / `max_tokens` explicitly. The model maximum silently reserves quota and causes throttling.

## ML embeddings (Layer A)
**Primary:** `amazon.nova-2-multimodal-embeddings-v1:0` via `boto3.client("bedrock-runtime").invoke_model()` with exactly this body:
```python
body = {"schemaVersion": "nova-multimodal-embed-v1", "taskType": "SINGLE_EMBEDDING",
        "singleEmbeddingParams": {"embeddingPurpose": "CLASSIFICATION", "embeddingDimension": 1024,
                                  "text": {"truncationMode": "END", "value": text}}}
resp = client.invoke_model(modelId="amazon.nova-2-multimodal-embeddings-v1:0", body=json.dumps(body),
                           contentType="application/json", accept="application/json")
vector = json.loads(resp["body"].read())["embeddings"][0]["embedding"]
```
- **Fallback 1:** `amazon.titan-embed-text-v2:0`, body `{"inputText": text, "dimensions": 1024, "normalize": True}`, read `json.loads(resp["body"].read())["embedding"]`.
- **Fallback 2 (offline stage safety):** deterministic local 1024-dim projection. Feature-hash word unigrams + char 3-5 grams with `hashlib.blake2b` (NEVER the built-in `hash()`, which is salted per process), signed buckets, L2-normalized. The ML math must never crash.
- **STRICTLY FORBIDDEN:** `langchain_community.embeddings.BedrockEmbeddings` and any LangChain embedding wrapper (incompatible with the Nova schema).
- **Never mix embedding spaces.** Centroids, the k-NN corpus and the query vector must come from the same model. The cache `backend/.ml_cache/centroids.json` (gitignored) holds corpus vectors + centroids per model id, so warm restarts make zero Bedrock calls. When a fallback activates, switch the whole space to it.
- **ML math:** pure NumPy (cosine, temperature softmax `T = 0.12`, top-3 k-NN, cliche threshold 78 for Bedrock embeddings, online centroid update `η = 0.2`). Load every constant from `contracts/api-contract.json` → `x-scoring-rules` at startup; never redefine or invent them. Centroids bootstrap from `contracts/dad-joke-ml-corpus.json`.
- **Code map:** `backend/ml/embeddings.py` (providers), `backend/ml/classifier.py` (centroids, k-NN, `update_online_centroid`), `backend/ml/fusion.py` (`score_multimodal`, re-exported by the classifier).

## Agentic core (Layer C)
- **Framework:** Strands Agents SDK (`strands-agents`) hosted on Bedrock AgentCore Runtime. Entrypoint: `from bedrock_agentcore.runtime import BedrockAgentCoreApp`, then `app = BedrockAgentCoreApp()`, `@app.entrypoint`, `app.run()`.
- **Python deps:** `backend/requirements.txt` = `backend/pyproject.toml` (`strands-agents`, `bedrock-agentcore[strands-agents]`, `boto3`, `numpy`, `fastapi`, `uvicorn`, `pydantic`, `httpx`).
- **Deploy:** with the AgentCore CLI (`npm install -g @aws/agentcore`, then `agentcore create` / `agentcore dev` / `agentcore deploy`). Template: `agent-python-strands`.
- **STRICTLY FORBIDDEN:** Bedrock Agents Classic (`bedrock-agent` action groups, in maintenance mode) and the legacy `bedrock-agentcore-starter-toolkit`. Uninstall the toolkit if present; it also ships an `agentcore` command.
- **Invocation:** `runtimeSessionId` = contract `session_id` (≥ 33 chars). Each session ID gets its own microVM, which is reaped after idle timeout (default 15 min).
  - Use ONE session ID for every judge and feedback call in a show run, so in-memory centroids and the turn mirror persist: `TvStateSnapshot.show_session_id` from mcp-server (`RESET_STAGE` starts a new one, per `seed-data.json` → `demo_session.session_id_rule`).
  - Online centroids persist to DynamoDB (`DJC_TABLE_NAME`) and the local cache; `CENTROID_SNAPSHOT_LOCAL` flags a local-only write.
- **Entrypoints:** `backend/app.py` (`BedrockAgentCoreApp`) takes `AgentCoreInvocationPayload` (`action` = `JUDGE_JOKE` | `ONLINE_FEEDBACK`). `backend/server.py` (FastAPI, no login walls) wraps the same engine: `/health`, `/invocations`, `/ml/feedback`, `/ml/stats`, `/scenarios`, `/leaderboard`, `/telemetry/latest`.
- **Tools:** 4 typed Strands `@tool` functions in `backend/tools/`, invoked by code via `agent.tool.<name>(...)` on every turn, never left to LLM discretion. Order: `get_comedian_profile_and_history`, `run_bedrock_ml_dad_joke_classifier` (in parallel with Nova 2 Lite), `log_comedy_leaderboard_and_metrics`, `dispatch_firetv_broadcast_update` (non-blocking POST to mcp-server `tv-state`). Record each in `tools_invoked`.
- **Stage modes:** `DJC_OFFLINE=1` keeps the real local ML math with zero AWS calls. `DEMO_OFFLINE_FALLBACK=true`, a transient Bedrock error on a seeded scenario, or any unexpected exception replays `seed-data.json` fixtures with `RUNTIME_FIXTURE`.
- **Verify:** `python backend/tests/test_ml_and_agent_smoke.py` (offline) and `--live` (real Bedrock) must print 20/20.
- **LLM output:** `agent(prompt, structured_output_model=PydanticModel)` → `result.structured_output`. On `StructuredOutputException`, use the deterministic fallback.

## Foundation models (active IDs ONLY, Converse API via Strands `BedrockModel`)
- **Fast pun dissection + Text Wit (0-50):** `us.amazon.nova-2-lite-v1:0`, `max_tokens=400`.
- **Roast, ML explanation, upgraded punchline:** `us.anthropic.claude-sonnet-4-6`, `max_tokens=600`.
- **STRICTLY FORBIDDEN:** EOL `us.anthropic.claude-sonnet-4-20250514-v1:0` (and any `claude-sonnet-4-20250514` variant) and approval-gated models (e.g. Claude Mythos). `scripts/hook_guard.py` blocks the EOL ID.

## Memory
- **Config:** `AgentCoreMemorySessionManager` + `AgentCoreMemoryConfig(memory_id=env AGENTCORE_MEMORY_ID, session_id=..., actor_id=comedian_id)`, imported from `bedrock_agentcore.memory.integrations.strands.{config,session_manager}`.
- **Session IDs:** enforce `len(session_id) >= 33` (e.g. `f"djc-{room}-{uuid4().hex}"`). Use the context manager or `close()` to flush.
- **Turn mirror:** write every turn synchronously to a local mirror (DynamoDB when configured) and read `memory_hits` / repeated themes from it first. AgentCore Memory is persistence + long-term recall; stage reads never depend on `ListEvents` eventual consistency.
- **Repeated theme:** the same `actor_id` already told a joke with the same `predicted_class` this session. It is deterministic and never derived from LLM prose.
- **Fallback:** missing memory ID or a failed call → `memory_provider="LOCAL_MIRROR"`, with `MEMORY_LOCAL_MIRROR` in `fallback_used`.

## Guardrail (live PG-13 bouncer)
- **Wiring:** attach it on the Nova 2 Lite Strands `BedrockModel(..., guardrail_id=env BEDROCK_GUARDRAIL_ID, guardrail_version=env BEDROCK_GUARDRAIL_VERSION or "1", guardrail_trace="enabled", guardrail_redact_input=True, guardrail_latest_message=True)`. Nova gets a fresh agent per turn, so a blocked line can never poison the next turn.
- **Bad id/version:** a `ValidationException` about the guardrail disables it for the process (logged as an error), and Nova keeps running without it. The local policy mirror then becomes the bouncer, with `guardrail_status="ERROR"`.
- **Detection:** triggers on `result.stop_reason == "guardrail_intervened"`, or a `StructuredOutputException` on a turn whose guardrail trace shows an intervention.
  - Set `verdict_tag="HOOKED_OFF_STAGE"`, `total_score=0`, `guardrail_status="INTERVENED"`, and skip Claude.
  - Replace `joke_text` with `x-scoring-rules.redacted_joke_text`.
  - Never crash, never show raw blocked text.
- **Fallback:** when the guardrail is unconfigured or errors, match `seed-data.json` → `guardrail_seed.heckler_word_list` (case-insensitive) and flag `GUARDRAIL_LOCAL_BLOCKLIST`.
- **Provisioning:** `infra/` script, idempotent, publishes version `1`.
  - Content filters input `HIGH` for SEXUAL, VIOLENCE, HATE, INSULTS, MISCONDUCT and PROMPT_ATTACK (PROMPT_ATTACK output must be `NONE`).
  - Set INSULTS output to `LOW`, so Claude's playful roasts are not falsely blocked.
  - Add the managed PROFANITY list plus custom heckler words from Scenario 3.
  - Rehearse Scenarios 1-2 to confirm zero false blocks.

## Device MCP bridge (`mcp-server/`, port 8081)
- **SDK:** TypeScript `@modelcontextprotocol/sdk@^1.32`, the v1.x line, which implements MCP spec `2025-11-25`. Use `McpServer` + `server.registerTool(...)` with zod (`zod@^4`). Do NOT mix in v2 packages (`@modelcontextprotocol/server`).
- **Transport:** `StreamableHTTPServerTransport` on a single `/mcp` endpoint (POST/GET/DELETE), stateful via `sessionIdGenerator: () => randomUUID()`, with `enableJsonResponse: true` (Lambda-friendly, no long-lived SSE).
  - Sessions live in a map keyed by `Mcp-Session-Id`, one transport + `McpServer` per session; only `initialize` opens one, idle sessions are evicted.
  - NEVER use the legacy HTTP+SSE transport (`SSEServerTransport`).
- **MCP tools** (`api-contract.json` → `x-mcp-tools`): `submit_spoken_dad_joke`, `get_firetv_stage_state`, `submit_crowd_ml_feedback`, `get_next_dad_joke_prompt`.
  - Every result carries `content` (text), `structuredContent` (validated by `outputSchema`) and `_meta` (`dispatch_overhead_ms`, `backend_ms`, fallbacks).
  - Server dispatch overhead stays under 100 ms, excluding backend inference.
- **CORS** (mounted before every route): `exposedHeaders: ['Mcp-Session-Id']`, `allowedHeaders: ['Content-Type', 'mcp-session-id', 'mcp-protocol-version']`. Browser MCP clients send the protocol-version header after `initialize`. The stage key is added server-side, so it needs no CORS entry.
- **REST beside MCP** (`api-contract.json` → `x-endpoints`):
  - `POST /api/device/bee-webhook`: forgiving extraction per `x-bee-webhook-extraction`.
    - Accepts any JSON or raw text; the default speaker is "Stage Comedian".
    - Stores `latest_bee_utterance` plus a rolling 20-entry `bee_event_log`.
    - Always returns 200 with a `BeeWebhookAck`.
    - `?auto_score=true[&crowd_vibe=]` scores the joke at once.
  - `GET /api/device/tv-state[?since=<state_version>&wait_ms=<=25000]`: `TvStateSnapshot`. With `since` it long-polls, so the TV and console see changes in milliseconds.
  - `POST /api/device/tv-state`: `TvStateUpdateRequest`. `agent_response` is idempotent by `joke_id`.
  - `POST /api/device/trigger`: `DeviceTriggerRequest` with actions `SCORE_JOKE` (async by default, `wait_for_result`), `CROWD_FEEDBACK`, `NEXT_PROMPT` and `RESET_STAGE` (new `show_session_id`). Refusals return 200 with `accepted: false`.
  - Write routes require the stage key (header `x-stage-key`, or `key` query param for Bee). An unset `STAGE_KEY` (local dev) skips auth with a warning.
- **mcp-server never calls Bedrock**; it calls the backend:
  - `BACKEND_MODE=http` → `POST {BACKEND_URL}/invocations` and `/ml/feedback`; `agentcore` → `InvokeAgentRuntime` (`@aws-sdk/client-bedrock-agentcore`, `runtimeSessionId = show_session_id`).
  - If the backend is unreachable, it serves `seed-data.json` → `stage_safe_fallbacks` (`RUNTIME_FIXTURE`) and still syncs the TV.
  - The frontend `/api/judge` route sends `SCORE_JOKE` here instead of calling the backend itself. When the console falls back (stage-safe mode, refusal, no verdict in 30 s, bridge down), it replays a seed fixture locally and makes one POST of it as `agent_response` (idempotent by `joke_id`); the TV gets it whenever the bridge is reachable.
- **Show session:** `TvStateSnapshot.show_session_id` is the one session for every judge and feedback call in a show run. Clients read it from tv-state instead of generating their own.
- **Verify:** `npx tsx mcp-server/scripts/verify-mcp.ts` must print 19/19 (it spawns the offline backend when `backend/.venv` exists).

## Fire TV hardware
Fire TV Stick 4K Max runs **Fire OS 8 (Android-based), NOT Vega OS**. Serve the fullscreen 16:9 `/tv` route to Amazon Silk Browser. Do NOT generate Vega OS `.vpkg` files or use Vega/Kepler SDKs.

## Telemetry contract (every turn response)
`contracts/api-contract.json` is authoritative; build every payload with `contracts/models.py` and never hand-roll dicts.
- **`ml_classification` (`MlClassificationResult`):**
  - `embedding_model_id`, `vector_dimensions` (1024)
  - `dad_joke_probability` (0-100), `predicted_class` (argmax), `class_probabilities` (5 keys summing to 1)
  - `cliche_similarity` (0-100), `nearest_known_joke`, `is_cliche_repeat`
  - `acoustic_feature_score`, `online_centroid_version`
- **`aws_telemetry` (`AwsTelemetry`):**
  - `embedding_model_id`; `llm_model_id`: the model that wrote the final narrative (`standup_roast` + `ml_rationale`).
  - `routing_reason`: which models ran and why.
  - `latency_ms`: `{embedding, nova_lite, claude_sonnet, memory, total}`.
  - `tools_invoked`; `memory_provider`, `memory_hits`.
  - `guardrail_status`: `NONE` | `INTERVENED` | `NOT_CONFIGURED` | `ERROR`.
  - `aws_services_used`; `fallback_used` (`FallbackCode` list, empty when none).
- **Values:** report the IDs actually used, including fallbacks. Never hardcode telemetry values.
