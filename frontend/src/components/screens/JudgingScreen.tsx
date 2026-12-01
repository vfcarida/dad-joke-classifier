"use client";

import { useEffect, useState } from "react";
import { Headline, PlayerHeader } from "./common";
import type { ShowCopy } from "@/lib/showCopy";
import type { PlayerNumber } from "@/lib/turn";

/** The three real pipeline stages of one turn (timing is indicative: the backend answers once). */
const STAGES = [
  { label: "[1/3] BEDROCK 1024-DIM ML EMBEDDING...", until: 1.4 },
  { label: "[2/3] k-NN CLICHE & ROOM AUDIO FUSION...", until: 3.0 },
  { label: "[3/3] NOVA 2 + CLAUDE ROAST & GUARDRAIL...", until: Infinity },
] as const;
const SEGMENTS = 30;

/** Screen 5: arcade loading interstitial while the turn is with Amazon Bedrock. */
export function JudgingScreen({ copy, player, joke }: { copy: ShowCopy; player: PlayerNumber; joke: string }) {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const started = performance.now();
    const timer = setInterval(() => setElapsed((performance.now() - started) / 1000), 150);
    return () => clearInterval(timer);
  }, []);
  const stage = STAGES.findIndex((s) => elapsed < s.until);
  const progress = Math.min(0.96, 1 - Math.exp(-elapsed / 3.2));
  const lit = Math.round(progress * SEGMENTS);

  return (
    <div className="flex w-full flex-col items-center" style={{ gap: 34, marginTop: 30 }}>
      <PlayerHeader player={player} />
      <Headline size={52}>{copy.judgingHeadline}</Headline>
      <div className="hud-box flex rounded-xl" style={{ width: 1320, height: 76, gap: 6, padding: 10, borderColor: "#FFD147", borderWidth: 4 }} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)} aria-label="Judging progress">
        {Array.from({ length: SEGMENTS }, (_, i) => (
          <div key={i} className="segment" style={{ background: i < lit ? (i % 2 === 0 ? "#FFD147" : "#3DE0D0") : "#1A1340" }} />
        ))}
      </div>
      <ol className="hud m-0 flex list-none flex-col p-0" style={{ gap: 18, fontSize: 32, letterSpacing: 2, width: 1100 }}>
        {STAGES.map((s, i) => {
          const done = i < stage;
          const active = i === stage;
          return (
            <li key={s.label} className={active ? "animate-pulse-slow" : undefined} style={{ color: done ? "#3DE0D0" : active ? "#FFD147" : "#6E6596" }}>
              <span aria-hidden>{done ? "■ " : active ? "▶ " : "□ "}</span>
              {s.label}
              {done ? " OK" : ""}
            </li>
          );
        })}
      </ol>
      <p className="term clamp-2 m-0 text-center" style={{ fontSize: 38, color: "#C9C1EA", maxWidth: 1300 }}>
        “{joke}”
      </p>
    </div>
  );
}
