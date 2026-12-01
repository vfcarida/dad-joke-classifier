import "server-only";
import { z } from "zod";
import {
  ACOUSTIC_SOURCE_MODES,
  CROWD_VIBES,
  CROWD_VOTES,
  INPUT_SOURCES,
  PERSONA_MODES,
  PROMPT_CATEGORIES,
  STAGE_STATUSES,
} from "../contracts";

const acoustic = z.strictObject({
  source_mode: z.enum(ACOUSTIC_SOURCE_MODES),
  window_seconds: z.number().min(1).max(10),
  peak_db: z.number().min(0).max(100),
  avg_db: z.number().min(0).max(100),
  laugh_burst_count: z.number().int().min(0).max(50),
  groan_energy: z.number().min(0).max(1),
  awkward_silence_seconds: z.number().min(0).max(4),
  crowd_vibe: z.enum(CROWD_VIBES),
  waveform_samples: z.array(z.number().min(0).max(1)).length(24),
});

export const judgeBody = z.strictObject({
  joke_text: z.string().trim().min(1).max(1000),
  comedian_name: z.string().trim().min(1).max(60).optional(),
  actor_id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/).optional(),
  scenario_id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{3,63}$/).nullish(),
  persona_mode: z.enum(PERSONA_MODES).optional(),
  input_source: z.enum(INPUT_SOURCES).optional(),
  acoustic_telemetry: acoustic.optional(),
  wait_for_result: z.boolean().optional(),
});

export const feedbackBody = z.strictObject({ crowd_vote: z.enum(CROWD_VOTES) });

export const stageBody = z.union([
  z.strictObject({
    update: z.strictObject({
      persona_mode: z.enum(PERSONA_MODES).optional(),
      stage_status: z.enum(STAGE_STATUSES).optional(),
      is_judging: z.boolean().optional(),
      agent_response: z.record(z.string(), z.unknown()).optional(),
    }),
  }),
  z.strictObject({
    trigger: z.strictObject({
      action: z.enum(["NEXT_PROMPT", "RESET_STAGE"]),
      prompt_category: z.enum(PROMPT_CATEGORIES).optional(),
    }),
  }),
]);

export const beeBody = z.strictObject({
  text: z.string().trim().min(1).max(1000),
  speaker: z.string().trim().min(1).max(60).optional(),
});

export function firstIssue(error: z.ZodError): string {
  const issue = error.issues[0];
  return issue ? `${issue.path.join(".") || "body"}: ${issue.message}` : "invalid request";
}
