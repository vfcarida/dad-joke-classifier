"""Pydantic v2 mirror of contracts/api-contract.json (contract version 1.3.0).

Rules:
* Every field name matches api-contract.json and contracts/types.ts 1:1 (snake_case;
  enum values and ClassProbabilities keys are UPPER_SNAKE_CASE enum values).
* Edit api-contract.json first, then this file and types.ts in the same commit.
* Models are strict (no type coercion) and forbid unknown fields.
* Cross-field invariants that JSON Schema cannot express are enforced here as validators
  and documented in api-contract.json descriptions.
"""

from typing import Annotated, Literal, TypeVar, get_args

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, model_validator

CONTRACT_VERSION = "1.3.0"
VECTOR_DIMENSIONS = 1024
WAVEFORM_SAMPLE_COUNT = 24
SESSION_ID_MIN_LENGTH = 33
PROBABILITY_SUM_TOLERANCE = 1e-3

# ----------------------------------------------------------------------------- enums

PersonaMode = Literal["DAD_JOKE_CLUB", "KEYNOTE_SENTIMENT_B2B"]
HumorClass = Literal[
    "CERTIFIED_DAD_PUN",
    "GROAN_WORDPLAY",
    "AWS_CLOUD_DAD_JOKE",
    "OBSERVATIONAL_STANDUP",
    "NON_JOKE_ANTI_JOKE",
]
CrowdVibe = Literal["ROARING_LAUGH", "COLLECTIVE_DAD_GROAN", "PITY_CHUCKLE", "DEAD_SILENCE_CRICKETS"]
AcousticSourceMode = Literal["LIVE_MICROPHONE", "REACTION_PRESET", "STAGE_FALLBACK"]
VerdictTag = Literal[
    "CERTIFIED_DAD_JOKE_GOLD",
    "PEAK_GROAN_ACHIEVED",
    "PITY_LAUGH_DETECTED",
    "UNDERAPPRECIATED_GENIUS",
    "CRICKETS_BOMB",
    "HOOKED_OFF_STAGE",
]
SfxCue = Literal["applause", "rimshot", "groan_horn", "crickets", "gong"]
CrowdVote = Literal["DAD_APPROVED", "NOT_A_DAD_JOKE"]
InputSource = Literal["BEE_FRONTIER", "DEMO_SCENARIO", "JUDGE_CONSOLE"]
StageStatus = Literal["WAITING_FOR_JOKE", "LISTENING_TO_CROWD", "SCORED", "GUARDRAIL_HOOK"]
EmbeddingModelId = Literal[
    "amazon.nova-2-multimodal-embeddings-v1:0",
    "amazon.titan-embed-text-v2:0",
    "local.ngram-hash-projection-v1",
    "fixture.stage-safe-replay",
]
LlmModelId = Literal[
    "us.amazon.nova-2-lite-v1:0",
    "us.anthropic.claude-sonnet-4-6",
    "deterministic.stage-fallback",
]
ToolName = Literal[
    "get_comedian_profile_and_history",
    "run_bedrock_ml_dad_joke_classifier",
    "log_comedy_leaderboard_and_metrics",
    "dispatch_firetv_broadcast_update",
]
MemoryProvider = Literal["AGENTCORE_MEMORY", "DYNAMODB_MIRROR", "LOCAL_MIRROR"]
GuardrailStatus = Literal["NONE", "INTERVENED", "NOT_CONFIGURED", "ERROR"]
AwsServiceCode = Literal[
    "AMAZON_BEDROCK_RUNTIME",
    "AMAZON_BEDROCK_GUARDRAILS",
    "AGENTCORE_RUNTIME",
    "AGENTCORE_MEMORY",
    "AMAZON_DYNAMODB",
    "AMAZON_S3",
]
FallbackCode = Literal[
    "EMBEDDING_TITAN_V2",
    "EMBEDDING_LOCAL_PROJECTION",
    "NOVA_LITE_DETERMINISTIC",
    "CLAUDE_SONNET_DETERMINISTIC",
    "MEMORY_LOCAL_MIRROR",
    "GUARDRAIL_LOCAL_BLOCKLIST",
    "CENTROID_SNAPSHOT_LOCAL",
    "RUNTIME_FIXTURE",
]
BackendAction = Literal["JUDGE_JOKE", "ONLINE_FEEDBACK"]
TriggerAction = Literal["SCORE_JOKE", "CROWD_FEEDBACK", "NEXT_PROMPT", "RESET_STAGE"]
PromptCategory = Literal["AWS_CLOUD", "EVERYDAY"]

