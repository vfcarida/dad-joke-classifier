import type { ReactNode } from "react";
import { ArcadeButton, Glyph, PlayTriangle } from "../arcade/Arcade";
import { Headline } from "./common";
import { isEjected, stampFor } from "./VerdictScreen";
import { VERDICT_COLOR, type ShowCopy } from "@/lib/showCopy";
import type { PlayerResult } from "@/lib/turn";

const scoreOf = (r: PlayerResult) => (isEjected(r) ? 0 : r.response.joke_judgement.total_score);

/** Screen 7: two-player arcade comparison after Player 2. */
export function FinalScreen({ copy, results, onPlayAgain, onInspector }: { copy: ShowCopy; results: [PlayerResult, PlayerResult]; onPlayAgain: () => void; onInspector: () => void }) {
  const [p1, p2] = results;
  const s1 = scoreOf(p1);
  const s2 = scoreOf(p2);
  const badge = (mine: number, theirs: number) => (mine >= theirs ? "👑" : "🦗");

  const rows: Array<{ label: string; cell: (r: PlayerResult) => ReactNode }> = [
    { label: "TOTAL SCORE", cell: (r) => <span className="pixel" style={{ fontSize: 56, color: isEjected(r) ? "#FF2E43" : "#FFD147" }}>{isEjected(r) ? "00" : scoreOf(r)}</span> },
    {
      label: "VERDICT",
      cell: (r) => (
        <span className="hud clamp-2" style={{ fontSize: 26, color: VERDICT_COLOR[r.response.joke_judgement.verdict_tag], fontWeight: 700 }}>
          {stampFor(copy, r)}
        </span>
      ),
    },
    { label: "PEAK ROOM dB", cell: (r) => <span className="pixel" style={{ fontSize: 30 }}>{Math.round(r.response.device_payload.peak_db)} dB</span> },
    { label: `${copy.mlPercentLabel} ML %`, cell: (r) => <span className="pixel" style={{ fontSize: 30, color: "#3DE0D0" }}>{r.response.joke_judgement.ml_classification.dad_joke_probability.toFixed(1)}%</span> },
  ];

  return (
    <div className="flex w-full flex-col items-center" style={{ gap: 18 }}>
      <Headline size={60}>{copy.finalHeadline}</Headline>
      <div className="hud" style={{ fontSize: 30, color: "#FF5C6C", letterSpacing: 3 }}>
        {copy.finalSubtitle}
      </div>
      <table className="hud-box" style={{ borderCollapse: "collapse", width: 1500, marginTop: 6 }}>
        <thead>
          <tr>
            <th style={{ width: 380 }} />
            {[
              { n: 1, mine: s1, theirs: s2 },
              { n: 2, mine: s2, theirs: s1 },
            ].map((p) => (
              <th key={p.n} className="pixel" style={{ fontSize: 34, color: "#3DE0D0", padding: "18px 10px", borderBottom: "3px solid #2E225C" }}>
                <Glyph size={44}>{badge(p.mine, p.theirs)}</Glyph> PLAYER {p.n}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label} style={{ borderBottom: "2px solid #2E225C" }}>
              <th scope="row" className="hud text-left" style={{ fontSize: 28, color: "#C9C1EA", padding: "14px 28px", fontWeight: 400 }}>
                {row.label}
              </th>
              <td className="text-center" style={{ padding: "14px 18px" }}>{row.cell(p1)}</td>
              <td className="text-center" style={{ padding: "14px 18px" }}>{row.cell(p2)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex items-center" style={{ gap: 28, marginTop: 14 }}>
        <ArcadeButton primary size="xl" variant="gold" onClick={onPlayAgain} icon={<PlayTriangle size={40} color="#FFF8E7" />}>
          PLAY AGAIN
        </ArcadeButton>
        <ArcadeButton size="lg" icon="⚙" onClick={onInspector}>
          AWS ENGINE
        </ArcadeButton>
      </div>
    </div>
  );
}
