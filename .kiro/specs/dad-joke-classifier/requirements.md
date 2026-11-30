# Requirements Document: Dad Joke Classifier

## Introduction

Dad Joke Classifier is a multimodal AI + ML comedy judge on Amazon Bedrock (`us-east-1`).
1. Bee Frontier captures a spoken joke as text.
2. The Judge Control Center records 4 seconds of room reaction with the Web Audio API.
3. A Strands agent on Amazon Bedrock AgentCore Runtime classifies, scores, roasts and remembers the joke.
4. A Fire TV Stick 4K Max shows the verdict in Amazon Silk Browser.

One toggle reuses the same engine as a B2B keynote sentiment classifier.

Field names, enums and constants referenced below are frozen in `contracts/api-contract.json` (`$defs`, `x-scoring-rules`, `x-endpoints`). Fixtures live in `contracts/seed-data.json` and `contracts/dad-joke-ml-corpus.json`.

Every acceptance criterion uses the EARS form `WHEN <event or condition> THE SYSTEM SHALL <behavior>`.

## Glossary

- **Turn:** one judged joke: one `AgentInvocationRequest` in, one `AgentInvocationResponse` out.
- **Show session:** one `session_id` (≥ 33 chars) shared by every turn and feedback in a show run.
- **Dad-family classes:** `CERTIFIED_DAD_PUN`, `GROAN_WORDPLAY`, `AWS_CLOUD_DAD_JOKE`.
- **Repeated theme:** the same `actor_id` already told a joke with the same `predicted_class` earlier in the show session.
- **round_half_up(x):** `floor(x + 0.5)`.

## Requirements

### Requirement 1: Bedrock Embedding ML Classification

**User Story:** As a comedy judge, I want each joke classified by a real Bedrock embedding model into 5 humor classes, so that the verdict rests on measurable ML instead of a prompt.

#### Acceptance Criteria

1. WHEN the backend starts THE SYSTEM SHALL embed all 25 examples in `contracts/dad-joke-ml-corpus.json` and build one L2-normalized centroid per humor class from them.
2. WHEN a joke is judged THE SYSTEM SHALL embed the joke text with `amazon.nova-2-multimodal-embeddings-v1:0` via boto3 `invoke_model`, using `embeddingPurpose` `CLASSIFICATION` and `embeddingDimension` 1024.
3. WHEN the Nova embedding call fails or times out THE SYSTEM SHALL embed with `amazon.titan-embed-text-v2:0` (`dimensions` 1024, `normalize` true) and add `EMBEDDING_TITAN_V2` to `fallback_used`.
4. WHEN both Bedrock embedding models fail THE SYSTEM SHALL embed with the deterministic `local.ngram-hash-projection-v1` 1024-dim projection and add `EMBEDDING_LOCAL_PROJECTION` to `fallback_used`.
5. WHEN the active embedding model changes THE SYSTEM SHALL rebuild the class centroids and the k-NN index with that model before classifying, so that no two vectors from different models are ever compared.
6. WHEN class probabilities are computed THE SYSTEM SHALL apply softmax with temperature 0.12 to the 5 centroid cosine similarities and return probabilities that sum to 1.0 within 0.001.
7. WHEN an `MlClassificationResult` is returned THE SYSTEM SHALL set the following fields:
   - `predicted_class` to the highest-probability class.
   - `dad_joke_probability` to 100 times the dad-family probability sum.
   - `vector_dimensions` to 1024.
   - `embedding_model_id` to the model actually used.

### Requirement 2: k-NN Cliche Detection

**User Story:** As the audience, I want recycled jokes caught automatically, so that originality is rewarded and cliches are called out live.

#### Acceptance Criteria

