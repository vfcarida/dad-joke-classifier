import { Brain, MessageSquareQuote, Radio, Sparkles, Trophy } from "lucide-react";
import { ClassBars } from "@/components/viz/ClassBars";
import { ClicheMeter } from "@/components/viz/ClicheMeter";
import { DadOMeter } from "@/components/viz/DadOMeter";
import { VerdictStamp } from "@/components/viz/VerdictStamp";
import { Waveform } from "@/components/viz/Waveform";
import { Panel, Pill } from "@/components/ui/primitives";
import { PERSONA_PROFILES, SCORING_RULES, type AgentInvocationResponse, type LeaderboardEntry, type PersonaMode } from "@/lib/contracts";
import { classLabel, headlineFor, hits, isReplay, modelName, pct, spotlightFor, topClass, vibeLabel } from "@/lib/format";

interface Props {
  response: AgentInvocationResponse;
  persona: PersonaMode;
  leaderboard: LeaderboardEntry[];
  preview: boolean;
}

const SOURCE_LABEL = { BEE_FRONTIER: "Heard by Bee Frontier", DEMO_SCENARIO: "Demo scenario", JUDGE_CONSOLE: "Judge console" } as const;

/** Full structured ML & comedy result: no prose walls, every number labelled. */
export function ResultCard({ response, persona, leaderboard, preview }: Props) {
  const { joke_judgement: j, device_payload: d, aws_telemetry: t } = response;
  const ml = j.ml_classification;
  const profile = PERSONA_PROFILES[persona];
  const color = spotlightFor(d.verdict_tag);
  const top = topClass(j);
  const threshold = SCORING_RULES.ml.cliche_threshold_by_embedding_model[ml.embedding_model_id] ?? 78;
  const relabelled = d.persona_mode === persona ? d.class_bars : d.class_bars.map((b) => ({ ...b, display_label: profile.class_display_labels[b.humor_class] }));

  return (
    <Panel
      title="ML & Comedy Result"
      icon={<Brain aria-hidden size={20} className="text-violet" />}
      right={
        <div className="flex flex-wrap gap-2">
          {preview && <Pill tone="cyan">Seeded demo preview</Pill>}
          {isReplay(t) && <Pill tone="amber">STAGE-SAFE REPLAY</Pill>}
          <Pill tone={d.input_source === "BEE_FRONTIER" ? "amber" : "neutral"}>
            {d.input_source === "BEE_FRONTIER" && <Radio aria-hidden size={16} />}
            {SOURCE_LABEL[d.input_source]}
          </Pill>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-4">
          <VerdictStamp stampKey={j.joke_id} headline={headlineFor(d, persona, t)} color={color} />
          <div className="min-w-0 flex-1">
            <div className="text-base font-bold text-muted">{j.comedian_name}</div>
            <p className="text-lg font-semibold text-ink">&ldquo;{j.joke_text}&rdquo;</p>
          </div>
        </div>

        <div className="grid items-start gap-4 md:grid-cols-[minmax(0,300px)_minmax(0,1fr)]">
          <div className="rounded-2xl border border-line bg-panel-2 p-3">
            <DadOMeter value={j.total_score} label={profile.score_label} accent={color} />
            <div className="mt-2 grid grid-cols-2 gap-2">
              <div className="rounded-xl border border-amber/40 bg-amber/10 px-3 py-2">
                <div className="text-base font-bold text-amber">Bedrock Text Wit</div>
                <div className="tabular text-2xl font-black">{j.text_wit_score}<span className="text-base text-muted">/50</span></div>
              </div>
              <div className="rounded-xl border border-cyan/40 bg-cyan/10 px-3 py-2">
                <div className="text-base font-bold text-cyan">Live Room Sound</div>
                <div className="tabular text-2xl font-black">{j.room_acoustic_score}<span className="text-base text-muted">/50</span></div>
              </div>
            </div>
          </div>
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <Pill tone="violet">
                <Sparkles aria-hidden size={16} /> {pct(ml.dad_joke_probability)} dad joke
              </Pill>
              <Pill tone="neutral">
                Top class: {classLabel(persona, top.humorClass)} {pct(top.probability * 100)}
              </Pill>
              <Pill tone="neutral">{modelName(ml.embedding_model_id)} &middot; {ml.vector_dimensions}-dim</Pill>
            </div>
            <ClassBars bars={relabelled} labels={profile.class_display_labels} predicted={ml.predicted_class} />
            <ClicheMeter similarity={ml.cliche_similarity} threshold={threshold} isRepeat={ml.is_cliche_repeat} nearest={ml.nearest_known_joke} />
          </div>
        </div>

        <div className="rounded-2xl border border-line bg-panel-2 p-3">
          <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2 text-base">
            <span className="font-extrabold text-ink">{profile.acoustic_meter_label}: {vibeLabel(persona, d.crowd_vibe)}</span>
            <span className="tabular text-muted">
              Peak {d.peak_db.toFixed(0)} dB &middot; silence {d.awkward_silence_seconds.toFixed(1)} s &middot; room {ml.acoustic_feature_score}/50
            </span>
          </div>
          <Waveform samples={d.waveform_samples} vibe={d.crowd_vibe} height={56} />
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          <div className="rounded-2xl border border-amber/40 bg-amber/5 p-4">
            <h3 className="mb-1 flex items-center gap-2 text-base font-extrabold uppercase tracking-wide text-amber">
              <MessageSquareQuote aria-hidden size={18} /> {t.llm_model_id === "us.anthropic.claude-sonnet-4-6" ? "Claude Sonnet 4.6 roast" : "Roast"}
            </h3>
            <p className="text-base leading-relaxed text-ink">{j.standup_roast}</p>
            {j.upgraded_punchline && (
              <div className="mt-3 rounded-xl border border-mint/40 bg-mint/10 p-3">
                <div className="text-base font-extrabold text-mint">AI upgraded punchline</div>
                <p className="text-base text-ink">{j.upgraded_punchline}</p>
              </div>
            )}
          </div>
          <div className="flex flex-col gap-3">
            <div className="rounded-2xl border border-violet/40 bg-violet/5 p-4">
              <h3 className="mb-1 text-base font-extrabold uppercase tracking-wide text-violet">How the ML decided</h3>
              <p className="text-base leading-relaxed text-ink">{j.ml_rationale}</p>
            </div>
            {j.memory_callback_note && (
              <div className="rounded-2xl border border-cyan/40 bg-cyan/5 p-4">
                <h3 className="mb-1 text-base font-extrabold uppercase tracking-wide text-cyan">AgentCore Memory &middot; {hits(t.memory_hits)}</h3>
                <p className="text-base text-ink">{j.memory_callback_note}</p>
              </div>
            )}
          </div>
        </div>

        {leaderboard.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex items-center gap-1 text-base font-extrabold text-amber">
              <Trophy aria-hidden size={18} /> Leaderboard
            </span>
            {leaderboard.slice(0, 4).map((e) => (
              <Pill key={`${e.rank}-${e.comedian_name}`} tone={e.rank === 1 ? "amber" : "neutral"}>
                #{e.rank} {e.comedian_name} &middot; {e.best_score}
              </Pill>
            ))}
          </div>
        )}
      </div>
    </Panel>
  );
}
