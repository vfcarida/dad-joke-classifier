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

/** Parse a raw webhook body: JSON when it looks like JSON (or is declared JSON), else the raw text. */
export function parseWebhookBody(raw: string, contentType: string | undefined): { body: unknown } | { error: string } {
  const trimmed = raw.trim();
  const declaredJson = (contentType ?? "").toLowerCase().includes("json");
  const looksJson = /^[[{"]/.test(trimmed);
  if (!declaredJson && !looksJson) return { body: raw };
  if (!trimmed) return { body: "" };
  try {
    return { body: JSON.parse(trimmed) as unknown };
  } catch {
    return declaredJson ? { error: "Malformed JSON body." } : { body: raw };
  }
}
