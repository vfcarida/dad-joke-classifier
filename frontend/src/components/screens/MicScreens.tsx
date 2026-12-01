"use client";

import { ArcadeButton, Glyph, Pill } from "../arcade/Arcade";
import type { BarSampler } from "../arcade/WaveBars";
import { Headline, PlayerHeader, Strip, WaveBox } from "./common";
import { playSfx } from "@/lib/comedySfx";
import { CROWD_VIBES, type BeeUtterance, type CrowdVibe, type DadJokePrompt } from "@/lib/contracts";
import { REACTION_EMOJI, type ShowCopy } from "@/lib/showCopy";
import type { DraftSource, JokeDraft, PlayerNumber } from "@/lib/turn";

// ---------------------------------------------------------------- Screen 2: ready

interface ReadyProps {
  copy: ShowCopy;
  player: PlayerNumber;
  bee: BeeUtterance | null;
  topic: DadJokePrompt | null;
  onUseBee: () => void;
  onShuffle: (step: 1 | -1) => void;
  onListen: () => void;
}

export function ReadyScreen({ copy, player, bee, topic, onUseBee, onShuffle, onListen }: ReadyProps) {
  return (
    <div className="flex w-full flex-col items-center" style={{ gap: 20 }}>
      <PlayerHeader player={player} />
      <Headline size={68}>{copy.readyHeadline}</Headline>
      <div className="flex items-center" style={{ gap: 20, minHeight: 64 }}>
        <Pill tone="muted" dot="#7A1F2B">
          MIC READY
        </Pill>
        {bee && (
          <>
            <Pill tone="cyan">
              <Glyph>🐝</Glyph> BEE CAPTURED JOKE — READY TO JUDGE!
            </Pill>
            <ArcadeButton variant="cyan" onClick={onUseBee}>
              USE IT ▶
            </ArcadeButton>
          </>
        )}
      </div>
      <WaveBox sampler={null} idleColor="#5E1A2A" />
      <Strip>{copy.instruction}</Strip>
      {topic && (
        <div className="flex items-center" style={{ gap: 16 }}>
          <ArcadeButton aria-label="Previous topic idea" onClick={() => onShuffle(-1)} style={{ padding: "8px 18px" }}>
            ◀
          </ArcadeButton>
          <span className="hud" style={{ fontSize: 30, color: "#3DE0D0", letterSpacing: 2 }}>
            TOPIC IDEA: {topic.topic.toUpperCase()}
          </span>
          <ArcadeButton aria-label="Next topic idea" onClick={() => onShuffle(1)} style={{ padding: "8px 18px" }}>
            ▶
          </ArcadeButton>
        </div>
      )}
      <ArcadeButton primary size="xl" variant="coral" onClick={onListen} style={{ marginTop: 6 }}>
        LISTEN
      </ArcadeButton>
    </div>
  );
}

// ---------------------------------------------------------------- Screen 3: listening

const SOURCE_TAG: Record<DraftSource, { glyph: string; label: string }> = {
  BEE: { glyph: "🐝", label: "BEE FRONTIER" },
  SPEECH: { glyph: "🎙", label: "LIVE SPEECH" },
  TYPED: { glyph: "⌨", label: "TYPED" },
  SAMPLE: { glyph: "🎲", label: "SAMPLE" },
};

interface ListeningProps {
  copy: ShowCopy;
  player: PlayerNumber;
  sampler: BarSampler;
  draft: JokeDraft | null;
  micLive: boolean;
  speechOn: boolean;
  /** Mouse/keyboard helpers (typed joke, Bee simulation) are shown on the console route only. */
  helpers: boolean;
  typed: string;
  onTyped: (text: string) => void;
  onSample: () => void;
  onSimulateBee: () => void;
  simulating: boolean;
  onStop: () => void;
}

