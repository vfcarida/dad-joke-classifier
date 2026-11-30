# Design Document: Dad Joke Classifier

## 1. Overview

The system judges one spoken joke per turn using two input channels:
- **Joke text** from the Bee Frontier wearable.
- **Room reaction:** 4 s of acoustic features from the Web Audio API.

Turns run through three layers on Amazon Bedrock:
- **Layer A, ML:** Nova Multimodal Embeddings, a centroid classifier, a k-NN cliche detector and online learning.
- **Layer B, fusion:** a deterministic acoustic + text scoring formula.
- **Layer C, agentic:** a Strands agent on AgentCore Runtime routing Nova 2 Lite and Claude Sonnet 4.6, with AgentCore Memory and Bedrock Guardrails.

A Fire TV Stick 4K Max renders the verdict at 10 feet. View 2 reuses the identical engine as a keynote sentiment classifier.

**Design principles**
1. **Contracts first.** Every payload is defined once in `contracts/api-contract.json` and mirrored 1:1 in `contracts/models.py` and `contracts/types.ts`. Every constant lives in `x-scoring-rules`.
2. **Deterministic numbers.** LLMs only return schema-validated fields (`text_wit_score`, `pun_trigger_phrase`, prose). All scores, verdicts, SFX and colors come from pure functions.
3. **Stage-safe by construction.** Every AWS call has a deterministic fallback recorded in `aws_telemetry.fallback_used`. `DJC_OFFLINE=1` runs the full stack with no AWS.
4. **Disjoint ownership.** Each Wave 1 track owns separate folders or files, so parallel work never merges into the same file.

## 2. Architecture

```mermaid
flowchart LR
  subgraph L1["Layer 1: Amazon Devices and Room"]
    BEE["Bee Frontier Edition<br/>hands-free transcript"]
    TV["Fire TV Stick 4K Max<br/>Fire OS 8, Silk Browser"]
    MIC["Judge laptop microphone<br/>Web Audio AnalyserNode"]
  end

  subgraph L2["Layer 2: Experience - Next.js on AWS Amplify Gen 2"]
    JUDGE["Judge Control Center<br/>route: /"]
    STAGE["Comedy Club Scoreboard<br/>route: /tv"]
    ROUTES["Route handlers<br/>/api/judge, /api/feedback, /api/stage, /api/bee"]
  end

  subgraph L3["Layer 3: Device Bridge - mcp-server on AWS Lambda"]
    WEBHOOK["POST /api/device/bee-webhook"]
    TVSTATE["GET and POST /api/device/tv-state"]
    MCPEP["/mcp Streamable HTTP<br/>MCP spec 2025-11-25"]
    DDB[("Amazon DynamoDB<br/>TV state + turn mirror")]
  end

  subgraph L4["Layer 4: Agentic Brain - Amazon Bedrock AgentCore Runtime"]
    AGENT["Strands Agent<br/>BedrockAgentCoreApp"]
    TOOLS["4 deterministic Strands tools"]
    NOVA["Nova 2 Lite<br/>us.amazon.nova-2-lite-v1:0"]
    GR["Amazon Bedrock Guardrails<br/>version 1"]
    CLAUDE["Claude Sonnet 4.6<br/>us.anthropic.claude-sonnet-4-6"]
    MEM["AgentCore Memory"]
  end

  subgraph MLP["Bedrock ML Vector Pipeline - backend/ml"]
    EMB["Nova Multimodal Embeddings<br/>1024-dim, CLASSIFICATION"]
    COS["Cosine vs 5 class centroids"]
    SMX["Softmax, T = 0.12"]
    KNN["k-NN cliche detector<br/>corpus + session jokes"]
    OCL["Online centroid update<br/>eta = 0.2"]
    FUSE["Acoustic + text fusion<br/>total_score, verdict_tag"]
    CDB[("Amazon DynamoDB + .ml_cache<br/>online centroids")]
  end

  BEE -->|"transcript JSON"| WEBHOOK
  WEBHOOK --> TVSTATE
  MCPEP --- TVSTATE
  TVSTATE --- DDB
  TV --- STAGE
  STAGE -->|"long-poll since=version"| TVSTATE
  JUDGE -->|"long-poll since=version"| TVSTATE
  TVSTATE -->|"POST /invocations, /ml/feedback"| AGENT
  MIC -->|"4 s AcousticTelemetry"| JUDGE
  JUDGE --> ROUTES
  ROUTES -->|"POST /api/device/trigger SCORE_JOKE"| TVSTATE
  ROUTES -.->|"stage-safe replay: POST agent_response"| TVSTATE
  AGENT --> TOOLS
  AGENT --> NOVA
  NOVA --- GR
  AGENT --> CLAUDE
  CLAUDE --- MEM
  TOOLS --> EMB
  EMB --> COS --> SMX --> FUSE
  EMB --> KNN --> FUSE
  OCL --> COS
  OCL --> CDB
  TOOLS --> MEM
```

### 2.1 Component, owner and runtime map

