/**
 * Live Fire TV state (TvStateSnapshot) with long-poll change notification.
 *
 * Every change produces a new snapshot object with state_version + 1, so readers can hold a
 * reference safely. Waiters registered by GET /api/device/tv-state?since= resolve on the next change.
 */
import type {
  AgentInvocationResponse,
  BeeUtterance,
  DadJokePrompt,
  OnlineFeedbackResponse,
  TvStateSnapshot,
  TvStateUpdateRequest,
} from "../contracts.ts";
import { nowIso } from "../util.ts";

export const BEE_EVENT_LOG_LIMIT = 20;
export const MAX_LONG_POLL_MS = 25_000;

const APPLIED_JOKE_IDS_LIMIT = 500;

type Draft = TvStateSnapshot;
type Waiter = (snapshot: TvStateSnapshot) => void;

function applyAgentResponse(d: Draft, response: AgentInvocationResponse, applied: Set<string>): boolean {
  // Idempotent by joke_id: the backend's own broadcast and the bridge may both deliver the same
  // verdict, and a late duplicate must never overwrite a newer one.
  const jokeId = response.joke_judgement.joke_id;
  if (applied.has(jokeId)) return false;
  applied.add(jokeId);
  if (applied.size > APPLIED_JOKE_IDS_LIMIT) {
    const oldest = applied.values().next().value;
    if (oldest !== undefined) applied.delete(oldest);
  }
  const replay = response.aws_telemetry.fallback_used.includes("RUNTIME_FIXTURE");
  d.latest_judgement = response.joke_judgement;
  d.latest_device_payload = response.device_payload;
  d.latest_telemetry = response.aws_telemetry;
  d.leaderboard = response.joke_judgement.leaderboard;
  if (!replay) d.online_centroid_version = response.joke_judgement.ml_classification.online_centroid_version;
  d.stage_status = response.device_payload.stage_status;
  d.is_judging = false;
  return true;
}

function applyFeedback(d: Draft, feedback: OnlineFeedbackResponse): boolean {
  d.last_feedback = feedback;
  if (!feedback.fallback_used.includes("RUNTIME_FIXTURE")) d.online_centroid_version = feedback.online_centroid_version;
  return true;
}

export class TvStateStore {
  #state: TvStateSnapshot;
  #waiters = new Set<Waiter>();
  #appliedJokeIds = new Set<string>();

  constructor(initial: TvStateSnapshot) {
    this.#state = { ...initial, updated_at: nowIso() };
  }

  get snapshot(): TvStateSnapshot {
    return this.#state;
  }

  /** Apply one change; `mutate` returns false for a no-op (state_version is not bumped). */
  change(mutate: (draft: Draft) => boolean | void): TvStateSnapshot {
    const draft: Draft = { ...this.#state };
    if (mutate(draft) === false) return this.#state;
    draft.state_version = this.#state.state_version + 1;
    draft.updated_at = nowIso();
    this.#state = draft;
    const waiters = [...this.#waiters];
    this.#waiters.clear();
    for (const waiter of waiters) waiter(draft);
    return draft;
  }

  /** Resolve when state_version > since, after timeoutMs, or when the signal aborts. */
  waitForChange(since: number, timeoutMs: number, signal?: AbortSignal): Promise<TvStateSnapshot> {
    if (this.#state.state_version > since || timeoutMs <= 0 || signal?.aborted) return Promise.resolve(this.#state);
    return new Promise((resolve) => {
      const finish: Waiter = (snapshot) => {
        clearTimeout(timer);
        this.#waiters.delete(finish);
        signal?.removeEventListener("abort", onAbort);
        resolve(snapshot);
      };
      const onAbort = () => finish(this.#state);
      const timer = setTimeout(() => finish(this.#state), Math.min(timeoutMs, MAX_LONG_POLL_MS));
      this.#waiters.add(finish);
      signal?.addEventListener("abort", onAbort, { once: true });
    });
  }

  /** Release every pending long-poll (used on shutdown). */
  releaseWaiters(): void {
    const waiters = [...this.#waiters];
    this.#waiters.clear();
    for (const waiter of waiters) waiter(this.#state);
  }

  // ---------------------------------------------------------------- domain changes

  acceptBeeUtterance(utterance: BeeUtterance): TvStateSnapshot {
    return this.change((d) => {
      d.latest_bee_utterance = utterance;
      d.bee_event_log = [utterance, ...d.bee_event_log].slice(0, BEE_EVENT_LOG_LIMIT);
      d.stage_status = "LISTENING_TO_CROWD";
    });
  }

  beginJudging(): TvStateSnapshot {
    return this.change((d) => {
      d.is_judging = true;
      d.stage_status = "LISTENING_TO_CROWD";
    });
  }

  endJudging(): TvStateSnapshot {
    return this.change((d) => {
      if (!d.is_judging) return false;
      d.is_judging = false;
    });
  }

  applyAgentResponse(response: AgentInvocationResponse): TvStateSnapshot {
    return this.change((d) => applyAgentResponse(d, response, this.#appliedJokeIds));
  }

  applyFeedback(feedback: OnlineFeedbackResponse): TvStateSnapshot {
    return this.change((d) => applyFeedback(d, feedback));
  }

  setSuggestedTopic(prompt: DadJokePrompt): TvStateSnapshot {
    return this.change((d) => {
      d.suggested_topic = prompt;
    });
  }

  /** POST /api/device/tv-state: one state_version bump for the whole update. */
  applyUpdate(update: TvStateUpdateRequest): TvStateSnapshot {
    return this.change((d) => {
      const changed: boolean[] = [];
      if (update.agent_response) changed.push(applyAgentResponse(d, update.agent_response, this.#appliedJokeIds));
      if (update.online_feedback) changed.push(applyFeedback(d, update.online_feedback));
      if (update.persona_mode && update.persona_mode !== d.persona_mode) {
        d.persona_mode = update.persona_mode;
        changed.push(true);
      }
      if (update.stage_status && update.stage_status !== d.stage_status) {
        d.stage_status = update.stage_status;
        changed.push(true);
      }
      if (typeof update.is_judging === "boolean" && update.is_judging !== d.is_judging) {
        d.is_judging = update.is_judging;
        changed.push(true);
      }
      return changed.some(Boolean);
    });
  }

  /** New show: fresh session, empty stage; persona and the monotonic state_version are kept. */
  reset(initial: TvStateSnapshot, showSessionId: string): TvStateSnapshot {
    return this.change((d) => {
      const persona = d.persona_mode;
      Object.assign(d, structuredClone(initial), { show_session_id: showSessionId, persona_mode: persona });
    });
  }
}
