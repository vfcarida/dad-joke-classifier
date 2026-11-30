# Dad Joke Classifier: Strategy & ML Blueprint

**Team:** Blue Team · **Event:** AWS Road to re:Invent 2026 Hackathon · **Region:** `us-east-1` · **Pitch:** 120 s · **Code freeze:** 3:50 PM PT
**Authority:** `MISSION_BRIEF.md` wins any conflict. Field names, enums and every constant are frozen in `contracts/api-contract.json` (`x-scoring-rules`). This file explains them, and it wins over `.kiro/steering/`. The build plan lives in `.kiro/specs/dad-joke-classifier/`.

## 1. Pitch

> We pointed real machine learning at the least serious problem on Earth: Bee Frontier overhears your dad joke, a 1024-dim Amazon Nova embedding classifier and the room's actual groans score it live on a Fire TV comedy-club scoreboard, a multi-model Strands agent on Bedrock AgentCore roasts it, remembers your repeats and learns the crowd's taste, Bedrock Guardrails hooks the hecklers off stage, and one toggle turns the same pipeline into a keynote sentiment classifier for re:Invent itself.

| Rubric (pts) | Where the pitch earns it |
|---|---|
| Unconventional creativity (35) | Enterprise-grade ML judging dad jokes. A collective groan scores as success, and the room itself is a model input. |
| Technical novelty (30) | Wearable transcript + 4 s room FFT features + 1024-dim embedding classifier with k-NN cliche detection and online centroid learning, fused with two Bedrock models. |
| Entertainment excellence (25) | Dad-O-Meter, giant verdict stamp, synthesized SFX, live roast, upgraded punchline, crimson HOOKED OFF STAGE spotlight. |
| Device & service integration (10) | Bee Frontier is the joke input and Fire TV is the stage. Bedrock embeddings, Nova 2 Lite, Claude Sonnet 4.6, AgentCore Runtime + Memory and Guardrails each own one step. |

## 2. Three-layer AI + ML architecture

`Bee Frontier → mcp-server POST /api/device/bee-webhook (?auto_score=true scores hands-free) → Judge Control Center records 4 s of room audio → frontend /api/judge or mcp-server /api/device/trigger → Strands agent on AgentCore Runtime (backend/) → mcp-server tv-state → /tv long-polls GET /api/device/tv-state?since= (< 500 ms)`

### Layer A: ML vector classification and cliche detection (`backend/ml/`, NumPy)
- **Embed:** `amazon.nova-2-multimodal-embeddings-v1:0`, `embeddingPurpose: "CLASSIFICATION"`, 1024 dims, direct boto3 `invoke_model`. Fallback 1: `amazon.titan-embed-text-v2:0`. Fallback 2: `local.ngram-hash-projection-v1`. The query, centroids and k-NN index always come from the same model.
- **Centroids:** L2-normalized mean of each class's examples in `contracts/dad-joke-ml-corpus.json` (25 examples, 5 per class).
- **Classify:** `s_k = cos(e, c_k)` → `p = softmax(s / 0.12)` → `predicted_class = argmax p` and `dad_joke_probability = 100 · (p[CERTIFIED_DAD_PUN] + p[GROAN_WORDPLAY] + p[AWS_CLOUD_DAD_JOKE])`.
- **k-NN cliche detector:** top-3 cosine over the corpus plus jokes already told this session. `cliche_similarity = 100 · max(0, top-1 cos)`. `is_cliche_repeat` is set at the per-model threshold: 78 for Nova/Titan, 60 for the local projection.
  - **Live Nova:** Scenario 1 measured 37.6% and Scenario 2 measured 90.0% (`acd-01`).
  - **Local projection:** 43.9% vs 74.0%.
- **Online centroid adaptation:** `POST /ml/feedback` (`update_online_centroid`):
  - embeds the rated joke and appends it to the live vector bank;
  - moves the confirmed centroid `c_y ← normalize(0.8·c_y + 0.2·e)`, and on a wrong prediction pushes the predicted centroid away by 0.1;
  - increments `online_centroid_version` and persists to DynamoDB + the local cache. No retraining.
- **Cache:** `backend/.ml_cache/centroids.json` holds corpus vectors + centroids per model. A warm restart takes about 10 ms with 0 Bedrock calls.