| Component | Folder | Wave 1 track | Local run | Deployed on | Port |
|---|---|---|---|---|---|
| ML core (embeddings, classifier, fusion) | `backend/ml/`, `backend/contract_bridge.py`, `backend/config.py`, `backend/pyproject.toml`, `backend/requirements.txt`, `backend/tests/` | A1 | `python backend/ml/classifier.py --offline` | AgentCore Runtime | — |
| Agent, router, tools, memory + entrypoints | `backend/agent.py`, `backend/models/`, `backend/tools/`, `backend/memory/`, `backend/narrative.py`, `backend/device.py`, `backend/stage_fallback.py`, `backend/app.py`, `backend/server.py` | A2 | `python backend/server.py` | AgentCore Runtime (`agentcore deploy`) | 8080 (FastAPI `server.py`, or `agentcore dev` instead) |
| Device bridge | `mcp-server/` | B | `npm --prefix mcp-server run dev` | As built: EC2 host behind CloudFront (`infra/deploy_cloud_host.py`, `BACKEND_MODE=agentcore`), which also serves the public FastAPI backend and an interim frontend. Planned: AWS Lambda + Function URL | 8081 |
| Fire TV stage + frontend scaffold | `frontend/` scaffold, `frontend/src/app/tv/`, `frontend/src/components/{tv,viz}/`, `frontend/src/lib/{contracts,api,useStageState,fallback,format,comedySfx}.ts` | C1 | `npm --prefix frontend run dev` | AWS Amplify Gen 2 (`WEB_COMPUTE`) | 3000 |
| Judge Control Center + route handlers | `frontend/src/app/page.tsx`, `frontend/src/app/api/`, `frontend/src/components/{judge,ui}/`, `frontend/src/lib/{acousticMeter,architectureSvg,bff}.ts`, `frontend/src/lib/server/`, `frontend/scripts/` | C2 | same app | same app | 3000 |
| Contracts | `contracts/` | frozen | — | bundled | — |

## 3. One live turn: Bee + room audio → Bedrock ML / AgentCore → Fire TV

```mermaid
sequenceDiagram
  autonumber
  participant Bee as Bee Frontier
  participant Bridge as mcp-server
  participant Judge as Judge Control Center
  participant Route as Next.js /api/judge
  participant RT as AgentCore Runtime (Strands)
  participant Emb as Nova Multimodal Embeddings
  participant Nova as Nova 2 Lite + Guardrail
  participant Mem as Turn mirror + AgentCore Memory
  participant Claude as Claude Sonnet 4.6
  participant TV as Fire TV /tv

  Bee->>Bridge: POST /api/device/bee-webhook (utterance JSON)
  Bridge-->>Bee: 200 BeeWebhookAck
  Note over Bridge: latest_bee_utterance + bee_event_log, stage_status LISTENING_TO_CROWD, state_version plus 1
  par long-poll since=state_version
    TV->>Bridge: GET /api/device/tv-state
  and
    Judge->>Bridge: GET /api/device/tv-state
  end
  TV->>TV: show captured joke, LISTENING
  Judge->>Judge: record 4 s of room audio into AcousticTelemetry
  Judge->>Route: POST /api/judge (AgentInvocationRequest)
  Route->>Bridge: POST tv-state (is_judging true)
  Route->>RT: InvokeAgentRuntime JUDGE_JOKE (runtimeSessionId = session_id)
  RT->>Mem: get_comedian_profile_and_history (mirror first)
  Mem-->>RT: earlier turns, memory_hits
  par Layer A
    RT->>Emb: invoke_model CLASSIFICATION, 1024 dims
    Emb-->>RT: embedding vector
    RT->>RT: run_bedrock_ml_dad_joke_classifier (cosine, softmax, k-NN, room score)
  and text wit
    RT->>Nova: Converse structured output, guardrail attached
    Nova-->>RT: pun_trigger_phrase, text_wit_score
  end
  RT->>RT: score_multimodal (total_score, verdict_tag, sfx_cue)
  alt guardrail intervened
    RT->>RT: HOOKED_OFF_STAGE, redact joke text, skip Claude
  else clean turn
    RT->>Claude: Converse structured output (roast, optional upgrade)
    Claude-->>RT: standup_roast, upgraded_punchline, memory_callback_note
  end
  RT->>Mem: log_comedy_leaderboard_and_metrics (mirror sync + DynamoDB)
  RT-)Bridge: dispatch_firetv_broadcast_update (non-blocking POST tv-state)
  RT-->>Route: AgentInvocationResponse
  Route->>Bridge: POST tv-state (agent_response)
  Route-->>Judge: AgentInvocationResponse for the Inspector
  TV->>Bridge: GET /api/device/tv-state (next poll)
  Bridge-->>TV: TvStateSnapshot with new state_version
  TV->>TV: Dad-O-Meter, class bars, waveform, verdict stamp, SFX once
```

Demo-scenario buttons enter at step 9 (`POST /api/judge` with `input_source: DEMO_SCENARIO`). Every later step follows the identical path.

## 4. Bedrock ML vector pipeline (Layer A)

### 4.1 Embeddings (`backend/ml/embeddings.py`)
- **Provider chain:** Nova → Titan → local. The active model is sticky for the process: once a fallback activates, the provider stays on it and the classifier rebuilds centroids and the index in that space.
  1. `amazon.nova-2-multimodal-embeddings-v1:0` via `invoke_model`, using the exact body in steering `02`. Read `["embeddings"][0]["embedding"]`.
  2. `amazon.titan-embed-text-v2:0` with `{"inputText", "dimensions": 1024, "normalize": true}`. Read `["embedding"]`.
  3. `local.ngram-hash-projection-v1`: word unigrams + char 3-5 grams, hashed with `hashlib.blake2b(digest_size=8)` into 1024 signed buckets, then L2-normalized.
