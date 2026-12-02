import { ArcadeButton, Glyph, Label, MiniWave, Pill, PixelBar, PlayTriangle } from "../arcade/Arcade";
import { HUMOR_CLASSES, type CrowdVote, type HumorClass } from "@/lib/contracts";
import { isReplay } from "@/lib/format";
import { VERDICT_COLOR, type ShowCopy } from "@/lib/showCopy";
import type { PlayerNumber, PlayerResult } from "@/lib/turn";

export const CLASS_COLOR: Record<HumorClass, string> = {
  CERTIFIED_DAD_PUN: "#FFD147",
  GROAN_WORDPLAY: "#3DE0D0",
  AWS_CLOUD_DAD_JOKE: "#FF5C6C",
  OBSERVATIONAL_STANDUP: "#C79BFF",
  NON_JOKE_ANTI_JOKE: "#8E86B8",
};

export type VoteStatus = "idle" | "sending" | "done";

/** First one or two sentences: the 10-foot screen shows a punchline, not a wall of text. */
export function punchy(text: string, max = 210): string {
  const sentences = text.match(/[^.!?]+[.!?]+["”’']?\s*/g) ?? [text];
  let out = "";
  for (const sentence of sentences.slice(0, 2)) {
    if (out && (out + sentence).length > max) break;
    out += sentence;
  }
  out = out.trim() || text;
  return out.length > max ? `${out.slice(0, max - 1).trimEnd()}…` : out;
}

/** True when this verdict was ejected (real Bedrock Guardrail or the local heckler list). */
export function isEjected(result: PlayerResult): boolean {
  return result.response.joke_judgement.verdict_tag === "HOOKED_OFF_STAGE";
}

export function stampFor(copy: ShowCopy, result: PlayerResult): string {
  const { joke_judgement: j, aws_telemetry: t } = result.response;
  if (j.verdict_tag !== "HOOKED_OFF_STAGE") return copy.verdictStamps[j.verdict_tag];
  return t.guardrail_status === "INTERVENED" ? copy.guardrailHeadline : copy.localBouncerHeadline;
}

interface VerdictProps {
  copy: ShowCopy;
  player: PlayerNumber;
  result: PlayerResult;
  isLast: boolean;
  queuedDemo: string | null;
  vote: VoteStatus;
  onNext: () => void;
  onVote: (vote: CrowdVote) => void;
  onInspector: () => void;
}

/** Screen 6: verdict stamp, score + roast (left) and the live Bedrock ML classifier card (right). */
export function VerdictScreen({ copy, player, result, isLast, queuedDemo, vote, onNext, onVote, onInspector }: VerdictProps) {
  const { joke_judgement: j, aws_telemetry: t, device_payload: d } = result.response;
  const ml = j.ml_classification;
  const ejected = isEjected(result);
  const replay = isReplay(t);
  const voteBlocked = ejected || replay || vote !== "idle";
  const stamp = stampFor(copy, result);
  // The left column always fits: the more extras (upgrade, memory note), the tighter each text block.
  const extras = (j.upgraded_punchline ? 1 : 0) + (j.memory_callback_note ? 1 : 0);
  const roastLines = extras === 0 ? 5 : extras === 1 ? 3 : 2;

  return (
    <div className="flex h-full w-full flex-col" style={{ gap: 18 }}>
      {/* ---------------- verdict banner */}
      <div className="flex items-center justify-between" style={{ minHeight: 44 }}>
        <div className="hud" style={{ color: "#3DE0D0", fontSize: 34, letterSpacing: 4, fontWeight: 700 }}>
          PLAYER {player} OF 2 VERDICT
        </div>
        <div className="flex" style={{ gap: 14 }}>
          {queuedDemo && (
            <Pill tone="gold" size={26}>
              NEXT UP: {queuedDemo}
            </Pill>
          )}
          {d.input_source === "BEE_FRONTIER" && (
            <Pill tone="cyan" size={26}>
              <Glyph>🐝</Glyph> HEARD BY BEE FRONTIER
            </Pill>
          )}
          {replay && (
            <Pill tone="gold" size={26}>
              STAGE-SAFE REPLAY
            </Pill>
          )}
        </div>
      </div>
      {ejected ? (
        <div className="animate-alert pixel rounded-2xl text-center" style={{ fontSize: 30, color: "#FFF8E7", background: "#5A0712", border: "5px solid #FF2E43", padding: "26px 20px" }} role="alert">
          {stamp}
        </div>
      ) : (
        <div className="flex justify-center" style={{ height: 96 }}>
          <div className="animate-stamp pixel rounded-2xl" style={{ fontSize: 50, color: VERDICT_COLOR[j.verdict_tag], border: `6px solid ${VERDICT_COLOR[j.verdict_tag]}`, padding: "12px 36px", background: "rgba(8,5,24,0.88)" }}>
            {stamp}
          </div>
        </div>
      )}

      {/* ---------------- two columns */}
      <div className="flex min-h-0 flex-1" style={{ gap: 28 }}>
        <section className="flex min-w-0 flex-col overflow-hidden [&>*]:shrink-0" style={{ width: "46%", gap: 14 }} aria-label="Score and roast">
          <div className="flex items-end justify-between" style={{ gap: 20 }}>
            <div className="pixel whitespace-nowrap" style={{ fontSize: 96, lineHeight: 1, color: ejected ? "#FF2E43" : "#FFD147" }}>
              {ejected ? "00" : String(j.total_score).padStart(2, "0")}
              <span style={{ fontSize: 38, color: ejected ? "#FF2E43" : "#FFF8E7" }}> / {ejected ? "BANNED" : "100"}</span>
            </div>
            {!ejected && (
              <Label color="#FFD147" size={26}>
                {copy.scoreUnit}
              </Label>
            )}
          </div>
          <div className="flex flex-wrap" style={{ gap: 12 }}>
            <Pill tone="gold" size={26}>
              TEXT WIT: {j.text_wit_score}/50
            </Pill>
            <Pill tone="cyan" size={26}>
              ROOM SOUND: {j.room_acoustic_score}/50
            </Pill>
          </div>
          <p className={`term m-0 ${extras === 2 ? "truncate" : "clamp-2"}`} style={{ fontSize: 34, color: "#C9C1EA" }}>
            “{j.joke_text}”
          </p>
          <div className="hud-box rounded-2xl" style={{ padding: "14px 20px", borderColor: "#FF5C6C" }}>
            <Label color="#FF5C6C" size={26}>
              {ejected ? "THE BOUNCER SAYS" : "CLAUDE SONNET 4.6 ROAST"}
            </Label>
            <p className={`term m-0 clamp-${roastLines}`} style={{ fontSize: 36, color: "#FFF8E7", marginTop: 4 }}>
              {punchy(j.standup_roast, roastLines * 60)}
            </p>
          </div>
          {j.upgraded_punchline && (
            <div>
              <Label color="#FFD147" size={26}>
                AI UPGRADED PUNCHLINE
              </Label>
              <p className="term clamp-2 m-0" style={{ fontSize: 34, color: "#FFE07D" }}>
                {j.upgraded_punchline}
              </p>
            </div>
          )}
          {j.memory_callback_note && (
            <div className="hud-box rounded-2xl" style={{ borderColor: "#3DE0D0", padding: "8px 18px" }}>
              <p className={`term m-0 ${extras === 2 ? "truncate" : "clamp-2"}`} style={{ fontSize: 32, color: "#3DE0D0" }}>
                <Glyph>🧠</Glyph> AGENTCORE MEMORY: {j.memory_callback_note}
              </p>
            </div>
          )}
        </section>

        <section className="hud-box flex min-w-0 flex-1 flex-col rounded-3xl" style={{ padding: "20px 28px", gap: 12, borderWidth: 3 }} aria-label="Bedrock ML classifier">
          <div className="flex items-baseline justify-between">
            <span className="pixel" style={{ fontSize: 26, color: "#3DE0D0" }}>
              BEDROCK ML CLASSIFIER
            </span>
            <span className="hud" style={{ fontSize: 26, color: "#C9C1EA" }}>
              {ml.vector_dimensions}-DIM
            </span>
          </div>
          <div className="pixel" style={{ fontSize: 36, color: "#FFD147" }}>
            {ml.dad_joke_probability.toFixed(1)}% {copy.mlPercentLabel}
          </div>
          <div className="flex flex-col" style={{ gap: 10 }}>
            {HUMOR_CLASSES.map((humorClass) => {
              const p = ml.class_probabilities[humorClass];
              const top = humorClass === ml.predicted_class;
              return (
                <div key={humorClass} className="flex items-center" style={{ gap: 14 }}>
                  <span className="hud shrink-0" style={{ width: 22, fontSize: 26, color: "#FFD147" }} aria-hidden>
                    {top ? "▶" : ""}
                  </span>
                  <span className="hud shrink-0 truncate" style={{ width: 330, fontSize: 26, color: top ? "#FFF8E7" : "#C9C1EA", fontWeight: top ? 700 : 400 }}>
                    {copy.classLabels[humorClass]}
                  </span>
                  <div className="min-w-0 flex-1">
                    <PixelBar value={p} color={CLASS_COLOR[humorClass]} segments={18} height={28} />
                  </div>
                  <span className="pixel shrink-0 text-right" style={{ width: 150, fontSize: 26, color: CLASS_COLOR[humorClass] }}>
                    {(p * 100).toFixed(1)}%
                  </span>
                </div>
              );
            })}
          </div>
          <div className="flex" style={{ gap: 20, marginTop: 6 }}>
            <div className="flex min-w-0 flex-1 flex-col" style={{ gap: 6 }}>
              <Label color={ml.is_cliche_repeat ? "#FF5C6C" : "#3DE0D0"} size={26}>
                k-NN CLICHE: {ml.cliche_similarity.toFixed(1)}%
              </Label>
              <PixelBar value={ml.cliche_similarity / 100} color={ml.is_cliche_repeat ? "#FF5C6C" : "#3DE0D0"} segments={14} height={22} />
              <p className="term m-0 truncate" style={{ fontSize: 30, color: "#C9C1EA" }}>
                {ml.is_cliche_repeat && <span className="animate-blink" style={{ color: "#FF5C6C" }}>REPEAT! </span>}
                NEAREST: “{ml.nearest_known_joke}”
              </p>
            </div>
            <div className="flex shrink-0 flex-col items-start" style={{ gap: 6 }}>
              <Label color="#FF5C6C" size={26}>
                ROOM AUDIO
              </Label>
              <MiniWave samples={d.waveform_samples} height={46} />
              <span className="hud" style={{ fontSize: 26, color: "#FFF8E7" }}>
                {Math.round(d.peak_db)} dB · {d.awkward_silence_seconds.toFixed(1)}s
              </span>
            </div>
          </div>
        </section>
      </div>

      {/* ---------------- D-pad action bar */}
      <div className="flex items-center justify-center" style={{ gap: 20 }}>
        <ArcadeButton primary size="lg" variant="gold" onClick={onNext} iconAfter={<PlayTriangle size={30} color="#FFF8E7" />}>
          {isLast ? "FINAL RESULTS" : "NEXT PLAYER"}
        </ArcadeButton>
        <ArcadeButton variant="cyan" icon="👍" disabled={voteBlocked} onClick={() => onVote("DAD_APPROVED")} aria-label={`${copy.approve}: teach the model`}>
          {vote === "sending" ? "TEACHING..." : copy.approve}
        </ArcadeButton>
        <ArcadeButton variant="cyan" icon="👎" disabled={voteBlocked} onClick={() => onVote("NOT_A_DAD_JOKE")} aria-label={`${copy.reject}: teach the model`}>
          {copy.reject}
        </ArcadeButton>
        <ArcadeButton icon="⚙" onClick={onInspector}>
          AWS ML ENGINE
        </ArcadeButton>
      </div>
    </div>
  );
}
