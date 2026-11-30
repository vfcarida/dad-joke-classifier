/**
 * Typed access to the frozen contracts.
 *
 * Types and enum tuples come from contracts/types.ts. The JSON data (seed fixtures, persona copy,
 * scoring tables) is imported, so esbuild bundles it into dist/ and the container needs no repo files.
 */
import contractJson from "../../contracts/api-contract.json" with { type: "json" };
import seedJson from "../../contracts/seed-data.json" with { type: "json" };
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
} from "../../contracts/types.ts";

export * from "../../contracts/types.ts";

export const MCP_PROTOCOL_VERSION = "2025-11-25";
export const DEFAULT_SPEAKER = "Stage Comedian";
export const MCP_META_KEY = "io.github.vfcarida/dad-joke-classifier";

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

export interface BeeWebhookSample {
  name: string;
  payload: unknown;
  expected: { accepted: boolean; utterance_text: string | null; speaker: string | null; timestamp: string | null };
}

interface SeedData {
  demo_session: { session_id: string; session_id_rule: string };
  acoustic_presets: Record<CrowdVibe, { display_label: string; acoustic_telemetry: AcousticTelemetry }>;
  persona_profiles: Record<PersonaMode, PersonaProfile>;
  demo_scenarios: Array<{ scenario_number: number; title: string; turns: ScenarioTurn[] }>;
  keynote_sample: { turn: ScenarioTurn };
  guardrail_seed: { heckler_word_list: string[] };
  bee_webhook_samples: BeeWebhookSample[];
  initial_tv_state: TvStateSnapshot;
  stage_safe_fallbacks: {
    by_scenario: Record<string, Partial<Record<CrowdVibe, AgentInvocationResponse>>>;
    generic_live: { response: AgentInvocationResponse };
    feedback: { response: OnlineFeedbackResponse };
  };
  dad_joke_prompts: DadJokePrompt[];
}

interface ScoringRules {
  spotlight_color_by_verdict: Record<VerdictTag, string>;
  stage_status_by_verdict: Record<VerdictTag, StageStatus>;
  redacted_joke_text: string;
}

const contract = contractJson as unknown as { "x-contract-version": string; "x-scoring-rules": ScoringRules };

export const SEED = seedJson as unknown as SeedData;
export const SCORING_RULES = contract["x-scoring-rules"];
export const CONTRACT_JSON_VERSION = contract["x-contract-version"];

export const SCENARIO_TURNS: ReadonlyMap<string, ScenarioTurn> = new Map(
  [...SEED.demo_scenarios.flatMap((scenario) => scenario.turns), SEED.keynote_sample.turn].map((turn) => [
    turn.scenario_id,
    turn,
  ]),
);