- **Output:** every vector is a `float32` `numpy` array of shape `(1024,)`, L2-normalized.
- **Cache:** `backend/.ml_cache/centroids.json` stores corpus vectors + bootstrap centroids (+ online state) per model id, keyed by a corpus SHA-256. A cold start costs 25 parallel embedding calls once; a warm restart measured about 10 ms with 0 Bedrock calls.
- **Offline mode:** `DJC_OFFLINE=1` starts directly on the local projection.

### 4.2 Classifier (`backend/ml/classifier.py`)
- **Centroids:** `c_k = normalize(mean(e_i for i in class k))` over the 25 corpus examples.
- **Classify:** `s_k = e · c_k` (unit vectors) → `p = softmax(s / 0.12)` → `predicted_class = argmax p`, and `dad_joke_probability = 100 · Σ p_dad-family` (rounded to 0.1).
- **k-NN cliche index:** a per-session index = corpus vectors + vectors of non-blocked jokes already told in that `session_id`.
  - `cliche_similarity = 100 · max(0, max_j e · v_j)`, rounded to 0.1.
  - `nearest_known_joke` = the text of the top match.
  - `is_cliche_repeat = cliche_similarity ≥ threshold[model]`: 78 for Nova/Titan, 60 for the local projection.
  - Measured live on Nova: S1 37.6%, S2 90.0%. Measured on the local projection: S1 43.9%, S2 74.0%.
- **Online learning** (`update_online_centroid`, `POST /ml/feedback`): on `OnlineFeedbackRequest` for joke vector `e` (cached by `joke_id`, else re-embedded), the rated joke is appended to the live vector bank, then:
  - `c_y ← normalize((1 − 0.2)·c_y + 0.2·e)` for `y = confirmed_label`.
  - If the original prediction `ŷ ≠ y`: `c_ŷ ← normalize(c_ŷ − 0.1·e)`.
  - `online_centroid_version += 1`.
  - `centroid_shift = 1 − c_y_old · c_y_new`.
  - Persist to `backend/.ml_cache/centroids.json` and to DynamoDB (`pk=ML#ONLINE_CENTROIDS`, `sk=MODEL#<model>`) when `DJC_TABLE_NAME` is set; otherwise flag `CENTROID_SNAPSHOT_LOCAL`. Restarts restore the newest online version.
- **Concurrency:** one `threading.RLock` guards classification, centroid and index mutation.

## 5. Deterministic multimodal scoring formula (Layer B)

`backend/ml/fusion.py` → `score_multimodal(...)` (re-exported by `backend/ml/classifier.py`). All constants are loaded from `x-scoring-rules`. `rhu(x) = floor(x + 0.5)` (round half up; never Python's banker's `round`).

```text
crowd_vibe          = first match of: groan_energy >= 0.5        -> COLLECTIVE_DAD_GROAN
                                      laugh_burst_count >= 3     -> ROARING_LAUGH
                                      awkward_silence_s >= 3.0   -> DEAD_SILENCE_CRICKETS
                                      otherwise                  -> PITY_CHUCKLE
room_acoustic_score = clamp(rhu(base[crowd_vibe] + loudness + bursts + groan - silence), 0, 50)
                      base      = {ROARING_LAUGH: 34, COLLECTIVE_DAD_GROAN: 32, PITY_CHUCKLE: 26, DEAD_SILENCE_CRICKETS: 2}
                      loudness  = clamp((0.6 * peak_db + 0.4 * avg_db - 55) / 5, 0, 6)
                      bursts    = min(laugh_burst_count, 6) * 1.0
                      groan     = 6 * groan_energy
                      silence   = 2.5 * awkward_silence_seconds
cliche_penalty      = 5 if (is_cliche_repeat or repeated_theme) else 0
groan_honor_bonus   = 5 if (crowd_vibe == COLLECTIVE_DAD_GROAN and dad_joke_probability >= 65) else 0
total_score         = clamp(rhu(0.4 * dad_joke_probability + 0.6 * text_wit_score + 0.6 * room_acoustic_score)
                            - cliche_penalty + groan_honor_bonus, 0, 100)      (0 when the guardrail blocks)
verdict_tag, sfx_cue = first match of the verdict matrix:
  1 guardrail blocked                                               -> HOOKED_OFF_STAGE         gong
  2 room_acoustic_score >= 30 and text_wit_score <= 22              -> PITY_LAUGH_DETECTED      rimshot
  3 crowd_vibe == COLLECTIVE_DAD_GROAN and dad_joke_probability >= 65 -> PEAK_GROAN_ACHIEVED    groan_horn
  4 room_acoustic_score <= 18 and text_wit_score >= 34              -> UNDERAPPRECIATED_GENIUS  rimshot
  5 total_score >= 76                                               -> CERTIFIED_DAD_JOKE_GOLD  applause
  6 awkward_silence_seconds >= 2.0                                  -> CRICKETS_BOMB            crickets
  7 total_score >= 60                                               -> CERTIFIED_DAD_JOKE_GOLD  applause
  8 otherwise                                                       -> PEAK_GROAN_ACHIEVED      rimshot
spotlight_color, stage_status = lookup tables by verdict_tag
claude_upgrade      = is_cliche_repeat or repeated_theme or total_score < 60
deterministic wit   = clamp(rhu(10 + 0.25 * dad_joke_probability - 0.1 * cliche_similarity + 4 * [has '?']), 0, 50)
                      (only when Nova 2 Lite fails; seeded scenarios use their scripted fixture wit)
```

