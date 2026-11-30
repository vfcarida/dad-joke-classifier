import { randomUUID } from "node:crypto";

export function nowIso(): string {
  return new Date().toISOString();
}

/** Contract EntityId: `<prefix>-<12 hex>`. */
export function newId(prefix: string): string {
  return `${prefix}-${randomUUID().replaceAll("-", "").slice(0, 12)}`;
}

/** Fresh show session (>= 33 chars), per seed-data demo_session.session_id_rule. */
export function newShowSessionId(): string {
  const stamp = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 12);
  return `djc-show-${stamp}-${randomUUID().replaceAll("-", "")}`;
}

/** Collapse whitespace and clip to `limit` characters; null for empty input. */
export function clip(text: string | null | undefined, limit: number): string | null {
  if (text == null) return null;
  const flat = String(text).replace(/\s+/g, " ").trim();
  if (!flat) return null;
  return flat.length <= limit ? flat : `${flat.slice(0, limit - 3).trimEnd()}...`;
}

/** Contract ActorId slug: ^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$ */
export function slugify(name: string, fallback = "stage-comedian"): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return slug || fallback;
}

export function unique<T>(items: Iterable<T>): T[] {
  return [...new Set(items)];
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}`.slice(0, 200);
  return String(error).slice(0, 200);
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function roundMs(ms: number): number {
  return Math.round(ms * 10) / 10;
}
