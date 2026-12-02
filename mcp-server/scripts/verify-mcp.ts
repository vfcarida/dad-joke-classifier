/**
 * Cross-platform verification for the mcp-server device bridge (Windows, macOS, Linux).
 *
 *   npx tsx mcp-server/scripts/verify-mcp.ts                    (from the repo root)
 *   npm --prefix mcp-server run verify
 *
 * Options:
 *   --backend auto   (default) use http://127.0.0.1:8080 if healthy, else spawn backend/server.py
 *                    offline (DJC_OFFLINE=1) when backend/.venv exists, else fallback-only
 *   --backend spawn | none | <url>
 *
 * Starts the bridge in-process on a free port, then checks MCP Streamable HTTP (2025-11-25), CORS,
 * the Bee webhook, Fire TV long-poll sync, /api/device/trigger and the seed-data fallback. When the
 * backend venv exists, every payload the TypeScript server produced is re-validated by contracts/models.py.
 * Exit code 0 only when every check passes.
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { createBridge, type Bridge } from "../src/app.ts";
import { loadConfig } from "../src/config.ts";
import {
  CONTRACT_VERSION,
  MCP_META_KEY,
  MCP_PROTOCOL_VERSION,
  SCENARIO_TURNS,
  SEED,
  type AgentInvocationResponse,
  type BeeWebhookAck,
  type DeviceTriggerResponse,
  type TvStateSnapshot,
} from "../src/contracts.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..", "..");
const STAGE_KEY = "verify-stage-key";
const ORIGIN = "http://firetv.local:3000";
const EXPECTED_TOOLS = ["submit_spoken_dad_joke", "get_firetv_stage_state", "submit_crowd_ml_feedback", "get_next_dad_joke_prompt"];

// ---------------------------------------------------------------- harness

interface Row {
  name: string;
  ok: boolean;
  detail: string;
}
const rows: Row[] = [];
const notes: string[] = [];
const produced: Record<string, unknown[]> = { TvStateSnapshot: [], BeeWebhookAck: [], DeviceTriggerResponse: [], AgentInvocationResponse: [], OnlineFeedbackResponse: [], DadJokePrompt: [] };

function expect(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function check(name: string, fn: () => Promise<string | void>): Promise<void> {
  try {
    const detail = (await fn()) ?? "";
    rows.push({ name, ok: true, detail });
  } catch (error) {
    rows.push({ name, ok: false, detail: error instanceof Error ? error.message : String(error) });
  }
}

function keep(model: keyof typeof produced, value: unknown): void {
  produced[model]?.push(structuredClone(value));
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address() as AddressInfo;
  await new Promise<void>((r) => server.close(() => r()));
  return port;
}

async function healthy(url: string, timeoutMs = 1500): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetch(`${url}/health`, { signal: AbortSignal.timeout(timeoutMs) });
    return res.ok ? ((await res.json()) as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function venvPython(): string | null {
  for (const candidate of [join(REPO, "backend", ".venv", "Scripts", "python.exe"), join(REPO, "backend", ".venv", "bin", "python")]) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

// ---------------------------------------------------------------- backend selection

interface BackendHandle {
  url: string | null;
  label: string;
  child: ChildProcess | null;
}

/** A running backend protected by a different STAGE_KEY answers 401; then verify spawns its own. */
async function acceptsStageKey(url: string): Promise<boolean> {
  try {
    const res = await fetch(`${url}/ml/feedback`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-stage-key": STAGE_KEY },
      body: "{}",
      signal: AbortSignal.timeout(3_000),
    });
    return res.status !== 401;
  } catch {
    return false;
  }
}

