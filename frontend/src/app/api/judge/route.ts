import type { DeviceTriggerRequest, DeviceTriggerResponse } from "@/lib/contracts";
import { firstIssue, judgeBody } from "@/lib/server/schemas";
import { badRequest, callUpstream, envelope, MCP_URL, readJson } from "@/lib/server/upstream";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Starts a judging turn on the device bridge (async). The verdict lands in tv-state. */
export async function POST(request: Request) {
  const parsed = judgeBody.safeParse(await readJson(request));
  if (!parsed.success) return badRequest(firstIssue(parsed.error));
  const trigger: DeviceTriggerRequest = { action: "SCORE_JOKE", wait_for_result: false, ...parsed.data };
  return envelope(await callUpstream<DeviceTriggerResponse>(MCP_URL, "/api/device/trigger", { body: trigger, withStageKey: true }));
}
