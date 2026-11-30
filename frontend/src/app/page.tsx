"use client";

/**
 * Judge Control Center (/).
 *
 * One judge path for every source (typed joke, Bee Frontier utterance, demo scenario):
 *   /api/judge -> device bridge SCORE_JOKE (async) -> verdict lands in tv-state (long-poll).
 * Stage-safe mode, an unreachable bridge, a refusal or a late verdict all become a local seed replay
 * (RUNTIME_FIXTURE) that is also pushed to the Fire TV, so the show never stalls or shows an error.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ArchitectureModal } from "@/components/judge/ArchitectureModal";
import { BeeFeed } from "@/components/judge/BeeFeed";
import { CommandBar } from "@/components/judge/CommandBar";
import { InspectorDrawer } from "@/components/judge/InspectorDrawer";
import { JokeComposer, type RecordingState } from "@/components/judge/JokeComposer";
import { PipelinePulse } from "@/components/judge/PipelinePulse";
import { ResultCard } from "@/components/judge/ResultCard";
import { TrainerBar } from "@/components/judge/TrainerBar";
import { TvPreview } from "@/components/judge/TvPreview";
import { ToastStack, useToasts } from "@/components/ui/Toasts";
import { captureRoomReaction, MicUnavailableError, PRESET_GENERATORS, stageFallbackTelemetry, WAVEFORM_BARS } from "@/lib/acousticMeter";
import {
  getMode,
  getServerMode,
  getSessionId,
  pushReplayToTv,
  requestFeedback,
  requestJudge,
  requestPersona,
  requestResetStage,
  requestStageStatus,
  resetSessionId,
  simulateBee,
  subscribeMode,
  type EngineMode,
  type JudgeInput,
} from "@/lib/api";
import {
  SCENARIO_TURNS,
  SEED,
  type AcousticTelemetry,
  type AgentInvocationRequest,
  type AgentInvocationResponse,
  type BeeUtterance,
  type CrowdVibe,
  type CrowdVote,
  type PersonaMode,
  type ScenarioTurn,
  type TvStateSnapshot,
} from "@/lib/contracts";
import { DEMO_SNAPSHOT, matchesHecklerPolicy, replayJudgement, responseFromSnapshot, SAMPLE_BEE_LOG } from "@/lib/fallback";
import { modelName, slugify, vibeLabel } from "@/lib/format";
import { useStageState, type Connection } from "@/lib/useStageState";

/** The bridge's own backend timeout is 25 s (then it replays a fixture itself); wait a little longer. */
const VERDICT_WAIT_MS = 30_000;
/** Scenario 3: how long the crimson ejection stays on stage before Turn 4. */
const NEXT_TURN_PAUSE_MS = 5_000;
const DEFAULT_COMEDIAN = "Stage Comedian";
const IDLE_BARS = Array.from({ length: WAVEFORM_BARS }, () => 0.04);

const FIRST_TURN = SEED.demo_scenarios[0]?.turns[0] ?? null;
const BEE_SIM_TURNS: ScenarioTurn[] = SEED.demo_scenarios.flatMap((s) => s.turns).filter((t) => !matchesHecklerPolicy(t.request.joke_text));
const FALLBACK_RESPONSE = responseFromSnapshot(DEMO_SNAPSHOT) as AgentInvocationResponse;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const sameText = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** A seeded scenario line keeps its scenario_id, so a stage-safe replay shows the matching fixture. */
function scenarioIdFor(text: string): string | null {
  for (const turn of SCENARIO_TURNS.values()) if (sameText(turn.request.joke_text, text)) return turn.scenario_id;
  return null;
}

function presetFor(turn: ScenarioTurn, selected: CrowdVibe): CrowdVibe {
  return turn.alternate_acoustic_preset === selected ? selected : turn.acoustic_preset;
}

/** Keeps the latest value readable from async handlers without re-creating them. */
function useLatest<T>(value: T) {
  const ref = useRef(value);
  useEffect(() => {
    ref.current = value;
  }, [value]);
  return ref;
}