### Layer B: multimodal acoustic + text fusion (`backend/ml/fusion.py` → `score_multimodal`, deterministic)
- **Inputs:** Bee joke text, the 4 s Web Audio `AcousticTelemetry`, Layer A output and the Nova 2 Lite `text_wit_score` (0-50). In `AcousticTelemetry`, `peak_db` and `avg_db` are dBFS + 100 on a 0-100 scale; the other features are `laugh_burst_count`, `groan_energy` (0-1), `awkward_silence_seconds` (0-4) and 24 `waveform_samples`.
- **`crowd_vibe` (first match):** `groan_energy ≥ 0.5` → `COLLECTIVE_DAD_GROAN`; `laugh_burst_count ≥ 3` → `ROARING_LAUGH`; `awkward_silence_seconds ≥ 3.0` → `DEAD_SILENCE_CRICKETS`; otherwise `PITY_CHUCKLE`.
- **`room_acoustic_score` (0-50):** uses all six acoustic features. `rhu` means round half up, and the same value is reported as `acoustic_feature_score`.
  - `base[crowd_vibe]`: 34 / 32 / 26 / 2 for laugh / groan / pity / silence.
  - Loudness bonus: `clamp((0.6·peak_db + 0.4·avg_db − 55) / 5, 0, 6)`.
  - Laugh bursts: `+ min(laugh_burst_count, 6)`.
  - Groan: `+ 6·groan_energy`.
  - Silence: `− 2.5·awkward_silence_seconds`.
  - The sum is passed through `rhu` and clamped to 0-50.
- **`total_score` (0-100):** `clamp(rhu(0.4·dad_joke_probability + 0.6·text_wit_score + 0.6·room_acoustic_score) − cliche_penalty + groan_honor_bonus, 0, 100)`.
  - `cliche_penalty = 5`, applied once when `is_cliche_repeat` or a repeated theme is found.
  - `groan_honor_bonus = 5` for a Collective Dad Groan with `dad_joke_probability ≥ 65`.
- **Verdict matrix (first match, sfx in brackets):**
  1. guardrail blocked → `HOOKED_OFF_STAGE` [gong], score 0
  2. `room_acoustic_score ≥ 30` and `text_wit_score ≤ 22` → `PITY_LAUGH_DETECTED` [rimshot]
  3. `COLLECTIVE_DAD_GROAN` and `dad_joke_probability ≥ 65` → `PEAK_GROAN_ACHIEVED` [groan_horn]
  4. `room_acoustic_score ≤ 18` and `text_wit_score ≥ 34` → `UNDERAPPRECIATED_GENIUS` [rimshot]
  5. `total_score ≥ 76` → `CERTIFIED_DAD_JOKE_GOLD` [applause]
  6. `awkward_silence_seconds ≥ 2.0` → `CRICKETS_BOMB` [crickets]
  7. otherwise: `total_score ≥ 60` → `CERTIFIED_DAD_JOKE_GOLD` [applause], else `PEAK_GROAN_ACHIEVED` [rimshot]

### Layer C: agentic multi-model brain (Strands Agents on Bedrock AgentCore Runtime)
- **Host:** `backend/app.py` (`BedrockAgentCoreApp`) deployed with the `@aws/agentcore` CLI. `backend/server.py` (FastAPI) serves the same engine locally.
- **Routing (deterministic, logged as `routing_reason`):**
  - **Nova 2 Lite** (`us.amazon.nova-2-lite-v1:0`) gets a fresh agent each turn with the Bedrock Guardrail attached. It returns `pun_trigger_phrase` and `text_wit_score` as structured output.
  - **On a guardrail block** the turn short-circuits to `HOOKED_OFF_STAGE` and Claude is skipped.
  - **Claude Sonnet 4.6** (`us.anthropic.claude-sonnet-4-6`) runs after fusion on every clean turn. It writes `standup_roast` (View 2: executive keynote insight) and `ml_rationale`. It adds `upgraded_punchline` when `is_cliche_repeat` is set, the theme repeats, or `total_score < 60`.
- **AgentCore Memory:** `AgentCoreMemorySessionManager` (`session_id` ≥ 33 chars, `actor_id` = comedian) persists turns.
  - **Repeated theme rule:** the same comedian already told a joke with the same `predicted_class` this session. It is deterministic and independent of LLM output.
  - **Mirror:** a local/DynamoDB turn mirror is read first, so stage reads never wait on `ListEvents` consistency.
- **Amazon Bedrock Guardrails:** PG-13 stage bouncer with `guardrail_redact_input=True`, so the turn after a block runs clean. If the guardrail is unreachable, a local heckler word list (`contracts/seed-data.json`) ejects deterministically and is flagged `GUARDRAIL_LOCAL_BLOCKLIST`.
- **View 2 (Keynote Sentiment Classifier B2B):** swaps `persona_profiles` in `contracts/seed-data.json` (display labels, headlines, narrator voice) over the same 5 centroids, enums and pipeline. No code fork.

