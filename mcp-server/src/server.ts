/**
 * Dad Joke Classifier device bridge: Bee Frontier webhook + Fire TV state + MCP Streamable HTTP.
 *
 *   npm run dev          (tsx watch, reads PORT / BACKEND_URL / STAGE_KEY from the environment)
 *   npm run build        (typecheck + bundle to dist/server.cjs)
 *   npm start            (node dist/server.cjs)
 */
import { existsSync } from "node:fs";
import type { Server } from "node:http";
import { resolve } from "node:path";
import { createBridge } from "./app.ts";
import { loadConfig } from "./config.ts";
import { CONTRACT_VERSION, MCP_PROTOCOL_VERSION } from "./contracts.ts";
import { log } from "./log.ts";

function main(): void {
  // Optional gitignored mcp-server/.env.local; real environment variables always win.
  const envFile = resolve(process.cwd(), ".env.local");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  const config = loadConfig();
  const bridge = createBridge(config);
  const server: Server = bridge.app.listen(config.port, config.host, () => {
    log.info("mcp_server_listening", {
      url: `http://${config.host === "0.0.0.0" ? "localhost" : config.host}:${config.port}`,
      mcp_endpoint: "/mcp",
      mcp_protocol_version: MCP_PROTOCOL_VERSION,
      contract_version: CONTRACT_VERSION,
      backend_mode: config.backendMode,
      backend_target: config.backendMode === "agentcore" ? config.agentRuntimeArn : config.backendUrl,
      stage_key: config.stageKey ? "set" : "unset",
    });
  });
  server.keepAliveTimeout = 30_000; // longer than the 25 s long-poll cap
  server.headersTimeout = 35_000;

  let stopping = false;
  const shutdown = (signal: string) => {
    if (stopping) return;
    stopping = true;
    log.info("mcp_server_stopping", { signal });
    void bridge.close().finally(() => server.close(() => process.exit(0)));
    setTimeout(() => process.exit(0), 3_000).unref();
  };
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

main();