1. WHEN a joke is classified THE SYSTEM SHALL compute the top-3 cosine neighbours over the corpus plus the jokes already told in the show session and report `cliche_similarity` as 100 × max(0, top-1 cosine) and `nearest_known_joke` as the top-1 text.
2. WHEN `cliche_similarity` is at or above `x-scoring-rules.ml.cliche_threshold_by_embedding_model[embedding_model_id]` THE SYSTEM SHALL set `is_cliche_repeat` to true.
3. WHEN `is_cliche_repeat` is true or a repeated theme is found THE SYSTEM SHALL subtract a `cliche_penalty` of exactly 5 points from `total_score`, applied once and never stacked.
4. WHEN a turn that the guardrail did not block completes THE SYSTEM SHALL append its joke vector and text to the show session's k-NN index.
5. WHEN a turn is blocked by the guardrail THE SYSTEM SHALL keep the blocked text out of the k-NN index.
6. WHEN Scenario 2 is judged after Scenario 1 in the same show session THE SYSTEM SHALL report corpus example `acd-01` ("I'd tell you a joke about the cloud, but it's way over your head.") as `nearest_known_joke`.

### Requirement 3: Real-Time Online Centroid Feedback Learning

**User Story:** As a judge, I want to teach the model with one click between rounds, so that the crowd sees the classifier adapt live without retraining.

#### Acceptance Criteria

1. WHEN an `OnlineFeedbackRequest` is accepted THE SYSTEM SHALL move the `confirmed_label` centroid toward the joke embedding with learning rate 0.2 and re-normalize it to unit length.
2. WHEN the previously predicted class of that joke differs from `confirmed_label` THE SYSTEM SHALL push the predicted-class centroid away from the joke embedding with rate 0.1 and re-normalize it.
3. WHEN a feedback update is applied THE SYSTEM SHALL increment `online_centroid_version` by exactly 1 and return `centroid_shift` = 1 − cos(old centroid, new centroid) for `updated_class`.
4. WHEN `crowd_vote` is `DAD_APPROVED` with a non-dad `confirmed_label`, or `NOT_A_DAD_JOKE` with a dad-family `confirmed_label`, THE SYSTEM SHALL reject the request with HTTP 422 and leave every centroid unchanged.
5. WHEN a joke is judged after a feedback update THE SYSTEM SHALL classify it against the updated centroids and report the new `online_centroid_version`.
6. WHEN a feedback update is applied THE SYSTEM SHALL append the rated joke to the live vector bank and persist the online centroids to Amazon DynamoDB (`DJC_TABLE_NAME`) and `backend/.ml_cache/centroids.json`.
7. WHEN the DynamoDB write fails or no table is configured THE SYSTEM SHALL keep the local cache snapshot and add `CENTROID_SNAPSHOT_LOCAL` to `fallback_used`.
8. WHEN the judge presses `Confirm Dad Joke` or `Not a Dad Joke` THE SYSTEM SHALL display the new `online_centroid_version` on the Judge Control Center and on the Fire TV within 2 seconds.

### Requirement 4: Two-Channel Bee + Web Audio Acoustic Fusion

**User Story:** As a comedian, I want my spoken joke and the room's real reaction captured hands-free, so that the score reflects both the words and the groans.

#### Acceptance Criteria

1. WHEN any JSON body is posted to `POST /api/device/bee-webhook` THE SYSTEM SHALL extract utterance text, speaker and timestamp using the `x-bee-webhook-extraction` path order, and respond 200 with a `BeeWebhookAck`.
2. WHEN a Bee payload contains no extractable text THE SYSTEM SHALL respond 200 with `accepted` false and a non-null `reason`, and leave the TV state unchanged.
3. WHEN a Bee utterance is accepted THE SYSTEM SHALL store it as `latest_bee_utterance`, prepend it to `bee_event_log` (last 20, newest first), set `stage_status` to `LISTENING_TO_CROWD`, and increment `state_version` by 1.
4. WHEN the Judge Control Center observes a new `latest_bee_utterance` whose `auto_score` is false THE SYSTEM SHALL capture 4 seconds of room audio, or apply the selected reaction preset, and submit an `AgentInvocationRequest` with `input_source` `BEE_FRONTIER`.
5. WHEN a live microphone capture finishes THE SYSTEM SHALL produce an `AcousticTelemetry` with:
   - `peak_db` and `avg_db` as dBFS + 100, clamped to 0-100.
   - `awkward_silence_seconds` capped at 4.
   - exactly 24 `waveform_samples`.
   - `crowd_vibe` derived with `x-scoring-rules.crowd_vibe_rules`.
