/**
 * StageEngine: the one place that turns device events into backend calls and Fire TV state.
 * MCP tools, the Bee webhook and POST /api/device/trigger all go through it.
 */
import {
  DAD_FAMILY_CLASSES,
  DEFAULT_SPEAKER,
  SCENARIO_TURNS,
  SEED,
  type AcousticTelemetry,
  type AgentInvocationRequest,
  type AgentInvocationResponse,
  type BeeWebhookAck,
  type CrowdVibe,
  type CrowdVote,
  type DadJokePrompt,
  type HumorClass,
  type InputSource,
  type JokeJudgementResult,
  type OnlineFeedbackRequest,
  type OnlineFeedbackResponse,
  type PersonaMode,
  type PromptCategory,
  type TvStateSnapshot,
} from "./contracts.ts";
import type { BridgeConfig } from "./config.ts";
import { BackendError, type BackendClient } from "./backend/client.ts";
import { replayFeedback, replayFixture } from "./backend/fallback.ts";
import { extractBeeUtterance } from "./bee/extract.ts";
import { log } from "./log.ts";
import type { TvStateStore } from "./state/store.ts";
import { clip, errorMessage, newShowSessionId, roundMs, slugify } from "./util.ts";

const RECENT_JUDGEMENTS = 50;

/** A request the stage cannot run right now (no joke yet, busy, redacted...). Not a server error. */
export class RefusedError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
    this.name = "RefusedError";
  }
}

export interface ScoreInput {
  joke_text?: string | null;
  scenario_id?: string | null;
  comedian_name?: string | null;
  actor_id?: string | null;
  persona_mode?: PersonaMode | null;
  input_source?: InputSource | null;
  crowd_vibe?: CrowdVibe | null;
  acoustic_telemetry?: AcousticTelemetry | null;
}

export interface FeedbackInput {
  crowd_vote: CrowdVote;
  joke_id?: string | null;
  confirmed_label?: HumorClass | null;
}

export interface Timing {
  total_ms: number;
  backend_ms: number;
  dispatch_overhead_ms: number;
}

export interface ScoreResult {
  request: AgentInvocationRequest;
  response: AgentInvocationResponse;
  snapshot: TvStateSnapshot;
  applied: boolean;
  timing: Timing;
  fallback_reason: string | null;
}

export interface FeedbackResult {
  request: OnlineFeedbackRequest;
  response: OnlineFeedbackResponse;
  snapshot: TvStateSnapshot;
  timing: Timing;
  fallback_reason: string | null;
}

/** Steering 03 label mapping for one-click Fire TV / console votes. */
export function defaultLabel(vote: CrowdVote, predicted: HumorClass): HumorClass {
  const dadFamily = (DAD_FAMILY_CLASSES as readonly string[]).includes(predicted);
  if (vote === "DAD_APPROVED") return dadFamily ? predicted : "CERTIFIED_DAD_PUN";
  return predicted === "OBSERVATIONAL_STANDUP" ? "OBSERVATIONAL_STANDUP" : "NON_JOKE_ANTI_JOKE";
}

function timing(started: number, backendMs: number): Timing {
  const total = performance.now() - started;
  return { total_ms: roundMs(total), backend_ms: roundMs(backendMs), dispatch_overhead_ms: roundMs(Math.max(0, total - backendMs)) };
}

export class StageEngine {
  #busy = false;
  #recent = new Map<string, { judgement: JokeJudgementResult; session_id: string }>();

  constructor(
    readonly config: BridgeConfig,
    readonly store: TvStateStore,
    readonly backend: BackendClient,
  ) {}

  get isBusy(): boolean {
    return this.#busy;
  }

  // ---------------------------------------------------------------- scoring

