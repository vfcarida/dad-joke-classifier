/** Display helpers: persona-aware labels, model names and safety verdicts. Pure functions. */
import {
  PERSONA_PROFILES,
  SCORING_RULES,
  type AwsTelemetry,
  type CrowdVibe,
  type DevicePayload,
  type HumorClass,
  type JokeJudgementResult,
  type PersonaMode,
  type StageStatus,
  type VerdictTag,
} from "./contracts";

export function pct(value: number, digits = 1): string {
  return `${value.toFixed(digits)}%`;
}

export function hits(count: number): string {
  return `${count} ${count === 1 ? "hit" : "hits"}`;
}

export function classLabel(persona: PersonaMode, humorClass: HumorClass): string {
  return PERSONA_PROFILES[persona].class_display_labels[humorClass];
}

export function vibeLabel(persona: PersonaMode, vibe: CrowdVibe): string {
  return PERSONA_PROFILES[persona].crowd_vibe_display_labels[vibe];
}

export function exclaim(text: string): string {
  return /[!.?]$/.test(text.trim()) ? text.trim() : `${text.trim()}!`;
}

export function isReplay(telemetry: AwsTelemetry | null | undefined): boolean {
  return Boolean(telemetry?.fallback_used.includes("RUNTIME_FIXTURE"));
}

export function usedLocalBouncer(telemetry: AwsTelemetry | null | undefined): boolean {
  return Boolean(telemetry?.fallback_used.includes("GUARDRAIL_LOCAL_BLOCKLIST"));
}

/** Verdict headline in the persona currently on screen (instant View 1 <-> View 2 relabel). */
export function headlineFor(
  payload: DevicePayload,
  persona: PersonaMode,
  telemetry: AwsTelemetry | null | undefined,
): string {
  if (payload.persona_mode === persona) return payload.headline;
  const profile = PERSONA_PROFILES[persona];
  if (payload.verdict_tag === "HOOKED_OFF_STAGE" && usedLocalBouncer(telemetry)) return profile.local_bouncer_headline;
  return profile.verdict_headlines[payload.verdict_tag];
}

export function spotlightFor(verdict: VerdictTag): string {
  return SCORING_RULES.spotlight_color_by_verdict[verdict];
}

export function topClass(judgement: JokeJudgementResult): { humorClass: HumorClass; probability: number } {
  const probs = judgement.ml_classification.class_probabilities;
  const humorClass = judgement.ml_classification.predicted_class;
  return { humorClass, probability: probs[humorClass] };
}

const MODEL_NAMES: Record<string, string> = {
  "amazon.nova-2-multimodal-embeddings-v1:0": "Nova Multimodal Embeddings",
  "amazon.titan-embed-text-v2:0": "Titan Text Embeddings v2",
  "local.ngram-hash-projection-v1": "Local n-gram projection",
  "fixture.stage-safe-replay": "Stage-safe replay",
  "us.amazon.nova-2-lite-v1:0": "Nova 2 Lite",
  "us.anthropic.claude-sonnet-4-6": "Claude Sonnet 4.6",
  "deterministic.stage-fallback": "Deterministic stage fallback",
};

export function modelName(id: string | null | undefined): string {
  if (!id) return "n/a";
  return MODEL_NAMES[id] ?? id;
}

export type Tone = "good" | "warn" | "bad" | "info";

export function guardrailVerdict(telemetry: AwsTelemetry | null | undefined, verdict: VerdictTag | undefined): { label: string; tone: Tone; detail: string } {
  const status = telemetry?.guardrail_status ?? "NOT_CONFIGURED";
  const hooked = verdict === "HOOKED_OFF_STAGE";
  if (status === "INTERVENED") return { label: "INTERVENED", tone: "bad", detail: "Amazon Bedrock Guardrail blocked the input (redacted)." };
  if (hooked && usedLocalBouncer(telemetry)) return { label: "INTERVENED (LOCAL MIRROR)", tone: "bad", detail: "Local guardrail policy mirror ejected the heckler." };
  if (status === "NONE") return { label: "PASS", tone: "good", detail: "Bedrock Guardrail evaluated the joke: clean." };
  if (status === "ERROR") return { label: "PASS (LOCAL MIRROR)", tone: "warn", detail: "Guardrail unreachable; the local policy mirror is the bouncer." };
  return { label: "PASS (LOCAL MIRROR)", tone: "info", detail: "No cloud guardrail configured; the local policy mirror is active." };
}

export function stageStatusCopy(status: StageStatus, isJudging: boolean): string {
  if (isJudging) return "Bedrock judges deliberating";
  switch (status) {
    case "WAITING_FOR_JOKE":
      return "Waiting for a joke";
    case "LISTENING_TO_CROWD":
      return "Listening to the crowd";
    case "SCORED":
      return "Verdict is in";
    case "GUARDRAIL_HOOK":
      return "Heckler ejected";
  }
}

export function slugify(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 64) || "stage-comedian"
  );
}

export function timeOf(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString().slice(11, 19);
}