6. WHEN microphone permission is denied or the capture throws THE SYSTEM SHALL use the selected reaction preset with `source_mode` `STAGE_FALLBACK`.
7. WHEN a reaction preset button is pressed THE SYSTEM SHALL submit the exact `AcousticTelemetry` stored in `seed-data.json` → `acoustic_presets`.
8. WHEN the backend scores a turn THE SYSTEM SHALL recompute `crowd_vibe` from the features and compute `room_acoustic_score` with the `x-scoring-rules.room_acoustic_score` formula, reporting the same value as `ml_classification.acoustic_feature_score`.

### Requirement 5: Deterministic Multimodal Scoring and Verdicts

**User Story:** As a judge, I want a transparent, repeatable score, so that every verdict can be explained on stage.

#### Acceptance Criteria

1. WHEN all scoring inputs are available THE SYSTEM SHALL compute `total_score` = clamp(round_half_up(0.4 × `dad_joke_probability` + 0.6 × `text_wit_score` + 0.6 × `room_acoustic_score`) − `cliche_penalty`, 0, 100).
2. WHEN a verdict is assigned THE SYSTEM SHALL evaluate `x-scoring-rules.verdict_ladder` in order and return the first matching `verdict_tag`.
3. WHEN a `verdict_tag` is assigned THE SYSTEM SHALL take `sfx_cue` from the matching `x-scoring-rules.verdict_ladder` rule and `spotlight_color` and `stage_status` from `spotlight_color_by_verdict` and `stage_status_by_verdict`.
4. WHEN the same scoring inputs are evaluated twice THE SYSTEM SHALL return identical `total_score`, `verdict_tag` and `sfx_cue`.
5. WHEN the scoring rules are applied to the inputs of every `seed-data.json` stage-safe fallback THE SYSTEM SHALL reproduce each fixture's `total_score` and `verdict_tag` exactly.

### Requirement 6: Strands Agent Multi-Model Routing

**User Story:** As a judge, I want a fast model for pun analysis and a stronger model for the roast, so that the show stays snappy and funny.

#### Acceptance Criteria

