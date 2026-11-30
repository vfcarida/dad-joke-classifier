import type { DeviceTriggerResponse, TvStateSnapshot } from "@/lib/contracts";
import { firstIssue, stageBody } from "@/lib/server/schemas";
import { badRequest, callUpstream, envelope, MCP_URL, readJson } from "@/lib/server/upstream";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Persona switch / stage updates (POST tv-state) and NEXT_PROMPT / RESET_STAGE (POST trigger). */
export async function POST(request: Request) {
  const parsed = stageBody.safeParse(await readJson(request));
  if (!parsed.success) return badRequest(firstIssue(parsed.error));
  const body = parsed.data;
  if ("update" in body) {
    return envelope(await callUpstream<TvStateSnapshot>(MCP_URL, "/api/device/tv-state", { body: body.update, withStageKey: true }));
  }
  return envelope(await callUpstream<DeviceTriggerResponse>(MCP_URL, "/api/device/trigger", { body: body.trigger, withStageKey: true }));
}
