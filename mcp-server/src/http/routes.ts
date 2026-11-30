/** REST device routes beside /mcp: Bee webhook, Fire TV state (long-poll), trigger, health. */
import express, { type Express, type Request, type Response } from "express";
import {
  CONTRACT_VERSION,
  CROWD_VIBES,
  MCP_PROTOCOL_VERSION,
  type CrowdVibe,
  type DeviceTriggerResponse,
  type TvStateUpdateRequest,
  type TriggerAction,
} from "../contracts.ts";
import { assertAgentResponse, assertFeedbackResponse, BackendError } from "../backend/client.ts";
import { parseWebhookBody } from "../bee/extract.ts";
import { RefusedError, type StageEngine } from "../engine.ts";
import { log } from "../log.ts";
import type { McpSessions } from "../mcp/sessions.ts";
import { describeZodError, deviceTriggerRequestSchema, tvStateUpdateSchema } from "../schemas.ts";
import { MAX_LONG_POLL_MS } from "../state/store.ts";
import { errorMessage, isRecord } from "../util.ts";

const BODY_LIMIT = "256kb";
const DEFAULT_LONG_POLL_MS = 20_000;

function errorResponse(res: Response, status: number, code: string, message: string): void {
  res.status(status).json({ error_code: code, message: message.slice(0, 300) });
}

function truthy(value: unknown): boolean {
  return value === true || (typeof value === "string" && ["1", "true", "yes", "on"].includes(value.toLowerCase()));
}

function crowdVibeFrom(value: unknown): CrowdVibe | null {
  const upper = typeof value === "string" ? value.toUpperCase() : "";
  return (CROWD_VIBES as readonly string[]).includes(upper) ? (upper as CrowdVibe) : null;
}

function triggerResponse(
  engine: StageEngine,
  action: TriggerAction,
  fields: Partial<DeviceTriggerResponse> & { accepted: boolean },
): DeviceTriggerResponse {
  const state = engine.store.snapshot;
  return {
    action,
    reason: null,
    joke_id: null,
    agent_response: null,
    online_feedback: null,
    suggested_topic: null,
    ...fields,
    state_version: state.state_version,
    stage_status: state.stage_status,
  };
}

