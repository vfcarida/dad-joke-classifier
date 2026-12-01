/**
 * Stage-safe browser API client. Every call resolves to a BffResult and never throws, so a
 * conference Wi-Fi hiccup becomes a calm stage-safe replay instead of an error dialog.
 *
 * - Writes go through this app's same-origin route handlers (/api/judge, /api/feedback, /api/stage,
 *   /api/bee). They add the server-only stage key and forward to the device bridge, which runs the
 *   turn on the backend (BACKEND_MODE=http -> POST /invocations, agentcore -> AgentCore Runtime).
 * - tv-state is read straight from NEXT_PUBLIC_MCP_URL when set, else via the /api/tv-state proxy.
 * - Persists a >= 33-char session id, adopting the bridge's show_session_id when it is reachable.
 * - "Live AWS" <-> "Stage Safe Fallback" mode switch, persisted per browser.
 * - Timeouts: 6 s for control calls; the judge call allows a real Bedrock turn (6-9 s measured).
 */
import type { BffResult, HealthReport } from "./bff";
import type {
  AcousticTelemetry,
  AgentInvocationResponse,
  BeeWebhookAck,
  CrowdVote,
  DeviceTriggerResponse,
  InputSource,
  PersonaMode,
  TvStateSnapshot,
} from "./contracts";

export const CONTROL_TIMEOUT_MS = 6_000;
/** The bridge waits up to 25 s for the backend, then answers with its own stage-safe replay. */
export const JUDGE_TIMEOUT_MS = 28_000;
export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8080").replace(/\/+$/, "");
export const MCP_DIRECT_URL = (process.env.NEXT_PUBLIC_MCP_URL ?? "").replace(/\/+$/, "") || null;
export const MCP_DISPLAY_URL = MCP_DIRECT_URL ?? "same-origin /api/tv-state proxy";

// ---------------------------------------------------------------- session id

const SESSION_KEY = "djc.show_session_id";
const SESSION_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{32,255}$/;

function newSessionId(): string {
  const stamp = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 12);
  const hex = typeof crypto?.randomUUID === "function" ? crypto.randomUUID().replaceAll("-", "") : Math.random().toString(16).slice(2).padEnd(32, "0");
  return `djc-show-${stamp}-${hex}`;
}

export function getSessionId(): string {
  try {
    const stored = window.localStorage.getItem(SESSION_KEY);
    if (stored && SESSION_PATTERN.test(stored)) return stored;
    const fresh = newSessionId();
    window.localStorage.setItem(SESSION_KEY, fresh);
    return fresh;
  } catch {
    return newSessionId();
  }
}

export function adoptSessionId(id: string | null | undefined): void {
  if (!id || !SESSION_PATTERN.test(id)) return;
  try {
    window.localStorage.setItem(SESSION_KEY, id);
  } catch {
    // storage unavailable (private mode): the bridge keeps the id
  }
}

/** Timeout + optional caller signal, without AbortSignal.any / AbortSignal.timeout (older Silk builds lack them). */
function deadline(timeoutMs: number, signal?: AbortSignal): { signal: AbortSignal; timedOut: () => boolean; done: () => void } {
  const controller = new AbortController();
  let expired = false;
  const timer = setTimeout(() => {
    expired = true;
    controller.abort();
  }, timeoutMs);
  const onAbort = () => controller.abort();
  if (signal?.aborted) controller.abort();
  else signal?.addEventListener("abort", onAbort, { once: true });
  return {
    signal: controller.signal,
    timedOut: () => expired,
    done: () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    },
  };
}

// ---------------------------------------------------------------- engine mode

export type EngineMode = "live" | "stage-safe";
const MODE_KEY = "djc.engine_mode";
const modeListeners = new Set<() => void>();
let currentMode: EngineMode = "live";
let modeLoaded = false;

export function getMode(): EngineMode {
  if (!modeLoaded && typeof window !== "undefined") {
    modeLoaded = true;
    try {
      currentMode = window.localStorage.getItem(MODE_KEY) === "stage-safe" ? "stage-safe" : "live";
    } catch {
      currentMode = "live";
    }
  }
  return currentMode;
}

