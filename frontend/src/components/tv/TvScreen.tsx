"use client";

import { Brain, Lightbulb, MessageSquareQuote, Shuffle, ThumbsDown, ThumbsUp, Trophy, Volume2, VolumeX } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ClassBars } from "@/components/viz/ClassBars";
import { ClicheMeter } from "@/components/viz/ClicheMeter";
import { DadOMeter } from "@/components/viz/DadOMeter";
import { VerdictStamp } from "@/components/viz/VerdictStamp";
import { Waveform } from "@/components/viz/Waveform";
import { ToastStack, useToasts } from "@/components/ui/Toasts";
import { requestFeedback, requestNextPrompt } from "@/lib/api";
import { isAudioUnlocked, playSfx, unlockAudio } from "@/lib/comedySfx";
import { PERSONA_PROFILES, SCORING_RULES, SEED, type CrowdVote, type DadJokePrompt } from "@/lib/contracts";
import { PREVIEW_JOKE_ID } from "@/lib/fallback";
import { classLabel, headlineFor, hits, isReplay, pct, spotlightFor, stageStatusCopy, topClass, vibeLabel } from "@/lib/format";
import { useStageState } from "@/lib/useStageState";
import { BeeTicker } from "./BeeTicker";
import { HookedOverlay } from "./HookedOverlay";
import { Leaderboard } from "./Leaderboard";
import { TvStage } from "./TvStage";

const BACK_KEYS = new Set(["Escape", "Backspace", "GoBack", "BrowserBack"]);