PERSONA_MODES: tuple[str, ...] = get_args(PersonaMode)
HUMOR_CLASSES: tuple[str, ...] = get_args(HumorClass)
CROWD_VIBES: tuple[str, ...] = get_args(CrowdVibe)
VERDICT_TAGS: tuple[str, ...] = get_args(VerdictTag)
SFX_CUES: tuple[str, ...] = get_args(SfxCue)
TOOL_NAMES: tuple[str, ...] = get_args(ToolName)
STAGE_STATUSES: tuple[str, ...] = get_args(StageStatus)
FALLBACK_CODES: tuple[str, ...] = get_args(FallbackCode)
DAD_FAMILY_CLASSES: tuple[str, ...] = ("CERTIFIED_DAD_PUN", "GROAN_WORDPLAY", "AWS_CLOUD_DAD_JOKE")
NON_DAD_CLASSES: tuple[str, ...] = ("OBSERVATIONAL_STANDUP", "NON_JOKE_ANTI_JOKE")

# ----------------------------------------------------------------------------- scalars

T = TypeVar("T")


def _ensure_unique(values: list[T]) -> list[T]:
    if len(set(values)) != len(values):
        raise ValueError("items must be unique")
    return values


UnitFloat = Annotated[float, Field(ge=0, le=1)]
PercentFloat = Annotated[float, Field(ge=0, le=100)]
Score50 = Annotated[int, Field(ge=0, le=50)]
Score100 = Annotated[int, Field(ge=0, le=100)]
NonNegativeInt = Annotated[int, Field(ge=0)]
SessionId = Annotated[
    str, Field(min_length=33, max_length=256, pattern=r"^[A-Za-z0-9][A-Za-z0-9_-]{32,255}$")
]
ActorId = Annotated[str, Field(min_length=1, max_length=64, pattern=r"^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$")]
EntityId = Annotated[str, Field(min_length=4, max_length=64, pattern=r"^[A-Za-z0-9][A-Za-z0-9_-]{3,63}$")]
ComedianName = Annotated[str, Field(min_length=1, max_length=60)]
JokeText = Annotated[str, Field(min_length=1, max_length=1000)]
IsoTimestamp = Annotated[str, Field(min_length=20, max_length=40, pattern=r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}")]
HexColor = Annotated[str, Field(pattern=r"^#[0-9A-F]{6}$")]
WaveformSamples = Annotated[list[UnitFloat], Field(min_length=24, max_length=24)]
ToolList = Annotated[list[ToolName], AfterValidator(_ensure_unique)]
AwsServiceList = Annotated[list[AwsServiceCode], AfterValidator(_ensure_unique)]
FallbackList = Annotated[list[FallbackCode], AfterValidator(_ensure_unique)]


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


# ----------------------------------------------------------------------------- objects


class AcousticTelemetry(ContractModel):
    source_mode: AcousticSourceMode
    window_seconds: Annotated[float, Field(ge=1, le=10)]
    peak_db: PercentFloat
    avg_db: PercentFloat
    laugh_burst_count: Annotated[int, Field(ge=0, le=50)]
    groan_energy: UnitFloat
    awkward_silence_seconds: Annotated[float, Field(ge=0, le=4)]
    crowd_vibe: CrowdVibe
    waveform_samples: WaveformSamples


class ClassProbabilities(ContractModel):
    CERTIFIED_DAD_PUN: UnitFloat
    GROAN_WORDPLAY: UnitFloat
    AWS_CLOUD_DAD_JOKE: UnitFloat
    OBSERVATIONAL_STANDUP: UnitFloat
    NON_JOKE_ANTI_JOKE: UnitFloat

    @model_validator(mode="after")
    def _sum_to_one(self) -> "ClassProbabilities":
        total = sum(getattr(self, name) for name in HUMOR_CLASSES)
        if abs(total - 1.0) > PROBABILITY_SUM_TOLERANCE:
            raise ValueError(f"class_probabilities must sum to 1.0 (got {total:.4f})")
        return self


class MlClassificationResult(ContractModel):
    embedding_model_id: EmbeddingModelId
    vector_dimensions: Literal[1024]
    dad_joke_probability: PercentFloat
    predicted_class: HumorClass
    class_probabilities: ClassProbabilities
    cliche_similarity: PercentFloat
    nearest_known_joke: Annotated[str, Field(max_length=400)]
    is_cliche_repeat: bool
    acoustic_feature_score: Score50
    online_centroid_version: NonNegativeInt

    @model_validator(mode="after")
    def _consistent_probabilities(self) -> "MlClassificationResult":
        probs = self.class_probabilities
        top = max(getattr(probs, name) for name in HUMOR_CLASSES)
        if getattr(probs, self.predicted_class) < top:
            raise ValueError("predicted_class must be the class with the highest probability")
        dad_share = 100 * sum(getattr(probs, name) for name in DAD_FAMILY_CLASSES)
        if abs(dad_share - self.dad_joke_probability) > 0.6:
            raise ValueError("dad_joke_probability must equal 100 x the dad-family probability sum")
        return self


class LeaderboardEntry(ContractModel):
    rank: Annotated[int, Field(ge=1)]
    comedian_name: ComedianName
    jokes_told: NonNegativeInt
    best_score: Score100
    average_score: PercentFloat
    current_streak: NonNegativeInt


class JokeJudgementResult(ContractModel):
    joke_id: EntityId
    comedian_name: ComedianName
    joke_text: JokeText
    pun_trigger_phrase: Annotated[str, Field(max_length=120)]
    text_wit_score: Score50
    room_acoustic_score: Score50
    total_score: Score100
    verdict_tag: VerdictTag
    sfx_cue: SfxCue
    standup_roast: Annotated[str, Field(min_length=1, max_length=600)]
    ml_rationale: Annotated[str, Field(min_length=1, max_length=400)]
    upgraded_punchline: Annotated[str, Field(min_length=1, max_length=300)] | None
    memory_callback_note: Annotated[str, Field(min_length=1, max_length=300)] | None
    ml_classification: MlClassificationResult
    leaderboard: Annotated[list[LeaderboardEntry], Field(max_length=10)]


class OnlineFeedbackRequest(ContractModel):
    session_id: SessionId
    joke_id: EntityId
    joke_text: JokeText
    confirmed_label: HumorClass
    crowd_vote: CrowdVote
    comedian_name: ComedianName

    @model_validator(mode="after")
    def _label_matches_vote(self) -> "OnlineFeedbackRequest":
        allowed = DAD_FAMILY_CLASSES if self.crowd_vote == "DAD_APPROVED" else NON_DAD_CLASSES
        if self.confirmed_label not in allowed:
            raise ValueError(f"confirmed_label {self.confirmed_label} is not allowed for crowd_vote {self.crowd_vote}")
        return self


class OnlineFeedbackResponse(ContractModel):
    joke_id: EntityId
    crowd_vote: CrowdVote
    updated_class: HumorClass
    online_centroid_version: NonNegativeInt
    centroid_shift: Annotated[float, Field(ge=0, le=2)]
    embedding_model_id: EmbeddingModelId
    fallback_used: FallbackList


class LatencyBreakdown(ContractModel):
    embedding: NonNegativeInt
    nova_lite: NonNegativeInt
    claude_sonnet: NonNegativeInt
    memory: NonNegativeInt
    total: NonNegativeInt


class AwsTelemetry(ContractModel):
    embedding_model_id: EmbeddingModelId
    llm_model_id: LlmModelId
    routing_reason: Annotated[str, Field(min_length=1, max_length=300)]
    latency_ms: LatencyBreakdown
    tools_invoked: ToolList
    memory_provider: MemoryProvider
    memory_hits: NonNegativeInt
    guardrail_status: GuardrailStatus
    aws_services_used: AwsServiceList
    fallback_used: FallbackList


class ClassBar(ContractModel):
    humor_class: HumorClass
    display_label: Annotated[str, Field(min_length=1, max_length=40)]
    percent: PercentFloat


class DevicePayload(ContractModel):
    joke_id: EntityId
    persona_mode: PersonaMode
    stage_status: StageStatus
    input_source: InputSource
    headline: Annotated[str, Field(min_length=1, max_length=80)]
    subheadline: Annotated[str, Field(max_length=160)]
    verdict_tag: VerdictTag
    total_score: Score100
    sfx_cue: SfxCue
    spotlight_color: HexColor
    crowd_vibe: CrowdVibe
    peak_db: PercentFloat
    awkward_silence_seconds: Annotated[float, Field(ge=0, le=4)]
    class_bars: Annotated[list[ClassBar], Field(min_length=5, max_length=5)]
    waveform_samples: WaveformSamples

    @model_validator(mode="after")
    def _one_bar_per_class(self) -> "DevicePayload":
        if {bar.humor_class for bar in self.class_bars} != set(HUMOR_CLASSES):
            raise ValueError("class_bars must contain exactly one bar per humor class")
        return self


class AgentInvocationRequest(ContractModel):
    session_id: SessionId
    actor_id: ActorId
    persona_mode: PersonaMode
    comedian_name: ComedianName
    joke_text: JokeText
    acoustic_telemetry: AcousticTelemetry
    input_source: InputSource
    scenario_id: EntityId | None


class AgentInvocationResponse(ContractModel):
    session_id: SessionId
    joke_judgement: JokeJudgementResult
    device_payload: DevicePayload
    aws_telemetry: AwsTelemetry


class AgentCoreInvocationPayload(ContractModel):
    action: BackendAction
    judge_request: AgentInvocationRequest | None
    feedback_request: OnlineFeedbackRequest | None

    @model_validator(mode="after")
    def _one_request_for_action(self) -> "AgentCoreInvocationPayload":
        want_judge = self.action == "JUDGE_JOKE"
        if want_judge != (self.judge_request is not None) or want_judge == (self.feedback_request is not None):
            raise ValueError("JUDGE_JOKE requires only judge_request; ONLINE_FEEDBACK requires only feedback_request")
        return self


class BeeUtterance(ContractModel):
    utterance_id: EntityId
    utterance_text: JokeText
    speaker: Annotated[str, Field(min_length=1, max_length=60)]
    timestamp: Annotated[str, Field(min_length=1, max_length=40)] | None
    received_at: IsoTimestamp
    auto_score: bool


class BeeWebhookAck(ContractModel):
    accepted: bool
    utterance: BeeUtterance | None
    reason: Annotated[str, Field(min_length=1, max_length=200)] | None
    state_version: NonNegativeInt
    auto_score_started: bool


class DadJokePrompt(ContractModel):
    prompt_id: EntityId
    category: PromptCategory
    topic: Annotated[str, Field(min_length=1, max_length=60)]
    prompt_text: Annotated[str, Field(min_length=1, max_length=200)]


class TvStateSnapshot(ContractModel):
    state_version: NonNegativeInt
    updated_at: IsoTimestamp
    show_session_id: SessionId
    persona_mode: PersonaMode
    stage_status: StageStatus
    is_judging: bool
    latest_bee_utterance: BeeUtterance | None
    bee_event_log: Annotated[list[BeeUtterance], Field(max_length=20)]
    latest_judgement: JokeJudgementResult | None
    latest_device_payload: DevicePayload | None
    latest_telemetry: AwsTelemetry | None
    leaderboard: Annotated[list[LeaderboardEntry], Field(max_length=10)]
    online_centroid_version: NonNegativeInt
    last_feedback: OnlineFeedbackResponse | None
    suggested_topic: DadJokePrompt | None


class TvStateUpdateRequest(ContractModel):
    persona_mode: PersonaMode | None = None
    stage_status: StageStatus | None = None
    is_judging: bool | None = None
    agent_response: AgentInvocationResponse | None = None
    online_feedback: OnlineFeedbackResponse | None = None


class DeviceTriggerRequest(ContractModel):
    action: TriggerAction
    joke_text: JokeText | None = None
    scenario_id: EntityId | None = None
    comedian_name: ComedianName | None = None
    actor_id: ActorId | None = None
    persona_mode: PersonaMode | None = None
    input_source: InputSource | None = None
    crowd_vibe: CrowdVibe | None = None
    acoustic_telemetry: AcousticTelemetry | None = None
    crowd_vote: CrowdVote | None = None
    prompt_category: PromptCategory | None = None
    wait_for_result: bool | None = None


class DeviceTriggerResponse(ContractModel):
    action: TriggerAction
    accepted: bool
    reason: Annotated[str, Field(min_length=1, max_length=200)] | None
    state_version: NonNegativeInt
    stage_status: StageStatus
    joke_id: EntityId | None
    agent_response: AgentInvocationResponse | None
    online_feedback: OnlineFeedbackResponse | None
    suggested_topic: DadJokePrompt | None


class MlStatsResponse(ContractModel):
    embedding_model_id: EmbeddingModelId
    vector_dimensions: Literal[1024]
    online_centroid_version: NonNegativeInt
    corpus_examples: NonNegativeInt
    live_vector_bank_size: NonNegativeInt
    feedback_events: NonNegativeInt
    softmax_temperature: Annotated[float, Field(gt=0)]
    cliche_threshold: PercentFloat
    last_feedback: OnlineFeedbackResponse | None


class ErrorResponse(ContractModel):
    error_code: Annotated[str, Field(min_length=1, max_length=60, pattern=r"^[A-Z][A-Z0-9_]*$")]
    message: Annotated[str, Field(min_length=1, max_length=300)]


CONTRACT_MODELS: dict[str, type[ContractModel]] = {
    model.__name__: model
    for model in (
        AcousticTelemetry,
        ClassProbabilities,
        MlClassificationResult,
        LeaderboardEntry,
        JokeJudgementResult,
        OnlineFeedbackRequest,
        OnlineFeedbackResponse,
        LatencyBreakdown,
        AwsTelemetry,
        ClassBar,
        DevicePayload,
        AgentInvocationRequest,
        AgentInvocationResponse,
        AgentCoreInvocationPayload,
        BeeUtterance,
        BeeWebhookAck,
        DadJokePrompt,
        TvStateSnapshot,
        TvStateUpdateRequest,
        DeviceTriggerRequest,
        DeviceTriggerResponse,
        MlStatsResponse,
        ErrorResponse,
    )
}