  buildJudgeRequest(input: ScoreInput): AgentInvocationRequest {
    const state = this.store.snapshot;
    const scenario = input.scenario_id ? SCENARIO_TURNS.get(input.scenario_id) : undefined;
    if (input.scenario_id && !scenario) throw new RefusedError(`Unknown scenario_id "${input.scenario_id}".`, "UNKNOWN_SCENARIO");
    const bee = state.latest_bee_utterance;
    const explicitText = clip(input.joke_text, 1000);
    const jokeText = explicitText ?? scenario?.request.joke_text ?? bee?.utterance_text ?? null;
    if (!jokeText) {
      throw new RefusedError("No joke to score yet: send joke_text, a scenario_id, or speak near Bee Frontier first.", "NO_JOKE");
    }
    const fromBee = !explicitText && !scenario && bee !== null;
    const comedian =
      clip(input.comedian_name, 60) ?? scenario?.request.comedian_name ?? (fromBee ? bee?.speaker : null) ?? DEFAULT_SPEAKER;
    const vibe = input.crowd_vibe ?? scenario?.acoustic_preset ?? this.config.defaultCrowdVibe;
    const keynote = scenario?.scenario_id === SEED.keynote_sample.turn.scenario_id;
    return {
      session_id: state.show_session_id,
      actor_id: input.actor_id ?? (input.comedian_name ? null : scenario?.request.actor_id) ?? slugify(comedian),
      persona_mode: input.persona_mode ?? (keynote && scenario ? scenario.request.persona_mode : state.persona_mode),
      comedian_name: comedian,
      joke_text: jokeText,
      acoustic_telemetry: input.acoustic_telemetry ?? structuredClone(SEED.acoustic_presets[vibe].acoustic_telemetry),
      input_source: input.input_source ?? (scenario ? "DEMO_SCENARIO" : fromBee ? "BEE_FRONTIER" : "JUDGE_CONSOLE"),
      scenario_id: input.scenario_id ?? null,
    };
  }