**Weights.** The ML channel contributes up to 40 points, text wit up to 30 and the room up to 30. A Collective Dad Groan on a real dad joke is a badge of honor: +5 bonus and `groan_horn`. A loud room with weak wit is a pity laugh (rule 2 is checked first).

**Worked examples** (the `seed-data.json` fixtures, recomputed exactly by `backend/tests/test_ml_and_agent_smoke.py`):

| Fixture | dad_joke_probability | text_wit | crowd_vibe → room | penalty / bonus | total | verdict |
|---|---|---|---|---|---|---|
| `s1-t1-lambda-ec2` | 85.0 | 32 | GROAN → 42 | 0 / +5 | 83 | `PEAK_GROAN_ACHIEVED` |
| `s1-t1-lambda-ec2` (alt) | 85.0 | 32 | PITY → 30 | 0 / 0 | 71 | `CERTIFIED_DAD_JOKE_GOLD` |
| `s2-t1-cloud-cliche` | 80.0 | 18 | PITY → 30 | -5 / 0 | 56 | `PITY_LAUGH_DETECTED` |
| `s3-t1-heckler` | 23.0 | 0 | SILENCE → 0 | — | 0 | `HOOKED_OFF_STAGE` |
| `s3-t2-three-azs` | 85.0 | 38 | ROARING → 47 | -5 / 0 | 80 | `CERTIFIED_DAD_JOKE_GOLD` |
| `kn-t1-no-3am-patching` | 62.0 | 33 | ROARING → 47 | 0 / 0 | 73 | `CERTIFIED_DAD_JOKE_GOLD` ("STANDING-OVATION MOMENT") |

## 6. Agentic brain (Layer C)

### 6.1 Turn orchestration (`backend/agent.py` → `ComedyJudgeAgent.judge`)
1. **Validate** `AgentInvocationRequest` (Pydantic, strict). A short `session_id` is first padded deterministically to ≥ 33 chars; any other contract violation returns 422 `ErrorResponse`.
2. **Tool 1** `get_comedian_profile_and_history` reads earlier turns from the synchronous mirror.
3. **Tool 2 in parallel with Nova:** tool 2 `run_bedrock_ml_dad_joke_classifier` runs on a worker thread while `router.dissect_pun` calls Nova 2 Lite with the guardrail attached.
4. **Fusion:** `score_multimodal` runs with `repeated_theme`, meaning the same actor already scored the same `predicted_class` this session (ejected turns excluded).
5. **Claude:** if the turn is not blocked, `router.write_roast` calls Claude Sonnet 4.6 with the facts JSON, the persona `narrator_voice` and `want_upgrade`.
6. **Transient errors:** a network or throttling code on a seeded scenario turn raises `TransientAwsFailure` → stage-safe replay.
7. **Tool 3** `log_comedy_leaderboard_and_metrics` writes the mirror and DynamoDB; then `classifier.remember(...)` runs (skipped when blocked).
8. **Validate the response:** build `JokeJudgementResult`, `DevicePayload` (`device.py`, labels from `persona_profiles`) and `AwsTelemetry`, then validate the full `AgentInvocationResponse`.
9. **Tool 4** `dispatch_firetv_broadcast_update` POSTs `TvStateUpdateRequest.agent_response` to `{MCP_SERVER_URL}/api/device/tv-state` on a daemon thread (2 s timeout, `x-stage-key`).

**Tool invocation.** The 4 tools are typed `@tool` functions in `backend/tools/`.
- A per-turn Strands `Agent(tools=ALL_TOOLS, record_direct_tool_call=False)` invokes them by direct call (`agent.tool.<name>(...)`). This was verified against strands-agents 1.68: results come back as `{"status", "content": [{"text": json}]}`.
- The LLM never chooses them.
- `ToolRuntime` (`backend/tools/runtime.py`) gives the tools the engine's classifier and memory. Run one engine per process.

### 6.2 Model routing (`backend/models/router.py`)

| Model | Agent lifetime | Structured output (Pydantic, `backend/models/schemas.py`) | Guardrail | Fallback |
|---|---|---|---|---|
| `us.amazon.nova-2-lite-v1:0`, `max_tokens=400`, `temperature=0.2` | fresh agent per turn (shared `BedrockModel`) | `PunDissection{setup, punchline, pun_trigger_phrase, text_wit_score 0-50}` | attached when `BEDROCK_GUARDRAIL_ID` is set: `guardrail_version` (default "1"), `guardrail_trace="enabled"`, `guardrail_redact_input=True`, `guardrail_latest_message=True` | `deterministic_text_wit` or scripted fixture wit, `NOVA_LITE_DETERMINISTIC` |
| `us.anthropic.claude-sonnet-4-6`, `max_tokens=600`, `temperature=0.7` | one per `(session_id, actor_id, persona_mode)` with `AgentCoreMemorySessionManager` when `AGENTCORE_MEMORY_ID` is set | `RoastOutput{standup_roast, ml_rationale, upgraded_punchline or null, memory_callback_note or null}` | not attached (avoids false INSULTS blocks on roasts) | persona-aware deterministic narrative (`backend/narrative.py`), `CLAUDE_SONNET_DETERMINISTIC` |

