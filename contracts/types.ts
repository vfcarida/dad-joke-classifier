/**
 * TypeScript mirror of contracts/api-contract.json (contract version 1.3.0).
 *
 * Rules:
 * - Every key matches api-contract.json and contracts/models.py 1:1 (snake_case;
 *   enum values and ClassProbabilities keys are UPPER_SNAKE_CASE enum values).
 * - Edit api-contract.json first, then this file and models.py in the same commit.
 * - Numeric ranges and cross-field invariants are documented here and enforced by
 *   the backend (Pydantic). Never redefine these types inside frontend/ or mcp-server/.
 */

export const CONTRACT_VERSION = "1.3.0" as const;
export const VECTOR_DIMENSIONS = 1024 as const;
export const WAVEFORM_SAMPLE_COUNT = 24 as const;
export const SESSION_ID_MIN_LENGTH = 33 as const;

// ----------------------------------------------------------------------------- enums

export const PERSONA_MODES = ["DAD_JOKE_CLUB", "KEYNOTE_SENTIMENT_B2B"] as const;
export type PersonaMode = (typeof PERSONA_MODES)[number];

export const HUMOR_CLASSES = [
  "CERTIFIED_DAD_PUN",
  "GROAN_WORDPLAY",
  "AWS_CLOUD_DAD_JOKE",
  "OBSERVATIONAL_STANDUP",
  "NON_JOKE_ANTI_JOKE",
] as const;
export type HumorClass = (typeof HUMOR_CLASSES)[number];

export const DAD_FAMILY_CLASSES = ["CERTIFIED_DAD_PUN", "GROAN_WORDPLAY", "AWS_CLOUD_DAD_JOKE"] as const;
export const NON_DAD_CLASSES = ["OBSERVATIONAL_STANDUP", "NON_JOKE_ANTI_JOKE"] as const;

export const CROWD_VIBES = ["ROARING_LAUGH", "COLLECTIVE_DAD_GROAN", "PITY_CHUCKLE", "DEAD_SILENCE_CRICKETS"] as const;
export type CrowdVibe = (typeof CROWD_VIBES)[number];

export const ACOUSTIC_SOURCE_MODES = ["LIVE_MICROPHONE", "REACTION_PRESET", "STAGE_FALLBACK"] as const;
export type AcousticSourceMode = (typeof ACOUSTIC_SOURCE_MODES)[number];

export const VERDICT_TAGS = [
  "CERTIFIED_DAD_JOKE_GOLD",
  "PEAK_GROAN_ACHIEVED",
  "PITY_LAUGH_DETECTED",
  "UNDERAPPRECIATED_GENIUS",
  "CRICKETS_BOMB",
  "HOOKED_OFF_STAGE",
] as const;
export type VerdictTag = (typeof VERDICT_TAGS)[number];

export const SFX_CUES = ["applause", "rimshot", "groan_horn", "crickets", "gong"] as const;
export type SfxCue = (typeof SFX_CUES)[number];

export const CROWD_VOTES = ["DAD_APPROVED", "NOT_A_DAD_JOKE"] as const;
export type CrowdVote = (typeof CROWD_VOTES)[number];

export const INPUT_SOURCES = ["BEE_FRONTIER", "DEMO_SCENARIO", "JUDGE_CONSOLE"] as const;
export type InputSource = (typeof INPUT_SOURCES)[number];

/** LISTENING_TO_CROWD = a joke was heard and the room reaction is being captured or judged. */
export const STAGE_STATUSES = ["WAITING_FOR_JOKE", "LISTENING_TO_CROWD", "SCORED", "GUARDRAIL_HOOK"] as const;
export type StageStatus = (typeof STAGE_STATUSES)[number];

export const EMBEDDING_MODEL_IDS = [
  "amazon.nova-2-multimodal-embeddings-v1:0",
  "amazon.titan-embed-text-v2:0",
  "local.ngram-hash-projection-v1",
  "fixture.stage-safe-replay",
] as const;
export type EmbeddingModelId = (typeof EMBEDDING_MODEL_IDS)[number];

export const LLM_MODEL_IDS = [
  "us.amazon.nova-2-lite-v1:0",
  "us.anthropic.claude-sonnet-4-6",
  "deterministic.stage-fallback",
] as const;
export type LlmModelId = (typeof LLM_MODEL_IDS)[number];

export const TOOL_NAMES = [
  "get_comedian_profile_and_history",
  "run_bedrock_ml_dad_joke_classifier",
  "log_comedy_leaderboard_and_metrics",
  "dispatch_firetv_broadcast_update",
] as const;
export type ToolName = (typeof TOOL_NAMES)[number];