export function ListeningScreen(props: ListeningProps) {
  const { copy, player, sampler, draft, micLive, speechOn, helpers } = props;
  const tag = draft ? SOURCE_TAG[draft.source] : null;
  return (
    <div className="flex w-full flex-col items-center" style={{ gap: 16 }}>
      <PlayerHeader player={player} />
      <Headline>{copy.listeningHeadline}</Headline>
      <Pill tone="coral" dot="#FF2E43" pulse>
        REC{micLive ? "" : " · NO MIC, SHOW METER"}
      </Pill>
      <WaveBox sampler={sampler} colors={["#FF5C6C", "#FF7A86"]} />
      <div className="hud-box flex items-center rounded-2xl" style={{ width: 1400, minHeight: 100, gap: 24, padding: "12px 28px" }} aria-live="polite">
        {tag ? (
          <>
            <Pill tone="cyan" size={26} className="shrink-0">
              <Glyph>{tag.glyph}</Glyph> {tag.label}
            </Pill>
            <p className="term clamp-2 m-0" style={{ fontSize: 40, color: "#FFF8E7" }}>
              “{draft?.text}”
            </p>
          </>
        ) : (
          <p className="hud m-0 w-full text-center" style={{ fontSize: 28, color: "#C9C1EA", letterSpacing: 1 }}>
            <Glyph>🐝</Glyph> WAITING FOR BEE FRONTIER{speechOn ? " · 🎙 SPEECH-TO-TEXT ON" : ""} · OR PICK A SAMPLE
          </p>
        )}
      </div>
      <div className="flex items-center" style={{ gap: 20 }}>
        <ArcadeButton onClick={props.onSample} icon="🎲">
          SAMPLE JOKE
        </ArcadeButton>
        {helpers && (
          <>
            <input
              data-nav=""
              className="nav hud-box term rounded-2xl"
              style={{ width: 640, fontSize: 34, padding: "12px 20px", color: "#FFF8E7" }}
              placeholder="OR TYPE THE JOKE HERE"
              aria-label="Type the joke"
              value={props.typed}
              maxLength={1000}
              onChange={(event) => props.onTyped(event.target.value)}
            />
            <ArcadeButton variant="cyan" onClick={props.onSimulateBee} disabled={props.simulating} icon="🐝">
              {props.simulating ? "SENDING..." : "SIMULATE BEE"}
            </ArcadeButton>
          </>
        )}
      </div>
      <Strip size={28} color="#C9C1EA">
        {copy.listeningSubtitle}
      </Strip>
      <ArcadeButton primary size="xl" variant="gold" onClick={props.onStop}>
        STOP
      </ArcadeButton>
    </div>
  );
}

// ---------------------------------------------------------------- Screen 4: crowd reaction

export interface ReactionStats {
  peak_db: number;
  silence_seconds: number;
  bursts: number;
}

interface ReactionProps {
  copy: ShowCopy;
  player: PlayerNumber;
  sampler: BarSampler;
  secondsLeft: number;
  stats: ReactionStats | null;
  fallbackVibe: CrowdVibe;
  onPreset: (vibe: CrowdVibe) => void;
}

export function ReactionScreen({ copy, player, sampler, secondsLeft, stats, fallbackVibe, onPreset }: ReactionProps) {
  return (
    <div className="flex w-full flex-col items-center" style={{ gap: 18 }}>
      <PlayerHeader player={player} suffix="PUNCHLINE DELIVERED" />
      <Headline>{copy.reactionHeadline}</Headline>
      <Pill tone="coral" dot="#FF2E43" pulse>
        SAMPLING ROOM SOUND · {secondsLeft}s
      </Pill>
      <WaveBox sampler={sampler} colors={["#FF5C6C", "#3DE0D0"]} />
      <div className="pixel" style={{ fontSize: 28, color: "#FFF8E7", letterSpacing: 2 }}>
        PEAK: {stats ? Math.round(stats.peak_db) : "--"} dB · SILENCE: {stats ? stats.silence_seconds.toFixed(1) : "-.-"}s · BURSTS: {stats ? stats.bursts : "-"}
      </div>
      <div className="hud" style={{ fontSize: 26, color: stats ? "#3DE0D0" : "#FFD147", letterSpacing: 2 }}>
        {stats ? "LIVE ROOM MIC · OR PICK THE CROWD'S REACTION" : `NO MIC HERE · ${copy.reactionLabels[fallbackVibe]} IN ${secondsLeft}s · OR PICK ONE`}
      </div>
      <div className="flex" style={{ gap: 24, marginTop: 6 }} role="group" aria-label="Crowd reaction presets">
        {CROWD_VIBES.map((vibe) => (
          <button
            key={vibe}
            type="button"
            data-nav=""
            data-autofocus={vibe === fallbackVibe ? "" : undefined}
            className="nav btn btn-dark hud flex-col"
            style={{ width: 380, padding: "16px 12px", gap: 8, fontSize: 28, fontWeight: 700, borderColor: vibe === fallbackVibe ? "#FF5C6C" : undefined }}
            onClick={() => {
              playSfx("select");
              onPreset(vibe);
            }}
          >
            <span aria-hidden style={{ fontSize: 52, fontFamily: "system-ui, 'Segoe UI Emoji', 'Noto Color Emoji', sans-serif" }}>
              {REACTION_EMOJI[vibe]}
            </span>
            <span>{copy.reactionLabels[vibe]}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