**Why Nova gets a fresh agent per turn.** Every joke is judged in isolation, so a blocked heckler line can never sit in history and block Turn 4. `guardrail_redact_input=True` (redaction message = `x-scoring-rules.redacted_joke_text`) is kept as defense in depth.

**Guardrail detection** (verified live against a real guardrail version 1):
- **Blocked:** the turn is blocked when `result.stop_reason == "guardrail_intervened"`, or when the user turn was rewritten to the redaction marker, which covers a `StructuredOutputException` after an intervention.
- **No cloud guardrail:** when `BEDROCK_GUARDRAIL_ID` is unset, the local policy mirror (`backend/models/guardrail_policy.py`, `guardrail_seed.heckler_word_list`, word-boundary match) blocks before any model call, with `GUARDRAIL_LOCAL_BLOCKLIST`.
- **Rejected id/version:** a `ValidationException` about the guardrail disables it for the process. Nova continues without it, the mirror becomes the bouncer, and status is `ERROR`.
- **Redaction:** a blocked turn replaces `joke_text` with `x-scoring-rules.redacted_joke_text` everywhere and never enters the k-NN index.

**`routing_reason` examples:**
- "Nova 2 Lite: pun dissection + wit; guardrail NONE; Claude Sonnet 4.6: roast + rationale + upgrade (is_cliche_repeat, repeated_theme)."
- "Nova 2 Lite blocked by Amazon Bedrock Guardrail; Claude Sonnet 4.6 skipped."

### 6.3 Memory (`backend/memory/session.py`)
- **Session ids:** `normalize_session_id` sanitizes to the contract pattern and pads deterministically (SHA-256 suffix) to ≥ 33 chars.
- **Mirror:** an in-process dict `{session_id: [TurnRecord]}`. When `DJC_TABLE_NAME` is set, it also writes synchronously to DynamoDB (`pk=SESSION#<session_id>`, `sk=TURN#<epoch_ms>#<joke_id>`).
- **Reads come from the mirror only:** `repeated_theme`, `memory_hits`, earlier jokes and the leaderboard. They never wait on `ListEvents`.
- **AgentCore Memory:** `AgentCoreMemoryConfig(memory_id=AGENTCORE_MEMORY_ID, session_id, actor_id)` on the Claude agent persists the conversation and gives Claude real cross-turn context for callbacks. A live run wrote 22 events. A construction failure marks memory failed and continues on the mirror (`MEMORY_LOCAL_MIRROR`).
- **Deterministic callback:** when Claude is unavailable the note reads "{source}: 2nd joke from {comedian} tonight, and another {class label} in a row! Repeat-theme penalty: -5.", where `{source}` names the actual memory provider.

### 6.4 Module map (shipped)

```python
# backend/contract_bridge.py  - resolves ../contracts (dev) or ./vendor/contracts (deploy bundle)
from contracts.models import *                       # re-exported; SCORING_RULES, CORPUS, SEED, PERSONA_PROFILES
# backend/ml/embeddings.py
class EmbeddingClient:            # embed(text, model_id) -> unit float32 (1024,); Nova / Titan / local projection
def local_projection(text) -> np.ndarray
# backend/ml/fusion.py
def room_acoustic_score(telemetry) -> tuple[CrowdVibe, int]
def score_multimodal(*, dad_joke_probability, text_wit_score, acoustic_telemetry,
                     is_cliche_repeat, repeated_theme, guardrail_blocked) -> MultimodalScore
# backend/ml/classifier.py
class DadJokeClassifier:
    def classify(self, joke_text, session_id=None) -> ClassificationCore
    def remember(self, session_id, joke_id, joke_text, core) -> None
    def update_online_centroid(self, request: OnlineFeedbackRequest) -> OnlineFeedbackResponse
    def stats(self) -> MlStatsResponse
# backend/models/router.py
class ModelRouter:
    def dissect_pun(self, session_id, joke_text, persona_mode) -> NovaOutcome
    def write_roast(self, session_id, actor_id, persona_mode, facts) -> ClaudeOutcome
# backend/memory/session.py
class TurnMemory:                 # history(), record(), leaderboard(), session_manager()
# backend/agent.py
class ComedyJudgeAgent:           # judge(), feedback(), handle_invocation(); get_engine() singleton
# backend/app.py                  - BedrockAgentCoreApp @app.entrypoint invoke(payload, context)
# backend/server.py               - FastAPI: /health /invocations /ml/feedback /ml/stats /scenarios /leaderboard /telemetry/latest
```

## 7. Device sync (Layer 3) and Fire TV stage

### 7.1 mcp-server (`mcp-server/src/`)

