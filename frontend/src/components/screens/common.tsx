import type { ReactNode } from "react";
import { WaveBars, type BarSampler } from "../arcade/WaveBars";
import type { PlayerNumber } from "@/lib/turn";

/** Cyan "PLAYER 1 OF 2" header. */
export function PlayerHeader({ player, suffix }: { player: PlayerNumber; suffix?: string }) {
  return (
    <div className="hud" style={{ color: "#3DE0D0", fontSize: 36, letterSpacing: 4, fontWeight: 700 }}>
      PLAYER {player} OF 2{suffix ? ` · ${suffix}` : ""}
    </div>
  );
}

/** Big gold pixel headline with the hard black drop shadow. */
export function Headline({ children, size = 64, color = "#FFD147" }: { children: ReactNode; size?: number; color?: string }) {
  return (
    <h1 className="pixel m-0 text-center" style={{ fontSize: size, color }}>
      {children}
    </h1>
  );
}

/** Dark translucent box holding the 32-bar meter. */
export function WaveBox({ sampler, colors, idleColor }: { sampler: BarSampler | null; colors?: [string, string]; idleColor?: string }) {
  return (
    <div className="hud-box flex items-center justify-center rounded-3xl" style={{ width: 1180, height: 200, padding: "0 30px" }}>
      <WaveBars sampler={sampler} colors={colors} idleColor={idleColor} />
    </div>
  );
}

/** Dark strip for instructions and subtitles. */
export function Strip({ children, size = 30, color = "#FFF8E7" }: { children: ReactNode; size?: number; color?: string }) {
  return (
    <div className="hud-box hud rounded-2xl text-center" style={{ fontSize: size, color, padding: "10px 40px", letterSpacing: 2 }}>
      {children}
    </div>
  );
}
