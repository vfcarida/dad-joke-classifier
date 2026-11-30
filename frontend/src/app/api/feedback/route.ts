import type { DeviceTriggerResponse } from "@/lib/contracts";
import { feedbackBody, firstIssue } from "@/lib/server/schemas";
import { badRequest, callUpstream, envelope, MCP_URL, readJson } from "@/lib/server/upstream";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Crowd vote for the latest verdict. The device bridge forwards it to backend POST /ml/feedback
 * (online centroid update) and syncs online_centroid_version to every screen.
 */
export async function POST(request: Request) {
  const parsed = feedbackBody.safeParse(await readJson(request));
  if (!parsed.success) return badRequest(firstIssue(parsed.error));
  return envelope(
    await callUpstream<DeviceTriggerResponse>(MCP_URL, "/api/device/trigger", {
      body: { action: "CROWD_FEEDBACK", crowd_vote: parsed.data.crowd_vote },
      withStageKey: true,
      timeoutMs: 12_000,
    }),
  );
}
