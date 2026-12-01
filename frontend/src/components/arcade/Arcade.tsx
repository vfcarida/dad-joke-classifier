"use client";

import { forwardRef, type ButtonHTMLAttributes, type CSSProperties, type ReactNode } from "react";
import { playSfx } from "@/lib/comedySfx";

type Variant = "coral" | "gold" | "dark" | "cyan";
type Size = "xl" | "lg" | "md";

interface ArcadeButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> {
  variant?: Variant;
  size?: Size;
  /** The screen's primary CTA: focused on mount. */
  primary?: boolean;
  /** Decorative glyph (emoji / arrow), hidden from screen readers. */
  icon?: ReactNode;
  iconAfter?: ReactNode;
  children: ReactNode;
}

const SIZE: Record<Size, { className: string; style: CSSProperties }> = {
  xl: { className: "pixel outline-text", style: { fontSize: 48, padding: "30px 76px" } },
  lg: { className: "pixel outline-text", style: { fontSize: 30, padding: "22px 40px" } },
  md: { className: "hud", style: { fontSize: 30, padding: "14px 26px", fontWeight: 700 } },
};

/** Focusable D-pad arcade button (gold focus ring + scale from globals.css `.nav:focus`). */
export const ArcadeButton = forwardRef<HTMLButtonElement, ArcadeButtonProps>(function ArcadeButton(
  { variant = "dark", size = "md", primary = false, icon, iconAfter, children, className = "", style, onClick, ...rest },
  ref,
) {
  const sized = SIZE[size];
  return (
    <button
      ref={ref}
      type="button"
      data-nav=""
      data-autofocus={primary ? "" : undefined}
      className={`nav btn btn-${variant} ${sized.className} ${className}`}
      style={{ ...sized.style, ...style }}
      onClick={(event) => {
        playSfx("select");
        onClick?.(event);
      }}
      {...rest}
    >
      {icon !== undefined && <Glyph>{icon}</Glyph>}
      <span>{children}</span>
      {iconAfter !== undefined && <Glyph>{iconAfter}</Glyph>}
    </button>
  );
});

/** Decorative emoji / symbol: system emoji font, hidden from assistive tech. */
export function Glyph({ children, size }: { children: ReactNode; size?: number }) {
  return (
    <span aria-hidden style={{ fontFamily: "system-ui, 'Segoe UI Emoji', 'Noto Color Emoji', sans-serif", fontSize: size, textShadow: "none" }}>
      {children}
    </span>
  );
}

/** Pixel play triangle for START / NEXT buttons. */
export function PlayTriangle({ size = 40, color = "#FF5C6C" }: { size?: number; color?: string }) {
  return (
    <svg aria-hidden width={size} height={size} viewBox="0 0 8 8" shapeRendering="crispEdges" style={{ filter: "none" }}>
      <path d="M1 0h2v1h1v1h1v1h1v2h-1v1h-1v1h-1v1h-2z" fill="#000" transform="translate(0.6 0.6)" />
      <path d="M1 0h2v1h1v1h1v1h1v2h-1v1h-1v1h-1v1h-2z" fill={color} />
      <path d="M2 1h1v1h-1z" fill="#F5E8B5" />
    </svg>
  );
}

type PillTone = "cyan" | "gold" | "coral" | "muted" | "alert";
const PILL_TONE: Record<PillTone, { color: string; border: string; background: string }> = {
  cyan: { color: "#3DE0D0", border: "#3DE0D0", background: "rgba(8, 40, 46, 0.92)" },
  gold: { color: "#FFD147", border: "#8A6A12", background: "rgba(8, 5, 24, 0.88)" },
  coral: { color: "#FF5C6C", border: "#7D101E", background: "rgba(8, 5, 24, 0.88)" },
  muted: { color: "#C25563", border: "#2E225C", background: "rgba(8, 5, 24, 0.88)" },
  alert: { color: "#FF2E43", border: "#FF2E43", background: "rgba(43, 8, 18, 0.92)" },
};

/** Dark HUD pill with an optional status dot. */
export function Pill({ tone = "gold", dot, pulse = false, children, size = 28, className = "" }: { tone?: PillTone; dot?: string; pulse?: boolean; children: ReactNode; size?: number; className?: string }) {
  const t = PILL_TONE[tone];
  return (
    <span className={`hud inline-flex items-center rounded-full ${className}`} style={{ gap: 14, padding: "10px 24px", fontSize: size, color: t.color, background: t.background, border: `3px solid ${t.border}` }}>
      {dot && <span className={`inline-block rounded-full ${pulse ? "animate-blink" : ""}`} style={{ width: 18, height: 18, background: dot }} aria-hidden />}
      {children}
    </span>
  );
}

/** 8-bit segmented bar, 0-1. */
export function PixelBar({ value, color, segments = 20, height = 30, dim = "#1A1340" }: { value: number; color: string; segments?: number; height?: number; dim?: string }) {
  const lit = Math.round(Math.max(0, Math.min(1, value)) * segments);
  return (
    <div className="flex" style={{ gap: 4, height }} aria-hidden>
      {Array.from({ length: segments }, (_, i) => (
        <div key={i} className="segment" style={{ background: i < lit ? color : dim, opacity: i < lit ? 1 : 0.9 }} />
      ))}
    </div>
  );
}

/** Static 24-sample room waveform (the telemetry sent to the backend). */
export function MiniWave({ samples, color = "#FF5C6C", height = 70 }: { samples: number[]; color?: string; height?: number }) {
  return (
    <div className="flex items-center" style={{ gap: 6, height }} aria-hidden>
      {samples.map((v, i) => (
        <div key={i} style={{ width: 12, height, background: color, borderRadius: 6, transform: `scaleY(${Math.max(0.08, Math.min(1, v))})` }} />
      ))}
    </div>
  );
}

/** Section header used inside HUD boxes. */
export function Label({ children, color = "#3DE0D0", size = 28 }: { children: ReactNode; color?: string; size?: number }) {
  return (
    <div className="hud" style={{ color, fontSize: size, letterSpacing: 2 }}>
      {children}
    </div>
  );
}
