"use client";

import { Gavel, Mic, Radio } from "lucide-react";
import { Waveform } from "@/components/viz/Waveform";
import { Button, Panel, Pill } from "@/components/ui/primitives";
import { CROWD_VIBES, PERSONA_PROFILES, type AcousticTelemetry, type BeeUtterance, type CrowdVibe, type PersonaMode } from "@/lib/contracts";
import { vibeLabel } from "@/lib/format";

export interface RecordingState {
  elapsed_ms: number;
  level: number;
  bars: number[];
}

interface Props {
  persona: PersonaMode;
  jokeText: string;
  comedian: string;
  onJokeText: (text: string) => void;
  onComedian: (name: string) => void;
  latestBee: BeeUtterance | null;
  onUseBee: () => void;
  vibe: CrowdVibe;
  onVibe: (vibe: CrowdVibe) => void;
  captured: AcousticTelemetry | null;
  useCaptured: boolean;
  onUseCaptured: () => void;
  recording: RecordingState | null;
  onRecord: () => void;
  handsFree: boolean;
  onHandsFree: (on: boolean) => void;
  busy: boolean;
  onJudge: () => void;
}

const IDLE_BARS = Array.from({ length: 24 }, () => 0.06);

export function JokeComposer(props: Props) {
  const { persona, recording, captured, useCaptured } = props;
  const profile = PERSONA_PROFILES[persona];
  const seconds = recording ? Math.min(4, recording.elapsed_ms / 1000) : 0;
  return (
    <Panel
      title={persona === "KEYNOTE_SENTIMENT_B2B" ? "Keynote Line + Audience Reaction" : "Joke + Room Reaction"}
      icon={<Gavel aria-hidden size={20} className="text-amber" />}
      right={
        <label className="flex cursor-pointer items-center gap-2 text-base font-bold text-muted">
          <input type="checkbox" className="focus-ring size-5 accent-amber" checked={props.handsFree} onChange={(e) => props.onHandsFree(e.target.checked)} />
          Hands-free Bee mode
        </label>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-2 md:flex-row">
          <label className="flex-1">
            <span className="mb-1 block text-base font-bold text-muted">{persona === "KEYNOTE_SENTIMENT_B2B" ? "Keynote line" : "Spoken joke"}</span>
            <textarea
              value={props.jokeText}
              onChange={(e) => props.onJokeText(e.target.value)}
              rows={3}
              maxLength={1000}
              className="focus-ring w-full resize-y rounded-xl border border-line bg-stage px-3 py-2 text-lg text-ink placeholder:text-muted"
              placeholder="Tell a joke near Bee Frontier, or type one here..."
            />
          </label>
          <div className="flex flex-col gap-2 md:w-56">
            <label>
              <span className="mb-1 block text-base font-bold text-muted">Comedian</span>
              <input
                value={props.comedian}
                onChange={(e) => props.onComedian(e.target.value)}
                maxLength={60}
                className="focus-ring w-full rounded-xl border border-line bg-stage px-3 py-2 text-base text-ink"
              />
            </label>
            <Button variant="secondary" onClick={props.onUseBee} disabled={!props.latestBee}>
              <Radio aria-hidden size={18} /> Use Latest Bee Utterance
            </Button>
          </div>
        </div>

        <div className="rounded-xl border border-line bg-panel-2 p-3">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="text-base font-extrabold text-ink">{profile.acoustic_meter_label}</span>
            {recording ? (
              <Pill tone="crimson">
                <span className="inline-block size-2.5 animate-pulse-soft rounded-full bg-crimson" aria-hidden /> Recording {seconds.toFixed(1)} / 4.0 s
              </Pill>
            ) : useCaptured && captured ? (
              <Pill tone={captured.source_mode === "LIVE_MICROPHONE" ? "mint" : "amber"}>
                {captured.source_mode === "LIVE_MICROPHONE" ? "Live mic" : "Stage fallback"}: {vibeLabel(persona, captured.crowd_vibe)}
              </Pill>
            ) : (
              <Pill tone="neutral">Preset: {vibeLabel(persona, props.vibe)}</Pill>
            )}
          </div>
          <div className="flex items-center gap-3">
            <div className="w-24 shrink-0">
              <div className="h-3 overflow-hidden rounded-full bg-stage">
                <div className="h-full origin-left rounded-full bg-cyan" style={{ transform: `scaleX(${(recording?.level ?? 0) / 100})` }} />
              </div>
              <div className="tabular mt-1 text-base text-muted">{recording ? `${recording.level.toFixed(0)} dB` : captured && useCaptured ? `peak ${captured.peak_db.toFixed(0)} dB` : "idle"}</div>
            </div>
            <div className="min-w-0 flex-1">
              <Waveform samples={recording?.bars ?? (useCaptured && captured ? captured.waveform_samples : IDLE_BARS)} height={48} live={Boolean(recording)} color={recording ? "#ff3b5c" : undefined} />
            </div>
          </div>
          {useCaptured && captured && !recording && (
            <div className="tabular mt-2 flex flex-wrap gap-x-4 gap-y-1 text-base text-muted">
              <span>peak {captured.peak_db} dB</span>
              <span>avg {captured.avg_db} dB</span>
              <span>{captured.laugh_burst_count} laugh bursts</span>
              <span>groan {captured.groan_energy.toFixed(2)}</span>
              <span>silence {captured.awkward_silence_seconds.toFixed(1)} s</span>
            </div>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="secondary" onClick={props.onRecord} disabled={Boolean(recording) || props.busy} className={recording ? "border-crimson text-crimson" : ""}>
              <Mic aria-hidden size={18} /> Record 4s Room Reaction
            </Button>
            {captured && !useCaptured && (
              <Button variant="ghost" onClick={props.onUseCaptured}>
                Use last recording
              </Button>
            )}
          </div>
          <div className="mt-3 flex flex-wrap gap-2" role="radiogroup" aria-label="Reaction presets">
            {CROWD_VIBES.map((v) => {
              const selected = !useCaptured && props.vibe === v;
              return (
                <button
                  key={v}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => props.onVibe(v)}
                  className={`focus-ring rounded-full border px-3 py-1.5 text-base font-bold transition-colors ${selected ? "border-cyan bg-cyan/15 text-cyan" : "border-line bg-stage text-muted hover:text-ink"}`}
                >
                  {vibeLabel(persona, v)}
                </button>
              );
            })}
          </div>
        </div>

        <Button variant="primary" className="w-full py-3.5 text-lg" onClick={props.onJudge} disabled={props.busy || !props.jokeText.trim()}>
          <Gavel aria-hidden size={20} /> {props.busy ? "Judging on Amazon Bedrock..." : "Classify & Judge on Bedrock"}
        </Button>
      </div>
    </Panel>
  );
}
