"use client";

import { useEffect, useState, type ReactNode, type Ref } from "react";

import { Backdrop } from "./stage/Backdrop";

/** Content stays inside the curtains and the 5% overscan safe area (96 x 54 px at 1080p). */
export const SAFE = { left: 140, right: 140, top: 62, bottom: 58 } as const;

interface StageShellProps {
  children: ReactNode;
  /** "full" = big glowing ON AIR badge (title screen); "compact" on inner screens. */
  onAir?: "full" | "compact";
  /** Top-right HUD pills. */
  hud?: ReactNode;
  /** Flashing crimson wash for a guardrail ejection. */
  alert?: boolean;
  /** Toasts and modal overlays, drawn above the screen. */
  overlay?: ReactNode;
  /** The screen body (where the primary CTA lives). */
  screenRef?: Ref<HTMLElement>;
  /** The whole 1920x1080 stage: the D-pad scope when no overlay is open (HUD + screen). */
  stageRef?: Ref<HTMLDivElement>;
  screenKey: string;
}

/**
 * The 1987 garage game-show stage, shared by all 7 screens. A fixed 1920x1080 canvas is scaled
 * with a CSS transform to fit any 16:9 viewport (Silk's CSS viewport and pixel ratio vary).
 */
export function StageShell({ children, onAir = "compact", hud, alert = false, overlay, screenRef, stageRef, screenKey }: StageShellProps) {
  const [scale, setScale] = useState<number | null>(null);
  useEffect(() => {
    const fit = () => setScale(Math.min(window.innerWidth / 1920, window.innerHeight / 1080));
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);

  return (
    <div className="fixed inset-0 overflow-hidden bg-black">
      <div
        ref={stageRef}
        className="absolute left-1/2 top-1/2 overflow-hidden"
        style={{
          width: 1920,
          height: 1080,
          transform: `translate(-50%, -50%) scale(${scale ?? 1})`,
          opacity: scale === null ? 0 : 1,
          transition: "opacity 240ms ease-out",
        }}
      >
        <Backdrop />
        {alert && <div className="animate-wash pointer-events-none absolute inset-0" style={{ background: "rgba(255,46,67,0.16)" }} aria-hidden />}
        <div className="absolute flex items-start justify-between" style={{ left: SAFE.left, right: SAFE.right, top: SAFE.top + 6 }}>
          <OnAirBadge size={onAir} />
          <div className="flex items-center gap-4">{hud}</div>
        </div>
        <main
          key={screenKey}
          ref={screenRef}
          className="animate-screen absolute flex flex-col items-center"
          style={{ left: SAFE.left, right: SAFE.right, top: SAFE.top + 78, bottom: SAFE.bottom }}
        >
          {children}
        </main>
        {overlay}
      </div>
    </div>
  );
}

function OnAirBadge({ size }: { size: "full" | "compact" }) {
  const full = size === "full";
  return (
    <div className="relative" role="img" aria-label="On air">
      <div
        className="animate-pulse-slow absolute rounded-full"
        style={{ inset: full ? -10 : -6, border: `${full ? 4 : 3}px solid rgba(255,71,87,0.45)` }}
        aria-hidden
      />
      <div
        className="pixel flex items-center rounded-full"
        style={{
          gap: full ? 16 : 12,
          padding: full ? "14px 28px" : "8px 20px",
          fontSize: full ? 30 : 26,
          color: "#FF4757",
          background: "#2B0812",
          border: `${full ? 4 : 3}px solid #FF4757`,
          textShadow: "3px 3px 0 #000",
        }}
      >
        <span className="animate-blink inline-block rounded-full" style={{ width: full ? 22 : 16, height: full ? 22 : 16, background: "#FF4757" }} aria-hidden />
        ON AIR
      </div>
    </div>
  );
}