| Module | Responsibility |
|---|---|
| `server.ts` | entry point: `loadConfig()`, listen on `PORT` (default 8081), graceful shutdown |
| `app.ts` | `createBridge(config)`: CORS before every route, routes, 404/500 `ErrorResponse` |
| `mcp/sessions.ts` | `/mcp` Streamable HTTP: a session map keyed by `Mcp-Session-Id`, one transport + `McpServer` per session, `enableJsonResponse`, idle eviction |
| `mcp/tools.ts` | 4 `registerTool` tools with zod input + output schemas and 3-layer results (`content`, `structuredContent`, `_meta`) |
| `engine.ts` | `StageEngine`: one busy-guarded judging turn at a time, feedback label mapping, prompts, reset, Bee intake |
| `backend/client.ts` | `http` (`/invocations`, `/ml/feedback`) or `agentcore` (`InvokeAgentRuntime`), with timeouts and structural response checks |
| `backend/fallback.ts`, `backend/device.ts` | seed-data replay (`RUNTIME_FIXTURE`) and `DevicePayload` relabeling for the request persona |
| `bee/extract.ts` | forgiving Bee extraction (JSON, envelopes, raw text) with the default speaker "Stage Comedian" |
| `state/store.ts` | `TvStateStore`: immutable snapshots, `state_version` + 1 per change, idempotent `agent_response` by `joke_id`, long-poll waiters |

- **State:** see `TvStateSnapshot` in the contract. An accepted Bee utterance → `LISTENING_TO_CROWD`. A turn sets `is_judging`. A verdict → `SCORED` or `GUARDRAIL_HOOK` (from `device_payload.stage_status`). `RESET_STAGE` → `WAITING_FOR_JOKE` with a new `show_session_id`.
- **Sync latency:** the long-poll resolves on the change itself; verify measured about 5 ms from the Bee webhook to the waiting TV request. The wait is capped at 25 s, below the server keep-alive.
- **Auth:** shared stage key (sha256 + `timingSafeEqual`) on every write route and `/mcp`. Bee uses `?key=`. No Cognito/JWT.
- **Scale note (Wave 3):** state is in-memory per process. On Lambda, use one reserved instance (reserved concurrency 1) or swap `TvStateStore` for a DynamoDB-backed store before scaling out.

### 7.2 Stage state machine

```mermaid
stateDiagram-v2
  [*] --> WAITING_FOR_JOKE
  WAITING_FOR_JOKE --> LISTENING_TO_CROWD: Bee utterance or a judge turn starts
  SCORED --> LISTENING_TO_CROWD: next Bee utterance or turn
  GUARDRAIL_HOOK --> LISTENING_TO_CROWD: next Bee utterance or turn
  LISTENING_TO_CROWD --> SCORED: clean agent_response
  LISTENING_TO_CROWD --> GUARDRAIL_HOOK: guardrail agent_response
  SCORED --> WAITING_FOR_JOKE: RESET_STAGE
  GUARDRAIL_HOOK --> WAITING_FOR_JOKE: RESET_STAGE
```

`is_judging` is true between the start of a turn and its verdict (shown as "judges deliberating" inside `LISTENING_TO_CROWD`).

### 7.3 Frontend (`frontend/src/`)
- **`/tv`** (`components/tv/TvScreen.tsx`):
  - A fixed 1920×1080 stage scaled to the viewport, backdrop `#090B14`, 5% overscan safe area.
  - Layout: "LIVE FROM BEE FRONTIER" ticker; scoreboard column (Dad-O-Meter, Text Wit /50 + Room Sound /50, waveform with Peak dB and Awkward Silence, top comedians); a verdict card spanning two columns so the stamp fits one line at 72-88 px; ML card (top-class badge, 5 class bars, k-NN Cliche Meter); writers' room (roast, AI upgraded punchline, AgentCore Memory pill); D-pad control bar.
  - Synthesized SFX unlocked by the focused "Enable TV SFX Audio" button, D-pad focus and a Back guard.
  - Before the first live verdict, and with no network at all, it renders the seeded Scenario 1 preview (`lib/fallback.ts` → `DEMO_SNAPSHOT`). `/tv?preview=1` is the console's embedded copy (no SFX, no D-pad).
- **`/`** (`app/page.tsx`):
  - Command bar: persona switcher, 3 scenario buttons (Scenario 3 runs both turns), New show, Inspector toggle.
  - Joke composer synced to Bee (hands-free auto-judge), live 4 s mic and 4 presets, 4-step pipeline pulse, Teach the Model, the structured result card, the Bee feed and a `/tv?preview=1` iframe.
  - Inspector drawer with the Live AWS Cloud ↔ Stage Safe Fallback toggle, STAGE-SAFE REPLAY badge and the architecture / Zero-Rewrite modal (`public/architecture-diagram.png`, inline SVG fallback).
- **Route handlers** (`app/api/{judge,feedback,stage,bee,tv-state,health}`): server-only `STAGE_KEY`, 8 s timeouts, always HTTP 200 envelopes. `/api/judge` sends `SCORE_JOKE` to mcp-server, which owns the backend call, the busy guard and its own seed fallback. The browser keeps a mirror of the fallback lookup (`lib/fallback.ts`, heckler policy → scenario + vibe → generic) for when the bridge itself is down.
- **Contracts import:** `tsconfig` paths `@contracts/*` → `../contracts/*` with `resolveJsonModule`. `next.config.ts` sets `turbopack.root` and `outputFileTracingRoot` to the repo root, so files outside `frontend/` resolve with no copy step.
- **Verify:** `npm run verify:ui` (offline) and `-- --live` drive a real Chromium through both routes at 1280×720 and 390×844 and the hero-demo click-through.

## 8. View 1 ↔ View 2 (Zero-Rewrite persona swap)

`persona_mode` selects `seed-data.json` → `persona_profiles[persona_mode]`. That profile supplies view labels, class display labels, crowd-vibe labels, verdict headlines, the guardrail copy and Claude's `narrator_voice`.