export function TvScreen({ preview = false }: { preview?: boolean }) {
  const stage = useStageState();
  const { snapshot, connection } = stage;
  const { toasts, push } = useToasts();
  const [audioOn, setAudioOn] = useState(false);
  const [muted, setMuted] = useState(false);
  const [showBoard, setShowBoard] = useState(false);
  const [hookDismissedFor, setHookDismissedFor] = useState<string | null>(null);
  const [localTopic, setLocalTopic] = useState<DadJokePrompt | null>(null);
  const [voting, setVoting] = useState(false);
  const buttons = useRef<Array<HTMLButtonElement | null>>([]);
  const lastSfxJoke = useRef<string | null>(null);

  const persona = snapshot.persona_mode;
  const profile = PERSONA_PROFILES[persona];
  const judgement = snapshot.latest_judgement!;
  const payload = snapshot.latest_device_payload!;
  const telemetry = snapshot.latest_telemetry;
  const ml = judgement.ml_classification;
  const top = topClass(judgement);
  const headline = headlineFor(payload, persona, telemetry);
  const spotlight = spotlightFor(payload.verdict_tag);
  const status = snapshot.stage_status;
  const listening = status === "LISTENING_TO_CROWD" || snapshot.is_judging;
  const hooked = status === "GUARDRAIL_HOOK" && payload.verdict_tag === "HOOKED_OFF_STAGE" && hookDismissedFor !== judgement.joke_id;
  const topic = (connection === "live" ? snapshot.suggested_topic : localTopic ?? snapshot.suggested_topic) ?? SEED.dad_joke_prompts[0] ?? null;
  const threshold = SCORING_RULES.ml.cliche_threshold_by_embedding_model[ml.embedding_model_id] ?? 78;

  // ---------------------------------------------------------------- crowd feedback from any device
  // A vote from the TV remote or the Judge console reaches every screen through tv-state.
  const liveFeedback = stage.live?.last_feedback ?? null;
  const feedbackKey = liveFeedback ? `${liveFeedback.joke_id}:${liveFeedback.online_centroid_version}` : null;
  const hasLive = stage.live !== null;
  const seenFeedback = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (!hasLive) return;
    if (seenFeedback.current === undefined) {
      seenFeedback.current = feedbackKey; // the vote already on the bridge when /tv opened is history
      return;
    }
    if (!feedbackKey || !liveFeedback || feedbackKey === seenFeedback.current) return;
    seenFeedback.current = feedbackKey;
    const replayed = liveFeedback.fallback_used.includes("RUNTIME_FIXTURE");
    push(replayed ? "info" : "ml", replayed ? "Stage-safe replay: vote noted, centroids unchanged." : `ML Centroid v${liveFeedback.online_centroid_version} updated in real time!`);
  }, [feedbackKey, hasLive, liveFeedback, push]);

  // ---------------------------------------------------------------- SFX once per new verdict
  useEffect(() => {
    const id = judgement.joke_id;
    if (lastSfxJoke.current === null) {
      lastSfxJoke.current = id; // never replay the verdict that was on screen when /tv loaded
      return;
    }
    if (id === lastSfxJoke.current || id === PREVIEW_JOKE_ID) return;
    lastSfxJoke.current = id;
    setHookDismissedFor(null);
    if (!preview && !muted) playSfx(payload.sfx_cue);
  }, [judgement.joke_id, payload.sfx_cue, muted, preview]);

  const enableAudio = useCallback(async () => {
    if (preview) return;
    if (audioOn && isAudioUnlocked()) {
      setMuted((m) => !m);
      return;
    }
    const ok = await unlockAudio();
    setAudioOn(ok);
    if (ok) {
      playSfx("rimshot");
      push("success", "TV SFX audio enabled. Ba-dum-tss!");
    } else {
      push("info", "This browser blocked audio; the show goes on silently.");
    }
  }, [audioOn, preview, push]);

  const vote = useCallback(
    async (crowdVote: CrowdVote) => {
      if (voting) return;
      setVoting(true);
      const result = await requestFeedback(crowdVote);
      setVoting(false);
      // An accepted vote comes back through tv-state.last_feedback; the effect above announces it.
      if (result.ok && result.data.accepted && result.data.online_feedback) return;
      if (result.ok) {
        push("info", result.data.reason ?? "Vote not applied.");
      } else {
        push("info", "Stage-safe mode: vote noted locally, live centroids unchanged.");
      }
    },
    [push, voting],
  );

  const nextTopic = useCallback(async () => {
    const result = await requestNextPrompt();
    if (result.ok && result.data.suggested_topic) return;
    const prompts = SEED.dad_joke_prompts;
    const index = prompts.findIndex((p) => p.prompt_id === (localTopic ?? topic)?.prompt_id);
    setLocalTopic(prompts[(index + 1) % prompts.length] ?? null);
  }, [localTopic, topic]);

  const controls = useMemo(
    () => [
      { id: "sfx", label: !audioOn ? "Enable TV SFX Audio" : muted ? "SFX Muted" : "SFX On", icon: audioOn && !muted ? Volume2 : VolumeX, run: enableAudio, tone: "border-cyan text-cyan" },
      { id: "yes", label: "Dad Approved", icon: ThumbsUp, run: () => vote("DAD_APPROVED"), tone: "border-mint text-mint" },
      { id: "no", label: "Not a Dad Joke", icon: ThumbsDown, run: () => vote("NOT_A_DAD_JOKE"), tone: "border-[#ff6b86] text-[#ff8aa0]" },
      { id: "topic", label: "Next Topic", icon: Shuffle, run: nextTopic, tone: "border-amber text-amber" },
      { id: "board", label: showBoard ? "Hide Board" : "Leaderboard", icon: Trophy, run: () => setShowBoard((v) => !v), tone: "border-violet text-violet" },
    ],
    [audioOn, muted, enableAudio, vote, nextTopic, showBoard],
  );

  // ---------------------------------------------------------------- Fire TV D-pad
  useEffect(() => {
    if (preview) return;
    buttons.current[0]?.focus();
    history.pushState({ djcTv: true }, "");
    const onPop = () => {
      history.pushState({ djcTv: true }, "");
      setShowBoard(false);
      setHookDismissedFor(judgement.joke_id);
    };
    const onKey = (event: KeyboardEvent) => {
      // Any D-pad press is a user gesture that may unlock audio. OK is left to the focused button,
      // so the first OK enables SFX instead of racing this unlock and toggling it straight to muted.
      if (!isAudioUnlocked() && event.key !== "Enter" && !BACK_KEYS.has(event.key)) void unlockAudio().then(setAudioOn);
      const list = buttons.current.filter((b): b is HTMLButtonElement => Boolean(b));
      const index = list.findIndex((b) => b === document.activeElement);
      if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
        event.preventDefault();
        const step = event.key === "ArrowRight" ? 1 : -1;
        list[(index + step + list.length) % list.length]?.focus();
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        void nextTopic();
      } else if (event.key === "ArrowDown") {
        event.preventDefault();
        setShowBoard((v) => !v);
      } else if (event.key === "Enter" && index === -1) {
        event.preventDefault();
        list[0]?.focus();
        void enableAudio();
      } else if (BACK_KEYS.has(event.key)) {
        event.preventDefault();
        setShowBoard(false);
        setHookDismissedFor(judgement.joke_id);
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("popstate", onPop);
    };
  }, [preview, nextTopic, enableAudio, judgement.joke_id]);

  const [stampLines, setStampLines] = useState(1);
  const roastTitle = telemetry?.llm_model_id === "us.anthropic.claude-sonnet-4-6" ? "Claude Sonnet 4.6 Roast" : isReplay(telemetry) ? "Stage-safe Roast" : "Roast";
  const memoryNote = judgement.memory_callback_note;
  const punchline = judgement.upgraded_punchline;
  // Whole-line clamps sized for the 600 x 480 writers' room at 26 px (see the layout notes below).
  const roastLines = punchline ? (memoryNote ? 3 : 6) : memoryNote ? 8 : 11;

  return (
    <TvStage spotlight={spotlight}>
      {/*
        1728 x 972 safe area: ticker 80 + grid 784 + control bar 76 (+ 2 x 16 gaps).
        Grid: scoreboard 480 | verdict card spans the remaining 1200 (row 1, 288 tall) so the stamp
        fits one line at >= 72 px | row 2 (480 tall): ML classifier 600 + writers' room 600.
      */}
      <div className="flex h-full flex-col gap-4">
        <BeeTicker
          utterance={snapshot.latest_bee_utterance}
          viewTitle={profile.view_title}
          connection={connection}
          centroidVersion={snapshot.online_centroid_version}
        />

        <div className="grid min-h-0 flex-1 grid-cols-[480px_minmax(0,1fr)_600px] grid-rows-[288px_minmax(0,1fr)] gap-x-6 gap-y-4">
          {/* ------------------------------------------------ scoreboard column */}
          <div className={`row-span-2 flex min-h-0 flex-col gap-4 transition-opacity duration-500 ${listening ? "opacity-45" : ""}`}>
            <div className="shrink-0 rounded-[28px] border-2 border-line bg-panel/90 px-6 pb-4 pt-5">
              <DadOMeter value={judgement.total_score} label={profile.score_label} size="tv" accent={spotlight} />
            </div>
            <div className="shrink-0 rounded-[24px] border-2 border-line bg-panel/90 px-5 py-2">
              <div className="flex items-center justify-between gap-4">
                <span className="text-[26px] font-bold text-amber">Bedrock Text Wit</span>
                <span className="tabular text-[44px] font-black leading-none text-ink">
                  {judgement.text_wit_score}
                  <span className="text-[28px] text-muted">/50</span>
                </span>
              </div>
              <div className="my-1.5 h-[2px] bg-line" aria-hidden />
              <div className="flex items-center justify-between gap-4">
                <span className="text-[26px] font-bold text-cyan">Live Room Sound</span>
                <span className="tabular text-[44px] font-black leading-none text-ink">
                  {judgement.room_acoustic_score}
                  <span className="text-[28px] text-muted">/50</span>
                </span>
              </div>
            </div>
            <div className="flex min-h-0 flex-1 flex-col rounded-[24px] border-2 border-line bg-panel/90 px-5 py-3">
              <div className="truncate text-[26px] font-bold leading-tight text-muted">{profile.acoustic_meter_label}</div>
              <div className="truncate text-[30px] font-black leading-tight text-ink">{vibeLabel(persona, payload.crowd_vibe)}</div>
              <div className="mt-2 flex min-h-0 flex-1 flex-col justify-end overflow-hidden">
                <Waveform samples={payload.waveform_samples} vibe={payload.crowd_vibe} height={56} />
              </div>
              <div className="mt-2 flex justify-between gap-3 whitespace-nowrap text-[26px] font-bold text-muted">
                <span>
                  Peak dB <span className="tabular text-ink">{payload.peak_db.toFixed(0)}</span>
                </span>
                <span>
                  Awkward Silence <span className="tabular text-ink">{payload.awkward_silence_seconds.toFixed(1)} s</span>
                </span>
              </div>
            </div>
            <div className="shrink-0">
              <Leaderboard entries={snapshot.leaderboard} limit={2} title="Top Comedians" compact />
            </div>
          </div>

          {/* ------------------------------------------------ verdict card (spans ML + writers' room) */}
          <div className="col-span-2 flex min-h-0 flex-col overflow-hidden rounded-[28px] border-2 border-line bg-panel/90 px-7 py-4">
            {status === "WAITING_FOR_JOKE" && topic ? (
              <>
                <div className="flex items-center gap-3 text-[28px] font-black uppercase tracking-wider text-amber">
                  <Lightbulb aria-hidden size={32} /> Next up: {topic.topic}
                </div>
                <p className="mt-3 line-clamp-3 text-[40px] font-bold leading-snug text-ink">{topic.prompt_text}</p>
              </>
            ) : listening ? (
              <>
                <div className="flex items-center gap-3 whitespace-nowrap">
                  <span className="inline-block size-4 shrink-0 animate-pulse-soft rounded-full bg-cyan" aria-hidden />
                  <span className="text-[28px] font-black uppercase tracking-wider text-cyan">{stageStatusCopy(status, snapshot.is_judging)}</span>
                  {snapshot.is_judging && <span className="truncate text-[26px] font-bold text-muted">&middot; Nova 2 Lite + Claude Sonnet 4.6</span>}
                </div>
                <p className="mt-3 line-clamp-2 text-[38px] font-bold leading-snug text-ink">
                  &ldquo;{snapshot.latest_bee_utterance?.utterance_text ?? judgement.joke_text}&rdquo;
                </p>
                <div className="mt-auto h-3 overflow-hidden rounded-full bg-[#1b2140]">
                  <div className="animate-travel h-full w-1/4 rounded-full bg-cyan" />
                </div>
              </>
            ) : (
              <>
                <div className="flex shrink-0 items-center justify-between gap-4 text-[26px] font-bold text-muted">
                  <span className="flex min-w-0 items-center gap-3">
                    <span className="truncate">{judgement.comedian_name}</span>
                    {payload.input_source === "BEE_FRONTIER" && <span className="shrink-0 rounded-full bg-amber/15 px-3 text-amber">Heard by Bee Frontier</span>}
                  </span>
                  {stage.preview && <span className="shrink-0 rounded-full bg-panel-2 px-3 text-cyan">Demo preview</span>}
                </div>
                <p className={`mt-1 text-[30px] font-bold leading-snug text-ink ${stampLines > 1 ? "line-clamp-1" : "line-clamp-2"}`}>&ldquo;{judgement.joke_text}&rdquo;</p>
                {/* mb leaves room for the stamp's -2deg tilt (about +-20 px at 1100 px wide) */}
                <div className="mb-[14px] mt-auto shrink-0">
                  <VerdictStamp stampKey={judgement.joke_id} headline={headline} color={spotlight} size="tv" onLines={setStampLines} />
                </div>
              </>
            )}
          </div>

          {/* ------------------------------------------------ ML classifier */}
          <div className={`flex min-h-0 flex-col justify-between overflow-hidden rounded-[28px] border-2 border-line bg-panel/90 px-5 py-4 transition-opacity duration-500 ${listening ? "opacity-45" : ""}`}>
            <div>
              <div className="flex items-baseline justify-between gap-3 whitespace-nowrap">
                <span className="truncate text-[26px] font-black text-muted">Bedrock ML &middot; 1024-dim</span>
                <span className="tabular shrink-0 text-[26px] font-bold text-ink">Dad joke {pct(ml.dad_joke_probability)}</span>
              </div>
              <div className="mt-1.5 inline-flex max-w-full items-center gap-3 rounded-2xl bg-violet/15 px-4 py-1 text-[34px] font-black text-violet">
                <Brain aria-hidden size={34} className="shrink-0" />
                <span className="tabular truncate">
                  {pct(top.probability * 100)} {classLabel(persona, top.humorClass)}
                </span>
              </div>
            </div>
            <ClassBars bars={payload.class_bars} labels={profile.class_display_labels} predicted={ml.predicted_class} size="tv" />
            <ClicheMeter similarity={ml.cliche_similarity} threshold={threshold} isRepeat={ml.is_cliche_repeat} nearest={ml.nearest_known_joke} size="tv" />
          </div>

          {/* ------------------------------------------------ writers' room */}
          <div className="flex min-h-0 flex-col gap-4">
            {showBoard ? (
              <Leaderboard entries={snapshot.leaderboard} limit={4} />
            ) : (
              <>
                <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-[28px] border-2 border-amber/40 bg-panel/90 px-5 py-4">
                  <h3 className="flex shrink-0 items-center gap-3 whitespace-nowrap text-[26px] font-black uppercase tracking-wide text-amber">
                    <MessageSquareQuote aria-hidden size={30} /> {roastTitle}
                  </h3>
                  <p
                    className="mt-1.5 text-[26px] font-semibold leading-snug text-ink"
                    style={{ display: "-webkit-box", WebkitBoxOrient: "vertical", WebkitLineClamp: roastLines, overflow: "hidden" }}
                  >
                    {judgement.standup_roast}
                  </p>
                  {punchline && (
                    <div className="mt-auto shrink-0 rounded-2xl border-2 border-mint/40 bg-mint/10 px-4 py-2">
                      <div className="text-[26px] font-black uppercase leading-tight tracking-wide text-mint">AI Upgraded Punchline</div>
                      <p className="line-clamp-3 text-[26px] font-bold leading-snug text-ink">{punchline}</p>
                    </div>
                  )}
                </div>
                {memoryNote && (
                  <div className="shrink-0 rounded-[24px] border-2 border-violet/50 bg-violet/10 px-5 py-2.5">
                    <p className="line-clamp-2 text-[26px] font-bold leading-snug text-ink">
                      <span className="font-black text-violet">AgentCore Memory &middot; {hits(telemetry?.memory_hits ?? 0)}: </span>
                      {memoryNote}
                    </p>
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {/* ------------------------------------------------ D-pad control bar */}
        <div className="flex h-[76px] shrink-0 items-center gap-4">
          <div className="min-w-0 flex-1 truncate text-[26px] font-bold text-muted">
            <span className="text-amber">Topic:</span> {topic?.topic ?? "Anything goes"}
          </div>
          {controls.map((control, i) => {
            const Icon = control.icon;
            return (
              <button
                key={control.id}
                ref={(el) => {
                  buttons.current[i] = el;
                }}
                type="button"
                tabIndex={preview ? -1 : 0}
                onClick={() => void control.run()}
                className={`focus-ring flex h-[66px] shrink-0 items-center gap-3 rounded-2xl border-[3px] bg-panel/90 px-4 text-[26px] font-black focus:bg-panel-2 ${control.tone}`}
              >
                <Icon aria-hidden size={30} />
                {control.label}
              </button>
            );
          })}
        </div>
      </div>

      {hooked && (
        <HookedOverlay headline={headline} roast={judgement.standup_roast} comedian={judgement.comedian_name} onDismiss={() => setHookDismissedFor(judgement.joke_id)} />
      )}
      <ToastStack toasts={toasts} size="tv" />
    </TvStage>
  );
}
