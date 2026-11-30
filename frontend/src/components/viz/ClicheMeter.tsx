interface Props {
  similarity: number;
  threshold: number;
  isRepeat: boolean;
  nearest: string;
  size?: "tv" | "panel";
}

/** k-NN cliche meter: top-1 cosine similarity vs the per-model threshold, plus the nearest known joke. */
export function ClicheMeter({ similarity, threshold, isRepeat, nearest, size = "panel" }: Props) {
  const tv = size === "tv";
  const color = isRepeat ? "#ff3b5c" : "#34d399";
  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <span className="min-w-0 truncate font-bold text-ink" style={{ fontSize: tv ? 28 : 16 }}>
          k-NN Cliche Meter
        </span>
        <span className="flex shrink-0 items-center gap-3 whitespace-nowrap">
          <span className="rounded-full px-3 font-black uppercase tracking-wide" style={{ fontSize: tv ? 26 : 16, color, background: `${color}22` }}>
            {isRepeat ? (tv ? "Repeat" : "Cliche repeat") : "Original"}
          </span>
          <span className="tabular font-black" style={{ fontSize: tv ? 28 : 16, color }}>
            {similarity.toFixed(1)}%
          </span>
        </span>
      </div>
      <div className="relative mt-2 overflow-hidden rounded-full bg-[#1b2140]" style={{ height: tv ? 12 : 10 }}>
        <div
          className="h-full origin-left rounded-full"
          style={{ background: color, transform: `scaleX(${Math.max(0.005, similarity / 100)})`, transition: "transform 900ms cubic-bezier(0.2, 0.8, 0.2, 1)" }}
        />
        <div className="absolute inset-y-0 w-[3px] bg-ink" style={{ left: `${threshold}%` }} title={`threshold ${threshold}%`} />
      </div>
      <p className={`mt-2 italic text-muted ${tv ? "line-clamp-1" : "line-clamp-2"}`} style={{ fontSize: tv ? 26 : 16 }}>
        Nearest known joke: &ldquo;{nearest}&rdquo;
      </p>
    </div>
  );
}