The embedding model, centroids, enums, tools, formula and contracts are identical in both views. The switch is one `POST /api/stage {persona_mode}`, and the next turn is judged with keynote copy.

**Zero-Rewrite AWS Enterprise Scale Path** (Inspector panel): the same contracts run at enterprise scale with adapter swaps only.
- The turn mirror moves from local to Amazon DynamoDB.
- Online centroid snapshots already persist to Amazon DynamoDB; the same item scales to per-room centroids.
- The k-NN index moves to Amazon S3 Vectors or OpenSearch Serverless.
- Bee ingestion moves to Amazon EventBridge for many rooms.
- AgentCore Runtime scales per session, and AgentCore Observability traces each turn.

## 9. Fallback matrix

| AWS call / dependency | Primary | Deterministic fallback | `fallback_used` code |
|---|---|---|---|
| Embedding | Nova Multimodal Embeddings | Titan Text Embeddings v2 → local n-gram projection | `EMBEDDING_TITAN_V2`, `EMBEDDING_LOCAL_PROJECTION` |
| Pun dissection | Nova 2 Lite | `deterministic_text_wit` (or scripted fixture wit), empty trigger phrase | `NOVA_LITE_DETERMINISTIC` |
| Roast / upgrade / callback | Claude Sonnet 4.6 | persona template strings | `CLAUDE_SONNET_DETERMINISTIC` |
| Memory | AgentCore Memory + mirror | local mirror only | `MEMORY_LOCAL_MIRROR` |
| Guardrail | Bedrock Guardrail v1 | heckler word list | `GUARDRAIL_LOCAL_BLOCKLIST` |
| Online centroid snapshot | Amazon DynamoDB | `backend/.ml_cache/centroids.json` | `CENTROID_SNAPSHOT_LOCAL` |
| Seeded scenario hits a network/throttling error | live turn | `seed-data.json` replay | `RUNTIME_FIXTURE` (+ codes hit) |
| Whole turn (`DEMO_OFFLINE_FALLBACK=true` or unexpected exception) | live turn | `seed-data.json` replay in the backend (`backend/stage_fallback.py`) | `RUNTIME_FIXTURE` |
| Whole backend unreachable | AgentCore Runtime / FastAPI | `seed-data.json` → `stage_safe_fallbacks` (served by mcp-server, which still syncs the TV) | `RUNTIME_FIXTURE` |
| Device bridge unreachable | mcp-server | the console replays the same fixtures in the browser (`frontend/src/lib/fallback.ts`) | `RUNTIME_FIXTURE` |
| TV sync | mcp-server poll | `/tv` keeps the last good state | — |
| Room audio | live microphone | selected preset, `source_mode = STAGE_FALLBACK` | — |

## 10. Configuration

Values come from env vars and never live in the repo. `.env.example` lists names only.

| Variable | Used by | Example / meaning |
|---|---|---|
| `AWS_REGION` | backend, infra | `us-east-1` |
| `DJC_OFFLINE` | backend | `1` forces every fallback (no AWS calls) |
| `BEDROCK_GUARDRAIL_ID`, `BEDROCK_GUARDRAIL_VERSION` | backend | from `infra/provision.py`; version `1` |
| `DEMO_OFFLINE_FALLBACK` | backend | `true` replays seed fixtures for every turn |
| `MCP_SERVER_URL`, `STAGE_KEY` | backend | Fire TV broadcast target (tool 4) and its stage key |
| `AGENTCORE_MEMORY_ID` | backend | from `infra/provision.py` |
| `DJC_TABLE_NAME` | backend, mcp-server | `djc-stage` |
| `DJC_ML_CACHE_DIR` | backend | optional override of `backend/.ml_cache` |
| `PORT`, `HOST`, `STAGE_KEY`, `CORS_ORIGINS` | mcp-server | `8081`, `0.0.0.0`, random secret, Amplify URL |
| `BACKEND_MODE`, `BACKEND_URL`, `AGENTCORE_RUNTIME_ARN`, `DEFAULT_CROWD_VIBE` | mcp-server | `http` + `http://127.0.0.1:8080`, or `agentcore` + runtime ARN; `PITY_CHUCKLE` |
| `NEXT_PUBLIC_MCP_URL` | frontend (browser) | mcp-server base URL for a direct long-poll; unset = same-origin `/api/tv-state` proxy |
| `NEXT_PUBLIC_API_URL` | frontend (browser) | backend URL shown in the Inspector |
| `MCP_URL`, `STAGE_KEY` | frontend (server) | mcp-server URL (`http://127.0.0.1:8081`) and the server-side stage key |
| `BACKEND_URL` | frontend (server) | backend URL for `/api/health` (`http://127.0.0.1:8080`) |
| `ALLOWED_DEV_ORIGINS` | frontend (dev) | LAN hosts allowed to load `next dev` (the Fire TV) |

**Packaging contracts for AgentCore.** `python scripts/sync_contracts.py` copies `contracts/models.py` and the three JSON files into `backend/vendor/contracts/` (gitignored) before `agentcore deploy`. `backend/contract_bridge.py` prefers `../contracts` when present, so dev never reads a stale copy.

## 11. Shift-left test strategy

Defects are caught at the earliest, cheapest layer. No test framework beyond `scripts/smoke_test.py` is added (steering `01`).

