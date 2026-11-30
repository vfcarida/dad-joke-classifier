import type { NextRequest } from "next/server";
import type { TvStateSnapshot } from "@/lib/contracts";
import { callUpstream, envelope, MCP_URL } from "@/lib/server/upstream";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Same-origin proxy for GET tv-state (plain or long-poll), used when NEXT_PUBLIC_MCP_URL is unset. */
export async function GET(request: NextRequest) {
  const since = Number.parseInt(request.nextUrl.searchParams.get("since") ?? "", 10);
  const waitMs = Math.min(Math.max(Number.parseInt(request.nextUrl.searchParams.get("wait_ms") ?? "0", 10) || 0, 0), 25_000);
  const query = Number.isInteger(since) && since >= 0 ? `?since=${since}&wait_ms=${waitMs}` : "";
  return envelope(await callUpstream<TvStateSnapshot>(MCP_URL, `/api/device/tv-state${query}`, { timeoutMs: waitMs + 5_000 }));
}