export const MEMORY_PROVIDERS = ["AGENTCORE_MEMORY", "DYNAMODB_MIRROR", "LOCAL_MIRROR"] as const;
export type MemoryProvider = (typeof MEMORY_PROVIDERS)[number];

export const GUARDRAIL_STATUSES = ["NONE", "INTERVENED", "NOT_CONFIGURED", "ERROR"] as const;
export type GuardrailStatus = (typeof GUARDRAIL_STATUSES)[number];

export const AWS_SERVICE_CODES = [
  "AMAZON_BEDROCK_RUNTIME",
  "AMAZON_BEDROCK_GUARDRAILS",
  "AGENTCORE_RUNTIME",
  "AGENTCORE_MEMORY",
  "AMAZON_DYNAMODB",
  "AMAZON_S3",
] as const;
export type AwsServiceCode = (typeof AWS_SERVICE_CODES)[number];

export const FALLBACK_CODES = [
  "EMBEDDING_TITAN_V2",
  "EMBEDDING_LOCAL_PROJECTION",
  "NOVA_LITE_DETERMINISTIC",
  "CLAUDE_SONNET_DETERMINISTIC",
  "MEMORY_LOCAL_MIRROR",
  "GUARDRAIL_LOCAL_BLOCKLIST",
  "CENTROID_SNAPSHOT_LOCAL",
  "RUNTIME_FIXTURE",
] as const;
export type FallbackCode = (typeof FALLBACK_CODES)[number];

export const BACKEND_ACTIONS = ["JUDGE_JOKE", "ONLINE_FEEDBACK"] as const;
export type BackendAction = (typeof BACKEND_ACTIONS)[number];

export const TRIGGER_ACTIONS = ["SCORE_JOKE", "CROWD_FEEDBACK", "NEXT_PROMPT", "RESET_STAGE"] as const;
export type TriggerAction = (typeof TRIGGER_ACTIONS)[number];

export const PROMPT_CATEGORIES = ["AWS_CLOUD", "EVERYDAY"] as const;
export type PromptCategory = (typeof PROMPT_CATEGORIES)[number];

// ----------------------------------------------------------------------------- objects

/** 4-second post-punchline room reaction. dB values are dBFS + 100, clamped to 0-100. */
export interface AcousticTelemetry {
  source_mode: AcousticSourceMode;
  /** 1-10 seconds; the live meter records 4. */
  window_seconds: number;
  /** 0-100 */
  peak_db: number;
  /** 0-100 */
  avg_db: number;
  /** integer 0-50 */
  laugh_burst_count: number;
  /** 0-1 */
  groan_energy: number;
  /** 0-4 seconds */
  awkward_silence_seconds: number;
  /** Derived from the features with x-scoring-rules.crowd_vibe_rules; the backend recomputes it. */
  crowd_vibe: CrowdVibe;
  /** exactly 24 values, each 0-1 */
  waveform_samples: number[];
}

/** All 5 keys required, each 0-1, summing to 1.0 (tolerance 0.001). */
export interface ClassProbabilities {
  CERTIFIED_DAD_PUN: number;
  GROAN_WORDPLAY: number;
  AWS_CLOUD_DAD_JOKE: number;
  OBSERVATIONAL_STANDUP: number;
  NON_JOKE_ANTI_JOKE: number;
}

export interface MlClassificationResult {
  embedding_model_id: EmbeddingModelId;
  vector_dimensions: 1024;
  /** 0-100 = 100 x (CERTIFIED_DAD_PUN + GROAN_WORDPLAY + AWS_CLOUD_DAD_JOKE). */
  dad_joke_probability: number;
  /** Always the argmax of class_probabilities. */
  predicted_class: HumorClass;
  class_probabilities: ClassProbabilities;
  /** 0-100 = 100 x max(0, top-1 k-NN cosine). */
  cliche_similarity: number;
  /** max 400 chars */
  nearest_known_joke: string;
  is_cliche_repeat: boolean;
  /** integer 0-50; equals JokeJudgementResult.room_acoustic_score. */
  acoustic_feature_score: number;
  /** integer >= 0; +1 per accepted online feedback. */
  online_centroid_version: number;
}

export interface LeaderboardEntry {
  /** integer >= 1 */
  rank: number;
  comedian_name: string;
  /** integer >= 0 */
  jokes_told: number;
  /** integer 0-100 */
  best_score: number;
  /** 0-100 */
  average_score: number;
  /** integer >= 0; consecutive turns with total_score >= 60. */
  current_streak: number;
}

