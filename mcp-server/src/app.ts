/** Builds the device bridge (Express app + MCP sessions + stage engine) without listening. */
import cors from "cors";
import express, { type ErrorRequestHandler, type Express } from "express";
import { SEED } from "./contracts.ts";
import type { BridgeConfig } from "./config.ts";
import { createBackendClient, type BackendClient } from "./backend/client.ts";
import { StageEngine } from "./engine.ts";
import { stageKeyGuard } from "./http/auth.ts";
import { mountRoutes } from "./http/routes.ts";
import { log } from "./log.ts";
import { McpSessions } from "./mcp/sessions.ts";
import { TvStateStore } from "./state/store.ts";
import { errorMessage, newShowSessionId } from "./util.ts";

export interface Bridge {
  app: Express;
  engine: StageEngine;
  store: TvStateStore;
  sessions: McpSessions;
  close(): Promise<void>;
}

export function createBridge(config: BridgeConfig, overrides: { backend?: BackendClient } = {}): Bridge {
  const store = new TvStateStore({ ...structuredClone(SEED.initial_tv_state), show_session_id: newShowSessionId() });
  const engine = new StageEngine(config, store, overrides.backend ?? createBackendClient(config));
  const sessions = new McpSessions(engine, config.maxMcpSessions, config.mcpSessionIdleMs);

  const app = express();
  app.disable("x-powered-by");
  // CORS first, before every route, so browser clients can read Mcp-Session-Id.
  app.use(
    cors({
      origin: config.corsOrigins,
      methods: ["GET", "POST", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "mcp-session-id", "mcp-protocol-version"],
      exposedHeaders: ["Mcp-Session-Id"],
      maxAge: 600,
    }),
  );
  mountRoutes(app, { engine, sessions, requireStageKey: stageKeyGuard(config.stageKey) });
  app.use((_req, res) => {
    res.status(404).json({ error_code: "NOT_FOUND", message: "No such route." });
  });
  const onError: ErrorRequestHandler = (error, _req, res, _next) => {
    const status = typeof error?.status === "number" && error.status >= 400 && error.status < 500 ? error.status : 500;
    if (status === 500) log.error("unhandled_error", { error: errorMessage(error) });
    if (res.headersSent) return;
    res.status(status).json({
      error_code: status === 500 ? "INTERNAL_ERROR" : "INVALID_REQUEST",
      message: status === 500 ? "Unexpected server error." : errorMessage(error),
    });
  };
  app.use(onError);

  return {
    app,
    engine,
    store,
    sessions,
    async close() {
      store.releaseWaiters();
      await sessions.closeAll();
    },
  };
}
