import "server-only";
import { NextResponse } from "next/server";
import type { BffResult } from "../bff";

/** Server-side upstreams. NEXT_PUBLIC_* are defaults; MCP_URL / BACKEND_URL override them server-side. */
export const MCP_URL = (process.env.MCP_URL ?? process.env.NEXT_PUBLIC_MCP_URL ?? "http://127.0.0.1:8081").replace(/\/+$/, "");
export const BACKEND_URL = (process.env.BACKEND_URL ?? process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8080").replace(/\/+$/, "");
const STAGE_KEY = process.env.STAGE_KEY?.trim() || null;

export const hasStageKey = STAGE_KEY !== null;

interface CallOptions {
  method?: "GET" | "POST";
  body?: unknown;
  timeoutMs?: number;
  withStageKey?: boolean;
}

export async function callUpstream<T>(base: string, path: string, options: CallOptions = {}): Promise<BffResult<T>> {
  const headers: Record<string, string> = { accept: "application/json" };
  if (options.body !== undefined) headers["content-type"] = "application/json";
  if (options.withStageKey && STAGE_KEY) headers["x-stage-key"] = STAGE_KEY;
  const started = performance.now();
  let response: Response;
  try {
    response = await fetch(`${base}${path}`, {
      method: options.method ?? (options.body === undefined ? "GET" : "POST"),
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      cache: "no-store",
      signal: AbortSignal.timeout(options.timeoutMs ?? 8_000),
    });
  } catch (error) {
    const name = error instanceof Error ? error.name : "Error";
    return { ok: false, error_code: name === "TimeoutError" ? "UPSTREAM_TIMEOUT" : "UPSTREAM_UNREACHABLE", message: `${base} is not reachable (${name}).` };
  }
  const upstream_ms = Math.round(performance.now() - started);
  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    return { ok: false, error_code: "UPSTREAM_INVALID", message: `${path} returned non-JSON (HTTP ${response.status}).` };
  }
  if (!response.ok) {
    const message = typeof (data as { message?: unknown })?.message === "string" ? (data as { message: string }).message : `HTTP ${response.status}`;
    return { ok: false, error_code: `UPSTREAM_${response.status}`, message: message.slice(0, 300) };
  }
  return { ok: true, data: data as T, upstream_ms };
}

export function envelope<T>(result: BffResult<T>): NextResponse {
  return NextResponse.json(result, { headers: { "cache-control": "no-store" } });
}

export function badRequest(message: string): NextResponse {
  return NextResponse.json({ ok: false, error_code: "INVALID_REQUEST", message: message.slice(0, 300) }, { status: 400 });
}

export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return undefined;
  }
}
