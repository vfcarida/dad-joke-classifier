import { Activity, Mic2, Play, RotateCcw } from "lucide-react";
import { PERSONA_MODES, PERSONA_PROFILES, SEED, type PersonaMode } from "@/lib/contracts";
import type { EngineMode } from "@/lib/api";

interface Props {
  persona: PersonaMode;
  onPersona: (persona: PersonaMode) => void;
  onScenario: (index: number) => void;
  onKeynote: () => void;
  onReset: () => void;
  busy: boolean;
  inspectorOpen: boolean;
  onInspector: () => void;
  latencyMs: number;
  activeModel: string;
  mode: EngineMode;
}

const SHORT_TITLES = ["AWS Dad Pun + Groan", "Cloud Cliche + Memory", "Heckler vs Guardrail"];

export function CommandBar(p: Props) {
  return (
    <header className="z-40 border-b border-line bg-stage/95 lg:sticky lg:top-0">
      <div className="mx-auto flex max-w-[1600px] flex-col gap-3 px-4 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-amber text-stage">
              <Mic2 aria-hidden size={24} />
            </div>
            <div className="min-w-0">
              <h1 className="text-xl font-black leading-tight text-ink">Dad Joke Classifier</h1>
              <span className="mt-0.5 inline-block rounded-lg border border-cyan/40 bg-cyan/10 px-2 py-0.5 text-base font-bold leading-snug text-cyan">
                Powered by Amazon Bedrock ML, AgentCore &amp; Kiro
              </span>
            </div>
          </div>

          <div className="flex w-full rounded-xl border border-line bg-panel p-1 md:w-auto xl:ml-4" role="radiogroup" aria-label="Persona">
            {PERSONA_MODES.map((m) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={p.persona === m}
                onClick={() => p.onPersona(m)}
                className={`focus-ring flex-1 rounded-lg px-3 py-2 text-base font-extrabold leading-snug transition-colors ${p.persona === m ? "bg-amber text-stage" : "text-muted hover:text-ink"}`}
              >
                {PERSONA_PROFILES[m].view_label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={p.onInspector}
            aria-pressed={p.inspectorOpen}
            className={`focus-ring inline-flex w-full flex-wrap items-center justify-center gap-2 rounded-xl border px-3 py-2 text-base font-extrabold md:ml-auto md:w-auto ${p.inspectorOpen ? "border-cyan bg-cyan/15 text-cyan" : "border-line bg-panel text-ink hover:border-cyan"}`}
          >
            <Activity aria-hidden size={18} className="text-cyan" />
            AWS Live ML &amp; Engine Inspector
            <span className="tabular whitespace-nowrap rounded-lg bg-stage px-2 py-0.5 text-base text-muted">
              {p.mode === "stage-safe" ? "Stage Safe Fallback" : `${p.latencyMs} ms · ${p.activeModel}`}
            </span>
          </button>
        </div>

        <nav className="flex flex-wrap items-center gap-2" aria-label="Demo scenarios">
          {SEED.demo_scenarios.map((s, i) => (
            <button
              key={s.scenario_number}
              type="button"
              disabled={p.busy}
              onClick={() => p.onScenario(i)}
              title={s.title}
              className="focus-ring inline-flex items-center gap-2 rounded-xl border border-line bg-panel px-3 py-2 text-base font-bold text-ink hover:border-amber disabled:opacity-50"
            >
              <Play aria-hidden size={16} className="text-amber" /> {s.scenario_number}. {SHORT_TITLES[i] ?? s.title}
            </button>
          ))}
          {p.persona === "KEYNOTE_SENTIMENT_B2B" && (
            <button type="button" disabled={p.busy} onClick={p.onKeynote} className="focus-ring inline-flex items-center gap-2 rounded-xl border border-cyan/50 bg-panel px-3 py-2 text-base font-bold text-cyan disabled:opacity-50">
              <Play aria-hidden size={16} /> Keynote line
            </button>
          )}
          <button type="button" onClick={p.onReset} disabled={p.busy} className="focus-ring inline-flex items-center gap-2 rounded-xl px-3 py-2 text-base font-bold text-muted hover:text-ink disabled:opacity-50" title="Start a new show session">
            <RotateCcw aria-hidden size={16} /> New show
          </button>
        </nav>
      </div>
    </header>
  );
}
