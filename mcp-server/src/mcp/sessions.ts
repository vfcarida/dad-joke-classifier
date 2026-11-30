/**
 * MCP Streamable HTTP (spec 2025-11-25) on one /mcp endpoint, stateful.
 *
 * Each MCP session gets its own StreamableHTTPServerTransport + McpServer, kept in a map keyed by
 * Mcp-Session-Id, so concurrent clients never share a transport. Only `initialize` creates a
 * session. JSON responses (no long-lived SSE) keep it Lambda-friendly. Idle sessions are evicted.
 * The deprecated HTTP+SSE transport (SSEServerTransport) is never used.
 */
import { randomUUID } from "node:crypto";
import type { Request, Response } from "express";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import type { StageEngine } from "../engine.ts";
import { log } from "../log.ts";
import { createMcpServer } from "./tools.ts";

interface Session {
  transport: StreamableHTTPServerTransport;
  server: McpServer;
  lastSeen: number;
}

function jsonRpcError(res: Response, status: number, code: number, message: string): void {
  res.status(status).json({ jsonrpc: "2.0", error: { code, message }, id: null });
}

export class McpSessions {
  #sessions = new Map<string, Session>();
  #sweeper: NodeJS.Timeout;

  constructor(
    private readonly engine: StageEngine,
    private readonly maxSessions: number,
    private readonly idleMs: number,
  ) {
    this.#sweeper = setInterval(() => this.#evictIdle(), Math.min(idleMs, 60_000));
    this.#sweeper.unref();
  }

  get size(): number {
    return this.#sessions.size;
  }

  /** POST /mcp: JSON-RPC requests, notifications and responses. */
  async handlePost(req: Request, res: Response): Promise<void> {
    const sessionId = req.header("mcp-session-id");
    let session = sessionId ? this.#sessions.get(sessionId) : undefined;
    if (!session) {
      if (sessionId) return jsonRpcError(res, 404, -32001, "Session not found; send a new initialize request.");
      if (!isInitializeRequest(req.body)) {
        return jsonRpcError(res, 400, -32000, "Bad Request: no Mcp-Session-Id header and the body is not an initialize request.");
      }
      if (this.#sessions.size >= this.maxSessions) this.#evictOldest();
      session = await this.#open();
    }
    session.lastSeen = Date.now();
    await session.transport.handleRequest(req, res, req.body);
  }

  /** GET /mcp (server-to-client stream) and DELETE /mcp (end session) for an existing session. */
  async handleExisting(req: Request, res: Response): Promise<void> {
    const sessionId = req.header("mcp-session-id");
    const session = sessionId ? this.#sessions.get(sessionId) : undefined;
    if (!session) return jsonRpcError(res, sessionId ? 404 : 400, -32000, "Missing or unknown Mcp-Session-Id.");
    session.lastSeen = Date.now();
    await session.transport.handleRequest(req, res);
  }

  async #open(): Promise<Session> {
    const server = createMcpServer(this.engine);
    const session: Session = {
      server,
      lastSeen: Date.now(),
      transport: new StreamableHTTPServerTransport({
        sessionIdGenerator: () => randomUUID(),
        enableJsonResponse: true,
        onsessioninitialized: (id) => {
          this.#sessions.set(id, session);
          log.info("mcp_session_opened", { sessions: this.#sessions.size });
        },
        onsessionclosed: (id) => {
          this.#sessions.delete(id);
        },
      }),
    };
    session.transport.onclose = () => {
      const id = session.transport.sessionId;
      if (id) this.#sessions.delete(id);
    };
    await server.connect(session.transport);
    return session;
  }

  #evictIdle(): void {
    const cutoff = Date.now() - this.idleMs;
    for (const [id, session] of this.#sessions) {
      if (session.lastSeen < cutoff) void this.#close(id, session);
    }
  }

  #evictOldest(): void {
    let oldest: [string, Session] | undefined;
    for (const entry of this.#sessions) {
      if (!oldest || entry[1].lastSeen < oldest[1].lastSeen) oldest = entry;
    }
    if (oldest) void this.#close(...oldest);
  }

  async #close(id: string, session: Session): Promise<void> {
    this.#sessions.delete(id);
    try {
      await session.server.close();
    } catch {
      // already closed
    }
  }

  async closeAll(): Promise<void> {
    clearInterval(this.#sweeper);
    await Promise.all([...this.#sessions].map(([id, session]) => this.#close(id, session)));
  }
}