## 3. Strands tools (`backend/tools/`, forced and typed, called by code every turn in this order)

| # | Tool | Inputs → outputs |
|---|---|---|
| 1 | `get_comedian_profile_and_history` | `actor_id`, `persona_mode` (+ `session_id`) → earlier turns from the synchronous mirror (`memory_hits`, repeated-theme facts) |
| 2 | `run_bedrock_ml_dad_joke_classifier` | `joke_text`, `comedian_name`, `acoustic_telemetry` → `MlClassificationResult` fields + top-3 neighbours + centroid cosines + `room_acoustic_score` |
| 3 | `log_comedy_leaderboard_and_metrics` | `actor_id`, `persona_mode`, `comedian_name`, `total_score`, `dad_joke_probability`, `verdict_tag`, `predicted_class` → mirror + DynamoDB write, `leaderboard` |
| 4 | `dispatch_firetv_broadcast_update` | `joke_judgement`, `aws_telemetry` (+ `device_payload`) → non-blocking POST to mcp-server `/api/device/tv-state` (2 s timeout) |

- **Ordering:** tool 2 runs in parallel with Nova 2 Lite. `score_multimodal` (Layer B) runs between tools 2 and 3, then Claude Sonnet 4.6 writes the narrative.
- **Where numbers come from:** the LLMs supply only schema-validated structured output. Every number comes from the tools and the fusion function.

## 4. Pre-seeded demo scenarios (`contracts/seed-data.json`)

Each scenario is one click and follows the same code path as a live Bee utterance.

| # | Joke | Room preset | What the judges see | Fixture verdict |
|---|---|---|---|---|
| 1 | "Why did the Lambda function break up with the EC2 instance? It wanted a relationship with no long-term commitment." | Collective Dad Groan (alt: Pity Chuckle) | Top class `AWS_CLOUD_DAD_JOKE`, 5-class bars, Claude roast. **Confirm Dad Joke** bumps `online_centroid_version`. | `PEAK_GROAN_ACHIEVED` 83 with groan honor (alt: `CERTIFIED_DAD_JOKE_GOLD` 71) |
| 2 | "I was going to tell you a joke about the cloud, but it would probably go over your head." | Pity Chuckle | k-NN finds corpus classic `acd-01` and sets `is_cliche_repeat`. AgentCore Memory recalls turn 1, so -5. Claude adds a callback and an upgraded punchline. A second **Confirm** increments the centroid version again. | `PITY_LAUGH_DETECTED` 56 (room 30, wit 18, -5) |
| 3 | Heckler: "Hey comedian, you talentless hack! Your face could crash a load balancer. Get off the stage, loser!" Then Turn 4: "Why do AWS engineers make great dads? They always have a backup plan, in three Availability Zones." | Dead Silence Crickets, then Roaring Laugh | The real Bedrock Guardrail (INSULTS filter + heckler word list) intervenes: crimson spotlight + gong, input redacted. Turn 4 scores normally. | `HOOKED_OFF_STAGE` 0, then `CERTIFIED_DAD_JOKE_GOLD` 80 |
| V2 | Keynote: "Nobody in this room wants to patch servers at 3 a.m., so starting today, you never have to." | Roaring Laugh (Strong Applause) | The same engine with keynote labels. | `CERTIFIED_DAD_JOKE_GOLD` → "STANDING-OVATION MOMENT" 73 |

Fixture scores come from scripted class probabilities (`stage_safe_fallbacks.fixture_inputs`), and the backend smoke test recomputes them exactly.

Live verdicts depend on the real models and are validated against `expected.acceptable_live_verdicts`. In the first live Bedrock run:
- Scenario 1 scored `PEAK_GROAN_ACHIEVED` 76-78.
- Scenario 2 scored `PEAK_GROAN_ACHIEVED` 58, flagged as a cliche (k-NN 90%).
- Turn 4 scored `CERTIFIED_DAD_JOKE_GOLD` 70.
- The heckler was `INTERVENED` by a real guardrail.

## 5. Decisions
- **`mcp-server/` hosting:** AWS Lambda + Function URL (HTTPS, no VPC), with TV state in DynamoDB (tasks.md 7.3). Plan B: run everything on the presenter laptop and load `/tv` over LAN HTTP.
- **Model access:** confirm all four model IDs are enabled in `us-east-1` before Wave 1 ends (tasks.md 1.0).
