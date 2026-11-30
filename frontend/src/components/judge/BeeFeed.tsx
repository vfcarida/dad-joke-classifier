import { Radio, Send } from "lucide-react";
import { Button, Panel, Pill } from "@/components/ui/primitives";
import type { BeeUtterance } from "@/lib/contracts";
import { timeOf } from "@/lib/format";

interface Props {
  log: BeeUtterance[];
  live: boolean;
  onSimulate: () => void;
  onUse: (utterance: BeeUtterance) => void;
  simulating: boolean;
}

export function BeeFeed({ log, live, onSimulate, onUse, simulating }: Props) {
  return (
    <Panel
      title="Bee Frontier Feed"
      icon={<Radio aria-hidden size={20} className="text-amber" />}
      right={<Pill tone={live ? "mint" : "amber"}>{live ? "Live webhook" : "Seeded samples"}</Pill>}
    >
      <Button variant="secondary" className="mb-3 w-full" onClick={onSimulate} disabled={simulating}>
        <Send aria-hidden size={18} /> {simulating ? "Sending to Bee webhook..." : "Simulate a Bee utterance"}
      </Button>
      <ul className="flex max-h-[300px] flex-col gap-2 overflow-y-auto pr-1">
        {log.slice(0, 8).map((u, i) => (
          <li key={u.utterance_id} className={`rounded-xl border p-3 ${i === 0 ? "border-amber/50 bg-amber/5" : "border-line bg-panel-2"}`}>
            <div className="mb-1 flex items-center justify-between gap-2 text-base">
              <span className="font-bold text-amber">{u.speaker}</span>
              <span className="tabular text-muted">
                {timeOf(u.received_at)}
                {u.auto_score && " · auto-scored"}
              </span>
            </div>
            <p className="line-clamp-2 text-base text-ink">{u.utterance_text}</p>
            <button type="button" className="focus-ring mt-1 rounded text-base font-bold text-cyan hover:underline" onClick={() => onUse(u)}>
              Use this joke
            </button>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
