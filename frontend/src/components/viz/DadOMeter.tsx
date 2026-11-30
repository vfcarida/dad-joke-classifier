"use client";

import { useCountUp } from "./useCountUp";

interface Props {
  value: number;
  label: string;
  /** "tv" = 10-foot sizes (>= 26 px text), "panel" = console sizes (>= 16 px text) */
  size?: "tv" | "panel";
  accent?: string;
}

const SEGMENTS = [
  { from: 0, to: 35, color: "#ff3b5c" },
  { from: 35, to: 60, color: "#f5b301" },
  { from: 60, to: 76, color: "#22d3ee" },
  { from: 76, to: 100, color: "#34d399" },
];

function arc(from: number, to: number): string {
  const point = (v: number) => {
    const angle = Math.PI * (1 - v / 100);
    return [100 + 80 * Math.cos(angle), 100 - 80 * Math.sin(angle)];
  };
  const [x1, y1] = point(from);
  const [x2, y2] = point(to);
  return `M ${x1!.toFixed(2)} ${y1!.toFixed(2)} A 80 80 0 0 1 ${x2!.toFixed(2)} ${y2!.toFixed(2)}`;
}

/** Animated 0-100 Dad-O-Meter: static segmented arc + transform-rotated needle + count-up number. */
export function DadOMeter({ value, label, size = "panel", accent = "#f5b301" }: Props) {
  const clamped = Math.max(0, Math.min(100, value));
  const shown = Math.round(useCountUp(clamped));
  const tv = size === "tv";
  return (
    <div className="relative mx-auto w-full" style={{ maxWidth: tv ? 430 : 340 }} role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={clamped} aria-label={label}>
      <svg viewBox="0 0 200 112" className="block w-full" aria-hidden>
        <path d={arc(0, 100)} fill="none" stroke="#1d2342" strokeWidth={20} strokeLinecap="round" />
        {SEGMENTS.map((s) => (
          <path key={s.from} d={arc(s.from + 0.6, s.to - 0.6)} fill="none" stroke={s.color} strokeOpacity={0.85} strokeWidth={14} />
        ))}
        {[0, 25, 50, 75, 100].map((tick) => {
          const angle = Math.PI * (1 - tick / 100);
          return (
            <line
              key={tick}
              x1={100 + 62 * Math.cos(angle)}
              y1={100 - 62 * Math.sin(angle)}
              x2={100 + 68 * Math.cos(angle)}
              y2={100 - 68 * Math.sin(angle)}
              stroke="#b4bce0"
              strokeWidth={1.5}
            />
          );
        })}
        {/* Knob riding the dial + inner pointer: keeps the centre free for the score and label. */}
        <g
          style={{
            transform: `rotate(${-90 + clamped * 1.8}deg)`,
            transformOrigin: "100px 100px",
            transformBox: "view-box",
            transition: "transform 1200ms cubic-bezier(0.2, 0.9, 0.25, 1.15)",
          }}
        >
          <path d="M 100 33 L 105 47 L 95 47 Z" fill={accent} />
          <circle cx={100} cy={20} r={9} fill={accent} stroke="#f4f6ff" strokeWidth={3} />
        </g>
      </svg>
      <div className="pointer-events-none absolute inset-x-0 bottom-[2%] flex flex-col items-center">
        <span className="tabular font-black leading-none text-ink" style={{ fontSize: tv ? 120 : 56 }}>
          {shown}
        </span>
        <span className="font-bold uppercase leading-tight tracking-[0.18em] text-muted" style={{ fontSize: tv ? 26 : 16 }}>
          {label}
        </span>
      </div>
    </div>
  );
}
