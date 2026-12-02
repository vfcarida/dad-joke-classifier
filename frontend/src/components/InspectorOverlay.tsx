"use client";

import { useState, type ReactNode, type Ref } from "react";
import { ArcadeButton, Label, PixelBar } from "./arcade/Arcade";
import { CLASS_COLOR } from "./screens/VerdictScreen";
import { API_URL, MCP_DISPLAY_URL, type EngineMode } from "@/lib/api";
import { HUMOR_CLASSES, SCORING_RULES, type AgentInvocationResponse, type BeeUtterance, type PersonaMode, type ToolName } from "@/lib/contracts";
import { guardrailVerdict, isReplay, modelName } from "@/lib/format";
import { SCALE_PATH, type ShowCopy } from "@/lib/showCopy";
import type { Connection } from "@/lib/useStageState";

type Tab = "ml" | "pipeline" | "tools" | "scale" | "arch";
const TABS: Array<{ id: Tab; label: string }> = [
  { id: "ml", label: "ML ENGINE" },
  { id: "pipeline", label: "AGENT PIPELINE" },
  { id: "tools", label: "STRANDS TOOLS" },
  { id: "scale", label: "B2B & SCALE" },
  { id: "arch", label: "ARCHITECTURE" },
];
const NOVA_LITE = "us.amazon.nova-2-lite-v1:0";

interface InspectorProps {
  copy: ShowCopy;
  persona: PersonaMode;
  response: AgentInvocationResponse;
  /** true while no turn has been judged: the seeded Scenario 1 verdict is shown. */
  preview: boolean;
  mode: EngineMode;
  connection: Connection;
  beeLog: BeeUtterance[];
  centroidVersion: number;
  onMode: (mode: EngineMode) => void;
  onPersona: (persona: PersonaMode) => void;
  onClose: () => void;
  rootRef: Ref<HTMLDivElement>;
}

/** Screen 6B: retro CRT overlay with the live Bedrock ML + agent telemetry for the latest turn. */
export function InspectorOverlay(props: InspectorProps) {
  const { response, preview, mode, connection, centroidVersion } = props;
  const [tab, setTab] = useState<Tab>("ml");
  const t = response.aws_telemetry;

  return (
    <div className="absolute inset-0 z-40" style={{ background: "rgba(3, 2, 10, 0.78)" }}>
      <div
        ref={props.rootRef}
        role="dialog"
        aria-modal="true"
        aria-label="AWS Live ML and Engine Inspector"
        className="animate-screen absolute flex flex-col rounded-3xl"
        style={{
          left: 130,
          right: 130,
          top: 72,
          bottom: 66,
          padding: "22px 34px",
          gap: 16,
          background: "repeating-linear-gradient(0deg, #060b12 0 3px, #08111a 3px 6px)",
          border: "5px solid #3DE0D0",
          boxShadow: "0 0 0 6px #0b2b33",
        }}
      >
        <header className="flex items-center justify-between" style={{ gap: 20 }}>
          <h2 className="pixel m-0 whitespace-nowrap" style={{ fontSize: 30, color: "#3DE0D0" }}>
            AWS LIVE ML & ENGINE INSPECTOR
          </h2>
          <ArcadeButton primary variant="coral" onClick={props.onClose} style={{ padding: "8px 18px", fontSize: 26 }}>
            CLOSE ✕
          </ArcadeButton>
        </header>
        <div className="flex items-center" style={{ gap: 20 }}>
          <span className="hud" style={{ fontSize: 26, color: connection === "live" ? "#3DE0D0" : "#FFD147" }}>
            BRIDGE {connection === "live" ? "LIVE" : connection === "offline" ? "OFFLINE" : "CONNECTING"} · CENTROID v{centroidVersion}
          </span>
          {(preview || isReplay(t)) && (
            <span className="hud" style={{ fontSize: 26, color: "#FFD147" }}>
              · {preview ? "DEMO PREVIEW, NO TURN JUDGED YET" : "STAGE-SAFE REPLAY"}
            </span>
          )}
          <div className="ml-auto flex items-center" role="radiogroup" aria-label="Engine mode" style={{ gap: 8 }}>
            <span className="hud" style={{ fontSize: 26, color: "#6FA9A3" }}>
              ENGINE:
            </span>
            {(["live", "stage-safe"] as const).map((m) => (
              <ArcadeButton key={m} variant={mode === m ? "cyan" : "dark"} role="radio" aria-checked={mode === m} onClick={() => props.onMode(m)} style={{ padding: "6px 16px", fontSize: 26 }}>
                {m === "live" ? "LIVE AWS" : "STAGE SAFE"}
              </ArcadeButton>
            ))}
          </div>
        </div>
        <nav className="flex items-center" style={{ gap: 10 }} role="tablist" aria-label="Inspector sections">
          {TABS.map((item) => (
            <ArcadeButton
              key={item.id}
              role="tab"
              aria-selected={tab === item.id}
              variant={tab === item.id ? "cyan" : "dark"}
              onClick={() => setTab(item.id)}
              onFocus={() => setTab(item.id)}
              style={{ padding: "8px 18px", fontSize: 26 }}
            >
              {item.label}
            </ArcadeButton>
          ))}
        </nav>
        <div className="min-h-0 flex-1" role="tabpanel">
          {tab === "ml" && <MlTab {...props} />}
          {tab === "pipeline" && <PipelineTab {...props} />}
          {tab === "tools" && <ToolsTab response={response} />}
          {tab === "scale" && <ScaleTab {...props} />}
          {tab === "arch" && <ArchitectureTab />}
        </div>
      </div>
    </div>
  );
}

