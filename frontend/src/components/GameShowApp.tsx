"use client";

/**
 * GET IT? GET IT?! — the 2-player garage game show, as one client-side state machine:
 *   title -> ready -> listening -> reaction -> judging -> verdict (-> Inspector overlay)
 *   -> ready (Player 2) -> ... -> final -> ready (PLAY AGAIN keeps the show session, so AgentCore
 *   Memory and the online ML centroids carry over).
 * Mounted on "/" (console: typed-joke and Bee-simulation helpers) and "/tv" (pure 10-foot D-pad).
 */
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { DemoMenu, HudBar, Toasts, type Toast } from "./HudBar";
import { InspectorOverlay } from "./InspectorOverlay";
import { StageShell } from "./StageShell";
import type { BarSampler } from "./arcade/WaveBars";
import { FinalScreen } from "./screens/FinalScreen";
import { JudgingScreen } from "./screens/JudgingScreen";
import { ListeningScreen, ReactionScreen, ReadyScreen, type ReactionStats } from "./screens/MicScreens";
import { TitleScreen } from "./screens/TitleScreen";
import { isEjected, VerdictScreen, type VoteStatus } from "./screens/VerdictScreen";
import { MicSession, PRESET_GENERATORS, proceduralBars, stageFallbackTelemetry, CAPTURE_SECONDS, LIVE_BARS } from "@/lib/acousticMeter";
import {
  getMode,
  getServerMode,
  getSessionId,
  pushReplayToTv,
  requestFeedback,
  requestJudge,
  requestPersona,
  setMode,
  simulateBee,
  subscribeMode,
  type EngineMode,
} from "@/lib/api";
import { playSfx, setMuted, unlockAudio } from "@/lib/comedySfx";
import { SEED, type AcousticTelemetry, type CrowdVibe, type CrowdVote, type PersonaMode, type ScenarioTurn } from "@/lib/contracts";
import { DEMO_SNAPSHOT, replayJudgement, responseFromSnapshot } from "@/lib/fallback";
import { isReplay } from "@/lib/format";
import { SHOW_COPY } from "@/lib/showCopy";
import { ARROW_DIRECTIONS, focusPrimary, moveFocus } from "@/lib/spatialNav";
import { isSpeechSupported, startSpeechCapture, type SpeechCapture } from "@/lib/speech";
import { buildJudgeInput, defaultVibe, sampleTurns, type JokeDraft, type PlayerNumber, type PlayerResult } from "@/lib/turn";
import { useStageState } from "@/lib/useStageState";

type Screen = "title" | "ready" | "listening" | "reaction" | "judging" | "verdict" | "final";
type Results = [PlayerResult | null, PlayerResult | null];

/** The interstitial stays up at least this long so the 3 pipeline stages read on stage. */
const MIN_JUDGING_MS = 2_000;
const TOAST_MS = 3_800;
const PREVIEW_RESPONSE = responseFromSnapshot(DEMO_SNAPSHOT) ?? SEED.stage_safe_fallbacks.generic_live.response;
const BACK_KEYS = new Set(["Escape", "GoBack", "BrowserBack"]);

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(new DOMException("Cancelled", "AbortError"));
      },
      { once: true },
    );
  });
}

function useLatest<T>(value: T) {
  const ref = useRef(value);
  useEffect(() => {
    ref.current = value;
  }, [value]);
  return ref;
}