/** Server render (and the hydration pass) always starts in live mode. */
export function getServerMode(): EngineMode {
  return "live";
}

export function setMode(mode: EngineMode): void {
  currentMode = mode;
  modeLoaded = true;
  try {
    window.localStorage.setItem(MODE_KEY, mode);
  } catch {
    // ignore
  }
  modeListeners.forEach((listener) => listener());
}

export function subscribeMode(listener: () => void): () => void {
  modeListeners.add(listener);
  return () => modeListeners.delete(listener);
}

// ---------------------------------------------------------------- transport

async function bff<T>(path: string, body?: unknown, timeoutMs = CONTROL_TIMEOUT_MS, signal?: AbortSignal): Promise<BffResult<T>> {
  const limit = deadline(timeoutMs, signal);
  try {
    const response = await fetch(path, {
      method: body === undefined ? "GET" : "POST",
      headers: body === undefined ? { accept: "application/json" } : { "content-type": "application/json", accept: "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
      signal: limit.signal,
    });
    return (await response.json()) as BffResult<T>;
  } catch (error) {
    if (signal?.aborted) return { ok: false, error_code: "CANCELLED", message: "Request cancelled." };
    const name = error instanceof Error ? error.name : "Error";
    return limit.timedOut()
      ? { ok: false, error_code: "NETWORK_TIMEOUT", message: `No answer in ${Math.round(timeoutMs / 1000)} s.` }
      : { ok: false, error_code: "NETWORK_ERROR", message: `Network unavailable (${name}).` };
  } finally {
    limit.done();
  }
}

/** GET tv-state; with `since` it long-polls (the bridge answers on the next change). */
export async function fetchTvState(since: number | null, waitMs: number, signal?: AbortSignal): Promise<BffResult<TvStateSnapshot>> {
  const query = since === null ? "" : `?since=${since}&wait_ms=${waitMs}`;
  const budget = (since === null ? 0 : waitMs) + CONTROL_TIMEOUT_MS;
  if (!MCP_DIRECT_URL) return bff<TvStateSnapshot>(`/api/tv-state${query}`, undefined, budget, signal);
  const started = performance.now();
  const limit = deadline(budget, signal);
  try {
    const response = await fetch(`${MCP_DIRECT_URL}/api/device/tv-state${query}`, { cache: "no-store", signal: limit.signal });
    if (!response.ok) return { ok: false, error_code: `HTTP_${response.status}`, message: `tv-state HTTP ${response.status}` };
    return { ok: true, data: (await response.json()) as TvStateSnapshot, upstream_ms: Math.round(performance.now() - started) };
  } catch (error) {
    return { ok: false, error_code: limit.timedOut() ? "NETWORK_TIMEOUT" : "NETWORK_ERROR", message: error instanceof Error ? error.name : "Error" };
  } finally {
    limit.done();
  }
}

export interface JudgeInput {
  joke_text: string;
  comedian_name: string;
  actor_id: string;
  scenario_id: string | null;
  persona_mode: PersonaMode;
  input_source: InputSource;
  acoustic_telemetry: AcousticTelemetry;
}

/** One judging turn, answered with the verdict (SCORE_JOKE with wait_for_result). */
export const requestJudge = (input: JudgeInput, signal?: AbortSignal) =>
  bff<DeviceTriggerResponse>("/api/judge", { ...input, wait_for_result: true }, JUDGE_TIMEOUT_MS, signal);
/** Crowd vote for the latest verdict: the bridge forwards it to backend POST /ml/feedback. */
export const requestFeedback = (crowd_vote: CrowdVote) => bff<DeviceTriggerResponse>("/api/feedback", { crowd_vote }, 12_000);
export const requestPersona = (persona_mode: PersonaMode) => bff<TvStateSnapshot>("/api/stage", { update: { persona_mode } });
/** Idempotent by joke_id: a local stage-safe replay also reaches every screen when the bridge is up. */
export const pushReplayToTv = (response: AgentInvocationResponse) => bff<TvStateSnapshot>("/api/stage", { update: { agent_response: response } });
export const simulateBee = (text: string, speaker: string) => bff<BeeWebhookAck>("/api/bee", { text, speaker });
export const fetchHealth = () => bff<HealthReport>("/api/health");
