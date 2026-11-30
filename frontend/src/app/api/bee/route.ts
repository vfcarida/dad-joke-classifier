import type { BeeWebhookAck } from "@/lib/contracts";
import { beeBody, firstIssue } from "@/lib/server/schemas";
import { badRequest, callUpstream, envelope, MCP_URL, readJson } from "@/lib/server/upstream";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** One-click Bee Frontier simulation: posts the same payload shape `bee stream` sends. */
export async function POST(request: Request) {
  const parsed = beeBody.safeParse(await readJson(request));
  if (!parsed.success) return badRequest(firstIssue(parsed.error));
  const payload = {
    type: "new-utterance",
    data: { utterance: { text: parsed.data.text, speaker: parsed.data.speaker ?? "Stage Comedian", timestamp: new Date().toISOString() } },
  };
  return envelope(await callUpstream<BeeWebhookAck>(MCP_URL, "/api/device/bee-webhook", { body: payload, withStageKey: true }));
}
