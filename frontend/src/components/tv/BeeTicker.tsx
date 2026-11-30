import { Radio } from "lucide-react";
import type { BeeUtterance } from "@/lib/contracts";
import type { Connection } from "@/lib/useStageState";

interface Props {
  utterance: BeeUtterance | null;
  viewTitle: string;
  connection: Connection;
  /** online_centroid_version: moves live when the crowd teaches the model */
  centroidVersion: number;
}

/** Top "LIVE FROM BEE FRONTIER" ticker; long utterances scroll as a marquee (transform only). */
export function BeeTicker({ utterance, viewTitle, connection, centroidVersion }: Props) {
  const text = utterance ? `\u201C${utterance.utterance_text}\u201D  \u2014 ${utterance.speaker}` : "Waiting for the next joke near Bee Frontier...";
  const scroll = text.length > 78;
  const live = connection === "live";
  return (
    <div className="flex h-[80px] shrink-0 items-center gap-6 rounded-[28px] border-2 border-line bg-panel/90 pl-5 pr-7">
      <span className="flex shrink-0 items-center gap-3 rounded-full bg-amber px-5 py-2 text-[28px] font-black uppercase tracking-wide text-stage">
        <Radio aria-hidden size={30} className={live ? "animate-pulse-soft" : ""} />
        Live from Bee Frontier
      </span>
      <div className="relative min-w-0 flex-1 overflow-hidden">
        <div className={`flex w-max whitespace-nowrap text-[32px] font-bold text-ink ${scroll ? "animate-marquee" : ""}`}>
          <span className="pr-24">{text}</span>
          {scroll && (
            <span className="pr-24" aria-hidden>
              {text}
            </span>
          )}
        </div>
      </div>
      <span className="shrink-0 text-right">
        <span className="block text-[28px] font-black uppercase tracking-wider text-cyan">{viewTitle}</span>
        <span className={`flex items-center justify-end gap-2 text-[26px] font-bold ${live ? "text-mint" : "text-amber"}`}>
          <span className={`inline-block size-3.5 rounded-full ${live ? "bg-mint" : "bg-amber"}`} aria-hidden />
          {live ? "LIVE STAGE" : connection === "connecting" ? "CONNECTING" : "STAGE-SAFE DEMO"}
          <span className="tabular text-cyan">&middot; ML CENTROID v{centroidVersion}</span>
        </span>
      </span>
    </div>
  );
}