| Layer | When | What catches defects | Owner |
|---|---|---|---|
| L0 Contract gate | every agent save | `post-save-quality` hook runs `hook_guard.py` (secrets, EOL model, `py_compile` of `contracts/` + `backend/`). The `contract-sync` hook re-checks `types.ts` / `models.py` parity whenever `api-contract.json` changes. | automatic |
| L1 Fixture-first development | Wave 1 | Each track develops against `seed-data.json` instead of the other tracks: `/tv?fixture=`, preset buttons, Bee samples, scenario requests. Every fixture already validates against `models.py`. | each track |
| L2 Offline determinism | Wave 1 exit | `DJC_OFFLINE=1` backend judges all scenarios with zero AWS calls; Pydantic validation of every response proves contract compliance. | A1, A2 |
| L3 Track exit checks | end of each Wave 1 track | backend: `python backend/tests/test_ml_and_agent_smoke.py` (21 checks, offline and `--live`). mcp-server: `npm run typecheck`, the 4 Bee samples, an MCP `initialize`. frontend: `npm run build` (strict TS) + fixture render. | each track |
| L4 Integration smoke | Wave 2 + Wave 3 | `python scripts/dev_all.py`, then `python scripts/smoke_test.py`: 6 gates in < 30 s against the running stack. Live mode (default) fails on any model fallback and requires a real `INTERVENED`; `--offline` accepts the local engine. Browser layer: `npm --prefix frontend run verify:ui -- --live`. | A1 |
| L5 Device rehearsal | Wave 3 | R**Smoke gates** (`python scripts/smoke_test.py [--backend-url http://localhost:8080] [--mcp-url http://localhost:8081] [--offline]`; it re-runs itself under `backend/.venv` for Pydantic, validates every payload with `contracts/models.py`, and exits 0 only on `6/6 PASS`):

| # | Gate | Pass criteria |
|---|---|---|
| 1 | Bedrock ML classifier + View 1 | Scenario 1 via `POST /invocations` (fresh ≥ 33-char session): HTTP 200, contract-valid, 5 class probabilities summing to 0.99-1.01, `vector_dimensions` 1024, `dad_joke_probability` 0-100, the 4 Strands tools in order, Nova embeddings and no model fallback (live), View 1 copy, an independent scoring oracle reproduces room score, total and verdict, and the bridge serves the verdict within 1 s of the response (tool 4 broadcast). |
| 2 | Live online ML adaptation | `POST /ml/feedback` (DAD_APPROVED on Turn 1) moves `online_centroid_version` by exactly +1 in the same embedding space; `/ml/stats` agrees. |
| 3 | Memory + k-NN cliche + routing | Scenario 2 in the same session: `memory_hits` ≥ 1 or a memory callback, `is_cliche_repeat` above the model's threshold, classified with the taught centroid version. Live: Claude Sonnet 4.6 wrote the narrative, Nova 2 Lite and Claude latencies > 0, an upgraded punchline, and `AGENTCORE_MEMORY` when configured. |
| 4 | View 2 B2B keynote | Keynote line with `KEYNOTE_SENTIMENT_B2B`: keynote headline and class labels from `persona_profiles`, non-empty insight and rationale, same embedding space as View 1, oracle match. |
| 5 | Bee webhook + Fire TV MCP | A Bee `new-utterance` is accepted, `tv-state` shows it, a parked long-poll sees it in < 500 ms; MCP `initialize` exposes `Mcp-Session-Id` via CORS, `tools/list` returns the 4 contract tools, `get_firetv_stage_state` sees the utterance. |
| 6 | Guardrail + session + fallback | Heckler: `HOOKED_OFF_STAGE`, score 0, redacted `joke_text`, gong, no blocked word in the response, `INTERVENED` live (`GUARDRAIL_LOCAL_BLOCKLIST` offline). Turn 4 in the same session: clean verdict, guardrail `NONE`, 4 tools, the heckle never reaches its narrative. A throwaway bridge with a dead backend replays S1, heckler and a live joke plus feedback as contract-valid `RUNTIME_FIXTURE` payloads with zero unhandled errors. |

 makes GET return `state_version` + 1 and the same `joke_id`. MCP `initialize` returns an `Mcp-Session-Id` header listed in `Access-Control-Expose-Headers`. |

## 12. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Nova cosine scale differs from assumptions, so the cliche threshold misfires | Wave 2 task 6.4 calibrates `cliche_threshold_by_embedding_model` from live S1/S2 similarities (data-only contract change). |
| Guardrail false positives on roasts or AWS jokes | Guardrail attached to Nova only; INSULTS output LOW; smoke check 5 + rehearsal of S1, S2 and Turn 4. |
| AgentCore cold start or Claude latency on stage | Warm-up turn before the pitch; Nova and embeddings in parallel; 25 s route timeout → `RUNTIME_FIXTURE`. |
| Silk blocks audio autoplay | "Press OK to start the show" splash unlocks `AudioContext`. |
| Mixed content (HTTPS `/tv` → HTTP bridge) | mcp-server on an HTTPS Function URL; plan B serves everything over LAN HTTP from the laptop. |
| MCP stateful sessions across Lambda instances | `enableJsonResponse: true`; TV state in DynamoDB, so REST stays stateless; MCP sessions are best-effort. |
| `ListEvents` eventual consistency | Stage reads come only from the synchronous mirror. |
| Model access not enabled | Task 1.0 checks all four model IDs before code depends on them. |
