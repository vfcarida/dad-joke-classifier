/**
 * Stage-safe replay of contracts/seed-data.json fixtures when the backend is unreachable.
 * Mirrors backend/stage_fallback.py; every replay is flagged RUNTIME_FIXTURE.
 */
import {
  SEED,
  type AgentInvocationRequest,
  type AgentInvocationResponse,
  type FallbackCode,
  type HumorClass,
  type OnlineFeedbackRequest,
  type OnlineFeedbackResponse,
} from "../contracts.ts";
import { newId, unique } from "../util.ts";
import { buildDevicePayload } from "./device.ts";

const HECKLER_SCENARIO = "s3-t1-heckler";
const HECKLER_PATTERNS = SEED.guardrail_seed.heckler_word_list.map((term) => {
  const words = term.trim().toLowerCase().split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(`\\b${words.join("\\s+")}\\b`, "i");
});

export function matchesHecklerPolicy(text: string): boolean {
  return HECKLER_PATTERNS.some((pattern) => pattern.test(text));
}

function firstFixture(byVibe: Partial<Record<string, AgentInvocationResponse>> | undefined): AgentInvocationResponse | undefined {
  return byVibe ? Object.values(byVibe).find((r): r is AgentInvocationResponse => r !== undefined) : undefined;
}

function pick(request: AgentInvocationRequest): { fixture: AgentInvocationResponse; generic: boolean } {
  const byScenario = SEED.stage_safe_fallbacks.by_scenario;
  if (matchesHecklerPolicy(request.joke_text)) {
    const heckler = firstFixture(byScenario[HECKLER_SCENARIO]);
    if (heckler) return { fixture: heckler, generic: false };
  }
  if (request.scenario_id && byScenario[request.scenario_id]) {
    const options = byScenario[request.scenario_id];
    const exact = options?.[request.acoustic_telemetry.crowd_vibe];
    const fixture = exact ?? firstFixture(options);
    if (fixture) return { fixture, generic: false };
  }
  return { fixture: SEED.stage_safe_fallbacks.generic_live.response, generic: true };
}

export function replayFixture(request: AgentInvocationRequest, extra: FallbackCode[] = []): AgentInvocationResponse {
  const { fixture, generic } = pick(request);
  const data = structuredClone(fixture);
  const judgement = data.joke_judgement;
  const jokeId = newId("replay");
  judgement.joke_id = jokeId;
  if (generic) {
    judgement.comedian_name = request.comedian_name;
    judgement.joke_text = request.joke_text;
  }
  const blocked = judgement.verdict_tag === "HOOKED_OFF_STAGE";
  if (blocked) judgement.comedian_name = request.comedian_name;
  data.session_id = request.session_id;
  data.device_payload = buildDevicePayload({
    joke_id: jokeId,
    persona_mode: request.persona_mode,
    input_source: request.input_source,
    comedian_name: judgement.comedian_name,
    verdict_tag: judgement.verdict_tag,
    total_score: judgement.total_score,
    sfx_cue: judgement.sfx_cue,
    crowd_vibe: data.device_payload.crowd_vibe,
    peak_db: request.acoustic_telemetry.peak_db,
    awkward_silence_seconds: request.acoustic_telemetry.awkward_silence_seconds,
    class_probabilities: judgement.ml_classification.class_probabilities,
    waveform_samples: request.acoustic_telemetry.waveform_samples,
    local_bouncer: blocked,
  });
  data.aws_telemetry.fallback_used = unique<FallbackCode>(["RUNTIME_FIXTURE", ...data.aws_telemetry.fallback_used, ...extra]);
  return data;
}

export function replayFeedback(request: OnlineFeedbackRequest, currentVersion: number): OnlineFeedbackResponse {
  const base = SEED.stage_safe_fallbacks.feedback.response;
  return {
    ...structuredClone(base),
    joke_id: request.joke_id,
    crowd_vote: request.crowd_vote,
    updated_class: request.confirmed_label as HumorClass,
    online_centroid_version: currentVersion,
    centroid_shift: 0,
    fallback_used: ["RUNTIME_FIXTURE"],
  };
}