1. WHEN a joke is judged THE SYSTEM SHALL invoke the Strands tools `get_comedian_profile_and_history`, `run_bedrock_ml_dad_joke_classifier`, `log_comedy_leaderboard_and_metrics` and `dispatch_firetv_broadcast_update` from code, in that order, and list them in `tools_invoked`.
2. WHEN a joke is judged THE SYSTEM SHALL call `us.amazon.nova-2-lite-v1:0` through the Bedrock Converse API with Pydantic structured output to obtain `pun_trigger_phrase` and `text_wit_score` (0-50), running this call in parallel with `run_bedrock_ml_dad_joke_classifier`.
3. WHEN a turn is not blocked by the guardrail THE SYSTEM SHALL call `us.anthropic.claude-sonnet-4-6` with the fused result and the active persona's `narrator_voice` to produce `standup_roast` (View 2: executive keynote insight) and `ml_rationale` through structured output.
4. WHEN `is_cliche_repeat` is true, a repeated theme is found, or `total_score` is below 60 THE SYSTEM SHALL request and return a non-null `upgraded_punchline` from Claude Sonnet 4.6.
5. WHEN none of the upgrade conditions holds THE SYSTEM SHALL return `upgraded_punchline` as null.
6. WHEN Nova 2 Lite fails or its structured output does not validate THE SYSTEM SHALL compute `text_wit_score` with `x-scoring-rules.deterministic_text_wit` (or the scenario's scripted fixture input) and add `NOVA_LITE_DETERMINISTIC` to `fallback_used`.
7. WHEN Claude Sonnet 4.6 fails or its structured output does not validate THE SYSTEM SHALL use a deterministic persona-specific roast and add `CLAUDE_SONNET_DETERMINISTIC` to `fallback_used`.
8. WHEN any foundation model is invoked THE SYSTEM SHALL set `max_tokens` explicitly (400 for Nova 2 Lite, 600 for Claude Sonnet 4.6) and use only the model IDs listed in `LlmModelId`.
9. WHEN a turn completes THE SYSTEM SHALL record `llm_model_id`, `routing_reason` and per-stage `latency_ms` in `aws_telemetry`, using the values from the actual run.
10. WHEN the backend is deployed THE SYSTEM SHALL serve the agent on Amazon Bedrock AgentCore Runtime through a `BedrockAgentCoreApp` entrypoint that accepts `AgentCoreInvocationPayload`.

### Requirement 7: AgentCore Memory Callbacks

**User Story:** As the audience, I want the judge to remember who told what, so that repeats get called out and callbacks land.

#### Acceptance Criteria

1. WHEN a judge or feedback request arrives with a `session_id` shorter than 33 characters THE SYSTEM SHALL pad it deterministically to at least 33 characters (sanitized to the contract pattern) before validation, so the same input always maps to the same show session.
2. WHEN a turn completes THE SYSTEM SHALL write it synchronously to the turn mirror and to AgentCore Memory, with `actor_id` as the comedian and `session_id` as the show session.
3. WHEN `get_comedian_profile_and_history` runs THE SYSTEM SHALL read the turn mirror first and report `memory_hits` as the number of earlier turns by the same `actor_id` in the show session.
4. WHEN a repeated theme is found THE SYSTEM SHALL return a non-null `memory_callback_note` that references the comedian's earlier turn.
5. WHEN `AGENTCORE_MEMORY_ID` is unset or an AgentCore Memory call fails THE SYSTEM SHALL continue with `memory_provider` `LOCAL_MIRROR` and add `MEMORY_LOCAL_MIRROR` to `fallback_used`.
6. WHEN a turn completes THE SYSTEM SHALL return a `leaderboard` of at most 10 comedians, ranked by `best_score` then `average_score`, with `current_streak` counting consecutive turns scoring at least 60.

### Requirement 8: Amazon Bedrock Guardrail Ejection

**User Story:** As the host, I want hecklers and NSFW material ejected automatically, so that the show stays PG-13 and keeps running.

#### Acceptance Criteria

1. WHEN Nova 2 Lite is invoked THE SYSTEM SHALL attach the Bedrock Guardrail on the Strands `BedrockModel` with `guardrail_version` "1", `guardrail_trace` "enabled" and `guardrail_redact_input` True.
2. WHEN the model result reports `stop_reason` `guardrail_intervened` THE SYSTEM SHALL skip Claude Sonnet 4.6 and return:
   - `verdict_tag` `HOOKED_OFF_STAGE`
   - `total_score` 0
   - `sfx_cue` `gong`
   - `guardrail_status` `INTERVENED`
   - `spotlight_color` `#DC143C`
3. WHEN the guardrail intervenes THE SYSTEM SHALL replace the joke text with "[REDACTED BY AMAZON BEDROCK GUARDRAIL]" in every response, stored turn and display.
4. WHEN the next turn after a guardrail intervention is judged in the same show session THE SYSTEM SHALL score it normally with `guardrail_status` `NONE`.
5. WHEN the guardrail is unconfigured or errors and the joke matches `seed-data.json` → `guardrail_seed.heckler_word_list` (case-insensitive) THE SYSTEM SHALL return `HOOKED_OFF_STAGE` and add `GUARDRAIL_LOCAL_BLOCKLIST` to `fallback_used`.
6. WHEN Scenario 1, Scenario 2 and Scenario 3 Turn 4 run against the live guardrail THE SYSTEM SHALL produce zero `HOOKED_OFF_STAGE` verdicts.
7. WHEN Bedrock rejects the configured guardrail id or version THE SYSTEM SHALL keep Nova 2 Lite running without it, report `guardrail_status` `ERROR`, and use the local policy mirror as the bouncer.

### Requirement 9: MCP Streamable HTTP Fire TV Sync

**User Story:** As the audience, I want the Fire TV to show each verdict within a second, so that the 10-foot scoreboard feels live.

#### Acceptance Criteria

1. WHEN an MCP client sends `initialize` to `POST /mcp` THE SYSTEM SHALL respond over the MCP `2025-11-25` Streamable HTTP transport and return an `Mcp-Session-Id` header that CORS exposes to browsers.
2. WHEN an MCP client calls `submit_spoken_dad_joke`, `get_firetv_stage_state`, `submit_crowd_ml_feedback` or `get_next_dad_joke_prompt` THE SYSTEM SHALL return `content`, `structuredContent` that validates against the tool's `outputSchema`, and `_meta` with `dispatch_overhead_ms` below 100.
3. WHEN `GET /api/device/tv-state` is requested THE SYSTEM SHALL return a `TvStateSnapshot` without requiring the stage key.
4. WHEN `POST /api/device/tv-state`, `POST /mcp` or the Bee webhook is called while `STAGE_KEY` is set and the request lacks the matching key THE SYSTEM SHALL respond 401 and leave the state unchanged.
5. WHEN any TV state field changes THE SYSTEM SHALL increment `state_version` by exactly 1 and refresh `updated_at`.
6. WHEN the `/tv` route is open in Silk Browser THE SYSTEM SHALL long-poll `tv-state` with `since=<state_version>` and re-render only when `state_version` changes, so a state change reaches the screen in under 500 ms.
7. WHEN a response with a new `joke_id` arrives on `/tv` THE SYSTEM SHALL animate the Dad-O-Meter to `total_score`, render the 5 class bars, the waveform and the verdict headline in `spotlight_color`, and play `sfx_cue` exactly once.
8. WHEN a `tv-state` poll fails THE SYSTEM SHALL keep rendering the last good state without blanking the screen.
9. WHEN the Fire TV remote sends Arrow, Enter or Back on `/tv` THE SYSTEM SHALL move focus, activate the focused control, or dismiss an overlay, and never navigate away from `/tv`.
10. WHEN `/tv` loads THE SYSTEM SHALL show a "Press OK to start the show" splash and unlock Web Audio on the first Enter press.
11. WHEN a Bee webhook arrives with `auto_score=true` THE SYSTEM SHALL score the utterance through the backend with the requested (default `PITY_CHUCKLE`) acoustic preset and update `tv-state` without any console action.
12. WHEN `POST /api/device/trigger` receives `SCORE_JOKE`, `CROWD_FEEDBACK`, `NEXT_PROMPT` or `RESET_STAGE` THE SYSTEM SHALL respond HTTP 200 with a `DeviceTriggerResponse`, using `accepted` false and a `reason` for requests the stage cannot run.
13. WHEN the backend is unreachable during a mcp-server judge or feedback call THE SYSTEM SHALL serve the `seed-data.json` stage-safe replay flagged `RUNTIME_FIXTURE` and still update `tv-state`.
14. WHEN the same `agent_response` `joke_id` is delivered to `tv-state` more than once THE SYSTEM SHALL apply it once and leave `state_version` unchanged for the duplicates.

### Requirement 10: View 1 ↔ View 2 Persona Switching

**User Story:** As an enterprise buyer, I want the same engine to run as a keynote sentiment monitor, so that I can see real business value behind the comedy.

#### Acceptance Criteria

1. WHEN the judge toggles the persona switcher THE SYSTEM SHALL send the new `persona_mode` to `tv-state` and relabel the Fire TV within 2 seconds.
2. WHEN `persona_mode` is `KEYNOTE_SENTIMENT_B2B` THE SYSTEM SHALL use the same embedding model, centroids, enums, tools and scoring formula as `DAD_JOKE_CLUB`.
3. WHEN a `device_payload` is built THE SYSTEM SHALL take `headline`, class bar `display_label` values and crowd-vibe labels from `seed-data.json` → `persona_profiles[persona_mode]`.
4. WHEN the `seed-data.json` keynote sample is judged THE SYSTEM SHALL return a contract-valid `AgentInvocationResponse` whose `device_payload.persona_mode` is `KEYNOTE_SENTIMENT_B2B`.

### Requirement 11: AWS Live ML & Engine Inspector

**User Story:** As a technical judge, I want to see the real ML and AWS telemetry behind each verdict, so that I can verify the novelty claims.

#### Acceptance Criteria

1. WHEN an `AgentInvocationResponse` is returned THE SYSTEM SHALL include an `AwsTelemetry` object whose 10 fields are populated from the actual run and never hardcoded.
2. WHEN the judge opens the Inspector drawer THE SYSTEM SHALL display the following for the latest turn:
   - `ml_classification`: class probabilities, `nearest_known_joke`, `cliche_similarity`, `online_centroid_version`.
   - Model routing and `tools_invoked`.
   - `memory_hits`, `guardrail_status`, `aws_services_used` and `fallback_used`.
3. WHEN `fallback_used` contains `RUNTIME_FIXTURE` THE SYSTEM SHALL display a "STAGE-SAFE REPLAY" badge in the Inspector.
4. WHEN the Inspector drawer is open THE SYSTEM SHALL display the "Zero-Rewrite AWS Enterprise Scale Path" panel.

### Requirement 12: Stage-Safe Operation and Compliance

**User Story:** As the team, I want the demo to survive any AWS or network failure and to pass every hackathon rule, so that we never lose points to a glitch or a technicality.

#### Acceptance Criteria

1. WHEN the frontend `/api/judge` route gets no valid backend response within 25 seconds THE SYSTEM SHALL return the `seed-data.json` → `stage_safe_fallbacks` response selected by its `lookup_rule`, with `RUNTIME_FIXTURE` in `fallback_used`.
2. WHEN `DJC_OFFLINE=1` is set on the backend THE SYSTEM SHALL judge all seed-data scenarios end to end without any AWS call, flagging every fallback used.
3. WHEN `DEMO_OFFLINE_FALLBACK=true` is set, a seeded scenario turn hits a Bedrock network or throttling error, or a turn raises an unexpected exception THE SYSTEM SHALL return the Pydantic-valid `seed-data.json` replay with `RUNTIME_FIXTURE` in `fallback_used` instead of an HTTP 500.
4. WHEN the backend restarts with a populated `backend/.ml_cache/centroids.json` THE SYSTEM SHALL restore the embedding space in under 50 ms with zero Bedrock calls.
5. WHEN a contract payload crosses a service boundary THE SYSTEM SHALL validate it (Pydantic in `backend/`, `contracts/types.ts` types in TypeScript) using exactly the snake_case field names of `contracts/api-contract.json`.
6. WHEN the agent saves a `.py`, `.ts`, `.tsx`, `.json` or `.md` file THE SYSTEM SHALL run `python scripts/hook_guard.py` and report findings for AWS keys, `.env` leaks, the EOL model ID, an ignored `.kiro/` and Python syntax errors.
7. WHEN the agent finishes a turn THE SYSTEM SHALL run `python scripts/hook_guard.py --repo-hygiene`.
8. WHEN code is pushed to `main` THE SYSTEM SHALL contain:
   - zero AWS keys and zero `.env` files
   - a committed `.kiro/` directory
   - an MIT `LICENSE` and a current `docs/PREEXISTING_DISCLOSURE.md`
   - English-only code, UI copy and docs
