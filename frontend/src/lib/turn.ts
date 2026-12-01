/** Building one judging turn: the joke draft, sample jokes and the judge request. Pure functions. */
import type { JudgeInput } from "./api";
import {
  SCENARIO_TURNS,
  SEED,
  type AcousticTelemetry,
  type AgentInvocationResponse,
  type CrowdVibe,
  type InputSource,
  type PersonaMode,
  type ScenarioTurn,
} from "./contracts";

export type DraftSource = "BEE" | "SPEECH" | "TYPED" | "SAMPLE";
export type PlayerNumber = 1 | 2;

/** One judged turn: the verdict plus the room telemetry that was sent with it. */
export interface PlayerResult {
  response: AgentInvocationResponse;
  acoustic: AcousticTelemetry;
}

export interface JokeDraft {
  text: string;
  source: DraftSource;
  /** Seeded scenario turn (samples and demos): keys the stage-safe fixture and the comedian. */
  turn: ScenarioTurn | null;
  /** The Bee Frontier utterance this joke came from, so it is judged once. */
  beeId: string | null;
}

const DEMO_TURNS: ScenarioTurn[] = SEED.demo_scenarios.flatMap((scenario) => scenario.turns);

/** One-click sample jokes for a noisy hall (View 2 leads with the keynote line). */
export function sampleTurns(persona: PersonaMode): ScenarioTurn[] {
  return persona === "KEYNOTE_SENTIMENT_B2B" ? [SEED.keynote_sample.turn, ...DEMO_TURNS] : DEMO_TURNS;
}

const normalize = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** The seeded turn whose joke matches this text exactly (so a stage-safe replay shows its fixture). */
export function turnForText(text: string): ScenarioTurn | null {
  const wanted = normalize(text);
  for (const turn of SCENARIO_TURNS.values()) if (normalize(turn.request.joke_text) === wanted) return turn;
  return null;
}

/** Reaction used when the live mic is unavailable and nobody picked a preset. */
export function defaultVibe(draft: JokeDraft | null, persona: PersonaMode): CrowdVibe {
  if (draft?.turn) return draft.turn.acoustic_preset;
  return persona === "KEYNOTE_SENTIMENT_B2B" ? "ROARING_LAUGH" : "COLLECTIVE_DAD_GROAN";
}

const INPUT_SOURCE: Record<DraftSource, InputSource> = {
  BEE: "BEE_FRONTIER",
  SPEECH: "JUDGE_CONSOLE",
  TYPED: "JUDGE_CONSOLE",
  SAMPLE: "DEMO_SCENARIO",
};

export function buildJudgeInput(draft: JokeDraft, player: PlayerNumber, persona: PersonaMode, acoustic: AcousticTelemetry): JudgeInput {
  const turn = draft.turn ?? turnForText(draft.text);
  const text = draft.text.trim().slice(0, 1000);
  return {
    joke_text: text,
    // Seeded jokes keep their comedian, so AgentCore Memory callbacks (Scenario 2) still connect.
    comedian_name: draft.turn ? draft.turn.request.comedian_name : `Player ${player}`,
    actor_id: draft.turn ? draft.turn.request.actor_id : `player-${player}`,
    scenario_id: turn?.scenario_id ?? null,
    persona_mode: persona,
    input_source: draft.source === "SAMPLE" && draft.turn ? draft.turn.request.input_source : INPUT_SOURCE[draft.source],
    acoustic_telemetry: acoustic,
  };
}
