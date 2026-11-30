/**
 * Shared stage key for write routes: `x-stage-key` header or `?key=` (Bee webhook URLs).
 * No Cognito/JWT walls. When STAGE_KEY is unset (local dev), writes are allowed with one warning.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { log } from "../log.ts";

function digest(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

export function stageKeyGuard(stageKey: string | null) {
  let warned = false;
  const expected = stageKey ? digest(stageKey) : null;
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!expected) {
      if (!warned) {
        log.warn("stage_key_unset", { note: "STAGE_KEY is not set; write routes are open (local dev only)." });
        warned = true;
      }
      next();
      return;
    }
    const header = req.header("x-stage-key");
    const query = typeof req.query.key === "string" ? req.query.key : undefined;
    const provided = header ?? query;
    if (provided && timingSafeEqual(digest(provided), expected)) {
      next();
      return;
    }
    res.status(401).json({ error_code: "UNAUTHORIZED", message: "Missing or invalid stage key." });
  };
}
