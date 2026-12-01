"use client";

/**
 * Live device-bridge state (Bee Frontier utterances, show session, centroid version, persona).
 *
 * Long-polls tv-state (`since=<state_version>&wait_ms=20000`), so a Bee utterance lands in well under
 * a second. While the bridge is unreachable it retries every 1000 ms and keeps the last good snapshot.
 */
import { useEffect, useState } from "react";
import { adoptSessionId, fetchTvState } from "./api";
import type { TvStateSnapshot } from "./contracts";

export type Connection = "connecting" | "live" | "offline";
const LONG_POLL_MS = 20_000;
const RETRY_MS = 1_000;

export function useStageState(): { live: TvStateSnapshot | null; connection: Connection } {
  const [live, setLive] = useState<TvStateSnapshot | null>(null);
  const [connection, setConnection] = useState<Connection>("connecting");

  useEffect(() => {
    const controller = new AbortController();
    let since: number | null = null;
    const loop = async () => {
      while (!controller.signal.aborted) {
        const result = await fetchTvState(since, LONG_POLL_MS, controller.signal);
        if (controller.signal.aborted) return;
        if (result.ok) {
          const snapshot = result.data;
          since = snapshot.state_version;
          adoptSessionId(snapshot.show_session_id);
          setLive((prev) => (prev && prev.state_version === snapshot.state_version && prev.updated_at === snapshot.updated_at ? prev : snapshot));
          setConnection("live");
        } else {
          setConnection("offline");
          since = null;
          await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
        }
      }
    };
    void loop();
    return () => controller.abort();
  }, []);

  return { live, connection };
}
