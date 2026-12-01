import type { DeviceTriggerRequest, DeviceTriggerResponse } from "@/lib/contracts";
import { firstIssue, judgeBody } from "@/lib/server/schemas";
import { badRequest, callUpstream, envelope, MCP_URL, readJson } from "@/lib/server/upstream";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The bridge gives the backend 25 s (BACKEND_TIMEOUT_MS), then answers with its own stage-safe replay. */
const WAIT_TIMEOUT_MS = 27_000;

/**
 * Starts a judging turn on the device bridge (SCORE_JOKE). With wait_for_result the answer carries
 * the verdict (agent_response); without it the turn runs async and the verdict lands in tv-state.
 */
export async function POST(request: Request) {
  const parsed = judgeBody.safeParse(await readJson(request));
  if (!parsed.success) return badRequest(firstIssue(parsed.error));
  const { wait_for_result = false, ...turn } = parsed.data;
  const trigger: DeviceTriggerRequest = { action: "SCORE_JOKE", wait_for_result, ...turn };
  return envelope(
    await callUpstream<DeviceTriggerResponse>(MCP_URL, "/api/device/trigger", {
      body: trigger,
      withStageKey: true,
      timeoutMs: wait_for_result ? WAIT_TIMEOUT_MS : undefined,
    }),
  );
}