export interface JokeJudgementResult {
  /** ^[A-Za-z0-9][A-Za-z0-9_-]{3,63}$ */
  joke_id: string;
  /** 1-60 chars */
  comedian_name: string;
  /** 1-1000 chars; "[REDACTED BY AMAZON BEDROCK GUARDRAIL]" when blocked. */
  joke_text: string;
  /** max 120 chars; "" when unknown or blocked. */
  pun_trigger_phrase: string;
  /** integer 0-50 */
  text_wit_score: number;
  /** integer 0-50 */
  room_acoustic_score: number;
  /** integer 0-100 */
  total_score: number;
  verdict_tag: VerdictTag;
  sfx_cue: SfxCue;
  /** 1-600 chars. View 1: stand-up roast. View 2: executive keynote insight. */
  standup_roast: string;
  /** 1-400 chars: how the embedding classifier, k-NN detector and room acoustics produced the verdict. */
  ml_rationale: string;
  /** 1-300 chars, or null when no upgrade was requested. */
  upgraded_punchline: string | null;
  /** 1-300 chars, or null when memory had nothing to say. */
  memory_callback_note: string | null;
  ml_classification: MlClassificationResult;
  /** max 10 entries, sorted by rank. */
  leaderboard: LeaderboardEntry[];
}

/** DAD_APPROVED needs a dad-family confirmed_label; NOT_A_DAD_JOKE needs OBSERVATIONAL_STANDUP or NON_JOKE_ANTI_JOKE. */
export interface OnlineFeedbackRequest {
  /** >= 33 chars; the same show session used for judging (AgentCore session affinity). */
  session_id: string;
  joke_id: string;
  joke_text: string;
  confirmed_label: HumorClass;
  crowd_vote: CrowdVote;
  comedian_name: string;
}

export interface OnlineFeedbackResponse {
  joke_id: string;
  crowd_vote: CrowdVote;
  updated_class: HumorClass;
  /** integer >= 0, after the update. */
  online_centroid_version: number;
  /** 0-2 = 1 - cos(old_centroid, new_centroid) */
  centroid_shift: number;
  embedding_model_id: EmbeddingModelId;
  fallback_used: FallbackCode[];
}

/** Integer milliseconds per stage; 0 when a stage did not run. */
export interface LatencyBreakdown {
  embedding: number;
  nova_lite: number;
  claude_sonnet: number;
  memory: number;
  total: number;
}

export interface AwsTelemetry {
  embedding_model_id: EmbeddingModelId;
  /** The model that wrote the final narrative. */
  llm_model_id: LlmModelId;
  /** 1-300 chars: which models ran and why. */
  routing_reason: string;
  latency_ms: LatencyBreakdown;
  /** unique, in invocation order */
  tools_invoked: ToolName[];
  memory_provider: MemoryProvider;
  /** integer >= 0 */
  memory_hits: number;
  guardrail_status: GuardrailStatus;
  /** unique */
  aws_services_used: AwsServiceCode[];
  /** unique; empty when no fallback was used. Test with .length (an empty array is truthy in JS). */
  fallback_used: FallbackCode[];
}

export interface ClassBar {
  humor_class: HumorClass;
  /** Persona-specific label from seed-data persona_profiles, 1-40 chars. */
  display_label: string;
  /** 0-100 */
  percent: number;
}

/** Display-ready Fire TV frame. */
export interface DevicePayload {
  joke_id: string;
  persona_mode: PersonaMode;
  stage_status: StageStatus;
  input_source: InputSource;
  /** 1-80 chars, persona-specific verdict label. */
  headline: string;
  /** max 160 chars */
  subheadline: string;
  verdict_tag: VerdictTag;
  /** integer 0-100 */
  total_score: number;
  sfx_cue: SfxCue;
  /** ^#[0-9A-F]{6}$ */
  spotlight_color: string;
  crowd_vibe: CrowdVibe;
  /** 0-100, this turn's AcousticTelemetry.peak_db */
  peak_db: number;
  /** 0-4, this turn's AcousticTelemetry.awkward_silence_seconds */
  awkward_silence_seconds: number;
  /** exactly 5, one per humor class */
  class_bars: ClassBar[];
  /** exactly 24 values, each 0-1 */
  waveform_samples: number[];
}

export interface AgentInvocationRequest {
  /** 33-256 chars, ^[A-Za-z0-9][A-Za-z0-9_-]{32,255}$ */
  session_id: string;
  /** 1-64 chars, ^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$ (comedian slug) */
  actor_id: string;
  persona_mode: PersonaMode;
  comedian_name: string;
  joke_text: string;
  acoustic_telemetry: AcousticTelemetry;
  input_source: InputSource;
  /** seed-data scenario turn id, or null for live jokes */
  scenario_id: string | null;
}

export interface AgentInvocationResponse {
  session_id: string;
  joke_judgement: JokeJudgementResult;
  device_payload: DevicePayload;
  aws_telemetry: AwsTelemetry;
}

/** Body of POST /invocations on AgentCore Runtime. Exactly one request matches the action. */
export interface AgentCoreInvocationPayload {
  action: BackendAction;
  judge_request: AgentInvocationRequest | null;
  feedback_request: OnlineFeedbackRequest | null;
}

