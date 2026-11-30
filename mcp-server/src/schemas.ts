/** Zod schemas for request validation (REST + MCP tool inputs), mirroring contracts/api-contract.json. */
import { z } from "zod";
import {
  ACOUSTIC_SOURCE_MODES,
  CROWD_VIBES,
  CROWD_VOTES,
  HUMOR_CLASSES,
  INPUT_SOURCES,
  PERSONA_MODES,
  PROMPT_CATEGORIES,
  SFX_CUES,
  STAGE_STATUSES,
  TRIGGER_ACTIONS,
  VERDICT_TAGS,
} from "./contracts.ts";

export const personaModeSchema = z.enum(PERSONA_MODES);
export const crowdVibeSchema = z.enum(CROWD_VIBES);
export const crowdVoteSchema = z.enum(CROWD_VOTES);
export const humorClassSchema = z.enum(HUMOR_CLASSES);
export const inputSourceSchema = z.enum(INPUT_SOURCES);
export const promptCategorySchema = z.enum(PROMPT_CATEGORIES);
export const stageStatusSchema = z.enum(STAGE_STATUSES);

export const entityIdSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{3,63}$/);
export const actorIdSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/);
export const jokeTextSchema = z.string().trim().min(1).max(1000);
export const comedianNameSchema = z.string().trim().min(1).max(60);

export const acousticTelemetrySchema = z.strictObject({
  source_mode: z.enum(ACOUSTIC_SOURCE_MODES),
  window_seconds: z.number().min(1).max(10),
  peak_db: z.number().min(0).max(100),
  avg_db: z.number().min(0).max(100),
  laugh_burst_count: z.number().int().min(0).max(50),
  groan_energy: z.number().min(0).max(1),
  awkward_silence_seconds: z.number().min(0).max(4),
  crowd_vibe: crowdVibeSchema,
  waveform_samples: z.array(z.number().min(0).max(1)).length(24),
});

/** POST /api/device/trigger (DeviceTriggerRequest). */
export const deviceTriggerRequestSchema = z.strictObject({
  action: z.enum(TRIGGER_ACTIONS),
  joke_text: jokeTextSchema.nullish(),
  scenario_id: entityIdSchema.nullish(),
  comedian_name: comedianNameSchema.nullish(),
  actor_id: actorIdSchema.nullish(),
  persona_mode: personaModeSchema.nullish(),
  input_source: inputSourceSchema.nullish(),
  crowd_vibe: crowdVibeSchema.nullish(),
  acoustic_telemetry: acousticTelemetrySchema.nullish(),
  crowd_vote: crowdVoteSchema.nullish(),
  prompt_category: promptCategorySchema.nullish(),
  wait_for_result: z.boolean().nullish(),
});

/** POST /api/device/tv-state (TvStateUpdateRequest); nested payloads are checked structurally by the client module. */
export const tvStateUpdateSchema = z.strictObject({
  persona_mode: personaModeSchema.nullish(),
  stage_status: stageStatusSchema.nullish(),
  is_judging: z.boolean().nullish(),
  agent_response: z.unknown().optional(),
  online_feedback: z.unknown().optional(),
});

// ---------------------------------------------------------------- MCP tool output schemas (loose: key fields typed)

export const agentResponseOutputSchema = z.looseObject({
  session_id: z.string(),
  joke_judgement: z.looseObject({
    joke_id: z.string(),
    comedian_name: z.string(),
    joke_text: z.string(),
    text_wit_score: z.number().int(),
    room_acoustic_score: z.number().int(),
    total_score: z.number().int(),
    verdict_tag: z.enum(VERDICT_TAGS),
    sfx_cue: z.enum(SFX_CUES),
    standup_roast: z.string(),
    ml_rationale: z.string(),
    ml_classification: z.looseObject({
      embedding_model_id: z.string(),
      vector_dimensions: z.number().int(),
      dad_joke_probability: z.number(),
      predicted_class: humorClassSchema,
      cliche_similarity: z.number(),
      online_centroid_version: z.number().int(),
    }),
  }),
  device_payload: z.looseObject({ stage_status: stageStatusSchema, headline: z.string(), spotlight_color: z.string() }),
  aws_telemetry: z.looseObject({
    embedding_model_id: z.string(),
    llm_model_id: z.string(),
    guardrail_status: z.string(),
    fallback_used: z.array(z.string()),
  }),
});

export const stageStateOutputSchema = z.looseObject({
  state_version: z.number().int(),
  updated_at: z.string(),
  show_session_id: z.string(),
  persona_mode: personaModeSchema,
  stage_status: stageStatusSchema,
  is_judging: z.boolean(),
  online_centroid_version: z.number().int(),
  bee_event_log: z.array(z.unknown()),
  leaderboard: z.array(z.unknown()),
});

export const feedbackOutputSchema = z.looseObject({
  joke_id: z.string(),
  crowd_vote: crowdVoteSchema,
  updated_class: humorClassSchema,
  online_centroid_version: z.number().int(),
  centroid_shift: z.number(),
  embedding_model_id: z.string(),
  fallback_used: z.array(z.string()),
});

export const promptOutputSchema = z.strictObject({
  prompt_id: z.string(),
  category: promptCategorySchema,
  topic: z.string(),
  prompt_text: z.string(),
});

export function describeZodError(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) return "invalid request";
  const where = issue.path.length ? issue.path.join(".") : "body";
  return `${where}: ${issue.message}`.slice(0, 300);
}
