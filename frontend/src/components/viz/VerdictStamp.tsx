"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { exclaim } from "@/lib/format";

interface Props {
  /** Changing the key replays the stamp animation. */
  stampKey: string;
  headline: string;
  color: string;
  size?: "tv" | "panel";
  /** TV only: reports how many lines the stamp needed, so the card can make room. */
  onLines?: (lines: number) => void;
}

const TV_MAX = 88;
const TV_MIN = 72;
const TV_FLOOR = 48; // only for unknown text whose single longest word cannot fit at 72 px
const TV_CHROME = 36; // stamp padding + border + safety, px
const PROBE_PX = 100;
const BORDER_PX = 5;
const PAD_Y_PX = 4;

interface Fit {
  size: number;
  wrap: boolean;
}

/**
 * Giant rubber-stamp verdict banner. On the TV it fits one line between 72 and 96 px; a headline
 * that cannot fit at 72 px wraps onto balanced lines at 72 px. Widths are measured with the real
 * font in layout pixels, so the 1920x1080 stage scale does not distort them.
 */
export function VerdictStamp({ stampKey, headline, color, size = "panel", onLines }: Props) {
  const text = exclaim(headline);
  const tv = size === "tv";
  const boxRef = useRef<HTMLDivElement>(null);
  const lineRef = useRef<HTMLSpanElement>(null);
  const wordRef = useRef<HTMLSpanElement>(null);
  const stampRef = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState<Fit | null>(null);
  const longestWord = text.split(/\s+/).reduce((a, w) => (w.length > a.length ? w : a), "");

  useLayoutEffect(() => {
    if (!tv || !boxRef.current || !lineRef.current || !wordRef.current) return;
    const available = boxRef.current.clientWidth - TV_CHROME;
    const line = lineRef.current.scrollWidth;
    const word = wordRef.current.scrollWidth;
    if ((TV_MIN * line) / PROBE_PX <= available) {
      setFit({ size: Math.min(TV_MAX, Math.floor((PROBE_PX * available) / line)), wrap: false });
    } else {
      const wordFit = Math.floor((PROBE_PX * available) / Math.max(1, word));
      setFit({ size: (TV_MIN * word) / PROBE_PX <= available ? TV_MIN : Math.max(TV_FLOOR, wordFit), wrap: true });
    }
  }, [text, tv]);

  useLayoutEffect(() => {
    if (!tv || !fit || !stampRef.current || !onLines) return;
    const content = stampRef.current.offsetHeight - 2 * (BORDER_PX + PAD_Y_PX);
    onLines(Math.max(1, Math.round(content / (fit.size * (fit.wrap ? 1 : 1.05)))));
  }, [fit, onLines, tv]);

  if (!tv) {
    return (
      <div
        key={stampKey}
        className="animate-stamp inline-block rounded-2xl border-4 px-5 py-1 font-black uppercase leading-[1.05] tracking-tight"
        style={{ color, borderColor: color, fontSize: 26, background: `${color}14` }}
      >
        {text}
      </div>
    );
  }

  const current = fit ?? { size: TV_MIN, wrap: true };
  const probe = "pointer-events-none invisible absolute left-0 top-0 whitespace-nowrap font-black uppercase tracking-tight";
  return (
    <div ref={boxRef} className="relative w-full">
      <span ref={lineRef} aria-hidden className={probe} style={{ fontSize: PROBE_PX }}>
        {text}
      </span>
      <span ref={wordRef} aria-hidden className={probe} style={{ fontSize: PROBE_PX }}>
        {longestWord}
      </span>
      <div
        key={stampKey}
        ref={stampRef}
        className={`animate-stamp inline-block max-w-full rounded-2xl px-3 font-black uppercase tracking-tight ${current.wrap ? "leading-none [text-wrap:balance]" : "whitespace-nowrap leading-[1.05]"}`}
        style={{ color, border: `${BORDER_PX}px solid ${color}`, paddingTop: PAD_Y_PX, paddingBottom: PAD_Y_PX, fontSize: current.size, background: `${color}14` }}
      >
        {text}
      </div>
    </div>
  );
}
