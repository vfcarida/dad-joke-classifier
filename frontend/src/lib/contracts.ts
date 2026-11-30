/**
 * Single import point for the frozen contracts (types from contracts/types.ts, data from the JSON files).
 * Never redefine contract types locally.
 */
import contractJson from "@contracts/api-contract.json";
import seedJson from "@contracts/seed-data.json";
import type {
  AcousticTelemetry,
  AgentInvocationRequest,
  AgentInvocationResponse,
  CrowdVibe,
  DadJokePrompt,
  HumorClass,
  OnlineFeedbackResponse,
  PersonaMode,
  StageStatus,
  TvStateSnapshot,
  VerdictTag,
} from "@contracts/types";

export * from "@contracts/types";

export interface PersonaProfile {
  view_label: string;
  view_title: string;
  tagline: string;
  score_label: string;
  acoustic_meter_label: string;
  narrator_voice: string;
  class_display_labels: Record<HumorClass, string>;
  crowd_vibe_display_labels: Record<CrowdVibe, string>;
  verdict_headlines: Record<VerdictTag, string>;
  local_bouncer_headline: string;
  guardrail_roast: string;
  local_bouncer_roast: string;
  guardrail_memory_note: string;
}

export interface ScenarioTurn {
  turn_label: string;
  scenario_id: string;
  acoustic_preset: CrowdVibe;
  alternate_acoustic_preset: CrowdVibe | null;
  request: AgentInvocationRequest;
}

export interface DemoScenario {
  scenario_number: number;
  title: string;
  hero_step: number;
  stage_direction: string;
  turns: ScenarioTurn[];
}

interface SeedData {
  demo_session: { session_id: string; session_id_rule: string };
  acoustic_presets: Record<CrowdVibe, { display_label: string; acoustic_telemetry: AcousticTelemetry }>;
  persona_profiles: Record<PersonaMode, PersonaProfile>;
  demo_scenarios: DemoScenario[];
  keynote_sample: { title: string; stage_direction: string; turn: ScenarioTurn };
  guardrail_seed: { heckler_word_list: string[] };
  bee_webhook_samples: Array<{ name: string; payload: unknown; expected: { accepted: boolean; utterance_text: string | null; speaker: string | null } }>;
  initial_tv_state: TvStateSnapshot;
  stage_safe_fallbacks: {
    by_scenario: Record<string, Partial<Record<CrowdVibe, AgentInvocationResponse>>>;
    generic_live: { response: AgentInvocationResponse };
    feedback: { response: OnlineFeedbackResponse };
  };
  dad_joke_prompts: DadJokePrompt[];
}

interface CrowdVibeRule {
  crowd_vibe: CrowdVibe;
  feature: "groan_energy" | "laugh_burst_count" | "awkward_silence_seconds" | null;
  operator: ">=" | "otherwise";
  value: number | null;
}

interface ScoringRules {
  ml: { softmax_temperature: number; knn_k: number; cliche_threshold_by_embedding_model: Record<string, number> };
  crowd_vibe_rules: CrowdVibeRule[];
  spotlight_color_by_verdict: Record<VerdictTag, string>;
  stage_status_by_verdict: Record<VerdictTag, StageStatus>;
  redacted_joke_text: string;
}

const contract = contractJson as unknown as { "x-contract-version": string; "x-scoring-rules": ScoringRules };

export const SEED = seedJson as unknown as SeedData;
export const SCORING_RULES = contract["x-scoring-rules"];
export const CONTRACT_JSON_VERSION = contract["x-contract-version"];
export const PERSONA_PROFILES = SEED.persona_profiles;

export const SCENARIO_TURNS: ReadonlyMap<string, ScenarioTurn> = new Map(
  [...SEED.demo_scenarios.flatMap((s) => s.turns), SEED.keynote_sample.turn].map((t) => [t.scenario_id, t]),
);
