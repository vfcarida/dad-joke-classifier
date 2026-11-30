import type { HealthReport } from "@/lib/bff";
import { BACKEND_URL, callUpstream, envelope, hasStageKey, MCP_URL } from "@/lib/server/upstream";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Engine status for the AWS Live ML & Engine Inspector (3 s probes, never throws). */
export async function GET() {
  const [backend, stats, mcp] = await Promise.all([
    callUpstream<Record<string, unknown>>(BACKEND_URL, "/health", { timeoutMs: 3_000 }),
    callUpstream<Record<string, unknown>>(BACKEND_URL, "/ml/stats", { timeoutMs: 3_000 }),
    callUpstream<Record<string, unknown>>(MCP_URL, "/health", { timeoutMs: 3_000 }),
  ]);
  const report: HealthReport = {
    backend: {
      ok: backend.ok,
      ms: backend.ok ? backend.upstream_ms : null,
      url: BACKEND_URL,
      health: backend.ok ? backend.data : null,
      stats: stats.ok ? stats.data : null,
    },
    mcp: { ok: mcp.ok, ms: mcp.ok ? mcp.upstream_ms : null, url: MCP_URL, health: mcp.ok ? mcp.data : null },
    stage_key: hasStageKey,
  };
  return envelope({ ok: true, data: report, upstream_ms: Math.max(report.backend.ms ?? 0, report.mcp.ms ?? 0) });
}