export default function JudgeControlCenter() {
  const stage = useStageState();
  const { snapshot, live, connection, preview } = stage;
  const mode = useSyncExternalStore(subscribeMode, getMode, getServerMode);
  const { toasts, push } = useToasts();

  const [persona, setPersona] = useState<PersonaMode>(DEMO_SNAPSHOT.persona_mode);
  const [jokeText, setJokeText] = useState(FIRST_TURN?.request.joke_text ?? "");
  const [comedian, setComedian] = useState(FIRST_TURN?.request.comedian_name ?? DEFAULT_COMEDIAN);
  const [vibe, setVibe] = useState<CrowdVibe>(FIRST_TURN?.acoustic_preset ?? "PITY_CHUCKLE");
  const [captured, setCaptured] = useState<AcousticTelemetry | null>(null);
  const [useCaptured, setUseCaptured] = useState(false);
  const [recording, setRecording] = useState<RecordingState | null>(null);
  const [handsFree, setHandsFree] = useState(true);
  const [busySince, setBusySince] = useState<number | null>(null);
  const [scenarioRunning, setScenarioRunning] = useState(false);
  const [voting, setVoting] = useState(false);
  const [simulating, setSimulating] = useState(false);
  const [feedbackVersion, setFeedbackVersion] = useState<number | null>(null);
  const [localBee, setLocalBee] = useState<BeeUtterance[]>([]);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [architectureOpen, setArchitectureOpen] = useState(false);

  const busyRef = useRef(false);
  const recordingRef = useRef(false);
  const captureAbort = useRef<AbortController | null>(null);
  const beeCursor = useRef(0);
  const seenBee = useRef<string | null | undefined>(undefined);
  const liveRef = useLatest<TvStateSnapshot | null>(live);
  const modeRef = useLatest<EngineMode>(mode);
  const connectionRef = useLatest<Connection>(connection);
  const personaRef = useLatest(persona);
  const vibeRef = useLatest(vibe);
  const handsFreeRef = useLatest(handsFree);
  const reactionRef = useLatest({ captured, useCaptured });

  const response = responseFromSnapshot(snapshot) ?? FALLBACK_RESPONSE;
  const telemetry = response.aws_telemetry;
  const verdictTag = response.joke_judgement.verdict_tag;
  const beeLog = live?.bee_event_log.length ? live.bee_event_log : [...localBee, ...SAMPLE_BEE_LOG];
  const latestBee = beeLog[0] ?? null;
  const busy = busySince !== null || scenarioRunning || recording !== null;
  const snapshotVersion = snapshot.online_centroid_version;
  const centroidVersion = feedbackVersion !== null && feedbackVersion > snapshotVersion ? feedbackVersion : snapshotVersion;
  const trainerBlocked = preview
    ? "Judge a joke first: the seeded preview is not a live turn."
    : verdictTag === "HOOKED_OFF_STAGE"
      ? "Guardrail-ejected jokes are redacted and never train the classifier."
      : null;

  // Another console (or the TV) switched the persona: follow it.
  const livePersona = live?.persona_mode;
  useEffect(() => {
    if (livePersona) setPersona(livePersona);
  }, [livePersona]);

  useEffect(() => () => captureAbort.current?.abort(), []);

  // ---------------------------------------------------------------- judging

  const judge = useCallback(
    async (input: JudgeInput): Promise<AgentInvocationResponse | null> => {
      if (busyRef.current || liveRef.current?.is_judging) {
        push("info", "The judges are still deliberating on the last joke.");
        return null;
      }
      busyRef.current = true;
      setBusySince(performance.now());
      const current = liveRef.current;
      const request: AgentInvocationRequest = { session_id: current?.show_session_id ?? getSessionId(), ...input };
      let note =
        modeRef.current === "stage-safe" ? "Stage Safe Fallback mode: seeded Bedrock replay on stage." : "Device bridge offline: stage-safe replay on stage.";
      try {
        if (modeRef.current === "live" && connectionRef.current !== "offline") {
          const previous = current?.latest_judgement?.joke_id ?? null;
          // Registered before the request: an instant bridge-side replay can land before the 200 does.
          const verdict = stage.waitFor((s) => !s.is_judging && s.latest_judgement !== null && s.latest_judgement.joke_id !== previous, VERDICT_WAIT_MS);
          const result = await requestJudge(input);
          if (result.ok && result.data.accepted) {
            const settled = await verdict;
            const verdictResponse = settled ? responseFromSnapshot(settled) : null;
            if (verdictResponse) return verdictResponse;
            note = "No verdict from the cloud in time: stage-safe replay on stage.";
          } else {
            note = result.ok ? `${result.data.reason ?? "Turn not accepted"} Stage-safe replay on stage.` : "Cloud unreachable: stage-safe replay on stage.";
          }
        }
        const replay = replayJudgement(request);
        stage.applyLocal(replay);
        void pushReplayToTv(replay);
        push("info", note);
        return replay;
      } finally {
        busyRef.current = false;
        setBusySince(null);
      }
    },
    [connectionRef, liveRef, modeRef, push, stage],
  );

  const currentReaction = useCallback((): AcousticTelemetry => {
    const { captured: last, useCaptured: useLast } = reactionRef.current;
    return useLast && last ? last : PRESET_GENERATORS[vibeRef.current]();
  }, [reactionRef, vibeRef]);

  const captureRoom = useCallback(async (): Promise<AcousticTelemetry | null> => {
    if (recordingRef.current) return null;
    recordingRef.current = true;
    const controller = new AbortController();
    captureAbort.current = controller;
    setRecording({ elapsed_ms: 0, level: 0, bars: IDLE_BARS });
    try {
      const result = await captureRoomReaction({ onFrame: setRecording, signal: controller.signal });
      push("success", `Room captured: ${vibeLabel(personaRef.current, result.crowd_vibe)} (peak ${result.peak_db} dB, ${result.laugh_burst_count} laugh bursts).`);
      setCaptured(result);
      setUseCaptured(true);
      return result;
    } catch (error) {
      if (controller.signal.aborted) return null;
      const fallback = stageFallbackTelemetry(vibeRef.current);
      const why = error instanceof MicUnavailableError ? error.message : "Microphone capture stopped.";
      push("info", `${why} Using the ${vibeLabel(personaRef.current, fallback.crowd_vibe)} preset.`);
      setCaptured(fallback);
      setUseCaptured(true);
      return fallback;
    } finally {
      recordingRef.current = false;
      captureAbort.current = null;
      setRecording(null);
    }
  }, [personaRef, push, vibeRef]);

  const judgeComposer = useCallback(() => {
    const text = jokeText.trim();
    if (!text) return;
    const name = comedian.trim() || DEFAULT_COMEDIAN;
    void judge({
      joke_text: text,
      comedian_name: name,
      actor_id: slugify(name),
      scenario_id: scenarioIdFor(text),
      persona_mode: persona,
      input_source: latestBee && sameText(latestBee.utterance_text, text) ? "BEE_FRONTIER" : "JUDGE_CONSOLE",
      acoustic_telemetry: currentReaction(),
    });
  }, [comedian, currentReaction, judge, jokeText, latestBee, persona]);

  const runTurn = useCallback(
    (turn: ScenarioTurn, personaMode: PersonaMode) => {
      const preset = presetFor(turn, vibeRef.current);
      setJokeText(turn.request.joke_text);
      setComedian(turn.request.comedian_name);
      setVibe(preset);
      setUseCaptured(false);
      return judge({
        joke_text: turn.request.joke_text,
        comedian_name: turn.request.comedian_name,
        actor_id: turn.request.actor_id,
        scenario_id: turn.scenario_id,
        persona_mode: personaMode,
        input_source: turn.request.input_source,
        acoustic_telemetry: PRESET_GENERATORS[preset](),
      });
    },
    [judge, vibeRef],
  );

  const runScenario = useCallback(
    async (index: number) => {
      const scenario = SEED.demo_scenarios[index];
      if (!scenario || busyRef.current) return;
      setScenarioRunning(true);
      try {
        for (const [i, turn] of scenario.turns.entries()) {
          if (i > 0) {
            push("info", `${turn.turn_label} in ${NEXT_TURN_PAUSE_MS / 1000} s: the show goes on.`);
            await sleep(NEXT_TURN_PAUSE_MS);
          }
          if (!(await runTurn(turn, personaRef.current))) break;
        }
      } finally {
        setScenarioRunning(false);
      }
    },
    [personaRef, push, runTurn],
  );

  const runKeynote = useCallback(async () => {
    setScenarioRunning(true);
    try {
      await runTurn(SEED.keynote_sample.turn, "KEYNOTE_SENTIMENT_B2B");
    } finally {
      setScenarioRunning(false);
    }
  }, [runTurn]);

  // ---------------------------------------------------------------- Bee Frontier

  /** Hands-free Bee turn: the live mic when that is the selected reaction source, else the selected preset. */
  const runBeeTurn = useCallback(
    async (utterance: BeeUtterance) => {
      if (busyRef.current || recordingRef.current) return;
      const { captured: last, useCaptured: useLast } = reactionRef.current;
      let reaction: AcousticTelemetry | null;
      if (useLast && last?.source_mode === "LIVE_MICROPHONE") {
        if (connectionRef.current === "live") void requestStageStatus("LISTENING_TO_CROWD", false);
        reaction = await captureRoom();
      } else {
        reaction = currentReaction();
      }
      if (!reaction) return;
      await judge({
        joke_text: utterance.utterance_text,
        comedian_name: utterance.speaker,
        actor_id: slugify(utterance.speaker),
        scenario_id: scenarioIdFor(utterance.utterance_text),
        persona_mode: personaRef.current,
        input_source: "BEE_FRONTIER",
        acoustic_telemetry: reaction,
      });
    },
    [captureRoom, connectionRef, currentReaction, judge, personaRef, reactionRef],
  );

  const onBeeUtterance = useCallback(
    (utterance: BeeUtterance) => {
      setJokeText(utterance.utterance_text);
      setComedian(utterance.speaker);
      if (utterance.auto_score) {
        push("info", "Bee auto-score is on: the device bridge is judging this one.");
      } else if (handsFreeRef.current) {
        void runBeeTurn(utterance);
      } else {
        push("info", `Bee Frontier heard ${utterance.speaker}. Press Classify & Judge on Bedrock.`);
      }
    },
    [handsFreeRef, push, runBeeTurn],
  );

  // A new live Bee utterance (real wearable or the simulate button) starts a turn.
  const liveBee = live?.latest_bee_utterance ?? null;
  const hasLive = live !== null;
  useEffect(() => {
    if (!hasLive) return;
    const id = liveBee?.utterance_id ?? null;
    if (seenBee.current === undefined) {
      seenBee.current = id; // the utterance already on stage when the console opened is history
      return;
    }
    if (!liveBee || id === seenBee.current) return;
    seenBee.current = id;
    onBeeUtterance(liveBee);
  }, [hasLive, liveBee, onBeeUtterance]);

  const simulate = useCallback(async () => {
    const lines = personaRef.current === "KEYNOTE_SENTIMENT_B2B" ? [SEED.keynote_sample.turn] : BEE_SIM_TURNS;
    const turn = lines[beeCursor.current % lines.length];
    if (!turn) return;
    beeCursor.current += 1;
    setSimulating(true);
    const result = await simulateBee(turn.request.joke_text, turn.request.comedian_name);
    setSimulating(false);
    if (result.ok && result.data.accepted && connectionRef.current === "live") return; // arrives via tv-state, like a real Bee
    const utterance: BeeUtterance = {
      utterance_id: `bee-local-${Date.now().toString(36)}`,
      utterance_text: turn.request.joke_text,
      speaker: turn.request.comedian_name,
      timestamp: null,
      received_at: new Date().toISOString(),
      auto_score: false,
    };
    setLocalBee((list) => [utterance, ...list].slice(0, 20));
    push("info", "Bee bridge offline: utterance captured locally.");
    onBeeUtterance(utterance);
  }, [connectionRef, onBeeUtterance, personaRef, push]);

  const fillFromBee = useCallback((utterance: BeeUtterance | null) => {
    if (!utterance) return;
    setJokeText(utterance.utterance_text);
    setComedian(utterance.speaker);
  }, []);

  // ---------------------------------------------------------------- online ML trainer

  const vote = useCallback(
    async (crowdVote: CrowdVote) => {
      setVoting(true);
      try {
        if (modeRef.current === "live") {
          const result = await requestFeedback(crowdVote);
          if (result.ok && result.data.accepted && result.data.online_feedback) {
            const feedback = result.data.online_feedback;
            if (feedback.fallback_used.includes("RUNTIME_FIXTURE")) {
              push("info", "Stage-safe replay: vote noted, centroids unchanged.");
            } else {
              setFeedbackVersion(feedback.online_centroid_version);
              push("ml", `ML Centroid v${feedback.online_centroid_version} updated in real time!`);
            }
            return;
          }
          if (result.ok) {
            push("info", result.data.reason ?? "Vote not applied.");
            return;
          }
        }
        push("info", "Stage-safe mode: vote noted locally, live centroids unchanged.");
      } finally {
        setVoting(false);
      }
    },
    [modeRef, push],
  );

  // ---------------------------------------------------------------- show controls

  const switchPersona = useCallback((next: PersonaMode) => {
    setPersona(next);
    void requestPersona(next);
  }, []);

  const newShow = useCallback(async () => {
    setFeedbackVersion(null);
    setLocalBee([]);
    setCaptured(null);
    setUseCaptured(false);
    const result = await requestResetStage();
    if (result.ok && result.data.accepted) {
      push("success", "New show started: fresh session, fresh AgentCore Memory.");
    } else {
      resetSessionId();
      push("info", "Device bridge offline: new local show session.");
    }
  }, [push]);

  const closeInspector = useCallback(() => setInspectorOpen(false), []);
  const closeArchitecture = useCallback(() => setArchitectureOpen(false), []);
  const openArchitecture = useCallback(() => setArchitectureOpen(true), []);

  return (
    <div className="min-h-screen bg-stage text-ink">
      <CommandBar
        persona={persona}
        onPersona={switchPersona}
        onScenario={(i) => void runScenario(i)}
        onKeynote={() => void runKeynote()}
        onReset={() => void newShow()}
        busy={busy}
        inspectorOpen={inspectorOpen}
        onInspector={() => setInspectorOpen((open) => !open)}
        latencyMs={telemetry.latency_ms.total}
        activeModel={modelName(telemetry.llm_model_id)}
        mode={mode}
      />

      <main className="mx-auto grid max-w-[1600px] gap-4 px-4 py-4 lg:grid-cols-[minmax(0,65fr)_minmax(0,35fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          <JokeComposer
            persona={persona}
            jokeText={jokeText}
            comedian={comedian}
            onJokeText={setJokeText}
            onComedian={setComedian}
            latestBee={latestBee}
            onUseBee={() => fillFromBee(latestBee)}
            vibe={vibe}
            onVibe={(v) => {
              setVibe(v);
              setUseCaptured(false);
            }}
            captured={captured}
            useCaptured={useCaptured}
            onUseCaptured={() => setUseCaptured(true)}
            recording={recording}
            onRecord={() => void captureRoom()}
            handsFree={handsFree}
            onHandsFree={setHandsFree}
            busy={busy}
            onJudge={judgeComposer}
          />
          <PipelinePulse busySince={busySince} telemetry={busySince === null ? telemetry : null} verdict={verdictTag} />
          <TrainerBar version={centroidVersion} busy={voting || busy || trainerBlocked !== null} disabledReason={trainerBlocked} onVote={(v) => void vote(v)} />
          <ResultCard response={response} persona={persona} leaderboard={snapshot.leaderboard} preview={preview} />
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <BeeFeed log={beeLog} live={Boolean(live?.bee_event_log.length)} onSimulate={() => void simulate()} onUse={fillFromBee} simulating={simulating} />
          <TvPreview />
        </div>
      </main>

      {inspectorOpen && (
        <InspectorDrawer
          response={response}
          persona={persona}
          mode={mode}
          connection={connection}
          centroidVersion={centroidVersion}
          onClose={closeInspector}
          onArchitecture={openArchitecture}
        />
      )}
      {architectureOpen && <ArchitectureModal onClose={closeArchitecture} />}
      <ToastStack toasts={toasts} />
    </div>
  );
}
