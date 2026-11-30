/** Runtime configuration from environment variables only (cross-platform; no inline env syntax). */
import { CROWD_VIBES, type CrowdVibe } from "./contracts.ts";

export type BackendMode = "http" | "agentcore";

export interface BridgeConfig {
  port: number;
  host: string;
  stageKey: string | null;
  corsOrigins: string[] | "*";
  backendMode: BackendMode;
  backendUrl: string;
  agentRuntimeArn: string | null;
  awsRegion: string;
  judgeTimeoutMs: number;
  feedbackTimeoutMs: number;
  defaultCrowdVibe: CrowdVibe;
  maxMcpSessions: number;
  mcpSessionIdleMs: number;
}

function int(value: string | undefined, fallback: number, min: number, max: number, name: string): number {
  if (value === undefined) return fallback;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
    throw new Error(`${name} must be an integer between ${min} and ${max} (got "${value}")`);
  }
  return parsed;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): BridgeConfig {
  const get = (name: string): string | undefined => {
    const value = env[name]?.trim();
    return value ? value : undefined;
  };
  const backendMode = (get("BACKEND_MODE") ?? "http").toLowerCase();
  if (backendMode !== "http" && backendMode !== "agentcore") {
    throw new Error(`BACKEND_MODE must be "http" or "agentcore" (got "${backendMode}")`);
  }
  const agentRuntimeArn = get("AGENTCORE_RUNTIME_ARN") ?? null;
  if (backendMode === "agentcore" && !agentRuntimeArn) {
    throw new Error("BACKEND_MODE=agentcore requires AGENTCORE_RUNTIME_ARN");
  }
  const vibe = (get("DEFAULT_CROWD_VIBE") ?? "PITY_CHUCKLE").toUpperCase();
  if (!(CROWD_VIBES as readonly string[]).includes(vibe)) {
    throw new Error(`DEFAULT_CROWD_VIBE must be one of ${CROWD_VIBES.join(", ")}`);
  }
  const origins = get("CORS_ORIGINS");
  return {
    port: int(get("PORT"), 8081, 0, 65535, "PORT"),
    host: get("HOST") ?? "0.0.0.0",
    stageKey: get("STAGE_KEY") ?? null,
    corsOrigins: !origins || origins === "*" ? "*" : origins.split(",").map((o) => o.trim()).filter(Boolean),
    backendMode,
    backendUrl: (get("BACKEND_URL") ?? "http://127.0.0.1:8080").replace(/\/+$/, ""),
    agentRuntimeArn,
    awsRegion: get("AWS_REGION") ?? get("AWS_DEFAULT_REGION") ?? "us-east-1",
    judgeTimeoutMs: int(get("BACKEND_TIMEOUT_MS"), 25_000, 1_000, 120_000, "BACKEND_TIMEOUT_MS"),
    feedbackTimeoutMs: int(get("FEEDBACK_TIMEOUT_MS"), 10_000, 500, 60_000, "FEEDBACK_TIMEOUT_MS"),
    defaultCrowdVibe: vibe as CrowdVibe,
    maxMcpSessions: int(get("MAX_MCP_SESSIONS"), 200, 1, 10_000, "MAX_MCP_SESSIONS"),
    mcpSessionIdleMs: int(get("MCP_SESSION_IDLE_MS"), 30 * 60_000, 10_000, 24 * 3_600_000, "MCP_SESSION_IDLE_MS"),
  };
}
