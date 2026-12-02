/**
 * Ultra-forgiving Bee Frontier transcript extraction (x-bee-webhook-extraction).
 *
 * Accepts whatever `bee stream --types new-utterance --webhook-endpoint ...` or a manual curl/UI
 * test sends: flat text, utterance objects, data envelopes, transcripts, arrays or a raw string.
 */
import { DEFAULT_SPEAKER, type BeeUtterance } from "../contracts.ts";
import { isRecord, newId, nowIso } from "../util.ts";

const TEXT_LIMIT = 1000;
const SPEAKER_LIMIT = 60;
const TIMESTAMP_LIMIT = 40;

type Path = Array<string | -1>;
const TEXT_PATHS: Path[] = [
  ["text"],
  ["utterance", "text"],
  ["data", "utterance", "text"],
  ["transcript"],
  ["payload", "utterance", "text"],
  ["data", "text"],
  ["data", "transcript"],
  ["utterances", -1, "text"],
  ["message", "text"],
];
const SPEAKER_PATHS: Path[] = [
  ["speaker"],
  ["utterance", "speaker"],
  ["data", "utterance", "speaker"],
  ["speaker_name"],
  ["data", "speaker"],
];
const TIMESTAMP_PATHS: Path[] = [
  ["timestamp"],
  ["utterance", "timestamp"],
  ["data", "utterance", "timestamp"],
  ["data", "timestamp"],
  ["created_at"],
];

function at(body: unknown, path: Path): unknown {
  let current: unknown = body;
  for (const key of path) {
    if (key === -1) {
      current = Array.isArray(current) ? current[current.length - 1] : undefined;
    } else {
      current = isRecord(current) ? current[key] : undefined;
    }
    if (current === undefined || current === null) return undefined;
  }
  return current;
}

function firstString(body: unknown, paths: Path[], limit: number): string | null {
  for (const path of paths) {
    const value = at(body, path);
    if (typeof value === "string" || (typeof value === "number" && Number.isFinite(value))) {
      const text = String(value).trim();
      if (text) return text.slice(0, limit);
    }
  }
  return null;
}

export type BeeExtraction =
  | { ok: true; utterance: Omit<BeeUtterance, "auto_score"> }
  | { ok: false; reason: string };

export function extractBeeUtterance(body: unknown): BeeExtraction {
  const text =
    typeof body === "string" ? body.trim().slice(0, TEXT_LIMIT) || null : firstString(body, TEXT_PATHS, TEXT_LIMIT);
  if (!text) {
    return { ok: false, reason: "No utterance text found (expected text, utterance.text, data.utterance.text or transcript)." };
  }
  return {
    ok: true,
    utterance: {
      utterance_id: newId("bee"),
      utterance_text: text,
      speaker: firstString(body, SPEAKER_PATHS, SPEAKER_LIMIT) ?? DEFAULT_SPEAKER,
      timestamp: firstString(body, TIMESTAMP_PATHS, TIMESTAMP_LIMIT),
      received_at: nowIso(),
    },
  };
}

function tryJson(text: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false };
  }
}

/**
 * Salvage a malformed `bee stream --webhook-body` template body. The template splices
 * {{data.utterance.text}} raw into a JSON string, so a joke with a quote or backslash breaks the
 * outer JSON, while the nested `"payload":{{json}}` is always valid JSON emitted by Bee itself.
 */
function recoverTemplateBody(trimmed: string): unknown {
  const marker = trimmed.search(/"payload"\s*:/);
  if (marker >= 0) {
    const start = trimmed.indexOf(":", marker) + 1;
    const tail = trimmed.slice(start).trim();
    // The payload object, followed by the template's closing brace.
    const candidate = tryJson(tail.replace(/\}\s*$/, "").trim());
    if (candidate.ok && isRecord(candidate.value)) return candidate.value;
  }
  // No usable payload: take the flat "text" value up to the next template key, quotes and all.
  const text = /"text"\s*:\s*"([\s\S]*?)"\s*,\s*"(?:speaker|payload|event|timestamp)"/.exec(trimmed)?.[1];
  if (!text?.trim()) return undefined;
  const speaker = /"speaker"\s*:\s*"([^"\\]*)"/.exec(trimmed)?.[1];
  return { text: text.replace(/\\(["\\/])/g, "$1"), ...(speaker ? { speaker } : {}) };
}

/**
 * Parse a raw webhook body: JSON when it looks like JSON, else the raw text (whatever the
 * Content-Type says). Malformed `bee stream` template bodies are salvaged, never rejected.
 */
export function parseWebhookBody(raw: string, contentType: string | undefined): { body: unknown } | { error: string } {
  const trimmed = raw.trim();
  const declaredJson = (contentType ?? "").toLowerCase().includes("json");
  if (!trimmed) return { body: "" };
  if (!/^[[{"]/.test(trimmed)) return { body: raw }; // plain text, even when sent as application/json
  const parsed = tryJson(trimmed);
  if (parsed.ok) return { body: parsed.value };
  const recovered = recoverTemplateBody(trimmed);
  if (recovered !== undefined) return { body: recovered };
  return declaredJson || trimmed.startsWith("{") ? { error: "Malformed JSON body." } : { body: raw };
}
