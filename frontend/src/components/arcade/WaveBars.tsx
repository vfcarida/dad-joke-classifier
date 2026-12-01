"use client";

import { useEffect, useRef } from "react";

export type BarSampler = (t: number, out: number[]) => number[];

interface WaveBarsProps {
  count?: number;
  /** null = idle: short, flat, muted bars and no animation loop. */
  sampler: BarSampler | null;
  colors?: [string, string];
  idleColor?: string;
}

/**
 * 32 pill bars. While a sampler is set, the show's single requestAnimationFrame loop writes
 * scaleY transforms straight to the DOM (no React re-render per frame; transform-only animation).
 */
export function WaveBars({ count = 32, sampler, colors = ["#FF5C6C", "#FF5C6C"], idleColor = "#5E1A2A" }: WaveBarsProps) {
  const bars = useRef<Array<HTMLDivElement | null>>([]);
  const samplerRef = useRef(sampler);
  useEffect(() => {
    samplerRef.current = sampler;
  }, [sampler]);
  const active = sampler !== null;

  useEffect(() => {
    if (!active) {
      bars.current.forEach((el, i) => {
        if (el) el.style.transform = `scaleY(${0.2 + 0.04 * ((i * 7) % 3)})`;
      });
      return;
    }
    const buffer = new Array<number>(count).fill(0);
    const shown = new Array<number>(count).fill(0.1);
    let frame = 0;
    const tick = (now: number) => {
      const values = samplerRef.current?.(now / 1000, buffer) ?? buffer;
      for (let i = 0; i < count; i += 1) {
        const target = values[i] ?? 0;
        // fast attack, slow decay: reads as a real VU meter
        shown[i] = target > (shown[i] ?? 0) ? target : (shown[i] ?? 0) * 0.86 + target * 0.14;
        const el = bars.current[i];
        if (el) el.style.transform = `scaleY(${Math.max(0.06, Math.min(1, shown[i] ?? 0)).toFixed(3)})`;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [active, count]);

  return (
    <div className="flex items-center justify-center" style={{ gap: 12, height: 180 }} aria-hidden>
      {Array.from({ length: count }, (_, i) => (
        <div
          key={i}
          ref={(el) => {
            bars.current[i] = el;
          }}
          className="wave-bar"
          style={{ background: active ? (i % 2 === 0 ? colors[0] : colors[1]) : idleColor }}
        />
      ))}
    </div>
  );
}
