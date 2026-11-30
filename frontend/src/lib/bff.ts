/**
 * Envelope for this app's own route handlers (/api/*). They always answer HTTP 200 with
 * { ok: true, data } or { ok: false, error_code, message }, so an unreachable backend or bridge
 * never prints red network errors in the stage browser console. Malformed input still gets 400.
 */
export type BffResult<T> =
  | { ok: true; data: T; upstream_ms: number }
  | { ok: false; error_code: string; message: string };

export interface HealthReport {
  backend: { ok: boolean; ms: number | null; url: string; health: Record<string, unknown> | null; stats: Record<string, unknown> | null };
  mcp: { ok: boolean; ms: number | null; url: string; health: Record<string, unknown> | null };
  stage_key: boolean;
}