/** Normalized Bee Frontier transcript utterance. */
export interface BeeUtterance {
  utterance_id: string;
  /** 1-1000 chars */
  utterance_text: string;
  /** 1-60 chars; "Stage Comedian" when Bee sent none. */
  speaker: string;
  /** Bee's own timestamp as received (stringified), or null. */
  timestamp: string | null;
  /** ISO 8601 UTC */
  received_at: string;
  /** true when mcp-server scores this utterance itself; consoles must not start their own capture. */
  auto_score: boolean;
}

export interface BeeWebhookAck {
  accepted: boolean;
  utterance: BeeUtterance | null;
  reason: string | null;
  state_version: number;
  auto_score_started: boolean;
}

/** A dad-joke topic suggestion for the Fire TV screen (seed-data.json -> dad_joke_prompts). */
export interface DadJokePrompt {
  prompt_id: string;
  category: PromptCategory;
  /** 1-60 chars */
  topic: string;
  /** 1-200 chars */
  prompt_text: string;
}

/** GET /api/device/tv-state[?since=<state_version>&wait_ms=<0-25000>] (long-poll when since is given). */
export interface TvStateSnapshot {
  /** integer >= 0; +1 on every change */
  state_version: number;
  /** ISO 8601 UTC */
  updated_at: string;
  /** >= 33 chars; every judge and feedback call of this show uses it. RESET_STAGE starts a new one. */
  show_session_id: string;
  persona_mode: PersonaMode;
  stage_status: StageStatus;
  /** true while a turn is with the backend (Nova + Claude). */
  is_judging: boolean;
  latest_bee_utterance: BeeUtterance | null;
  /** last 20 accepted Bee utterances, newest first */
  bee_event_log: BeeUtterance[];
  latest_judgement: JokeJudgementResult | null;
  latest_device_payload: DevicePayload | null;
  latest_telemetry: AwsTelemetry | null;
  /** max 10 */
  leaderboard: LeaderboardEntry[];
  /** integer >= 0 */
  online_centroid_version: number;
  last_feedback: OnlineFeedbackResponse | null;
  suggested_topic: DadJokePrompt | null;
}

/** POST /api/device/tv-state. Omitted or null fields leave state unchanged; agent_response is idempotent by joke_id. */
export interface TvStateUpdateRequest {
  persona_mode?: PersonaMode | null;
  stage_status?: StageStatus | null;
  is_judging?: boolean | null;
  agent_response?: AgentInvocationResponse | null;
  online_feedback?: OnlineFeedbackResponse | null;
}

/** POST /api/device/trigger */
export interface DeviceTriggerRequest {
  action: TriggerAction;
  /** SCORE_JOKE: defaults to the scenario turn, then the latest Bee utterance */
  joke_text?: string | null;
  scenario_id?: string | null;
  comedian_name?: string | null;
  actor_id?: string | null;
  persona_mode?: PersonaMode | null;
  input_source?: InputSource | null;
  /** preset used when acoustic_telemetry is omitted (default PITY_CHUCKLE) */
  crowd_vibe?: CrowdVibe | null;
  acoustic_telemetry?: AcousticTelemetry | null;
  /** CROWD_FEEDBACK: vote for the latest judged joke */
  crowd_vote?: CrowdVote | null;
  /** NEXT_PROMPT */
  prompt_category?: PromptCategory | null;
  /** SCORE_JOKE: true waits for the verdict; otherwise 200 returns at once */
  wait_for_result?: boolean | null;
}

export interface DeviceTriggerResponse {
  action: TriggerAction;
  accepted: boolean;
  reason: string | null;
  state_version: number;
  stage_status: StageStatus;
  joke_id: string | null;
  agent_response: AgentInvocationResponse | null;
  online_feedback: OnlineFeedbackResponse | null;
  suggested_topic: DadJokePrompt | null;
}

/** GET /ml/stats on the backend. */
export interface MlStatsResponse {
  embedding_model_id: EmbeddingModelId;
  vector_dimensions: 1024;
  /** integer >= 0 */
  online_centroid_version: number;
  /** integer >= 0 */
  corpus_examples: number;
  /** integer >= 0: live-rated jokes appended by online feedback */
  live_vector_bank_size: number;
  /** integer >= 0 */
  feedback_events: number;
  /** > 0 */
  softmax_temperature: number;
  /** 0-100, for the active embedding model */
  cliche_threshold: number;
  last_feedback: OnlineFeedbackResponse | null;
}

export interface ErrorResponse {
  /** ^[A-Z][A-Z0-9_]*$ */
  error_code: string;
  /** 1-300 chars */
  message: string;
}