export function GameShowApp({ variant, micOnTv = false }: { variant: "console" | "tv"; micOnTv?: boolean }) {
  const { live, connection } = useStageState();
  const mode = useSyncExternalStore(subscribeMode, getMode, getServerMode);
  const micAllowed = variant === "console" || micOnTv;

  const [screen, setScreen] = useState<Screen>("title");
  const [player, setPlayer] = useState<PlayerNumber>(1);
  const [results, setResults] = useState<Results>([null, null]);
  const [lastResult, setLastResult] = useState<PlayerResult | null>(null);
  const [draft, setDraft] = useState<JokeDraft | null>(null);
  const [typed, setTyped] = useState("");
  const [persona, setPersona] = useState<PersonaMode>("DAD_JOKE_CLUB");
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [demoOpen, setDemoOpen] = useState(false);
  const [sfxOn, setSfxOn] = useState(true);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [vote, setVote] = useState<VoteStatus>("idle");
  const [centroidLocal, setCentroidLocal] = useState(0);
  const [topicIndex, setTopicIndex] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState(CAPTURE_SECONDS);
  const [stats, setStats] = useState<ReactionStats | null>(null);
  const [micLive, setMicLive] = useState(false);
  const [speechOn, setSpeechOn] = useState(false);
  const [simulating, setSimulating] = useState(false);
  const [queuedDemo, setQueuedDemo] = useState<ScenarioTurn | null>(null);
  const [beeBaseline, setBeeBaseline] = useState<string | null | undefined>(undefined);
  const [consumedBee, setConsumedBee] = useState<ReadonlySet<string>>(new Set());

  const stageRef = useRef<HTMLDivElement>(null);
  const screenRef = useRef<HTMLElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const mic = useRef<MicSession | null>(null);
  const micOpening = useRef<Promise<MicSession | null> | null>(null);
  const micGeneration = useRef(0);
  const speech = useRef<SpeechCapture | null>(null);
  const captureAbort = useRef<AbortController | null>(null);
  const judging = useRef(false);
  const sampleCursor = useRef(0);
  const toastId = useRef(0);
  const playedJoke = useRef<string | null>(null);

  const copy = SHOW_COPY[persona];
  const modeRef = useLatest<EngineMode>(mode);
  const personaRef = useLatest(persona);
  const liveRef = useLatest(live);

  // ---------------------------------------------------------------- toasts, audio

  const toast = useCallback((tone: Toast["tone"], text: string) => {
    toastId.current += 1;
    const id = toastId.current;
    setToasts((list) => [...list.slice(-1), { id, tone, text }]);
    setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), TOAST_MS);
  }, []);

  // Browsers unlock Web Audio on the first gesture: any key (D-pad OK / arrows) or click.
  useEffect(() => {
    const unlock = () => void unlockAudio();
    window.addEventListener("keydown", unlock);
    window.addEventListener("pointerdown", unlock);
    return () => {
      window.removeEventListener("keydown", unlock);
      window.removeEventListener("pointerdown", unlock);
    };
  }, []);

  const toggleSfx = useCallback(async () => {
    await unlockAudio();
    const next = !sfxOn;
    setMuted(!next);
    setSfxOn(next);
    if (next) playSfx("coin");
  }, [sfxOn]);

  // ---------------------------------------------------------------- live bridge: persona, Bee

  const livePersona = live?.persona_mode;
  useEffect(() => {
    if (livePersona) setPersona(livePersona);
  }, [livePersona]);

  const latestBee = live?.latest_bee_utterance ?? null;
  useEffect(() => {
    // The utterance already on stage when the show opened is history, not a new joke.
    if (live && beeBaseline === undefined) setBeeBaseline(latestBee?.utterance_id ?? null);
  }, [live, latestBee, beeBaseline]);

  const freshBee = useMemo(() => {
    if (!latestBee || beeBaseline === undefined || latestBee.auto_score) return null;
    if (latestBee.utterance_id === beeBaseline || consumedBee.has(latestBee.utterance_id)) return null;
    return latestBee;
  }, [latestBee, beeBaseline, consumedBee]);

  // A Bee transcript that lands while listening becomes the joke (Bee beats browser speech-to-text).
  const freshBeeId = freshBee?.utterance_id ?? null;
  useEffect(() => {
    if (screen !== "listening" || !freshBee) return;
    setDraft({ text: freshBee.utterance_text, source: "BEE", turn: null, beeId: freshBee.utterance_id });
    setTyped("");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- react to a new utterance id only
  }, [screen, freshBeeId]);

  const topics = SEED.dad_joke_prompts;
  const liveTopicId = live?.suggested_topic?.prompt_id;
  useEffect(() => {
    const index = topics.findIndex((t) => t.prompt_id === liveTopicId);
    if (index >= 0) setTopicIndex(index);
  }, [liveTopicId, topics]);

  // ---------------------------------------------------------------- mic + speech

  const closeMic = useCallback(() => {
    micGeneration.current += 1; // a getUserMedia still pending is closed the moment it resolves
    captureAbort.current?.abort();
    captureAbort.current = null;
    mic.current?.close();
    mic.current = null;
    micOpening.current = null;
    setMicLive(false);
  }, []);

  const ensureMic = useCallback(async (): Promise<MicSession | null> => {
    if (!micAllowed) return null;
    if (mic.current && !mic.current.closed) return mic.current;
    if (!micOpening.current) {
      const generation = micGeneration.current;
      const opening: Promise<MicSession | null> = MicSession.open()
        .then((session) => {
          if (generation !== micGeneration.current) {
            session.close(); // the turn was cancelled while the permission prompt was up
            return null;
          }
          mic.current = session;
          setMicLive(true);
          return session;
        })
        .catch(() => {
          if (generation === micGeneration.current) setMicLive(false);
          return null;
        })
        .finally(() => {
          if (micOpening.current === opening) micOpening.current = null;
        });
      micOpening.current = opening;
    }
    return micOpening.current;
  }, [micAllowed]);

  const stopSpeech = useCallback(() => {
    speech.current?.stop();
    speech.current = null;
    setSpeechOn(false);
  }, []);

  useEffect(
    () => () => {
      micGeneration.current += 1;
      speech.current?.stop();
      captureAbort.current?.abort();
      mic.current?.close();
    },
    [],
  );

  const listenSampler = useCallback<BarSampler>((t, out) => (mic.current && !mic.current.closed ? mic.current.bars(LIVE_BARS, out) : proceduralBars(t, LIVE_BARS, 0.7, out)), []);
  const reactionSampler = useCallback<BarSampler>((t, out) => (mic.current && !mic.current.closed ? mic.current.bars(LIVE_BARS, out) : proceduralBars(t * 1.4, LIVE_BARS, 0.9, out)), []);

  // ---------------------------------------------------------------- judging

  const runJudge = useCallback(
    async (turnDraft: JokeDraft, acoustic: AcousticTelemetry, turnPlayer: PlayerNumber) => {
      if (judging.current) return;
      judging.current = true;
      setScreen("judging");
      setVote("idle");
      const started = performance.now();
      const input = buildJudgeInput(turnDraft, turnPlayer, personaRef.current, acoustic);
      // Any failure becomes a seed-data replay; the verdict screen flags it with a STAGE-SAFE REPLAY pill.
      let response = null;
      try {
        if (modeRef.current === "live") {
          const result = await requestJudge(input);
          if (result.ok && result.data.accepted && result.data.agent_response) response = result.data.agent_response;
        }
        if (!response) {
          response = replayJudgement({ session_id: liveRef.current?.show_session_id ?? getSessionId(), ...input });
          void pushReplayToTv(response);
        }
        const wait = MIN_JUDGING_MS - (performance.now() - started);
        if (wait > 0) await sleep(wait);
        const judged: PlayerResult = { response, acoustic };
        if (turnDraft.beeId) {
          const id = turnDraft.beeId;
          setConsumedBee((set) => new Set([...set, id]));
        }
        setResults((prev) => (turnPlayer === 1 ? [judged, prev[1]] : [prev[0], judged]));
        setLastResult(judged);
        setScreen("verdict");
      } catch {
        // Even the local replay failed (should never happen): never strand the show on JUDGING.
        toast("info", "THE COUNCIL LOST ITS NOTES · TELL IT AGAIN");
        setScreen("ready");
      } finally {
        judging.current = false;
      }
    },
    [liveRef, modeRef, personaRef, toast],
  );

  const finishReaction = useCallback(
    (turnDraft: JokeDraft, acoustic: AcousticTelemetry, turnPlayer: PlayerNumber) => {
      closeMic();
      void runJudge(turnDraft, acoustic, turnPlayer);
    },
    [closeMic, runJudge],
  );

  const startReaction = useCallback(
    async (turnDraft: JokeDraft, turnPlayer: PlayerNumber) => {
      captureAbort.current?.abort();
      const controller = new AbortController();
      captureAbort.current = controller;
      setDraft(turnDraft);
      setStats(null);
      setSecondsLeft(CAPTURE_SECONDS);
      setScreen("reaction");
      try {
        const session = await ensureMic();
        if (controller.signal.aborted) return;
        if (session) {
          const acoustic = await session.capture({
            seconds: CAPTURE_SECONDS,
            signal: controller.signal,
            onFrame: (frame) => {
              setStats({ peak_db: frame.peak_db, silence_seconds: frame.silence_seconds, bursts: frame.bursts });
              setSecondsLeft(Math.max(1, Math.ceil(CAPTURE_SECONDS - frame.elapsed_ms / 1000)));
            },
          });
          finishReaction(turnDraft, acoustic, turnPlayer);
          return;
        }
        for (let s = CAPTURE_SECONDS; s > 0; s -= 1) {
          setSecondsLeft(s);
          await sleep(1000, controller.signal);
        }
        finishReaction(turnDraft, stageFallbackTelemetry(defaultVibe(turnDraft, personaRef.current)), turnPlayer);
      } catch {
        // cancelled: a preset was picked, Back was pressed, or a demo started
      }
    },
    [ensureMic, finishReaction, personaRef],
  );

  // ---------------------------------------------------------------- screen actions

  const nextSample = useCallback((): JokeDraft => {
    const list = sampleTurns(personaRef.current);
    const turn = list[sampleCursor.current % list.length] ?? list[0];
    sampleCursor.current += 1;
    return { text: turn?.request.joke_text ?? "", source: "SAMPLE", turn: turn ?? null, beeId: null };
  }, [personaRef]);

  const start = useCallback(() => {
    void unlockAudio().then(() => playSfx("coin"));
    setResults([null, null]);
    setPlayer(1);
    setQueuedDemo(null);
    setScreen("ready");
  }, []);

  const listen = useCallback(() => {
    setDraft(null);
    setTyped("");
    setScreen("listening");
    void ensureMic();
    if (micAllowed && isSpeechSupported()) {
      speech.current?.stop();
      speech.current = startSpeechCapture((text) =>
        setDraft((current) => (current && current.source !== "SPEECH" ? current : { text, source: "SPEECH", turn: null, beeId: null })),
      );
      setSpeechOn(speech.current !== null);
    }
  }, [ensureMic, micAllowed]);

  const stop = useCallback(() => {
    stopSpeech();
    const chosen = draft && draft.text.trim() ? draft : nextSample();
    if (chosen !== draft) toast("info", "NO JOKE HEARD · USING A SAMPLE JOKE");
    void startReaction(chosen, player);
  }, [draft, nextSample, player, startReaction, stopSpeech, toast]);

  const takeBee = useCallback(() => {
    if (!freshBee) return;
    void startReaction({ text: freshBee.utterance_text, source: "BEE", turn: null, beeId: freshBee.utterance_id }, player);
  }, [freshBee, player, startReaction]);

  const pickPreset = useCallback(
    (vibe: CrowdVibe) => {
      if (!draft) return;
      captureAbort.current?.abort();
      finishReaction(draft, PRESET_GENERATORS[vibe](), player);
    },
    [draft, finishReaction, player],
  );

  const onTyped = useCallback((text: string) => {
    setTyped(text);
    setDraft(text.trim() ? { text, source: "TYPED", turn: null, beeId: null } : null);
  }, []);

  const onSample = useCallback(() => {
    setTyped("");
    setDraft(nextSample());
  }, [nextSample]);

  const onSimulateBee = useCallback(async () => {
    const sample = nextSample();
    setSimulating(true);
    const result = await simulateBee(sample.text, `Player ${player}`);
    setSimulating(false);
    if (result.ok && result.data.accepted && liveRef.current) return; // arrives via tv-state, like a real Bee
    setDraft({ ...sample, source: "BEE" });
    toast("info", "BEE BRIDGE OFFLINE · CAPTURED LOCALLY");
  }, [liveRef, nextSample, player, toast]);

  const runPresetTurn = useCallback(
    (turn: ScenarioTurn, turnPlayer: PlayerNumber) => {
      setPlayer(turnPlayer);
      const turnDraft: JokeDraft = { text: turn.request.joke_text, source: "SAMPLE", turn, beeId: null };
      setDraft(turnDraft);
      void runJudge(turnDraft, PRESET_GENERATORS[turn.acoustic_preset](), turnPlayer);
    },
    [runJudge],
  );

  const next = useCallback(() => {
    if (player === 2) {
      setScreen("final");
      return;
    }
    setPlayer(2);
    if (queuedDemo) {
      setQueuedDemo(null);
      runPresetTurn(queuedDemo, 2);
      return;
    }
    setScreen("ready");
  }, [player, queuedDemo, runPresetTurn]);

  const playAgain = useCallback(() => {
    setResults([null, null]);
    setPlayer(1);
    setQueuedDemo(null);
    setScreen("ready");
  }, []);

  const runDemo = useCallback(
    (index: number) => {
      setDemoOpen(false);
      if (judging.current) return;
      const scenario = SEED.demo_scenarios[index];
      const [first, second] = scenario?.turns ?? [];
      if (!first) return;
      stopSpeech();
      closeMic();
      setInspectorOpen(false);
      if (second) {
        // A two-turn demo (heckler, then Turn 4) is a fresh match: Player 1 then Player 2.
        setResults([null, null]);
        setQueuedDemo(second);
        runPresetTurn(first, 1);
        return;
      }
      const p1Done = screen === "verdict" && player === 1;
      const matchOver = screen === "final" || (screen === "verdict" && player === 2);
      if (matchOver) setResults([null, null]);
      setQueuedDemo(null);
      runPresetTurn(first, p1Done ? 2 : matchOver ? 1 : player);
    },
    [closeMic, player, runPresetTurn, screen, stopSpeech],
  );

  const sendVote = useCallback(
    async (crowdVote: CrowdVote) => {
      const current = player === 1 ? results[0] : results[1];
      if (!current || vote !== "idle" || isEjected(current) || isReplay(current.response.aws_telemetry)) return;
      setVote("sending");
      if (modeRef.current === "stage-safe") {
        toast("info", "STAGE SAFE MODE · VOTE NOTED, CENTROIDS UNCHANGED");
        setVote("done");
        return;
      }
      const result = await requestFeedback(crowdVote);
      const feedback = result.ok && result.data.accepted ? result.data.online_feedback : null;
      if (feedback && !feedback.fallback_used.includes("RUNTIME_FIXTURE")) {
        setCentroidLocal((v) => Math.max(v, feedback.online_centroid_version));
        toast("ml", `ML CENTROID v${feedback.online_centroid_version} UPDATED LIVE!`);
        setVote("done");
      } else if (feedback) {
        toast("info", "STAGE-SAFE REPLAY · VOTE NOTED, CENTROIDS UNCHANGED");
        setVote("done");
      } else {
        toast("info", "VOTE NOT APPLIED · TRY AGAIN");
        setVote("idle");
      }
    },
    [modeRef, player, results, toast, vote],
  );

  const changePersona = useCallback(
    (next: PersonaMode) => {
      setPersona(next);
      void requestPersona(next);
      toast("ml", next === "KEYNOTE_SENTIMENT_B2B" ? "VIEW 2 · KEYNOTE SENTIMENT CLASSIFIER B2B" : "VIEW 1 · DAD JOKE CLASSIFIER");
    },
    [toast],
  );

  // ---------------------------------------------------------------- overlays + D-pad

  const openOverlay = useCallback((which: "inspector" | "demo") => {
    returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setDemoOpen(which === "demo");
    setInspectorOpen(which === "inspector");
  }, []);

  const closeOverlays = useCallback(() => {
    setDemoOpen(false);
    setInspectorOpen(false);
  }, []);

  const back = useCallback(() => {
    if (demoOpen || inspectorOpen) return closeOverlays();
    if (screen === "ready" || screen === "final") return setScreen("title");
    if (screen === "listening") {
      stopSpeech();
      closeMic();
      return setScreen("ready");
    }
    if (screen === "reaction") {
      captureAbort.current?.abort();
      return setScreen("listening");
    }
  }, [closeMic, closeOverlays, demoOpen, inspectorOpen, screen, stopSpeech]);
  const backRef = useLatest(back);
  const overlayOpen = demoOpen || inspectorOpen;
  const overlayOpenRef = useLatest(overlayOpen);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target;
      const typing = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;
      const direction = ARROW_DIRECTIONS[event.key];
      if (direction) {
        // In the joke input, Left/Right move the caret until it reaches either end.
        if (typing && (direction === "left" || direction === "right")) {
          const input = target as HTMLInputElement;
          const atStart = input.selectionStart === 0 && input.selectionEnd === 0;
          const atEnd = input.selectionStart === input.value.length;
          if ((direction === "left" && !atStart) || (direction === "right" && !atEnd)) return;
        }
        event.preventDefault();
        const scope = overlayOpenRef.current ? overlayRef.current : stageRef.current;
        if (scope && moveFocus(scope, direction)) playSfx("blip");
        return;
      }
      if (BACK_KEYS.has(event.key) || (event.key === "Backspace" && !typing)) {
        event.preventDefault();
        backRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [backRef, overlayOpenRef]);

  // Silk's remote Back navigates history: keep a guard entry so it never leaves the show.
  useEffect(() => {
    if (variant !== "tv") return;
    window.history.pushState({ djcGuard: true }, "");
    const onPop = () => {
      window.history.pushState({ djcGuard: true }, "");
      backRef.current();
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [backRef, variant]);

  // Every new screen (and overlay) focuses its primary CTA; closing an overlay on the same screen
  // restores the focus it had before.
  const focusedScreen = useRef<string | null>(null);
  const screenKey = `${screen}-${player}`;
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (overlayOpen) {
        focusPrimary(overlayRef.current);
        return;
      }
      const back = returnFocus.current;
      returnFocus.current = null;
      const sameScreen = focusedScreen.current === screenKey;
      focusedScreen.current = screenKey;
      if (sameScreen && back && back.isConnected && !(back as HTMLButtonElement).disabled) {
        back.focus({ preventScroll: true });
        return;
      }
      focusPrimary(screenRef.current);
    });
    return () => cancelAnimationFrame(frame);
  }, [screenKey, overlayOpen]);

  // A focused button that becomes disabled (vote sent, Bee pill gone) drops focus to <body>, which a
  // remote cannot see: hand it to the screen's primary CTA.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const active = document.activeElement;
      const lost = !active || active === document.body || (active as HTMLButtonElement).disabled === true;
      if (lost && !overlayOpen) focusPrimary(screenRef.current);
    });
    return () => cancelAnimationFrame(frame);
  }, [vote, freshBeeId, simulating, overlayOpen]);

  // Verdict SFX: once per new joke_id.
  const currentResult = player === 1 ? results[0] : results[1];
  const verdictJokeId = screen === "verdict" ? (currentResult?.response.joke_judgement.joke_id ?? null) : null;
  useEffect(() => {
    if (!verdictJokeId || !currentResult || playedJoke.current === verdictJokeId) return;
    playedJoke.current = verdictJokeId;
    playSfx(currentResult.response.joke_judgement.sfx_cue);
  }, [verdictJokeId, currentResult]);

  // ---------------------------------------------------------------- render

  const replayVersion = lastResult && !isReplay(lastResult.response.aws_telemetry) ? lastResult.response.joke_judgement.ml_classification.online_centroid_version : 0;
  const centroidVersion = Math.max(live?.online_centroid_version ?? 0, centroidLocal, replayVersion);
  const topic = topics[topicIndex % Math.max(1, topics.length)] ?? null;
  const ejected = screen === "verdict" && currentResult !== null && isEjected(currentResult);

  let body: ReactNode;
  switch (screen) {
    case "title":
      body = <TitleScreen copy={copy} onStart={start} />;
      break;
    case "ready":
      body = (
        <ReadyScreen
          copy={copy}
          player={player}
          bee={freshBee}
          topic={topic}
          onUseBee={takeBee}
          onShuffle={(step) => setTopicIndex((i) => (i + step + topics.length) % topics.length)}
          onListen={listen}
        />
      );
      break;
    case "listening":
      body = (
        <ListeningScreen
          copy={copy}
          player={player}
          sampler={listenSampler}
          draft={draft}
          micLive={micLive}
          speechOn={speechOn}
          helpers={variant === "console"}
          typed={typed}
          onTyped={onTyped}
          onSample={onSample}
          onSimulateBee={() => void onSimulateBee()}
          simulating={simulating}
          onStop={stop}
        />
      );
      break;
    case "reaction":
      body = (
        <ReactionScreen
          copy={copy}
          player={player}
          sampler={reactionSampler}
          secondsLeft={secondsLeft}
          stats={micLive ? stats : null}
          fallbackVibe={defaultVibe(draft, persona)}
          onPreset={pickPreset}
        />
      );
      break;
    case "judging":
      body = <JudgingScreen copy={copy} player={player} joke={draft?.text ?? ""} />;
      break;
    case "verdict":
      body = currentResult ? (
        <VerdictScreen
          copy={copy}
          player={player}
          result={currentResult}
          isLast={player === 2}
          queuedDemo={queuedDemo && player === 1 ? queuedDemo.turn_label.toUpperCase() : null}
          vote={vote}
          onNext={next}
          onVote={(v) => void sendVote(v)}
          onInspector={() => openOverlay("inspector")}
        />
      ) : null;
      break;
    case "final":
      body =
        results[0] && results[1] ? (
          <FinalScreen copy={copy} results={[results[0], results[1]]} onPlayAgain={playAgain} onInspector={() => openOverlay("inspector")} />
        ) : (
          <TitleScreen copy={copy} onStart={start} />
        );
      break;
  }

  return (
    <StageShell
      screenKey={screenKey}
      screenRef={screenRef}
      stageRef={stageRef}
      onAir={screen === "title" ? "full" : "compact"}
      alert={ejected}
      hud={
        <HudBar
          demoOpen={demoOpen}
          sfxOn={sfxOn}
          engineLive={mode === "live" && connection !== "offline"}
          onDemoMenu={() => (demoOpen ? closeOverlays() : openOverlay("demo"))}
          onInspector={() => openOverlay("inspector")}
          onSfx={() => void toggleSfx()}
        />
      }
      overlay={
        <>
          {demoOpen && <DemoMenu rootRef={overlayRef} onRun={runDemo} onClose={closeOverlays} />}
          {inspectorOpen && (
            <InspectorOverlay
              rootRef={overlayRef}
              copy={copy}
              persona={persona}
              response={lastResult?.response ?? PREVIEW_RESPONSE}
              preview={lastResult === null}
              mode={mode}
              connection={connection}
              beeLog={live?.bee_event_log ?? []}
              centroidVersion={centroidVersion}
              onMode={setMode}
              onPersona={changePersona}
              onClose={closeOverlays}
            />
          )}
          <Toasts toasts={toasts} low={inspectorOpen} />
        </>
      }
    >
      {body}
    </StageShell>
  );
}