async function startBackend(mode: string, bridgeUrl: string): Promise<BackendHandle> {
  if (mode === "none") return { url: null, label: "none (seed-data fallback only)", child: null };
  if (mode !== "auto" && mode !== "spawn") return { url: mode.replace(/\/+$/, ""), label: `external ${mode}`, child: null };
  if (mode === "auto") {
    const existing = await healthy("http://127.0.0.1:8080");
    if (existing && String(existing.contract_version ?? "") === CONTRACT_VERSION && (await acceptsStageKey("http://127.0.0.1:8080"))) {
      return { url: "http://127.0.0.1:8080", label: "running backend on :8080", child: null };
    }
  }
  const python = venvPython();
  if (!python) return { url: null, label: "none (backend/.venv missing; seed-data fallback only)", child: null };
  const port = await freePort();
  const child = spawn(python, [join(REPO, "backend", "server.py")], {
    cwd: REPO,
    env: {
      ...process.env,
      DJC_OFFLINE: "1",
      DEMO_OFFLINE_FALLBACK: "",
      HOST: "127.0.0.1",
      PORT: String(port),
      MCP_SERVER_URL: bridgeUrl,
      STAGE_KEY,
      DJC_ML_CACHE_DIR: mkdtempSync(join(tmpdir(), "djc-verify-ml-")),
      PYTHONIOENCODING: "utf-8",
    },
    stdio: "ignore",
    windowsHide: true,
  });
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 120; i += 1) {
    if (await healthy(url, 500)) return { url, label: `spawned backend/server.py (DJC_OFFLINE=1) on :${port}`, child };
    if (child.exitCode !== null) break;
    await sleep(250);
  }
  child.kill();
  return { url: null, label: "none (backend failed to start; seed-data fallback only)", child: null };
}

// ---------------------------------------------------------------- HTTP helpers

interface HttpResult<T = unknown> {
  status: number;
  headers: Headers;
  body: T;
  ms: number;
}

async function http<T = unknown>(url: string, init: RequestInit & { json?: unknown } = {}): Promise<HttpResult<T>> {
  const headers = new Headers(init.headers);
  let body = init.body;
  if (init.json !== undefined) {
    headers.set("content-type", "application/json");
    body = JSON.stringify(init.json);
  }
  const started = performance.now();
  const res = await fetch(url, { ...init, headers, body, signal: init.signal ?? AbortSignal.timeout(30_000) });
  const text = await res.text();
  const ms = performance.now() - started;
  let parsed: unknown = text;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    // keep raw text
  }
  return { status: res.status, headers: res.headers, body: parsed as T, ms };
}

class RawMcp {
  sessionId: string | null = null;
  #id = 0;
  constructor(
    private readonly url: string,
    private readonly key: string | null = STAGE_KEY,
  ) {}

  async send(method: string, params?: unknown, notification = false): Promise<HttpResult<Record<string, any>>> {
    const headers: Record<string, string> = {
      accept: "application/json, text/event-stream",
      origin: ORIGIN,
      "mcp-protocol-version": MCP_PROTOCOL_VERSION,
    };
    if (this.key) headers["x-stage-key"] = this.key;
    if (this.sessionId) headers["mcp-session-id"] = this.sessionId;
    const message: Record<string, unknown> = { jsonrpc: "2.0", method };
    if (params !== undefined) message.params = params;
    if (!notification) message.id = ++this.#id;
    const result = await http<Record<string, any>>(`${this.url}/mcp`, { method: "POST", headers, json: message });
    const sid = result.headers.get("mcp-session-id");
    if (sid) this.sessionId = sid;
    return result;
  }

  async initialize(): Promise<HttpResult<Record<string, any>>> {
    const res = await this.send("initialize", {
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: "verify-mcp", version: "1.0.0" },
    });
    if (res.status === 200) await this.send("notifications/initialized", undefined, true);
    return res;
  }

  async callTool(name: string, args: Record<string, unknown> = {}): Promise<HttpResult<Record<string, any>>> {
    return this.send("tools/call", { name, arguments: args });
  }
}

// ---------------------------------------------------------------- main

