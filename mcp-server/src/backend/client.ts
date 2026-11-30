/**
 * Calls the Dad Joke Classifier backend.
 *
 * BACKEND_MODE=http       POST {BACKEND_URL}/invocations (AgentCoreInvocationPayload) and /ml/feedback
 * BACKEND_MODE=agentcore  InvokeAgentRuntime on AGENTCORE_RUNTIME_ARN (runtimeSessionId = show session)
 *
 * mcp-server never calls Bedrock directly. Responses get a structural check; anything unexpected
 * throws BackendError so the engine can serve a seed-data replay instead.
 */
import { BedrockAgentCoreClient, InvokeAgentRuntimeCommand } from "@aws-sdk/client-bedrock-agentcore";
import {
  STAGE_STATUSES,
  type AgentCoreInvocationPayload,
  type AgentInvocationRequest,
  type AgentInvocationResponse,
  type OnlineFeedbackRequest,
  type OnlineFeedbackResponse,
} from "../contracts.ts";
import type { BridgeConfig } from "../config.ts";
import { isRecord } from "../util.ts";

export class BackendError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
    this.name = "BackendError";
  }
}

export interface BackendClient {
  readonly mode: "http" | "agentcore";
  readonly target: string;
  judge(request: AgentInvocationRequest): Promise<AgentInvocationResponse>;
  feedback(request: OnlineFeedbackRequest): Promise<OnlineFeedbackResponse>;
}

function failIfErrorBody(body: unknown): void {
  if (isRecord(body) && typeof body.error_code === "string") {
    throw new BackendError(String(body.message ?? body.error_code), body.error_code);
  }
}

export function assertAgentResponse(body: unknown): AgentInvocationResponse {
  failIfErrorBody(body);
  const judgement = isRecord(body) ? body.joke_judgement : undefined;
  const device = isRecord(body) ? body.device_payload : undefined;
  const telemetry = isRecord(body) ? body.aws_telemetry : undefined;
  const ok =
    isRecord(body) &&
    typeof body.session_id === "string" &&
    isRecord(judgement) &&
    typeof judgement.joke_id === "string" &&
    isRecord(judgement.ml_classification) &&
    isRecord(device) &&
    (STAGE_STATUSES as readonly unknown[]).includes(device.stage_status) &&
    isRecord(telemetry) &&
    Array.isArray(telemetry.fallback_used);
  if (!ok) throw new BackendError("backend returned an unexpected judge payload", "INVALID_RESPONSE");
  return body as unknown as AgentInvocationResponse;
}

export function assertFeedbackResponse(body: unknown): OnlineFeedbackResponse {
  failIfErrorBody(body);
  const ok =
    isRecord(body) &&
    typeof body.joke_id === "string" &&
    Number.isInteger(body.online_centroid_version) &&
    Array.isArray(body.fallback_used);
  if (!ok) throw new BackendError("backend returned an unexpected feedback payload", "INVALID_RESPONSE");
  return body as unknown as OnlineFeedbackResponse;
}

function judgeEnvelope(request: AgentInvocationRequest): AgentCoreInvocationPayload {
  return { action: "JUDGE_JOKE", judge_request: request, feedback_request: null };
}

function feedbackEnvelope(request: OnlineFeedbackRequest): AgentCoreInvocationPayload {
  return { action: "ONLINE_FEEDBACK", judge_request: null, feedback_request: request };
}

class HttpBackendClient implements BackendClient {
  readonly mode = "http" as const;

  constructor(
    readonly target: string,
    private readonly judgeTimeoutMs: number,
    private readonly feedbackTimeoutMs: number,
    /** The backend's write routes require the same shared stage key as the bridge's. */
    private readonly stageKey: string | null = null,
  ) {}

  private async post(path: string, body: unknown, timeoutMs: number): Promise<unknown> {
    let response: Response;
    try {
      const headers: Record<string, string> = { "content-type": "application/json", accept: "application/json" };
      if (this.stageKey) headers["x-stage-key"] = this.stageKey;
      response = await fetch(`${this.target}${path}`, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const name = error instanceof Error ? error.name : "FetchError";
      throw new BackendError(`backend ${path} unreachable (${name})`, name === "TimeoutError" ? "TIMEOUT" : "UNREACHABLE");
    }
    const text = await response.text();
    let parsed: unknown;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      throw new BackendError(`backend ${path} returned non-JSON (HTTP ${response.status})`, "INVALID_RESPONSE");
    }
    if (!response.ok) {
      failIfErrorBody(parsed);
      throw new BackendError(`backend ${path} returned HTTP ${response.status}`, `HTTP_${response.status}`);
    }
    return parsed;
  }

  async judge(request: AgentInvocationRequest): Promise<AgentInvocationResponse> {
    return assertAgentResponse(await this.post("/invocations", judgeEnvelope(request), this.judgeTimeoutMs));
  }

  async feedback(request: OnlineFeedbackRequest): Promise<OnlineFeedbackResponse> {
    return assertFeedbackResponse(await this.post("/ml/feedback", request, this.feedbackTimeoutMs));
  }
}

class AgentCoreBackendClient implements BackendClient {
  readonly mode = "agentcore" as const;
  private readonly client: BedrockAgentCoreClient;

  constructor(
    readonly target: string,
    region: string,
    private readonly judgeTimeoutMs: number,
    private readonly feedbackTimeoutMs: number,
  ) {
    this.client = new BedrockAgentCoreClient({ region, maxAttempts: 2 });
  }

  private async invoke(payload: AgentCoreInvocationPayload, sessionId: string, timeoutMs: number): Promise<unknown> {
    try {
      const output = await this.client.send(
        new InvokeAgentRuntimeCommand({
          agentRuntimeArn: this.target,
          runtimeSessionId: sessionId,
          contentType: "application/json",
          accept: "application/json",
          payload: new TextEncoder().encode(JSON.stringify(payload)),
        }),
        { abortSignal: AbortSignal.timeout(timeoutMs) },
      );
      const text = output.response ? await output.response.transformToString() : "";
      return text ? (JSON.parse(text) as unknown) : null;
    } catch (error) {
      if (error instanceof BackendError) throw error;
      const name = error instanceof Error ? error.name : "AgentCoreError";
      throw new BackendError(`InvokeAgentRuntime failed (${name})`, name);
    }
  }

  async judge(request: AgentInvocationRequest): Promise<AgentInvocationResponse> {
    return assertAgentResponse(await this.invoke(judgeEnvelope(request), request.session_id, this.judgeTimeoutMs));
  }

  async feedback(request: OnlineFeedbackRequest): Promise<OnlineFeedbackResponse> {
    return assertFeedbackResponse(await this.invoke(feedbackEnvelope(request), request.session_id, this.feedbackTimeoutMs));
  }
}

export function createBackendClient(config: BridgeConfig): BackendClient {
  if (config.backendMode === "agentcore" && config.agentRuntimeArn) {
    return new AgentCoreBackendClient(config.agentRuntimeArn, config.awsRegion, config.judgeTimeoutMs, config.feedbackTimeoutMs);
  }
  return new HttpBackendClient(config.backendUrl, config.judgeTimeoutMs, config.feedbackTimeoutMs, config.stageKey);
}
