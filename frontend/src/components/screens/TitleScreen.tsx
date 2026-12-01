import { ArcadeButton, PlayTriangle } from "../arcade/Arcade";
import type { ShowCopy } from "@/lib/showCopy";

/** Screen 1: attract screen with the stacked GET IT? GET IT?! logo. */
export function TitleScreen({ copy, onStart }: { copy: ShowCopy; onStart: () => void }) {
  return (
    <>
      <Marquee text={copy.marquee} />
      <div className="flex flex-col items-center" style={{ marginTop: 34 }}>
        <div className="pixel pixel-xl" style={{ fontSize: 150, lineHeight: 1.1, color: "#FFD147", transform: "translateX(-60px)" }}>
          {copy.logo[0]}
        </div>
        <div className="pixel pixel-xl" style={{ fontSize: 150, lineHeight: 1.1, color: "#FF5C6C", transform: "translateX(70px)" }}>
          {copy.logo[1]}
        </div>
      </div>
      <div className="hud-box hud rounded-xl" style={{ marginTop: 34, fontSize: 36, padding: "12px 48px", letterSpacing: 4, color: "#FFF8E7" }}>
        {copy.subtitle}
      </div>
      <ArcadeButton
        primary
        size="xl"
        variant="dark"
        onClick={onStart}
        icon={<PlayTriangle size={44} />}
        style={{ marginTop: 44, textShadow: "4px 4px 0 #FF5C6C, 7px 7px 0 #000", border: "4px solid #FF5C6C" }}
      >
        START
      </ArcadeButton>
      <footer className="hud mt-auto flex flex-col items-center" style={{ gap: 8, fontSize: 26 }}>
        <div className="hud-box rounded-lg" style={{ padding: "6px 26px", color: "#FFF8E7", letterSpacing: 2 }}>
          {copy.footer}
        </div>
        <div style={{ color: "#3DE0D0", letterSpacing: 2 }}>{copy.poweredBy}</div>
      </footer>
    </>
  );
}

function Marquee({ text }: { text: string }) {
  const bulbs = (side: string) => (
    <div className="flex" style={{ gap: 10 }} aria-hidden>
      {Array.from({ length: 4 }, (_, i) => (
        <span key={`${side}${i}`} className={i % 2 === 0 ? "bulbs-a" : "bulbs-b"} style={{ width: 14, height: 14, background: "#FFD147", display: "inline-block" }} />
      ))}
    </div>
  );
  return (
    <div className="hud-box flex items-center rounded-xl" style={{ gap: 26, padding: "14px 30px", borderColor: "#3DE0D0", borderWidth: 3 }}>
      {bulbs("l")}
      <span className="hud" style={{ fontSize: 36, color: "#3DE0D0", letterSpacing: 4, fontWeight: 700 }}>
        {text}
      </span>
      {bulbs("r")}
    </div>
  );
}
