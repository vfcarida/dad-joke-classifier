"use client";

import type { Ref } from "react";
import { ArcadeButton } from "./arcade/Arcade";
import { SEED } from "@/lib/contracts";

const PILL = { padding: "8px 18px", fontSize: 26, borderRadius: 999 } as const;

interface HudBarProps {
  demoOpen: boolean;
  sfxOn: boolean;
  engineLive: boolean;
  onDemoMenu: () => void;
  onInspector: () => void;
  onSfx: () => void;
}

/** Discreet top-right stage controls: demo launcher, AWS engine inspector, SFX toggle. */
export function HudBar({ demoOpen, sfxOn, engineLive, onDemoMenu, onInspector, onSfx }: HudBarProps) {
  return (
    <>
      <ArcadeButton icon="⚡" aria-haspopup="menu" aria-expanded={demoOpen} onClick={onDemoMenu} style={PILL}>
        DEMO 1/2/3
      </ArcadeButton>
      <ArcadeButton icon="⚙" onClick={onInspector} style={PILL} aria-label={`AWS engine inspector (${engineLive ? "live AWS" : "stage safe"})`}>
        AWS ENGINE
        <span aria-hidden className="inline-block rounded-full" style={{ width: 14, height: 14, marginLeft: 12, background: engineLive ? "#3DE0D0" : "#FFD147", verticalAlign: "middle" }} />
      </ArcadeButton>
      <ArcadeButton icon={sfxOn ? "🔊" : "🔇"} onClick={onSfx} aria-pressed={sfxOn} style={PILL}>
        SFX {sfxOn ? "ON" : "OFF"}
      </ArcadeButton>
    </>
  );
}

/** ⚡ quick launcher: the 3 seeded hero scenarios (Scenario 3 = Bedrock Guardrail test), 1 click each. */
export function DemoMenu({ onRun, onClose, rootRef }: { onRun: (index: number) => void; onClose: () => void; rootRef: Ref<HTMLDivElement> }) {
  return (
    <div
      ref={rootRef}
      role="menu"
      aria-label="Demo scenarios"
      className="hud-box animate-screen absolute z-30 flex flex-col rounded-2xl"
      style={{ right: 140, top: 136, width: 960, padding: 20, gap: 12, borderColor: "#FFD147", borderWidth: 3 }}
    >
      {SEED.demo_scenarios.map((scenario, i) => (
        <ArcadeButton
          key={scenario.scenario_number}
          role="menuitem"
          primary={i === 0}
          variant={i === 2 ? "coral" : "dark"}
          onClick={() => onRun(i)}
          style={{ justifyContent: "flex-start", fontSize: 26, padding: "12px 20px", whiteSpace: "normal", textAlign: "left" }}
        >
          DEMO {scenario.scenario_number} · {scenario.title.toUpperCase()}
        </ArcadeButton>
      ))}
      <ArcadeButton role="menuitem" onClick={onClose} style={{ fontSize: 26, padding: "10px 20px" }}>
        CLOSE
      </ArcadeButton>
    </div>
  );
}

export interface Toast {
  id: number;
  tone: "ml" | "info";
  text: string;
}

/** Stage toasts are never red: problems become calm gold stage-safe notes. */
export function Toasts({ toasts, low = false }: { toasts: Toast[]; /** below the Inspector's header */ low?: boolean }) {
  return (
    <div className="pointer-events-none absolute z-50 flex flex-col items-center" style={{ left: "50%", top: low ? 880 : 122, width: 1300, gap: 12, transform: "translateX(-50%)" }} aria-live="polite">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className="animate-screen pixel rounded-2xl text-center"
          style={{
            fontSize: 26,
            padding: "16px 28px",
            color: toast.tone === "ml" ? "#3DE0D0" : "#FFD147",
            background: toast.tone === "ml" ? "rgba(8, 40, 46, 0.96)" : "rgba(40, 30, 6, 0.96)",
            border: `4px solid ${toast.tone === "ml" ? "#3DE0D0" : "#FFD147"}`,
          }}
        >
          {toast.text}
        </div>
      ))}
    </div>
  );
}
