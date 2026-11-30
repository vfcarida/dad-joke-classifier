import type { ClassBar, HumorClass } from "@/lib/contracts";

interface Props {
  bars: ClassBar[];
  labels: Record<HumorClass, string>;
  predicted: HumorClass;
  size?: "tv" | "panel";
}

const COLORS: Record<HumorClass, string> = {
  CERTIFIED_DAD_PUN: "#f5b301",
  GROAN_WORDPLAY: "#9b84ff",
  AWS_CLOUD_DAD_JOKE: "#22d3ee",
  OBSERVATIONAL_STANDUP: "#38bdf8",
  NON_JOKE_ANTI_JOKE: "#8a93b8",
};

function Fill({ bar, top }: { bar: ClassBar; top: boolean }) {
  return (
    <div
      className="h-full origin-left rounded-full"
      style={{
        background: COLORS[bar.humor_class],
        opacity: top ? 1 : 0.55,
        transform: `scaleX(${Math.max(0.005, bar.percent / 100)})`,
        transition: "transform 900ms cubic-bezier(0.2, 0.8, 0.2, 1)",
      }}
    />
  );
}

/** 5-class cosine-softmax probabilities as animated horizontal bars (scaleX only). */
export function ClassBars({ bars, labels, predicted, size = "panel" }: Props) {
  if (size === "tv") {
    // One row per class (label | bar | %), so all five fit the 10-foot card at >= 26 px.
    return (
      <ul className="flex flex-col gap-1.5">
        {bars.map((bar) => {
          const top = bar.humor_class === predicted;
          return (
            <li key={bar.humor_class} className="flex h-[36px] items-center gap-3">
              <span className={`w-[330px] shrink-0 truncate text-[26px] font-bold ${top ? "text-ink" : "text-muted"}`}>{labels[bar.humor_class]}</span>
              <div className="h-3.5 min-w-0 flex-1 overflow-hidden rounded-full bg-[#1b2140]">
                <Fill bar={bar} top={top} />
              </div>
              <span className="tabular w-[96px] shrink-0 text-right text-[28px] font-black" style={{ color: top ? COLORS[bar.humor_class] : "#b4bce0" }}>
                {bar.percent.toFixed(1)}%
              </span>
            </li>
          );
        })}
      </ul>
    );
  }
  return (
    <ul className="flex flex-col gap-3">
      {bars.map((bar) => {
        const top = bar.humor_class === predicted;
        return (
          <li key={bar.humor_class}>
            <div className="flex items-baseline justify-between gap-3">
              <span className={`truncate text-base font-bold ${top ? "text-ink" : "text-muted"}`}>{labels[bar.humor_class]}</span>
              <span className="tabular text-base font-black" style={{ color: top ? COLORS[bar.humor_class] : "#b4bce0" }}>
                {bar.percent.toFixed(1)}%
              </span>
            </div>
            <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-[#1b2140]">
              <Fill bar={bar} top={top} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
