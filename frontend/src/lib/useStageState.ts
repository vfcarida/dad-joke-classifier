"use client";

/**
 * Live Fire TV state for both routes.
 *
 * Starts from the seeded DEMO_SNAPSHOT (rich first paint, identical on server and client), then
 * long-polls the device bridge (`since=<state_version>`). While the bridge is unreachable it retries
 * every 1000 ms and keeps the last good state on screen. Local stage-safe replays are overlaid until
 * the bridge confirms them or a newer live verdict arrives.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { adoptSessionId, fetchTvState } from "./api";
import type { AgentInvocationResponse, TvStateSnapshot } from "./contracts";
import { applyResponse, DEMO_SNAPSHOT } from "./fallback";

export type Connection = "connecting" | "live" | "offline";
const LONG_POLL_MS = 20_000;
const OFFLINE_RETRY_MS = 1_000;

interface Overlay {
  response: AgentInvocationResponse;
  liveJokeIdAtCreation: string | null;
}

type Waiter = { predicate: (s: TvStateSnapshot) => boolean; resolve: (s: TvStateSnapshot | null) => void };

export interface StageState {
  /** What to render: live state (or seed), with any local replay applied, and the demo preview filled in. */
  snapshot: TvStateSnapshot;
  /** The bridge's own snapshot, or null before the first successful read. */
  live: TvStateSnapshot | null;
  connection: Connection;
  /** true while the judgement on screen is the seeded demo preview. */
  preview: boolean;
  applyLocal(response: AgentInvocationResponse): void;
  /** Resolves with the first live snapshot matching `predicate`, or null on timeout / when the bridge drops. */
  waitFor(predicate: (s: TvStateSnapshot) => boolean, timeoutMs: number): Promise<TvStateSnapshot | null>;
}

export function useStageState(): StageState {
  const [live, setLive] = useState<TvStateSnapshot | null>(null);
  const [connection, setConnection] = useState<Connection>("connecting");
  const [overlay, setOverlay] = useState<Overlay | null>(null);
  const waiters = useRef(new Set<Waiter>());
  const liveRef = useRef<TvStateSnapshot | null>(null);

  const settle = useCallback((snapshot: TvStateSnapshot | null) => {
    for (const waiter of [...waiters.current]) {
      if (snapshot === null || waiter.predicate(snapshot)) {
        waiters.current.delete(waiter);
        waiter.resolve(snapshot);
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let since: number | null = null;
    let wasOffline = false;
    const loop = async () => {
      while (!controller.signal.aborted) {
        const result = await fetchTvState(since, LONG_POLL_MS, controller.signal);
        if (controller.signal.aborted) return;
        if (result.ok) {
          const snapshot = result.data;
          since = snapshot.state_version;
          liveRef.current = snapshot;
          adoptSessionId(snapshot.show_session_id);
          setLive((prev) => (prev && prev.state_version === snapshot.state_version && prev.updated_at === snapshot.updated_at ? prev : snapshot));
          setConnection("live");
          wasOffline = false;
          settle(snapshot);
        } else {
          setConnection("offline");
          if (!wasOffline) settle(null); // pending judge waits fall back at once
          wasOffline = true;
          since = null;
          await new Promise((r) => setTimeout(r, OFFLINE_RETRY_MS));
        }
      }
    };
    void loop();
    return () => controller.abort();
  }, [settle]);

  // A live verdict newer than the local replay (or the replay itself, accepted by the bridge) wins.
  useEffect(() => {
    if (!overlay || !live) return;
    const liveId = live.latest_judgement?.joke_id ?? null;
    if (liveId === overlay.response.joke_judgement.joke_id || liveId !== overlay.liveJokeIdAtCreation) setOverlay(null);
  }, [live, overlay]);

  const applyLocal = useCallback((response: AgentInvocationResponse) => {
    setOverlay({ response, liveJokeIdAtCreation: liveRef.current?.latest_judgement?.joke_id ?? null });
  }, []);

  const waitFor = useCallback((predicate: (s: TvStateSnapshot) => boolean, timeoutMs: number) => {
    return new Promise<TvStateSnapshot | null>((resolve) => {
      const waiter: Waiter = {
        predicate,
        resolve: (s) => {
          clearTimeout(timer);
          resolve(s);
        },
      };
      const timer = setTimeout(() => {
        waiters.current.delete(waiter);
        resolve(null);
      }, timeoutMs);
      waiters.current.add(waiter);
    });
  }, []);

  const { snapshot, preview } = useMemo(() => {
    let base = live ?? DEMO_SNAPSHOT;
    if (overlay) base = applyResponse(base, overlay.response);
    if (base.latest_judgement) return { snapshot: base, preview: !live && !overlay };
    // Live stage has no verdict yet: keep the seeded demo verdict on screen, flagged as a preview.
    return {
      snapshot: {
        ...base,
        latest_judgement: DEMO_SNAPSHOT.latest_judgement,
        latest_device_payload: DEMO_SNAPSHOT.latest_device_payload,
        latest_telemetry: DEMO_SNAPSHOT.latest_telemetry,
        leaderboard: base.leaderboard.length ? base.leaderboard : DEMO_SNAPSHOT.leaderboard,
        suggested_topic: base.suggested_topic ?? DEMO_SNAPSHOT.suggested_topic,
      },
      preview: true,
    };
  }, [live, overlay]);

  return { snapshot, live, connection, preview, applyLocal, waitFor };
}