function Row({ k, children, color = "#FFF8E7" }: { k: string; children: ReactNode; color?: string }) {
  return (
    <div className="flex" style={{ gap: 16 }}>
      <span className="hud shrink-0" style={{ width: 330, fontSize: 26, color: "#6FA9A3" }}>
        {k}
      </span>
      <span className="term min-w-0 break-words" style={{ fontSize: 32, color }}>
        {children}
      </span>
    </div>
  );
}

function MlTab({ response, copy, centroidVersion }: InspectorProps) {
  const ml = response.joke_judgement.ml_classification;
  return (
    <div className="grid h-full" style={{ gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)", gap: 34 }}>
      <div className="flex flex-col" style={{ gap: 12 }}>
        <Label>BEDROCK ML VECTOR ENGINE</Label>
        <Row k="EMBEDDING MODEL">{ml.embedding_model_id}</Row>
        <Row k="VECTOR DIMENSIONS">{ml.vector_dimensions}-dim · CLASSIFICATION</Row>
        <Row k="PREDICTED CLASS" color="#FFD147">
          {ml.predicted_class}
        </Row>
        <Row k="DAD-JOKE PROBABILITY">{ml.dad_joke_probability.toFixed(1)}%</Row>
        <Row k="k-NN CLICHE (k=3)" color={ml.is_cliche_repeat ? "#FF5C6C" : "#3DE0D0"}>
          {ml.cliche_similarity.toFixed(1)}% {ml.is_cliche_repeat ? "· REPEAT FLAGGED" : "· ORIGINAL"}
        </Row>
        <Row k="NEAREST MATCH">“{ml.nearest_known_joke}”</Row>
        <Row k="ONLINE CENTROID" color="#3DE0D0">
          v{centroidVersion}
        </Row>
        <Row k="ACOUSTIC FEATURE SCORE">{ml.acoustic_feature_score}/50</Row>
      </div>
      <div className="flex flex-col" style={{ gap: 14 }}>
        <Label>COSINE → SOFTMAX (T = {SCORING_RULES.ml.softmax_temperature}) OVER 5 CENTROIDS</Label>
        {HUMOR_CLASSES.map((humorClass) => {
          const p = ml.class_probabilities[humorClass];
          return (
            <div key={humorClass} className="flex flex-col" style={{ gap: 6 }}>
              <div className="flex justify-between">
                <span className="hud" style={{ fontSize: 26, color: humorClass === ml.predicted_class ? "#FFF8E7" : "#C9C1EA" }}>
                  {copy.classLabels[humorClass]} <span style={{ color: "#6FA9A3" }}>({humorClass})</span>
                </span>
                <span className="term" style={{ fontSize: 32, color: CLASS_COLOR[humorClass] }}>
                  p = {p.toFixed(4)}
                </span>
              </div>
              <PixelBar value={p} color={CLASS_COLOR[humorClass]} segments={30} height={18} />
            </div>
          );
        })}
      </div>
    </div>
  );
}

function PipelineTab({ response, beeLog }: InspectorProps) {
  const t = response.aws_telemetry;
  const guard = guardrailVerdict(t, response.joke_judgement.verdict_tag);
  const latency: Array<[string, number]> = [
    ["EMBEDDING", t.latency_ms.embedding],
    ["NOVA 2 LITE", t.latency_ms.nova_lite],
    ["CLAUDE SONNET 4.6", t.latency_ms.claude_sonnet],
    ["MEMORY", t.latency_ms.memory],
  ];
  const max = Math.max(1, ...latency.map(([, ms]) => ms));
  return (
    <div className="grid h-full" style={{ gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)", gap: 34 }}>
      <div className="flex flex-col" style={{ gap: 12 }}>
        <Label>MULTI-MODEL AGENTIC PIPELINE</Label>
        <Row k="PUN DISSECTION">{NOVA_LITE}</Row>
        <Row k="NARRATIVE MODEL" color="#FFD147">
          {t.llm_model_id}
        </Row>
        <Row k="ROUTING">
          <span className="clamp-3">{t.routing_reason}</span>
        </Row>
        <Label>LATENCY · TOTAL {t.latency_ms.total} ms</Label>
        {latency.map(([name, ms]) => (
          <div key={name} className="flex items-center" style={{ gap: 14 }}>
            <span className="hud shrink-0" style={{ width: 300, fontSize: 26, color: "#C9C1EA" }}>
              {name}
            </span>
            <div className="flex-1">
              <PixelBar value={ms / max} color="#3DE0D0" segments={24} height={18} />
            </div>
            <span className="term shrink-0 text-right" style={{ width: 130, fontSize: 32 }}>
              {ms} ms
            </span>
          </div>
        ))}
      </div>
      <div className="flex flex-col" style={{ gap: 12 }}>
        <Label>MEMORY · GUARDRAIL · SERVICES</Label>
        <Row k="AGENTCORE MEMORY" color="#C79BFF">
          {t.memory_provider} · {t.memory_hits} {t.memory_hits === 1 ? "HIT" : "HITS"}
        </Row>
        <Row k="BEDROCK GUARDRAIL" color={guard.tone === "bad" ? "#FF2E43" : guard.tone === "good" ? "#3DE0D0" : "#FFD147"}>
          {guard.label}
        </Row>
        <Row k="AWS SERVICES">{t.aws_services_used.join(" · ") || "NONE"}</Row>
        <Row k="FALLBACKS" color={t.fallback_used.length ? "#FFD147" : "#3DE0D0"}>
          {t.fallback_used.length ? t.fallback_used.join(" · ") : "NONE (ALL LIVE)"}
        </Row>
        <Row k="EMBEDDINGS">{modelName(t.embedding_model_id)}</Row>
        <Row k="ENDPOINTS">
          backend {API_URL} · bridge {MCP_DISPLAY_URL}
        </Row>
        <Label>BEE FRONTIER · MCP EVENT LOG</Label>
        {beeLog.length === 0 ? (
          <span className="term" style={{ fontSize: 30, color: "#C9C1EA" }}>
            NO BEE UTTERANCES YET THIS SHOW
          </span>
        ) : (
          beeLog.slice(0, 3).map((bee) => (
            <p key={bee.utterance_id} className="term m-0 truncate" style={{ fontSize: 30, color: "#C9C1EA" }}>
              <span style={{ color: "#3DE0D0" }}>{bee.received_at.slice(11, 19)}</span> {bee.speaker}: “{bee.utterance_text}”
            </p>
          ))
        )}
      </div>
    </div>
  );
}

function toolOutput(response: AgentInvocationResponse, tool: ToolName): unknown {
  const j = response.joke_judgement;
  const t = response.aws_telemetry;
  const d = response.device_payload;
  switch (tool) {
    case "get_comedian_profile_and_history":
      return { comedian_name: j.comedian_name, memory_provider: t.memory_provider, memory_hits: t.memory_hits, memory_callback_note: j.memory_callback_note };
    case "run_bedrock_ml_dad_joke_classifier":
      return { ...j.ml_classification, room_acoustic_score: j.room_acoustic_score };
    case "log_comedy_leaderboard_and_metrics":
      return { total_score: j.total_score, verdict_tag: j.verdict_tag, leaderboard: j.leaderboard.slice(0, 3) };
    case "dispatch_firetv_broadcast_update":
      return { joke_id: d.joke_id, stage_status: d.stage_status, headline: d.headline, total_score: d.total_score, sfx_cue: d.sfx_cue, spotlight_color: d.spotlight_color };
  }
}

const TOOL_ORDER: ToolName[] = ["get_comedian_profile_and_history", "run_bedrock_ml_dad_joke_classifier", "log_comedy_leaderboard_and_metrics", "dispatch_firetv_broadcast_update"];

function ToolsTab({ response }: { response: AgentInvocationResponse }) {
  const [open, setOpen] = useState<ToolName>("run_bedrock_ml_dad_joke_classifier");
  const invoked = response.aws_telemetry.tools_invoked;
  return (
    <div className="grid h-full" style={{ gridTemplateColumns: "640px minmax(0, 1fr)", gap: 30 }}>
      <div className="flex flex-col" style={{ gap: 12 }}>
        <Label>4 FORCED STRANDS @tool CALLS, IN ORDER</Label>
        {TOOL_ORDER.map((tool, i) => {
          const ran = invoked.includes(tool);
          return (
            <ArcadeButton key={tool} variant={open === tool ? "cyan" : "dark"} aria-expanded={open === tool} onClick={() => setOpen(tool)} onFocus={() => setOpen(tool)} style={{ justifyContent: "flex-start", fontSize: 26, padding: "10px 16px", whiteSpace: "normal", textAlign: "left", overflowWrap: "anywhere", minWidth: 0 }}>
              {i + 1}. {tool} {ran ? "✓" : "· NOT RUN"}
            </ArcadeButton>
          );
        })}
        <span className="term" style={{ fontSize: 30, color: "#C9C1EA" }}>
          {invoked.length ? `${invoked.length} of 4 tools ran this turn.` : "Stage-safe replay: no tools ran."}
        </span>
      </div>
      <div className="flex min-w-0 flex-col" style={{ gap: 8 }}>
        <Label>OUTPUT · {open} (FROM THIS TURN'S RESPONSE)</Label>
        <pre className="term m-0 overflow-hidden rounded-xl" style={{ fontSize: 28, lineHeight: 1.1, color: "#9FF5E9", background: "rgba(0,0,0,0.45)", padding: 16, maxHeight: 560, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
          {JSON.stringify(toolOutput(response, open), null, 2)}
        </pre>
      </div>
    </div>
  );
}

function ScaleTab({ persona, onPersona }: InspectorProps) {
  const keynote = persona === "KEYNOTE_SENTIMENT_B2B";
  return (
    <div className="flex h-full flex-col" style={{ gap: 18 }}>
      <div className="flex items-center" style={{ gap: 24 }}>
        <ArcadeButton variant="gold" size="lg" onClick={() => onPersona(keynote ? "DAD_JOKE_CLUB" : "KEYNOTE_SENTIMENT_B2B")} style={{ fontSize: 26 }}>
          {keynote ? "SWITCH BACK TO DAD JOKE CLUB VIEW" : "SWITCH TO B2B KEYNOTE SENTIMENT VIEW"}
        </ArcadeButton>
        <p className="term m-0" style={{ fontSize: 32, color: "#C9C1EA" }}>
          Same Bee stream, room acoustics, Bedrock embedding classifier and AgentCore agent. Only the persona config changes.
        </p>
      </div>
      <Label>ZERO-REWRITE ENTERPRISE SCALE PATH</Label>
      <div className="grid" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 18 }}>
        {SCALE_PATH.map((card) => (
          <div key={card.service} className="rounded-xl" style={{ border: "3px solid #2E5C5A", padding: "12px 16px", background: "rgba(0,0,0,0.35)" }}>
            <div className="hud" style={{ fontSize: 28, color: "#FFD147", fontWeight: 700 }}>
              {card.service}
            </div>
            <p className="term m-0" style={{ fontSize: 28, color: "#6FA9A3" }}>
              TODAY: {card.today}
            </p>
            <p className="term m-0" style={{ fontSize: 30, color: "#FFF8E7" }}>
              {card.scale}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}

function ArchitectureTab() {
  return (
    <div className="flex h-full items-center justify-center">
      {/* eslint-disable-next-line @next/next/no-img-element -- static SVG from /public, crisp at any scale */}
      <img src="/architecture-diagram.svg" alt="Dad Joke Classifier AWS architecture diagram" width={1920} height={1080} style={{ height: "100%", width: "auto", maxWidth: "100%", borderRadius: 12, border: "3px solid #2E5C5A" }} />
    </div>
  );
}
