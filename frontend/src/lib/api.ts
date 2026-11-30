/**
 * Bulletproof browser API client.
 *
 * - Persists a valid >= 33-char show session id (adopting the device bridge's show_session_id).
 * - Reads NEXT_PUBLIC_API_URL (backend) and NEXT_PUBLIC_MCP_URL (device bridge). When the MCP URL is
 *   unset, tv-state goes through the same-origin /api/tv-state proxy (no CORS / mixed content).
 * - "Live AWS Cloud" <-> "Stage Safe Fallback" mode, persisted per browser.
 * - Every call has an 8 s network timeout and resolves to a result object: it never throws, so a
 *   conference Wi-Fi hiccup becomes a calm stage-safe replay instead of a red error toast.
 */
import type { BffResult, HealthReport } from "./bff";
import type {
  AcousticTelemetry,
  BeeWebhookAck,
  CrowdVote,
  DeviceTriggerResponse,
  InputSource,
  PersonaMode,
  PromptCategory,
  StageStatus,
  TvStateSnapshot,
  AgentInvocationResponse,
} from "./contracts";

export const LIVE_TIMEOUT_MS = 8_000;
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
    const stored = window.sessionStorage.getItem(SESSION_KEY);
    if (stored && SESSION_PATTERN.test(stored)) return stored;
    const fresh = newSessionId();
    window.sessionStorage.setItem(SESSION_KEY, fresh);
    return fresh;
  } catch {
    return newSessionId();
  }
}

export function adoptSessionId(id: string | null | undefined): void {
  if (!id || !SESSION_PATTERN.test(id)) return;
  try {
    window.sessionStorage.setItem(SESSION_KEY, id);
  } catch {
    // storage unavailable (private mode): the id stays in memory via the bridge snapshot
  }
}

/** Local "New show" when the bridge is unreachable: a fresh id, so rehearsal memory never leaks in. */
export function resetSessionId(): string {
  const fresh = newSessionId();
  try {
    window.sessionStorage.setItem(SESSION_KEY, fresh);
  } catch {
    // ignore
  }
  return fresh;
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

// ---------------------------------------------------------------- mode store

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

async function bff<T>(path: string, body?: unknown, timeoutMs = LIVE_TIMEOUT_MS, signal?: AbortSignal): Promise<BffResult<T>> {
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
    const name = error instanceof Error ? error.name : "Error";
    if (signal?.aborted) return { ok: false, error_code: "CANCELLED", message: "Request cancelled." };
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
  const budget = (since === null ? 0 : waitMs) + LIVE_TIMEOUT_MS;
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

export const requestJudge = (input: JudgeInput) => bff<DeviceTriggerResponse>("/api/judge", input);
export const requestFeedback = (crowd_vote: CrowdVote) => bff<DeviceTriggerResponse>("/api/feedback", { crowd_vote }, 12_000);
export const requestPersona = (persona_mode: PersonaMode) => bff<TvStateSnapshot>("/api/stage", { update: { persona_mode } });
export const requestStageStatus = (stage_status: StageStatus, is_judging: boolean) =>
  bff<TvStateSnapshot>("/api/stage", { update: { stage_status, is_judging } });
export const pushReplayToTv = (response: AgentInvocationResponse) =>
  bff<TvStateSnapshot>("/api/stage", { update: { agent_response: response } }, 4_000);
export const requestNextPrompt = (prompt_category?: PromptCategory) =>
  bff<DeviceTriggerResponse>("/api/stage", { trigger: { action: "NEXT_PROMPT", ...(prompt_category ? { prompt_category } : {}) } });
export const requestResetStage = () => bff<DeviceTriggerResponse>("/api/stage", { trigger: { action: "RESET_STAGE" } });
export const simulateBee = (text: string, speaker: string) => bff<BeeWebhookAck>("/api/bee", { text, speaker });
export const fetchHealth = () => bff<HealthReport>("/api/health", undefined, 6_000);
