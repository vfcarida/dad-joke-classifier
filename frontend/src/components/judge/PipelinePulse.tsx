"use client";

import { Brain, CircleCheck, ShieldCheck, Sparkles, Waves } from "lucide-react";
import { useEffect, useState } from "react";
import type { AwsTelemetry } from "@/lib/contracts";
import { guardrailVerdict, isReplay } from "@/lib/format";

interface Props {
  busySince: number | null;
  telemetry: AwsTelemetry | null;
  verdict: Parameters<typeof guardrailVerdict>[1];
}

const STEPS = [
  { title: "Bedrock 1024-dim ML Embed & k-NN", icon: Brain },
  { title: "Room Acoustics Fusion", icon: Waves },
  { title: "Nova 2 Lite + Claude Sonnet 4.6", icon: Sparkles },
  { title: "Guardrail & Fire TV Sync", icon: ShieldCheck },
] as const;

/** Live 4-step pipeline pulse. While judging the active step advances with elapsed time; afterwards each step shows its measured latency. */
export function PipelinePulse({ busySince, telemetry, verdict }: Props) {
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (busySince === null) return;
    setNow(performance.now());
    const timer = setInterval(() => setNow(performance.now()), 200);
    return () => clearInterval(timer);
  }, [busySince]);

  const elapsed = busySince === null ? 0 : Math.max(0, now - busySince) / 1000;
  const active = busySince === null ? -1 : elapsed < 0.6 ? 0 : elapsed < 1.1 ? 1 : 2;
  const l = telemetry?.latency_ms;
  const replay = isReplay(telemetry);
  const guard = guardrailVerdict(telemetry, verdict);
  const details = [
    replay ? "stage-safe replay" : l ? `${l.embedding} ms embed + k-NN` : "",
    l ? `memory ${l.memory} ms, deterministic` : "",
    replay ? "seed narrative" : l ? `Nova ${l.nova_lite} ms, Claude ${l.claude_sonnet} ms` : "",
    `${guard.label}${l ? `, total ${l.total} ms` : ""}`,
  ];

  return (
    <ol className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4" aria-label="Judging pipeline">
      {STEPS.map((step, i) => {
        const Icon = step.icon;
        const state = busySince === null ? "done" : i < active ? "done" : i === active ? "active" : "waiting";
        return (
          <li
            key={step.title}
            className={`relative overflow-hidden rounded-xl border px-3 py-2.5 ${
              state === "active" ? "border-cyan bg-cyan/10" : state === "done" ? "border-mint/40 bg-mint/5" : "border-line bg-panel-2"
            }`}
          >
            {state === "active" && <div className="animate-travel absolute inset-y-0 left-0 w-1/3 bg-cyan/15" aria-hidden />}
            <div className="relative flex items-center gap-2 text-base font-extrabold text-ink">
              <span className={`flex size-7 shrink-0 items-center justify-center rounded-full ${state === "active" ? "bg-cyan text-stage" : state === "done" ? "bg-mint text-stage" : "bg-line text-muted"}`}>
                {state === "done" ? <CircleCheck aria-hidden size={18} /> : <Icon aria-hidden size={16} />}
              </span>
              <span>
                {i + 1}. {step.title}
              </span>
            </div>
            <div className="relative mt-1 text-base text-muted">
              {state === "active" ? `working... ${elapsed.toFixed(1)} s` : state === "waiting" ? "queued" : details[i] || "ready"}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
