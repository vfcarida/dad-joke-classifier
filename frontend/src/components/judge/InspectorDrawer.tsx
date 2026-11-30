"use client";

import { Activity, ChevronDown, ChevronRight, Cloud, Cpu, Database, Layers, ShieldAlert, ShieldCheck, Workflow, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Button, Pill, Stat } from "@/components/ui/primitives";
import { API_URL, fetchHealth, MCP_DISPLAY_URL, setMode, type EngineMode } from "@/lib/api";
import type { HealthReport } from "@/lib/bff";
import { HUMOR_CLASSES, SCORING_RULES, type AgentInvocationResponse, type PersonaMode, type ToolName } from "@/lib/contracts";
import { classLabel, guardrailVerdict, isReplay, modelName } from "@/lib/format";
import type { Connection } from "@/lib/useStageState";

interface Props {
  response: AgentInvocationResponse;
  persona: PersonaMode;
  mode: EngineMode;
  connection: Connection;
  centroidVersion: number;
  onClose: () => void;
  onArchitecture: () => void;
}

function toolTrace(tool: ToolName, r: AgentInvocationResponse): unknown {
  const j = r.joke_judgement;
  switch (tool) {
    case "get_comedian_profile_and_history":
      return { actor: j.comedian_name, memory_provider: r.aws_telemetry.memory_provider, memory_hits: r.aws_telemetry.memory_hits };
    case "run_bedrock_ml_dad_joke_classifier":
      return j.ml_classification;
    case "log_comedy_leaderboard_and_metrics":
      return { total_score: j.total_score, verdict_tag: j.verdict_tag, leaderboard: j.leaderboard };
    case "dispatch_firetv_broadcast_update":
      return { joke_id: r.device_payload.joke_id, stage_status: r.device_payload.stage_status, headline: r.device_payload.headline, sfx_cue: r.device_payload.sfx_cue };
  }
}

function Section({ title, icon, children }: { title: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-line bg-panel-2/60 p-4">
      <h3 className="mb-3 flex items-center gap-2 text-lg font-extrabold text-ink">
        {icon}
        {title}
      </h3>
      {children}
    </section>
  );
}

