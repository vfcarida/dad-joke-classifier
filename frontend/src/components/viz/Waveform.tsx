import type { CrowdVibe } from "@/lib/contracts";

const VIBE_COLORS: Record<CrowdVibe, string> = {
  ROARING_LAUGH: "#34d399",
  COLLECTIVE_DAD_GROAN: "#9b84ff",
  PITY_CHUCKLE: "#38bdf8",
  DEAD_SILENCE_CRICKETS: "#8a93b8",
};

interface Props {
  samples: number[];
  vibe?: CrowdVibe;
  color?: string;
  height: number;
  /** true for live mic frames (no easing, updates every 50 ms) */
  live?: boolean;
}

/** 24-bar room sound waveform (scaleY only). */
export function Waveform({ samples, vibe, color, height, live = false }: Props) {
  const fill = color ?? (vibe ? VIBE_COLORS[vibe] : "#22d3ee");
  return (
    <div className="flex items-end gap-[6%] overflow-hidden" style={{ height }} aria-hidden>
      <div className="flex h-full w-full items-end gap-[3px]">
        {samples.map((sample, i) => (
          <div
            key={i}
            className="h-full flex-1 origin-bottom rounded-t-[3px]"
            style={{
              background: fill,
              opacity: 0.35 + 0.65 * sample,
              transform: `scaleY(${Math.max(0.04, Math.min(1, sample))})`,
              transition: live ? "none" : "transform 700ms cubic-bezier(0.2, 0.8, 0.2, 1)",
            }}
          />
        ))}
      </div>
    </div>
  );
}