async function main(): Promise<number> {
  process.env.LOG_LEVEL ??= "warn"; // keep the report readable; LOG_LEVEL=info shows server events
  const args = process.argv.slice(2);
  const backendMode = args[args.indexOf("--backend") + 1] && args.includes("--backend") ? args[args.indexOf("--backend") + 1]! : "auto";

  const bridgePort = await freePort();
  const bridgeUrl = `http://127.0.0.1:${bridgePort}`;
  const backend = await startBackend(backendMode, bridgeUrl);
  const deadBackend = `http://127.0.0.1:${await freePort()}`;

  const config = {
    ...loadConfig({}),
    port: bridgePort,
    host: "127.0.0.1",
    stageKey: STAGE_KEY,
    backendUrl: backend.url ?? deadBackend,
    judgeTimeoutMs: 30_000,
  };
  const bridge: Bridge = createBridge(config);
  const server: Server = await new Promise((r) => {
    const s = bridge.app.listen(bridgePort, "127.0.0.1", () => r(s));
  });
  const liveBackend = backend.url !== null;
  console.log(`mcp-server verification | bridge ${bridgeUrl} | backend: ${backend.label}\n`);

  const keyHeader = { "x-stage-key": STAGE_KEY };
  const getState = async () => {
    const res = await http<TvStateSnapshot>(`${bridgeUrl}/api/device/tv-state`);
    keep("TvStateSnapshot", res.body);
    return res.body;
  };

  // ---------------------------------------------------------------- health + CORS
  await check("GET /health", async () => {
    const res = await http<Record<string, unknown>>(`${bridgeUrl}/health`);
    expect(res.status === 200 && res.body.status === "ok", `status ${res.status}`);
    expect(res.body.mcp_protocol_version === "2025-11-25", "wrong MCP protocol version");
    return `ok, MCP ${String(res.body.mcp_protocol_version)}, contract ${String(res.body.contract_version)}`;
  });

  await check("CORS preflight for browser MCP clients", async () => {
    const res = await http(`${bridgeUrl}/mcp`, {
      method: "OPTIONS",
      headers: {
        origin: ORIGIN,
        "access-control-request-method": "POST",
        "access-control-request-headers": "content-type,mcp-session-id,mcp-protocol-version",
      },
    });
    expect(res.status === 204, `preflight status ${res.status}`);
    const allowed = (res.headers.get("access-control-allow-headers") ?? "").toLowerCase();
    for (const h of ["content-type", "mcp-session-id"]) expect(allowed.includes(h), `allow-headers missing ${h}: ${allowed}`);
    return `204, allow-headers: ${allowed}`;
  });

  // ---------------------------------------------------------------- MCP Streamable HTTP
  const mcp = new RawMcp(bridgeUrl);
  let promptId = "";
  await check("MCP initialize exposes Mcp-Session-Id via CORS", async () => {
    const res = await mcp.initialize();
    expect(res.status === 200, `initialize status ${res.status}: ${JSON.stringify(res.body).slice(0, 160)}`);
    expect(mcp.sessionId, "no Mcp-Session-Id header");
    const exposed = (res.headers.get("access-control-expose-headers") ?? "").toLowerCase();
    expect(exposed.includes("mcp-session-id"), `Access-Control-Expose-Headers is "${exposed}"`);
    expect(res.headers.get("access-control-allow-origin"), "no Access-Control-Allow-Origin");
    expect(res.body.result?.protocolVersion === MCP_PROTOCOL_VERSION, `negotiated ${res.body.result?.protocolVersion}`);
    expect((res.headers.get("content-type") ?? "").includes("application/json"), "not a JSON response");
    return `session ${mcp.sessionId!.slice(0, 8)}..., protocol ${res.body.result.protocolVersion}, expose-headers "${exposed}"`;
  });

  await check("MCP tools/list returns the 4 tools", async () => {
    const res = await mcp.send("tools/list", {});
    expect(res.status === 200, `status ${res.status}`);
    const tools = (res.body.result?.tools ?? []) as Array<{ name: string; inputSchema?: unknown; outputSchema?: unknown }>;
    const names = tools.map((t) => t.name);
    for (const name of EXPECTED_TOOLS) expect(names.includes(name), `missing tool ${name} (got ${names.join(", ")})`);
    expect(tools.every((t) => t.inputSchema && t.outputSchema), "every tool needs inputSchema and outputSchema");
    return names.join(", ");
  });

  await check("tools/call get_next_dad_joke_prompt (3-layer result)", async () => {
    const res = await mcp.callTool("get_next_dad_joke_prompt", { category: "AWS_CLOUD" });
    const r = res.body.result;
    expect(res.status === 200 && r && !r.isError, `call failed: ${JSON.stringify(res.body).slice(0, 200)}`);
    expect(r.content?.[0]?.type === "text" && r.content[0].text, "missing text content");
    expect(r.structuredContent?.category === "AWS_CLOUD", "structuredContent.category");
    const meta = r._meta?.[MCP_META_KEY];
    expect(meta && typeof meta.dispatch_overhead_ms === "number", "missing _meta dispatch timing");
    expect(meta.dispatch_overhead_ms < 100, `dispatch overhead ${meta.dispatch_overhead_ms} ms`);
    promptId = r.structuredContent.prompt_id;
    keep("DadJokePrompt", r.structuredContent);
    return `"${r.structuredContent.topic}", server dispatch ${meta.dispatch_overhead_ms} ms, round trip ${res.ms.toFixed(1)} ms`;
  });

  await check("tools/call get_firetv_stage_state reflects the prompt", async () => {
    const res = await mcp.callTool("get_firetv_stage_state");
    const r = res.body.result;
    expect(res.status === 200 && r && !r.isError, "call failed");
    expect(r.structuredContent?.suggested_topic?.prompt_id === promptId, "suggested_topic not synced to stage state");
    keep("TvStateSnapshot", r.structuredContent);
    return `stage ${r.structuredContent.stage_status}, v${r.structuredContent.state_version}, ${r._meta[MCP_META_KEY].dispatch_overhead_ms} ms`;
  });

  let judgedJokeId = "";
  await check("tools/call submit_spoken_dad_joke (Scenario 1 -> backend /invocations)", async () => {
    const s1 = SCENARIO_TURNS.get("s1-t1-lambda-ec2")!;
    const res = await mcp.callTool("submit_spoken_dad_joke", {
      joke_text: s1.request.joke_text,
      comedian_name: s1.request.comedian_name,
      crowd_vibe: "COLLECTIVE_DAD_GROAN",
      scenario_id: s1.scenario_id,
    });
    const r = res.body.result;
    expect(res.status === 200 && r && !r.isError, `call failed: ${JSON.stringify(res.body).slice(0, 240)}`);
    const response = r.structuredContent as AgentInvocationResponse;
    keep("AgentInvocationResponse", response);
    const meta = r._meta[MCP_META_KEY];
    const replay = response.aws_telemetry.fallback_used.includes("RUNTIME_FIXTURE");
    expect(liveBackend ? !replay : replay, liveBackend ? "backend reachable but a replay was served" : "expected a seed-data replay");
    expect(meta.dispatch_overhead_ms < 100, `dispatch overhead ${meta.dispatch_overhead_ms} ms (> 100)`);
    const state = await getState();
    expect(state.latest_judgement?.joke_id === response.joke_judgement.joke_id, "Fire TV state not updated");
    expect(state.stage_status === "SCORED" && !state.is_judging, `stage ${state.stage_status}, judging ${state.is_judging}`);
    judgedJokeId = response.joke_judgement.joke_id;
    notes.push(`submit_spoken_dad_joke: backend ${meta.backend_ms} ms, server dispatch overhead ${meta.dispatch_overhead_ms} ms, fallbacks ${JSON.stringify(response.aws_telemetry.fallback_used)}`);
    return `${response.device_payload.headline} ${response.joke_judgement.total_score}/100 (${response.aws_telemetry.embedding_model_id}), overhead ${meta.dispatch_overhead_ms} ms`;
  });

  await check("tools/call submit_crowd_ml_feedback (backend /ml/feedback)", async () => {
    const before = (await getState()).online_centroid_version;
    const res = await mcp.callTool("submit_crowd_ml_feedback", { crowd_vote: "DAD_APPROVED" });
    const r = res.body.result;
    expect(res.status === 200 && r && !r.isError, `call failed: ${JSON.stringify(res.body).slice(0, 240)}`);
    keep("OnlineFeedbackResponse", r.structuredContent);
    expect(r.structuredContent.joke_id === judgedJokeId, "feedback did not target the latest joke");
    const after = await getState();
    expect(after.last_feedback?.joke_id === judgedJokeId, "last_feedback not synced");
    if (liveBackend) expect(after.online_centroid_version === before + 1, `centroid version ${before} -> ${after.online_centroid_version}`);
    return `${r.structuredContent.updated_class}, online_centroid_version ${before} -> ${after.online_centroid_version}`;
  });

  await check("official MCP SDK client interoperates (Streamable HTTP)", async () => {
    const client = new Client({ name: "verify-sdk-client", version: "1.0.0" });
    const transport = new StreamableHTTPClientTransport(new URL(`${bridgeUrl}/mcp`), { requestInit: { headers: keyHeader } });
    await client.connect(transport);
    const { tools } = await client.listTools();
    const called = await client.callTool({ name: "get_firetv_stage_state", arguments: {} });
    await transport.terminateSession();
    await client.close();
    expect(tools.length === 4 && !called.isError && called.structuredContent, "SDK client call failed");
    return `SDK ${tools.length} tools, structuredContent validated by the client against outputSchema`;
  });

  await check("concurrent MCP sessions stay isolated", async () => {
    const clients = Array.from({ length: 5 }, () => new RawMcp(bridgeUrl));
    await Promise.all(clients.map((c) => c.initialize()));
    const ids = new Set(clients.map((c) => c.sessionId));
    expect(ids.size === 5 && !ids.has(null), "sessions collided");
    const results = await Promise.all(clients.map((c) => c.callTool("get_firetv_stage_state")));
    expect(results.every((r) => r.status === 200 && !r.body.result?.isError), "a concurrent call failed");
    const deleted = await http(`${bridgeUrl}/mcp`, { method: "DELETE", headers: { ...keyHeader, "mcp-session-id": clients[0]!.sessionId! } });
    expect(deleted.status === 200, `DELETE /mcp -> ${deleted.status}`);
    const after = await clients[0]!.callTool("get_firetv_stage_state");
    expect(after.status === 404, `closed session answered ${after.status}`);
    return `5 parallel sessions, 5 unique ids, DELETE closes a session (then 404)`;
  });

  await check("MCP rejects bad sessions and missing stage key", async () => {
    const noSession = await new RawMcp(bridgeUrl).send("tools/list", {});
    expect(noSession.status === 400, `no session -> ${noSession.status}`);
    const ghost = new RawMcp(bridgeUrl);
    ghost.sessionId = "00000000-0000-0000-0000-000000000000";
    const unknown = await ghost.send("tools/list", {});
    expect(unknown.status === 404, `unknown session -> ${unknown.status}`);
    const noKey = await new RawMcp(bridgeUrl, null).initialize();
    expect(noKey.status === 401, `missing key -> ${noKey.status}`);
    return "400 without session, 404 unknown session, 401 without stage key";
  });

  // ---------------------------------------------------------------- Bee Frontier webhook
  await check("Bee webhook extracts every seed payload shape", async () => {
    for (const sample of SEED.bee_webhook_samples) {
      const isText = typeof sample.payload === "string";
      const res = await http<BeeWebhookAck>(`${bridgeUrl}/api/device/bee-webhook?key=${STAGE_KEY}`, {
        method: "POST",
        headers: { "content-type": isText ? "text/plain" : "application/json" },
        body: isText ? (sample.payload as string) : JSON.stringify(sample.payload),
      });
      keep("BeeWebhookAck", res.body);
      expect(res.status === 200, `${sample.name}: HTTP ${res.status}`);
      expect(res.body.accepted === sample.expected.accepted, `${sample.name}: accepted ${res.body.accepted}`);
      if (sample.expected.accepted) {
        const u = res.body.utterance!;
        expect(u.utterance_text === sample.expected.utterance_text, `${sample.name}: text ${JSON.stringify(u.utterance_text)}`);
        expect(u.speaker === sample.expected.speaker, `${sample.name}: speaker ${u.speaker}`);
        expect(u.timestamp === sample.expected.timestamp, `${sample.name}: timestamp ${u.timestamp}`);
        const state = await getState();
        expect(state.latest_bee_utterance?.utterance_id === u.utterance_id, `${sample.name}: tv-state not updated`);
        expect(state.stage_status === "LISTENING_TO_CROWD", `${sample.name}: stage ${state.stage_status}`);
      } else {
        expect(res.body.reason, `${sample.name}: missing reason`);
      }
    }
    const bad = await http(`${bridgeUrl}/api/device/bee-webhook`, { method: "POST", json: { text: "no key" } });
    expect(bad.status === 401, `missing key -> ${bad.status}`);
    return `${SEED.bee_webhook_samples.length} payload shapes (incl. raw string + bee stream envelope), 401 without key`;
  });

  await check("Bee template bodies with quotes, backslashes or plain text are salvaged", async () => {
    // `bee stream --webhook-body '{"text":"{{data.utterance.text}}",...,"payload":{{json}}}'` splices
    // the joke raw into a JSON string: a quote in the joke breaks the outer JSON.
    const joke = 'My dad said "I am hungry" so I said hi Hungry, I am C:\\ Dad';
    const broken =
      `{"event":"new-utterance","text":"${joke}","speaker":"Vini",` +
      `"payload":${JSON.stringify({ type: "new-utterance", data: { utterance: { text: joke, speaker: "Vini" } } })}}`;
    const cases: Array<[string, string, string, string]> = [
      ["template with quotes", "application/json", broken, joke],
      ["plain text sent as JSON", "application/json", "Why do dads love the cloud? Unlimited storage for old jokes.", "Why do dads love the cloud? Unlimited storage for old jokes."],
    ];
    for (const [name, type, body, want] of cases) {
      const res = await http<BeeWebhookAck>(`${bridgeUrl}/api/device/bee-webhook?key=${STAGE_KEY}`, {
        method: "POST",
        headers: { "content-type": type },
        body,
      });
      keep("BeeWebhookAck", res.body);
      expect(res.status === 200 && res.body.accepted, `${name}: accepted ${res.body.accepted} (${res.body.reason})`);
      expect(res.body.utterance?.utterance_text === want, `${name}: text ${JSON.stringify(res.body.utterance?.utterance_text)}`);
    }
    const garbage = await http<BeeWebhookAck>(`${bridgeUrl}/api/device/bee-webhook?key=${STAGE_KEY}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: '{"nope": ',
    });
    keep("BeeWebhookAck", garbage.body);
    expect(garbage.status === 200 && !garbage.body.accepted && garbage.body.reason, `garbage JSON -> ${garbage.status} accepted ${garbage.body.accepted}`);
    return "quoted joke recovered from the nested Bee payload; plain text accepted; garbage -> 200 accepted=false";
  });

  await check("Bee utterance reaches the Fire TV long-poll in < 500 ms", async () => {
    const { state_version } = await getState();
    const sent = performance.now();
    const poll = http<TvStateSnapshot>(`${bridgeUrl}/api/device/tv-state?since=${state_version}&wait_ms=5000`);
    await sleep(30);
    const posted = performance.now();
    await http(`${bridgeUrl}/api/device/bee-webhook`, { method: "POST", headers: keyHeader, json: { utterance: { text: "Long-poll latency probe joke.", speaker: "Probe" } } });
    const res = await poll;
    const latency = performance.now() - posted;
    keep("TvStateSnapshot", res.body);
    expect(res.body.latest_bee_utterance?.utterance_text === "Long-poll latency probe joke.", "long-poll returned stale state");
    expect(latency < 500, `latency ${latency.toFixed(1)} ms`);
    notes.push(`Bee -> Fire TV long-poll latency ${latency.toFixed(1)} ms (poll held ${(posted - sent).toFixed(0)} ms before the event)`);
    return `${latency.toFixed(1)} ms webhook-to-TV`;
  });

  await check("bee_event_log keeps the last 20, newest first", async () => {
    for (let i = 0; i < 22; i += 1) {
      await http(`${bridgeUrl}/api/device/bee-webhook`, { method: "POST", headers: keyHeader, json: { text: `Rolling log joke ${i}` } });
    }
    const state = await getState();
    expect(state.bee_event_log.length === 20, `log length ${state.bee_event_log.length}`);
    expect(state.bee_event_log[0]?.utterance_text === "Rolling log joke 21", "newest entry not first");
    return `20 entries, newest "${state.bee_event_log[0]?.utterance_text}"`;
  });

  await check("Bee auto_score=true scores hands-free", async () => {
    const res = await http<BeeWebhookAck>(`${bridgeUrl}/api/device/bee-webhook?auto_score=true&crowd_vibe=ROARING_LAUGH`, {
      method: "POST",
      headers: keyHeader,
      json: { type: "new-utterance", data: { utterance: { text: SCENARIO_TURNS.get("s3-t2-three-azs")!.request.joke_text, speaker: "Lambda Larry" } } },
    });
    keep("BeeWebhookAck", res.body);
    expect(res.status === 200 && res.body.auto_score_started && res.body.utterance?.auto_score, `ack ${JSON.stringify(res.body).slice(0, 200)}`);
    let state = await getState();
    for (let i = 0; i < 40 && (state.is_judging || state.stage_status === "LISTENING_TO_CROWD"); i += 1) {
      state = (await http<TvStateSnapshot>(`${bridgeUrl}/api/device/tv-state?since=${state.state_version}&wait_ms=2000`)).body;
    }
    keep("TvStateSnapshot", state);
    expect(state.stage_status === "SCORED" && state.latest_device_payload?.input_source === "BEE_FRONTIER", `stage ${state.stage_status}`);
    expect(state.latest_device_payload.crowd_vibe === "ROARING_LAUGH", "crowd_vibe preset not applied");
    return `${state.latest_device_payload.headline} ${state.latest_device_payload.total_score}/100 from Bee, no console`;
  });

  // ---------------------------------------------------------------- trigger + tv-state writes
  await check("POST /api/device/trigger returns HTTP 200 (4 actions)", async () => {
    const next = await http<DeviceTriggerResponse>(`${bridgeUrl}/api/device/trigger`, { method: "POST", headers: keyHeader, json: { action: "NEXT_PROMPT", prompt_category: "EVERYDAY" } });
    expect(next.status === 200 && next.body.accepted && next.body.suggested_topic?.category === "EVERYDAY", `NEXT_PROMPT ${next.status}`);
    const hook = await http<DeviceTriggerResponse>(`${bridgeUrl}/api/device/trigger`, {
      method: "POST", headers: keyHeader, json: { action: "SCORE_JOKE", scenario_id: "s3-t1-heckler", wait_for_result: true },
    });
    expect(hook.status === 200 && hook.body.accepted, `SCORE_JOKE ${hook.status}: ${JSON.stringify(hook.body).slice(0, 200)}`);
    expect(hook.body.agent_response?.joke_judgement.verdict_tag === "HOOKED_OFF_STAGE" && hook.body.stage_status === "GUARDRAIL_HOOK", "heckler not hooked");
    const fb = await http<DeviceTriggerResponse>(`${bridgeUrl}/api/device/trigger`, { method: "POST", headers: keyHeader, json: { action: "CROWD_FEEDBACK", crowd_vote: "NOT_A_DAD_JOKE" } });
    expect(fb.status === 200 && fb.body.accepted === false, "feedback on a redacted joke must be refused (200, accepted=false)");
    const asyncScore = await http<DeviceTriggerResponse>(`${bridgeUrl}/api/device/trigger`, { method: "POST", headers: keyHeader, json: { action: "SCORE_JOKE", scenario_id: "s2-t1-cloud-cliche" } });
    expect(asyncScore.status === 200 && asyncScore.body.accepted && asyncScore.ms < 100, `async SCORE_JOKE ${asyncScore.status} in ${asyncScore.ms.toFixed(1)} ms`);
    let state = await getState();
    for (let i = 0; i < 40 && state.is_judging; i += 1) state = (await http<TvStateSnapshot>(`${bridgeUrl}/api/device/tv-state?since=${state.state_version}&wait_ms=2000`)).body;
    const reset = await http<DeviceTriggerResponse>(`${bridgeUrl}/api/device/trigger`, { method: "POST", headers: keyHeader, json: { action: "RESET_STAGE" } });
    expect(reset.status === 200 && reset.body.stage_status === "WAITING_FOR_JOKE", `RESET_STAGE ${reset.status}`);
    const fresh = await getState();
    expect(fresh.show_session_id !== state.show_session_id && fresh.latest_judgement === null, "reset did not start a new show");
    for (const r of [next, hook, fb, asyncScore, reset]) keep("DeviceTriggerResponse", r.body);
    const bad = await http(`${bridgeUrl}/api/device/trigger`, { method: "POST", headers: keyHeader, json: { action: "DANCE" } });
    const noKey = await http(`${bridgeUrl}/api/device/trigger`, { method: "POST", json: { action: "NEXT_PROMPT" } });
    expect(bad.status === 422 && noKey.status === 401, `invalid -> ${bad.status}, no key -> ${noKey.status}`);
    return `NEXT_PROMPT, SCORE_JOKE (heckler -> GUARDRAIL_HOOK; async ack ${asyncScore.ms.toFixed(1)} ms), CROWD_FEEDBACK refusal, RESET_STAGE; 422 / 401 guarded`;
  });

  await check("POST /api/device/tv-state: persona switch + idempotent agent_response", async () => {
    const persona = await http<TvStateSnapshot>(`${bridgeUrl}/api/device/tv-state`, { method: "POST", headers: keyHeader, json: { persona_mode: "KEYNOTE_SENTIMENT_B2B" } });
    expect(persona.status === 200 && persona.body.persona_mode === "KEYNOTE_SENTIMENT_B2B", "persona not switched");
    const fixture = SEED.stage_safe_fallbacks.by_scenario["s1-t1-lambda-ec2"]!.COLLECTIVE_DAD_GROAN!;
    const first = await http<TvStateSnapshot>(`${bridgeUrl}/api/device/tv-state`, { method: "POST", headers: keyHeader, json: { agent_response: fixture } });
    const again = await http<TvStateSnapshot>(`${bridgeUrl}/api/device/tv-state`, { method: "POST", headers: keyHeader, json: { agent_response: fixture } });
    expect(first.body.latest_judgement?.joke_id === fixture.joke_judgement.joke_id, "agent_response not applied");
    expect(again.body.state_version === first.body.state_version, "duplicate agent_response bumped state_version");
    const bad = await http(`${bridgeUrl}/api/device/tv-state`, { method: "POST", headers: keyHeader, json: { stage_status: "PARTY" } });
    expect(bad.status === 422, `invalid stage_status -> ${bad.status}`);
    keep("TvStateSnapshot", again.body);
    await http(`${bridgeUrl}/api/device/tv-state`, { method: "POST", headers: keyHeader, json: { persona_mode: "DAD_JOKE_CLUB" } });
    return `persona KEYNOTE_SENTIMENT_B2B, duplicate joke_id ignored (v${again.body.state_version}), invalid body 422`;
  });

  // ---------------------------------------------------------------- fallback when the backend is down
  await check("backend unreachable -> synchronized seed-data fallback", async () => {
    const offline = createBridge({ ...config, port: 0, backendUrl: deadBackend, judgeTimeoutMs: 2_000, feedbackTimeoutMs: 2_000 });
    const started = performance.now();
    const scored = await offline.engine.scoreJoke({ scenario_id: "s1-t1-lambda-ec2", crowd_vibe: "COLLECTIVE_DAD_GROAN" });
    const ms = performance.now() - started;
    const fb = await offline.engine.submitFeedback({ crowd_vote: "DAD_APPROVED" });
    await offline.close();
    keep("AgentInvocationResponse", scored.response);
    keep("OnlineFeedbackResponse", fb.response);
    keep("TvStateSnapshot", offline.store.snapshot);
    expect(scored.response.aws_telemetry.fallback_used.includes("RUNTIME_FIXTURE"), "no RUNTIME_FIXTURE flag");
    expect(offline.store.snapshot.latest_judgement?.joke_id === scored.response.joke_judgement.joke_id, "fallback not synced to tv-state");
    const fixtureVerdict = SEED.stage_safe_fallbacks.by_scenario["s1-t1-lambda-ec2"]!.COLLECTIVE_DAD_GROAN!.joke_judgement.verdict_tag;
    expect(scored.response.joke_judgement.verdict_tag === fixtureVerdict, `replay verdict ${scored.response.joke_judgement.verdict_tag} != ${fixtureVerdict}`);
    expect(fb.response.fallback_used.includes("RUNTIME_FIXTURE"), "feedback fallback not flagged");
    return `${scored.response.device_payload.headline} replayed in ${ms.toFixed(0)} ms (RUNTIME_FIXTURE), feedback replay flagged`;
  });

  // ---------------------------------------------------------------- cross-language contract check
  await check("every produced payload validates against contracts/models.py", async () => {
    const python = venvPython();
    if (!python) return "skipped (backend/.venv missing)";
    const file = join(mkdtempSync(join(tmpdir(), "djc-verify-")), "payloads.json");
    writeFileSync(file, JSON.stringify(produced), { encoding: "utf8" });
    const code = [
      "import json, sys",
      `sys.path.insert(0, ${JSON.stringify(REPO)})`,
      "from contracts.models import CONTRACT_MODELS",
      `data = json.load(open(${JSON.stringify(file)}, encoding="utf-8"))`,
      "n = 0",
      "for name, items in data.items():",
      "    for item in items:",
      "        CONTRACT_MODELS[name].model_validate(item); n += 1",
      "print(n)",
    ].join("\n");
    const run = spawnSync(python, ["-c", code], { encoding: "utf8", env: { ...process.env, PYTHONIOENCODING: "utf-8" } });
    expect(run.status === 0, `Pydantic rejected a payload: ${(run.stderr || run.stdout).trim().split("\n").slice(-3).join(" | ")}`);
    return `${run.stdout.trim()} payloads (${Object.keys(produced).join(", ")}) valid`;
  });

  // ---------------------------------------------------------------- teardown + report
  await bridge.close();
  await new Promise<void>((r) => server.close(() => r()));
  if (backend.child) {
    if (process.platform === "win32" && backend.child.pid) spawnSync("taskkill", ["/pid", String(backend.child.pid), "/T", "/F"], { stdio: "ignore" });
    else backend.child.kill("SIGTERM");
  }

  const width = Math.max(...rows.map((r) => r.name.length));
  for (const row of rows) console.log(`${row.ok ? "PASS" : "FAIL"}  ${row.name.padEnd(width)}  ${row.detail}`);
  if (notes.length) {
    console.log("\nNotes:");
    for (const note of notes) console.log(`  - ${note}`);
  }
  const passed = rows.filter((r) => r.ok).length;
  console.log(`\n${passed}/${rows.length} checks passed`);
  return passed === rows.length ? 0 : 1;
}

main()
  .then((code) => process.exit(code))
  .catch((error: unknown) => {
    console.error(error);
    process.exit(1);
  });