export function InspectorDrawer({ response, persona, mode, connection, centroidVersion, onClose, onArchitecture }: Props) {
  const [health, setHealth] = useState<HealthReport | null>(null);
  const [openTool, setOpenTool] = useState<ToolName | null>(null);
  const t = response.aws_telemetry;
  const ml = response.joke_judgement.ml_classification;
  const guard = guardrailVerdict(t, response.joke_judgement.verdict_tag);
  const temperature = SCORING_RULES.ml.softmax_temperature;
  const threshold = SCORING_RULES.ml.cliche_threshold_by_embedding_model[ml.embedding_model_id] ?? 78;

  useEffect(() => {
    let alive = true;
    const load = async () => {
      const result = await fetchHealth();
      if (alive && result.ok) setHealth(result.data);
    };
    void load();
    const timer = setInterval(load, 10_000);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      alive = false;
      clearInterval(timer);
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  const latency = t.latency_ms;
  const maxLatency = Math.max(1, latency.total);
  const models = [...new Set([t.llm_model_id, ...(t.routing_reason.includes("Nova 2 Lite") ? ["us.amazon.nova-2-lite-v1:0"] : [])])];

  return (
    <aside className="animate-slide-up fixed inset-y-0 right-0 z-50 flex w-full max-w-[560px] flex-col border-l border-line bg-panel shadow-2xl" aria-label="AWS Live ML & Engine Inspector">
      <header className="flex flex-col gap-3 border-b border-line p-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 text-xl font-black text-ink">
            <Activity aria-hidden className="text-cyan" /> AWS Live ML &amp; Engine Inspector
          </h2>
          <button type="button" onClick={onClose} className="focus-ring rounded-xl p-2 text-muted hover:bg-panel-2 hover:text-ink" aria-label="Close inspector">
            <X aria-hidden />
          </button>
        </div>
        <div className="flex rounded-xl border border-line bg-stage p-1" role="radiogroup" aria-label="Engine mode">
          {(["live", "stage-safe"] as const).map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={mode === m}
              onClick={() => setMode(m)}
              className={`focus-ring flex-1 rounded-lg px-3 py-2 text-base font-extrabold ${mode === m ? (m === "live" ? "bg-cyan text-stage" : "bg-amber text-stage") : "text-muted"}`}
            >
              {m === "live" ? "Live AWS Cloud" : "Stage Safe Fallback"}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <Pill tone={health?.backend.ok ? "mint" : "amber"}>Backend {health?.backend.ok ? `${health.backend.ms} ms` : "offline"}</Pill>
          <Pill tone={health?.mcp.ok ? "mint" : "amber"}>Device bridge {health?.mcp.ok ? `${health.mcp.ms} ms` : "offline"}</Pill>
          <Pill tone={connection === "live" ? "mint" : "amber"}>TV sync {connection}</Pill>
          {isReplay(t) && <Pill tone="amber">STAGE-SAFE REPLAY</Pill>}
        </div>
      </header>

      <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-4">
        <Section title="Bedrock ML Diagnostics" icon={<Cpu aria-hidden size={20} className="text-violet" />}>
          <div className="grid grid-cols-2 gap-2">
            <Stat label="Embedding model" value={<span className="text-base">{modelName(ml.embedding_model_id)}</span>} />
            <Stat label="Vector dimensions" value={ml.vector_dimensions} tone="text-cyan" />
            <Stat label="Online centroid" value={`v${centroidVersion}`} tone="text-cyan" />
            <Stat label="Softmax temperature" value={temperature} />
          </div>
          <p className="mt-2 break-all font-mono text-base text-muted">{ml.embedding_model_id}</p>
          <table className="mt-3 w-full text-base">
            <caption className="mb-1 text-left text-base font-bold text-muted">Cosine-softmax class probabilities</caption>
            <tbody>
              {HUMOR_CLASSES.map((c) => (
                <tr key={c} className={c === ml.predicted_class ? "font-extrabold text-ink" : "text-muted"}>
                  <td className="py-0.5">{classLabel(persona, c)}</td>
                  <td className="tabular py-0.5 text-right">{ml.class_probabilities[c].toFixed(6)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-3 rounded-xl border border-line bg-stage p-3 text-base">
            <div className="flex justify-between font-bold">
              <span className="text-ink">k-NN nearest cliche</span>
              <span className={ml.is_cliche_repeat ? "text-crimson" : "text-mint"}>
                {ml.cliche_similarity.toFixed(1)}% (threshold {threshold}%)
              </span>
            </div>
            <p className="mt-1 italic text-muted">&ldquo;{ml.nearest_known_joke}&rdquo;</p>
          </div>
        </Section>

        <Section title="Agentic Routing & Safety" icon={<Workflow aria-hidden size={20} className="text-amber" />}>
          <div className="flex flex-wrap gap-2">
            {models.map((m) => (
              <Pill key={m} tone="violet">{modelName(m)}</Pill>
            ))}
            <Pill tone={guard.tone === "good" ? "mint" : guard.tone === "bad" ? "crimson" : "amber"}>
              {guard.tone === "bad" ? <ShieldAlert aria-hidden size={16} /> : <ShieldCheck aria-hidden size={16} />} Guardrail {guard.label}
            </Pill>
          </div>
          <p className="mt-2 text-base text-muted">{guard.detail}</p>
          <p className="mt-2 rounded-xl border border-line bg-stage p-3 text-base text-ink">{t.routing_reason}</p>
          <div className="mt-3 flex flex-col gap-1.5">
            {(["embedding", "nova_lite", "claude_sonnet", "memory", "total"] as const).map((k) => (
              <div key={k} className="grid grid-cols-[120px_1fr_70px] items-center gap-2 text-base">
                <span className="text-muted">{k.replace("_", " ")}</span>
                <div className="h-2.5 overflow-hidden rounded-full bg-stage">
                  <div className="h-full origin-left rounded-full bg-cyan" style={{ transform: `scaleX(${latency[k] / maxLatency})` }} />
                </div>
                <span className="tabular text-right text-ink">{latency[k]} ms</span>
              </div>
            ))}
          </div>
          <h4 className="mt-4 text-base font-extrabold text-ink">Strands tools invoked ({t.tools_invoked.length})</h4>
          <ul className="mt-2 flex flex-col gap-2">
            {t.tools_invoked.length === 0 && <li className="text-base text-muted">None: this verdict is a stage-safe replay.</li>}
            {t.tools_invoked.map((tool) => (
              <li key={tool} className="rounded-xl border border-line bg-stage">
                <button type="button" className="focus-ring flex w-full items-center gap-2 px-3 py-2 text-left font-mono text-base text-cyan" onClick={() => setOpenTool(openTool === tool ? null : tool)} aria-expanded={openTool === tool}>
                  {openTool === tool ? <ChevronDown aria-hidden size={16} /> : <ChevronRight aria-hidden size={16} />}
                  {tool}
                </button>
                {openTool === tool && (
                  <pre className="max-h-64 overflow-auto border-t border-line px-3 py-2 font-mono text-base text-muted">{JSON.stringify(toolTrace(tool, response), null, 2)}</pre>
                )}
              </li>
            ))}
          </ul>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <Stat label="Memory provider" value={<span className="text-base">{t.memory_provider}</span>} />
            <Stat label="Memory hits" value={t.memory_hits} tone="text-violet" />
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {t.aws_services_used.map((s) => (
              <Pill key={s} tone="cyan">
                <Cloud aria-hidden size={16} /> {s}
              </Pill>
            ))}
            {t.fallback_used.map((f) => (
              <Pill key={f} tone="amber">
                {f}
              </Pill>
            ))}
          </div>
        </Section>

        <Section title="Endpoints" icon={<Database aria-hidden size={20} className="text-cyan" />}>
          <dl className="grid gap-1 text-base">
            <div className="flex justify-between gap-2">
              <dt className="text-muted">NEXT_PUBLIC_API_URL</dt>
              <dd className="truncate font-mono text-ink">{API_URL}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-muted">NEXT_PUBLIC_MCP_URL</dt>
              <dd className="truncate font-mono text-ink">{MCP_DISPLAY_URL}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-muted">Server stage key</dt>
              <dd className="text-ink">{health ? (health.stage_key ? "set (server-side)" : "unset (local dev)") : "..."}</dd>
            </div>
          </dl>
        </Section>

        <Button variant="secondary" onClick={onArchitecture} className="w-full">
          <Layers aria-hidden size={18} /> Architecture &amp; Zero-Rewrite Enterprise Scale Path
        </Button>
      </div>
    </aside>
  );
}
