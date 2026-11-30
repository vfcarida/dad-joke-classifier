/**
 * Stage-safe data in the browser: the seeded demo snapshot (rich first paint before any backend is
 * up) and local seed-data replays when the network is gone. Mirrors backend/stage_fallback.py and
 * mcp-server/src/backend/fallback.ts; every replay is flagged RUNTIME_FIXTURE.
 */
import {
  HUMOR_CLASSES,
  PERSONA_PROFILES,
  SCORING_RULES,
  SEED,
  type AgentInvocationRequest,
  type AgentInvocationResponse,
  type BeeUtterance,
  type FallbackCode,
  type TvStateSnapshot,
} from "./contracts";

const HECKLER_SCENARIO = "s3-t1-heckler";
const DEMO_SCENARIO = "s1-t1-lambda-ec2";

const HECKLER_PATTERNS = SEED.guardrail_seed.heckler_word_list.map((term) => {
  const words = term.trim().toLowerCase().split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(`\\b${words.join("\\s+")}\\b`, "i");
});

export function matchesHecklerPolicy(text: string): boolean {
  return HECKLER_PATTERNS.some((pattern) => pattern.test(text));
}

function firstOf(byVibe: Partial<Record<string, AgentInvocationResponse>> | undefined): AgentInvocationResponse | undefined {
  return byVibe ? Object.values(byVibe).find((r): r is AgentInvocationResponse => Boolean(r)) : undefined;
}

let replayCounter = 0;

export function relabelDevicePayload(response: AgentInvocationResponse, request: AgentInvocationRequest, jokeId: string): AgentInvocationResponse["device_payload"] {
  const judgement = response.joke_judgement;
  const profile = PERSONA_PROFILES[request.persona_mode];
  const blocked = judgement.verdict_tag === "HOOKED_OFF_STAGE";
  const headline = blocked ? profile.local_bouncer_headline : profile.verdict_headlines[judgement.verdict_tag];
  const vibe = response.device_payload.crowd_vibe;
  return {
    ...response.device_payload,
    joke_id: jokeId,
    persona_mode: request.persona_mode,
    input_source: request.input_source,
    stage_status: SCORING_RULES.stage_status_by_verdict[judgement.verdict_tag],
    headline,
    subheadline: blocked
      ? `${judgement.comedian_name} | ejected by the stage-safe bouncer`
      : `${judgement.comedian_name} | ${judgement.total_score}/100 | ${profile.crowd_vibe_display_labels[vibe]}`,
    class_bars: HUMOR_CLASSES.map((humor_class) => ({
      humor_class,
      display_label: profile.class_display_labels[humor_class],
      percent: Math.round(1000 * judgement.ml_classification.class_probabilities[humor_class]) / 10,
    })),
    peak_db: request.acoustic_telemetry.peak_db,
    awkward_silence_seconds: request.acoustic_telemetry.awkward_silence_seconds,
    waveform_samples: [...request.acoustic_telemetry.waveform_samples],
  };
}

/** Local seed-data replay for a turn (heckler policy -> scenario + vibe -> generic). */
export function replayJudgement(request: AgentInvocationRequest, extra: FallbackCode[] = []): AgentInvocationResponse {
  const byScenario = SEED.stage_safe_fallbacks.by_scenario;
  let fixture: AgentInvocationResponse | undefined;
  let generic = false;
  if (matchesHecklerPolicy(request.joke_text)) fixture = firstOf(byScenario[HECKLER_SCENARIO]);
  if (!fixture && request.scenario_id) {
    const options = byScenario[request.scenario_id];
    fixture = options?.[request.acoustic_telemetry.crowd_vibe] ?? firstOf(options);
  }
  if (!fixture) {
    fixture = SEED.stage_safe_fallbacks.generic_live.response;
    generic = true;
  }
  const data = structuredClone(fixture);
  replayCounter += 1;
  const jokeId = `replay-local-${Date.now().toString(36)}${replayCounter}`.slice(0, 64);
  const j = data.joke_judgement;
  j.joke_id = jokeId;
  if (generic || j.verdict_tag === "HOOKED_OFF_STAGE") j.comedian_name = request.comedian_name;
  if (generic) j.joke_text = request.joke_text;
  data.session_id = request.session_id;
  data.device_payload = relabelDevicePayload(data, request, jokeId);
  data.aws_telemetry.fallback_used = [...new Set<FallbackCode>(["RUNTIME_FIXTURE", ...data.aws_telemetry.fallback_used, ...extra])];
  return data;
}

/** Client-side mirror of TvStateStore.applyAgentResponse. */
export function applyResponse(snapshot: TvStateSnapshot, response: AgentInvocationResponse): TvStateSnapshot {
  const replay = response.aws_telemetry.fallback_used.includes("RUNTIME_FIXTURE");
  return {
    ...snapshot,
    latest_judgement: response.joke_judgement,
    latest_device_payload: response.device_payload,
    latest_telemetry: response.aws_telemetry,
    leaderboard: response.joke_judgement.leaderboard,
    online_centroid_version: replay ? snapshot.online_centroid_version : response.joke_judgement.ml_classification.online_centroid_version,
    stage_status: response.device_payload.stage_status,
    is_judging: false,
  };
}

export function responseFromSnapshot(snapshot: TvStateSnapshot): AgentInvocationResponse | null {
  if (!snapshot.latest_judgement || !snapshot.latest_device_payload || !snapshot.latest_telemetry) return null;
  return {
    session_id: snapshot.show_session_id,
    joke_judgement: snapshot.latest_judgement,
    device_payload: snapshot.latest_device_payload,
    aws_telemetry: snapshot.latest_telemetry,
  };
}

/** Sample Bee utterances (deterministic ids/timestamps, so SSR and hydration match). */
export const SAMPLE_BEE_LOG: BeeUtterance[] = SEED.bee_webhook_samples
  .filter((s) => s.expected.accepted && s.expected.utterance_text)
  .map((s, i) => ({
    utterance_id: `bee-sample-${i + 1}`,
    utterance_text: s.expected.utterance_text as string,
    speaker: s.expected.speaker ?? "Stage Comedian",
    timestamp: null,
    received_at: `2026-12-01T20:1${i}:00Z`,
    auto_score: false,
  }))
  .reverse();

/** Rich, deterministic first paint: Scenario 1 (Collective Dad Groan) already judged. */
export const DEMO_SNAPSHOT: TvStateSnapshot = (() => {
  const fixture = SEED.stage_safe_fallbacks.by_scenario[DEMO_SCENARIO]?.COLLECTIVE_DAD_GROAN;
  const base: TvStateSnapshot = {
    ...structuredClone(SEED.initial_tv_state),
    bee_event_log: SAMPLE_BEE_LOG,
    latest_bee_utterance: SAMPLE_BEE_LOG[0] ?? null,
    suggested_topic: SEED.dad_joke_prompts[0] ?? null,
  };
  return fixture ? applyResponse(base, structuredClone(fixture)) : base;
})();

export const PREVIEW_JOKE_ID = DEMO_SNAPSHOT.latest_judgement?.joke_id ?? "";
