/** Display-ready Fire TV frame (DevicePayload), mirroring backend/device.py. */
import {
  HUMOR_CLASSES,
  SCORING_RULES,
  SEED,
  type ClassProbabilities,
  type CrowdVibe,
  type DevicePayload,
  type InputSource,
  type PersonaMode,
  type SfxCue,
  type VerdictTag,
} from "../contracts.ts";
import { clip } from "../util.ts";

export interface DevicePayloadInput {
  joke_id: string;
  persona_mode: PersonaMode;
  input_source: InputSource;
  comedian_name: string;
  verdict_tag: VerdictTag;
  total_score: number;
  sfx_cue: SfxCue;
  crowd_vibe: CrowdVibe;
  peak_db: number;
  awkward_silence_seconds: number;
  class_probabilities: ClassProbabilities;
  waveform_samples: number[];
  local_bouncer: boolean;
}

export function buildDevicePayload(input: DevicePayloadInput): DevicePayload {
  const profile = SEED.persona_profiles[input.persona_mode];
  const blocked = input.verdict_tag === "HOOKED_OFF_STAGE";
  let headline: string;
  let subheadline: string;
  if (blocked && input.local_bouncer) {
    headline = profile.local_bouncer_headline;
    subheadline = `${input.comedian_name} | ejected by the stage-safe bouncer`;
  } else if (blocked) {
    headline = profile.verdict_headlines.HOOKED_OFF_STAGE;
    subheadline = `${input.comedian_name} | ejected by Amazon Bedrock Guardrails`;
  } else {
    headline = profile.verdict_headlines[input.verdict_tag];
    subheadline = `${input.comedian_name} | ${input.total_score}/100 | ${profile.crowd_vibe_display_labels[input.crowd_vibe]}`;
  }
  return {
    joke_id: input.joke_id,
    persona_mode: input.persona_mode,
    stage_status: SCORING_RULES.stage_status_by_verdict[input.verdict_tag],
    input_source: input.input_source,
    headline: clip(headline, 80) ?? input.verdict_tag,
    subheadline: clip(subheadline, 160) ?? "",
    verdict_tag: input.verdict_tag,
    total_score: input.total_score,
    sfx_cue: input.sfx_cue,
    spotlight_color: SCORING_RULES.spotlight_color_by_verdict[input.verdict_tag],
    crowd_vibe: input.crowd_vibe,
    peak_db: input.peak_db,
    awkward_silence_seconds: input.awkward_silence_seconds,
    class_bars: HUMOR_CLASSES.map((humor_class) => ({
      humor_class,
      display_label: profile.class_display_labels[humor_class],
      percent: Math.round(1000 * input.class_probabilities[humor_class]) / 10,
    })),
    waveform_samples: [...input.waveform_samples],
  };
}