  /** Validates and starts a turn synchronously (so the busy flag is set before any await). */
  startScore(input: ScoreInput): { request: AgentInvocationRequest; done: Promise<ScoreResult> } {
    if (this.#busy) throw new RefusedError("A joke is already being judged; try again in a few seconds.", "BUSY");
    const request = this.buildJudgeRequest(input);
    const started = performance.now();
    this.#busy = true;
    this.store.beginJudging();
    const done = this.#runScore(request, started).finally(() => {
      this.#busy = false;
      this.store.endJudging();
    });
    return { request, done };
  }

  async scoreJoke(input: ScoreInput): Promise<ScoreResult> {
    return this.startScore(input).done;
  }

  async #runScore(request: AgentInvocationRequest, started: number): Promise<ScoreResult> {
    let response: AgentInvocationResponse;
    let fallbackReason: string | null = null;
    const backendStarted = performance.now();
    try {
      response = await this.backend.judge(request);
    } catch (error) {
      fallbackReason = error instanceof BackendError ? `${error.code}: ${error.message}` : errorMessage(error);
      log.warn("backend_judge_fallback", { reason: fallbackReason, scenario_id: request.scenario_id });
      response = replayFixture(request);
    }
    const backendMs = performance.now() - backendStarted;
    this.#remember(response.joke_judgement, request.session_id);
    let applied = false;
    let snapshot = this.store.snapshot;
    if (snapshot.show_session_id === request.session_id) {
      snapshot = this.store.applyAgentResponse(response); // no-op if the backend already broadcast it
      applied = true;
    } else {
      log.info("stale_turn_ignored", { joke_id: response.joke_judgement.joke_id });
    }
    const t = timing(started, backendMs);
    log.info("turn_scored", {
      joke_id: response.joke_judgement.joke_id,
      verdict: response.joke_judgement.verdict_tag,
      total_score: response.joke_judgement.total_score,
      fallback: fallbackReason !== null,
      ...t,
    });
    return { request, response, snapshot: this.store.snapshot, applied, timing: t, fallback_reason: fallbackReason };
  }

  #remember(judgement: JokeJudgementResult, sessionId: string): void {
    this.#recent.set(judgement.joke_id, { judgement, session_id: sessionId });
    while (this.#recent.size > RECENT_JUDGEMENTS) {
      const oldest = this.#recent.keys().next().value;
      if (oldest === undefined) break;
      this.#recent.delete(oldest);
    }
  }

  // ---------------------------------------------------------------- online ML feedback

  async submitFeedback(input: FeedbackInput): Promise<FeedbackResult> {
    const started = performance.now();
    const state = this.store.snapshot;
    const latest = state.latest_judgement;
    const entry = input.joke_id
      ? this.#recent.get(input.joke_id) ??
        (latest?.joke_id === input.joke_id ? { judgement: latest, session_id: state.show_session_id } : undefined)
      : latest
        ? this.#recent.get(latest.joke_id) ?? { judgement: latest, session_id: state.show_session_id }
        : undefined;
    if (!entry) {
      throw new RefusedError(input.joke_id ? `Unknown joke_id "${input.joke_id}".` : "No judged joke to vote on yet.", "NO_JOKE");
    }
    const { judgement } = entry;
    if (judgement.verdict_tag === "HOOKED_OFF_STAGE") {
      throw new RefusedError("Guardrail-ejected jokes are redacted and never train the classifier.", "REDACTED_JOKE");
    }
    const label = input.confirmed_label ?? defaultLabel(input.crowd_vote, judgement.ml_classification.predicted_class);
    const dadFamily = (DAD_FAMILY_CLASSES as readonly string[]).includes(label);
    if ((input.crowd_vote === "DAD_APPROVED") !== dadFamily) {
      throw new RefusedError(`confirmed_label ${label} does not match crowd_vote ${input.crowd_vote}.`, "LABEL_VOTE_MISMATCH");
    }
    const request: OnlineFeedbackRequest = {
      session_id: entry.session_id,
      joke_id: judgement.joke_id,
      joke_text: judgement.joke_text,
      confirmed_label: label,
      crowd_vote: input.crowd_vote,
      comedian_name: judgement.comedian_name,
    };
    let response: OnlineFeedbackResponse;
    let fallbackReason: string | null = null;
    const backendStarted = performance.now();
    try {
      response = await this.backend.feedback(request);
    } catch (error) {
      fallbackReason = error instanceof BackendError ? `${error.code}: ${error.message}` : errorMessage(error);
      log.warn("backend_feedback_fallback", { reason: fallbackReason });
      response = replayFeedback(request, this.store.snapshot.online_centroid_version);
    }
    const backendMs = performance.now() - backendStarted;
    const snapshot = this.store.applyFeedback(response);
    return { request, response, snapshot, timing: timing(started, backendMs), fallback_reason: fallbackReason };
  }

  // ---------------------------------------------------------------- prompts, reset, Bee

  nextPrompt(category?: PromptCategory | null): { prompt: DadJokePrompt; snapshot: TvStateSnapshot } {
    const pool = SEED.dad_joke_prompts.filter((p) => !category || p.category === category);
    const current = this.store.snapshot.suggested_topic?.prompt_id;
    const choices = pool.length > 1 ? pool.filter((p) => p.prompt_id !== current) : pool;
    const prompt = choices[Math.floor(Math.random() * choices.length)];
    if (!prompt) throw new RefusedError("No prompts available for that category.", "NO_PROMPTS");
    return { prompt, snapshot: this.store.setSuggestedTopic(prompt) };
  }

  resetStage(): TvStateSnapshot {
    this.#recent.clear();
    const snapshot = this.store.reset(SEED.initial_tv_state, newShowSessionId());
    log.info("stage_reset", { show_session_id: snapshot.show_session_id });
    return snapshot;
  }

  acceptBeeUtterance(
    body: unknown,
    flags: { autoScore: boolean; crowdVibe: CrowdVibe | null },
  ): { ack: BeeWebhookAck; scoring: Promise<ScoreResult> | null } {
    const extraction = extractBeeUtterance(body);
    if (!extraction.ok) {
      return {
        ack: { accepted: false, utterance: null, reason: extraction.reason, state_version: this.store.snapshot.state_version, auto_score_started: false },
        scoring: null,
      };
    }
    const willScore = flags.autoScore && !this.#busy;
    const utterance = { ...extraction.utterance, auto_score: willScore };
    this.store.acceptBeeUtterance(utterance);
    let scoring: Promise<ScoreResult> | null = null;
    let reason: string | null = flags.autoScore && !willScore ? "auto_score skipped: a joke is already being judged" : null;
    if (willScore) {
      try {
        scoring = this.startScore({
          joke_text: utterance.utterance_text,
          comedian_name: utterance.speaker,
          input_source: "BEE_FRONTIER",
          crowd_vibe: flags.crowdVibe,
        }).done;
        scoring.catch((error: unknown) => log.error("bee_auto_score_failed", { error: errorMessage(error) }));
      } catch (error) {
        reason = error instanceof RefusedError ? error.message : errorMessage(error);
      }
    }
    log.info("bee_utterance", { utterance_id: utterance.utterance_id, chars: utterance.utterance_text.length, auto_score: willScore });
    return {
      ack: { accepted: true, utterance, reason, state_version: this.store.snapshot.state_version, auto_score_started: scoring !== null },
      scoring,
    };
  }
}