export function mountRoutes(
  app: Express,
  deps: { engine: StageEngine; sessions: McpSessions; requireStageKey: express.RequestHandler },
): void {
  const { engine, sessions, requireStageKey } = deps;
  const store = engine.store;

  app.get("/health", (_req, res) => {
    res.json({
      status: "ok",
      service: "mcp-server",
      contract_version: CONTRACT_VERSION,
      mcp_protocol_version: MCP_PROTOCOL_VERSION,
      backend_mode: engine.backend.mode,
      state_version: store.snapshot.state_version,
      stage_status: store.snapshot.stage_status,
      mcp_sessions: sessions.size,
    });
  });

  // Bee Frontier webhook: raw body so JSON, text and anything in between are accepted.
  app.post(
    "/api/device/bee-webhook",
    requireStageKey,
    express.text({ type: () => true, limit: BODY_LIMIT }),
    (req: Request, res: Response) => {
      const raw = typeof req.body === "string" ? req.body : "";
      const parsed = parseWebhookBody(raw, req.header("content-type"));
      const body = "body" in parsed ? parsed.body : null;
      const fields = isRecord(body) ? body : {};
      const { ack } = engine.acceptBeeUtterance(body, {
        autoScore: truthy(req.query.auto_score) || truthy(fields.auto_score),
        crowdVibe: crowdVibeFrom(req.query.crowd_vibe) ?? crowdVibeFrom(fields.crowd_vibe),
      });
      if ("error" in parsed && !ack.accepted) ack.reason = parsed.error;
      res.status(200).json(ack); // never 4xx for payload shape, so Bee does not retry-storm
    },
  );

  app.use(express.json({ limit: BODY_LIMIT }));

  // MCP Streamable HTTP
  app.post("/mcp", requireStageKey, (req, res, next) => {
    sessions.handlePost(req, res).catch(next);
  });
  app.get("/mcp", requireStageKey, (req, res, next) => {
    sessions.handleExisting(req, res).catch(next);
  });
  app.delete("/mcp", requireStageKey, (req, res, next) => {
    sessions.handleExisting(req, res).catch(next);
  });

  // Fire TV state: plain read, or long-poll with ?since=<state_version>&wait_ms=<ms>
  app.get("/api/device/tv-state", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const since = Number.parseInt(String(req.query.since ?? ""), 10);
    if (!Number.isInteger(since) || since < 0) {
      res.json(store.snapshot);
      return;
    }
    const requested = Number.parseInt(String(req.query.wait_ms ?? DEFAULT_LONG_POLL_MS), 10);
    const waitMs = Number.isInteger(requested) ? Math.min(Math.max(requested, 0), MAX_LONG_POLL_MS) : DEFAULT_LONG_POLL_MS;
    const abort = new AbortController();
    res.on("close", () => abort.abort());
    const snapshot = await store.waitForChange(since, waitMs, abort.signal);
    if (!res.writableEnded && !abort.signal.aborted) res.json(snapshot);
  });

  app.post("/api/device/tv-state", requireStageKey, (req, res) => {
    const parsed = tvStateUpdateSchema.safeParse(req.body ?? {});
    if (!parsed.success) return errorResponse(res, 422, "INVALID_REQUEST", describeZodError(parsed.error));
    const update: TvStateUpdateRequest = {
      persona_mode: parsed.data.persona_mode ?? null,
      stage_status: parsed.data.stage_status ?? null,
      is_judging: parsed.data.is_judging ?? null,
    };
    try {
      if (parsed.data.agent_response != null) update.agent_response = assertAgentResponse(parsed.data.agent_response);
      if (parsed.data.online_feedback != null) update.online_feedback = assertFeedbackResponse(parsed.data.online_feedback);
    } catch (error) {
      return errorResponse(res, 422, "INVALID_REQUEST", error instanceof BackendError ? error.message : errorMessage(error));
    }
    res.json(store.applyUpdate(update));
  });

  app.post("/api/device/trigger", requireStageKey, async (req, res, next) => {
    const parsed = deviceTriggerRequestSchema.safeParse(req.body ?? {});
    if (!parsed.success) return errorResponse(res, 422, "INVALID_REQUEST", describeZodError(parsed.error));
    const body = parsed.data;
    try {
      switch (body.action) {
        case "SCORE_JOKE": {
          const { done } = engine.startScore(body);
          if (body.wait_for_result) {
            const scored = await done;
            res.json(triggerResponse(engine, body.action, {
              accepted: true,
              joke_id: scored.response.joke_judgement.joke_id,
              agent_response: scored.response,
              reason: scored.fallback_reason ? `stage-safe replay (${scored.fallback_reason})`.slice(0, 200) : null,
            }));
          } else {
            done.catch((error: unknown) => log.error("trigger_score_failed", { error: errorMessage(error) }));
            res.json(triggerResponse(engine, body.action, { accepted: true, reason: "Judging started; the verdict lands in tv-state." }));
          }
          return;
        }
        case "CROWD_FEEDBACK": {
          if (!body.crowd_vote) return errorResponse(res, 422, "INVALID_REQUEST", "crowd_vote is required for CROWD_FEEDBACK.");
          const fb = await engine.submitFeedback({ crowd_vote: body.crowd_vote });
          res.json(triggerResponse(engine, body.action, { accepted: true, joke_id: fb.request.joke_id, online_feedback: fb.response }));
          return;
        }
        case "NEXT_PROMPT": {
          const { prompt } = engine.nextPrompt(body.prompt_category);
          res.json(triggerResponse(engine, body.action, { accepted: true, suggested_topic: prompt }));
          return;
        }
        case "RESET_STAGE": {
          engine.resetStage();
          res.json(triggerResponse(engine, body.action, { accepted: true, reason: "New show started." }));
          return;
        }
      }
    } catch (error) {
      if (error instanceof RefusedError) {
        res.json(triggerResponse(engine, body.action, { accepted: false, reason: error.message.slice(0, 200) }));
        return;
      }
      next(error);
    }
  });
}
