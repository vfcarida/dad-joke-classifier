# Implementation Plan: Dad Joke Classifier

## Rules for every task

- **Frozen contracts.** `contracts/` is frozen. Code against `contracts/api-contract.json`, `contracts/models.py`, `contracts/types.ts`, `contracts/dad-joke-ml-corpus.json` and `contracts/seed-data.json`. A contract change edits the JSON first, then both mirrors, in one commit.
- **File ownership.** A track edits only the files it owns (table below). Ownership is disjoint, so there are zero git merge conflicts.
- **Commands.** Always `python` / `uv run python`, never `python3`. Pass `encoding="utf-8"` on all Python file I/O. Write scripts in Python or Node, never bash. Docs show one command per line.
- **Time boxes.** Every Wave 1 subtask is time-boxed, and each track totals ≤ 55 minutes. If a box is exceeded, ship the deterministic fallback path and move on.
- **Commits.** Push small commits to `main` after each subtask's "Done when" passes.

## Team lanes and Wave 1 file ownership

| Lane | Role | Owns (Wave 1) |
|---|---|---|
| A1 | ML engineer | `backend/pyproject.toml`, `backend/requirements.txt`, `backend/.env.example`, `backend/config.py`, `backend/contract_bridge.py`, `backend/venv_bootstrap.py`, `backend/ml/**`, `backend/tests/**`, `scripts/sync_contracts.py` |
| A2 | Agent engineer | `backend/agent.py`, `backend/models/**`, `backend/tools/**`, `backend/memory/**`, `backend/narrative.py`, `backend/device.py`, `backend/stage_fallback.py`, `backend/app.py`, `backend/server.py` |
| B | Device bridge engineer | `mcp-server/**` |
| C1 | Fire TV UI engineer | `frontend/` scaffold (`package.json`, `package-lock.json`, `next.config.ts`, `tsconfig.json`, `postcss.config.mjs`, `.env.example`, `src/app/layout.tsx`, `src/app/globals.css`, `src/app/icon.svg`), `frontend/src/app/tv/**`, `frontend/src/components/tv/**`, `frontend/src/components/viz/**`, `frontend/src/lib/{contracts,api,useStageState,fallback,format,comedySfx}.ts` |
| C2 | Judge console engineer | `frontend/src/app/page.tsx`, `frontend/src/app/api/**`, `frontend/src/components/judge/**`, `frontend/src/components/ui/**`, `frontend/src/lib/{acousticMeter,architectureSvg,bff}.ts`, `frontend/src/lib/server/**`, `frontend/public/**`, `frontend/scripts/**` |

Wave 2 and Wave 3 files are owned by the lane named in each task. Files nobody owns are not edited during Wave 1.

## Dependency graph (acyclic)

```mermaid
flowchart LR
  K["contracts/ (frozen)"] --> A1["Track A1: backend ML core"]
  K --> A2["Track A2: backend agent"]
  K --> B["Track B: mcp-server"]
  K --> C1["Track C1: frontend /tv"]
  K --> C2["Track C2: frontend /"]
  A1 -->|"design 6.4 interfaces, stubs allowed"| A2
  C1 -->|"task 4.1 scaffold only"| C2
  A1 --> W2["Wave 2"]
  A2 --> W2
  B --> W2
  C1 --> W2
  C2 --> W2
  W2 --> W3["Wave 3"]
```

There are only two cross-track edges in Wave 1:
- **A2 needs A1's interfaces.** They are frozen in `design.md` §6.4, so A2 can stub them until A1 lands.
- **C2 needs C1's scaffold (4.1, first 12 min).** C2 starts with `lib/acoustics.ts` (5.1), which needs no scaffold.

No track depends on B, and B depends on no track.

---

## Wave 1: Parallel Tracks (max 55 min, target 1:30 to 2:25 PM PT)

- [x] 1. Track A1: Bedrock embeddings ML classifier, k-NN cliche detector, online learning and fusion (`backend/ml/`)

- [x] 1.0 Scaffold `backend/`, dependencies and contract bridge (10 min)
  - **Dependencies:** `backend/requirements.txt` = `backend/pyproject.toml` dependencies:
    - `strands-agents`, `bedrock-agentcore[strands-agents]`, `boto3`, `numpy`, `fastapi`, `uvicorn`, `pydantic`, `httpx`
    - `[tool.agentcore] entrypoint = "app.py"`
    - installed with `uv pip install -r backend/requirements.txt` into `backend/.venv`
  - **`backend/.env.example`:** names only.
  - **`backend/config.py`:** `Settings.from_env()`, plus `load_env_file` for an optional gitignored `backend/.env.local`.
  - **`backend/contract_bridge.py`:** resolves `../contracts`, else `./vendor/contracts`, and re-exports the models plus `SCORING_RULES`, `CORPUS`, `SEED`, `PERSONA_PROFILES`.
  - **`scripts/sync_contracts.py`:** vendors `contracts/` for the AgentCore deploy bundle.
  - Done: all 4 model IDs answered live in `us-east-1` (Nova embeddings, Nova 2 Lite, Claude Sonnet 4.6; Titan is the untested fallback).
  - _Requirements: 1.2, 1.3, 6.8, 12.5_

- [x] 1.1 Deterministic multimodal fusion `backend/ml/fusion.py` (12 min)
  - Functions: `score_multimodal(...)` (re-exported by `ml/classifier.py`), `room_acoustic_score` (all 6 acoustic features), `derive_crowd_vibe`, `deterministic_text_wit`, `round_half_up`.
  - Every constant comes from `x-scoring-rules`: the 8-rule verdict matrix with per-rule SFX, the groan honor bonus and the cliche penalty.
  - Done: the smoke test recomputes all 7 seed fixtures exactly and checks every verdict branch.
  - _Requirements: 2.3, 4.8, 5.1, 5.2, 5.3, 5.4, 5.5_

- [x] 1.2 Embedding client: Nova → Titan v2 → local projection `backend/ml/embeddings.py` (15 min)
  - **Bedrock calls:** direct `boto3` `invoke_model` with the exact Nova schema (`CLASSIFICATION`, 1024, `truncationMode END`). LangChain is never used.
  - **Fallbacks:**
    - Titan v2: `{"inputText", "dimensions": 1024, "normalize": true}`.
    - `local.ngram-hash-projection-v1`: blake2b signed feature hashing, L2-normalized.
  - **Errors:** AWS error codes are extracted through the exception chain; `TRANSIENT_AWS_ERRORS` drives the scenario replay rule.
  - Done: live vectors come from `amazon.nova-2-multimodal-embeddings-v1:0` (about 240 ms); offline vectors come from the local projection; all are unit length with 1024 dims.
  - _Requirements: 1.2, 1.3, 1.4, 1.5, 12.2_

- [x] 1.3 Centroid softmax classifier, k-NN cliche detector and live online learning `backend/ml/classifier.py` (18 min)
  - **Centroids and classification:**
    - 5 class centroids bootstrapped from the 25 corpus examples (25 parallel embedding calls, once).
    - Cosine → softmax `T = 0.12` → `dad_joke_probability`.
  - **k-NN:** corpus + session jokes. `cliche_similarity`, `nearest_known_joke`, `is_cliche_repeat` (78 Bedrock / 60 local).
  - **`update_online_centroid`:** live vector bank, EMA toward the joke (η 0.2), push-away 0.1, version + 1, persistence to DynamoDB (when configured) and the local cache.
  - **Cache:** `backend/.ml_cache/centroids.json` keyed by corpus SHA-256, so a warm restart takes about 10 ms with 0 Bedrock calls.
  - Done:
    - live Nova: S1 cliche 37.6% (not flagged), S2 90.0% → `acd-01` (flagged)
    - feedback moved the centroid toward the joke (cos 0.470 → 0.632)
  - _Requirements: 1.1, 1.5, 1.6, 1.7, 2.1, 2.2, 2.4, 2.5, 2.6, 3.1, 3.2, 3.3, 3.5, 3.6, 3.7, 12.4_

- [x] 2. Track A2: Strands agent, multi-model router, AgentCore Memory, Guardrail and entrypoints

- [x] 2.1 Structured-output schemas and persona prompts `backend/models/schemas.py`, `backend/models/prompts.py` (8 min)
  - `PunDissection` (wit 0-50) and `RoastOutput` (`standup_roast`, `ml_rationale`, `upgraded_punchline`, `memory_callback_note`).
  - The Claude system prompt is built from `persona_profiles[persona_mode].narrator_voice`, so View 2 produces executive keynote insight. Facts go in as JSON and answers come back as forced tools.
  - _Requirements: 6.2, 6.3_

- [x] 2.2 Multi-model router, Guardrail and local policy mirror `backend/models/router.py`, `backend/models/guardrail_policy.py` (15 min)
  - **Nova 2 Lite:** fresh agent per turn, guardrail attached when `BEDROCK_GUARDRAIL_ID` is set (`guardrail_version`, `guardrail_trace="enabled"`, `guardrail_redact_input=True`, `guardrail_latest_message=True`).
  - **Claude Sonnet 4.6:** one agent per (session, actor, persona) with `AgentCoreMemorySessionManager`.
  - **Guardrail handling:**
    - `guardrail_intervened` or a redacted user turn → `INTERVENED`.
    - A rejected guardrail id disables it, keeps Nova live and makes the local mirror the bouncer (`ERROR`).
    - An unset guardrail → `GUARDRAIL_LOCAL_BLOCKLIST` before any model call.
  - Done: a real guardrail v1 returned `INTERVENED` for the heckler and `NONE` for S1, S2 and Turn 4. The temporary guardrail was deleted after the test.
  - _Requirements: 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 8.1, 8.2, 8.4, 8.5, 8.7_

- [x] 2.3 Compounding memory `backend/memory/session.py` (10 min)
  - **Session ids:** `normalize_session_id` pads deterministically to ≥ 33 chars.
  - **`TurnMemory`:** synchronous in-memory mirror + DynamoDB write-through (`DJC_TABLE_NAME`), leaderboard with streaks, and an `AgentCoreMemorySessionManager` per Claude agent when `AGENTCORE_MEMORY_ID` is set (local mirror fallback).
  - Done:
    - Turn 2 reads `memory_hits=1` from the mirror.
    - A real AgentCore Memory run reported `AGENTCORE_MEMORY` and wrote 22 events. The temporary memory was deleted after the test.
  - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6_

- [x] 2.4 Four forced Strands tools, the turn agent and the Fire TV payload (14 min)
  - **`backend/tools/`:**
    - `get_comedian_profile_and_history`
    - `run_bedrock_ml_dad_joke_classifier`
    - `log_comedy_leaderboard_and_metrics`
    - `dispatch_firetv_broadcast_update` (non-blocking 2 s POST to mcp-server `tv-state` with `x-stage-key`)
  - **`backend/agent.py` (`ComedyJudgeAgent`):** tools run via `agent.tool.<name>(...)`, with the classifier in parallel with Nova.
  - **Fallbacks:** seeded-scenario transient error → replay, unexpected exception → replay, and every response is Pydantic-validated.
  - **Supporting modules:** `backend/device.py`, `backend/narrative.py` (number-honest deterministic narrative) and `backend/stage_fallback.py`.
  - _Requirements: 5.3, 6.1, 6.9, 8.2, 8.3, 10.2, 10.3, 11.1, 12.3_

- [x] 2.5 Dual entrypoints and backend smoke test (8 min)
  - **`backend/app.py`:** `BedrockAgentCoreApp`, `@app.entrypoint invoke(payload, context)`, `app.run()`. Invalid payloads return an `ErrorResponse`.
  - **`backend/server.py`:** FastAPI with CORS and no login walls: `/health`, `/invocations`, `/ml/feedback`, `/ml/stats`, `/scenarios`, `/leaderboard`, `/telemetry/latest`. Validation errors return 422 `ErrorResponse`.
  - **`backend/tests/test_ml_and_agent_smoke.py`:** 20 checks.
  - Done: `python backend/tests/test_ml_and_agent_smoke.py` → 20/20 offline and `--live` → 20/20 against real Bedrock.
  - _Requirements: 3.4, 6.10, 7.1, 10.4, 12.2, 12.3, 12.5_

- [x] 3. Track B: MCP Streamable HTTP device bridge (`mcp-server/`, port 8081)

- [x] 3.1 Scaffold the TypeScript service (8 min)
  - **`mcp-server/package.json`** (`"type": "module"`, Node ≥ 22). All scripts are cross-platform: no inline env syntax, and config comes from `process.env` with `PORT` defaulting to 8081.
    - Scripts: `dev` (`tsx watch`), `start` (`node dist/server.cjs`), `start:ts`, `typecheck` / `prebuild` (`tsc`), `build` (esbuild CJS bundle), `verify`.
    - Deps: `@modelcontextprotocol/sdk@^1.32` (v1.x = MCP spec 2025-11-25), `express@^5`, `cors`, `zod@^4`, `@aws-sdk/client-bedrock-agentcore`.
  - **`mcp-server/tsconfig.json`:** `strict`, `noUncheckedIndexedAccess`, `module Preserve` + `moduleResolution Bundler`, `noEmit`, `.ts` imports, plus `../contracts/types.ts`.
  - **Contracts:** `src/contracts.ts` imports the contract JSON, so the 4 MB bundle carries the seed fixtures.
  - **Deployment files:** `mcp-server/.env.example`, `mcp-server/Dockerfile` (Node 22, multi-stage, built from the repo root), and the root `.dockerignore`.
  - Done: `npm install` + `npm run build` → 0 TypeScript errors. A clean-copy rebuild (`npm ci` + build) runs standalone.
  - _Requirements: 12.5_

- [x] 3.2 Live Fire TV state store with long-poll (10 min)
  - **`src/state/store.ts` (`TvStateStore`):** immutable snapshots, `state_version` + 1 per change, `bee_event_log` capped at 20 (newest first), `agent_response` idempotent by `joke_id`, `RESET_STAGE` with a new `show_session_id`.
  - **Long-poll:** `waitForChange(since, wait_ms)` backs `GET /api/device/tv-state?since=`.
  - **Contract 1.2.0:** reshaped `TvStateSnapshot` (`stage_status`, `latest_bee_utterance`, `bee_event_log`, `latest_judgement`, `latest_device_payload`, `latest_telemetry`, `leaderboard`, `online_centroid_version`, `suggested_topic`, `is_judging`, `show_session_id`).
  - Done: the webhook-to-TV long-poll measured about 5 ms; a duplicate `agent_response` leaves `state_version` unchanged.
  - Depends on: 3.1
  - _Requirements: 4.3, 9.5, 9.14_

- [x] 3.3 REST device routes: forgiving Bee webhook, tv-state, trigger, stage key, CORS (15 min)
  - **`src/bee/extract.ts`:** extracts `text || utterance.text || data.utterance.text || transcript || <raw string>`, then the other contract paths; speaker defaults to "Stage Comedian".
  - **`src/http/auth.ts`:** stage key via `x-stage-key` or `?key=` (sha256 + `timingSafeEqual`).
  - **`src/http/routes.ts`:**
    - `GET /health`
    - `POST /api/device/bee-webhook`: raw body, always 200, `?auto_score=true&crowd_vibe=`.
    - `GET` / `POST /api/device/tv-state`
    - `POST /api/device/trigger`: `SCORE_JOKE`, `CROWD_FEEDBACK`, `NEXT_PROMPT`, `RESET_STAGE`.
  - **`src/app.ts`:** CORS before every route (`exposedHeaders: ['Mcp-Session-Id']`, `allowedHeaders: ['Content-Type', 'mcp-session-id', 'mcp-protocol-version']`).
  - **`src/engine.ts` (`StageEngine`):** busy-guarded turns that call the backend `/invocations` and `/ml/feedback` (or `InvokeAgentRuntime`), with a seed-data replay (`RUNTIME_FIXTURE`) when the backend is unreachable.
  - Done: 6 Bee payload shapes extract as expected, `auto_score` scores hands-free, trigger returns 200, and an unreachable backend replays in about 6 ms.
  - Depends on: 3.2
  - _Requirements: 4.1, 4.2, 4.3, 9.3, 9.4, 9.11, 9.12, 9.13_

- [x] 3.4 MCP Streamable HTTP endpoint with 4 device tools (15 min)
  - **`src/mcp/sessions.ts`:** one `StreamableHTTPServerTransport` + `McpServer` per session, held in a map keyed by `Mcp-Session-Id`.
    - `sessionIdGenerator: randomUUID`, `enableJsonResponse: true`.
    - Only `initialize` opens a session; DELETE closes it; idle sessions are evicted.
    - No `SSEServerTransport`.
  - **`src/mcp/tools.ts`:** `registerTool` for `submit_spoken_dad_joke`, `get_firetv_stage_state`, `submit_crowd_ml_feedback`, `get_next_dad_joke_prompt`.
    - Zod input + output schemas.
    - Every result has `content`, `structuredContent` and `_meta` (`dispatch_overhead_ms`, `backend_ms`, fallbacks).
  - Done:
    - `tools/list` + 4 `tools/call` succeed, and the official SDK client interoperates.
    - 5 parallel sessions stay isolated.
    - Dispatch overhead is 0.2-0.5 ms (< 100 ms).
  - Depends on: 3.3
  - _Requirements: 9.1, 9.2, 9.4_

- [x] 3.5 Track exit verification `mcp-server/scripts/verify-mcp.ts` (7 min)
  - `npx tsx mcp-server/scripts/verify-mcp.ts` (or `npm --prefix mcp-server run verify`) runs the bridge in-process. It spawns `backend/server.py` offline when `backend/.venv` exists, and checks:
    - MCP, CORS, sessions and auth
    - the Bee webhook and long-poll latency
    - triggers and fallback
  - It then re-validates every produced payload with `contracts/models.py`.
  - Done: 19/19 PASS (35 payloads Pydantic-valid).
  - Depends on: 3.4
  - _Requirements: 4.1, 4.2, 9.1, 9.3_

- [x] 4. Track C1: Next.js scaffold and fullscreen Fire TV stage `/tv` (`frontend/`)
  - **Rebuilt (retro game-show brief):** `/` and `/tv` now both mount the "GET IT? GET IT?!" 1987 garage game show. The 4.x and 5.x notes below describe the first UI; steering `03` describes the current one.
    - `src/components/GameShowApp.tsx`: 7-screen state machine plus the CRT Inspector overlay.
    - `StageShell.tsx` and `stage/Backdrop.tsx`: banded sky, moon, curtains, valance and pixel skyline, all inline SVG + CSS.
    - `screens/*`, `arcade/*`, `HudBar.tsx` (⚡ DEMO / ⚙ AWS ENGINE / 🔊 SFX).
    - `src/lib/acousticMeter.ts`: one `MicSession` drives the 32-bar meter and the 4 s capture.
    - `comedySfx.ts` adds arcade blips. Also `speech.ts` (Web Speech fallback), `spatialNav.ts` (D-pad), `showCopy.ts`, `turn.ts`.
    - `/api/judge` now passes `wait_for_result`, so a turn answers with its verdict.
    - Fonts: Press Start 2P, Silkscreen and VT323 via `next/font/google`.
  - Verified: `npm run build` clean; `verify:ui` 39/39 offline and 39/39 live on real Bedrock (`--url http://localhost:3000 --live`). That covers `/` and `/tv` at 1280×720 + 390×844 and the keyboard-only walkthrough Title → Ready → Listening → Reaction → Judging → Verdict + Inspector (5 tabs) → Player 2 → Final, plus DEMO 3 Guardrail + Turn 4, with zero console or hydration errors.

- [x] 4.1 Scaffold Next.js App Router + shared frontend plumbing (12 min, push immediately; C2 builds on it)
  - Hand-written scaffold under `frontend/src/` (no create-next-app): Next 16 (Turbopack), React 19, TypeScript 5.9 strict, Tailwind 4 (CSS-first `@theme` in `src/app/globals.css` + `@tailwindcss/postcss`), `lucide-react`, `zod`, `server-only`; dev deps `playwright-core` and `tsx`. Every dependency is installed up front, so C2 never edits `package.json`.
  - **`tsconfig.json`:** `strict` + `noUncheckedIndexedAccess`; paths `@/*` → `./src/*` and `@contracts/*` → `../contracts/*`.
  - **`next.config.ts`:** `turbopack.root` and `outputFileTracingRoot` = repo root, so JSON imports from `contracts/` work with no copy step; `allowedDevOrigins` from `ALLOWED_DEV_ORIGINS` for Silk on the LAN; `dev` / `start` bind `0.0.0.0`.
  - **`src/app/layout.tsx` + `globals.css`:** `#090B14` backdrop, theme colors, 4 px `.focus-ring`, transform/opacity-only keyframes, reduced-motion override; `src/app/icon.svg`.
  - **`src/lib/contracts.ts`:** re-exports `@contracts/types` plus typed `SEED`, `SCORING_RULES`, `PERSONA_PROFILES` and `SCENARIO_TURNS`.
  - Done: `npm --prefix frontend run build` passes with zero errors.
  - _Requirements: 12.5_

- [x] 4.2 tv-state long-poll hook (8 min)
  - **`src/lib/useStageState.ts`:**
    - Long-polls `?since=<state_version>&wait_ms=20000` with `cache: "no-store"` and re-renders only on a new `state_version`.
    - Keeps the last good snapshot and retries every 1 s while offline.
    - `waitFor(predicate)` resolves the console's judge turn; `applyLocal()` overlays a local replay until the bridge confirms it or a newer verdict lands.
  - **Transport (`src/lib/api.ts`):** with `NEXT_PUBLIC_MCP_URL` set the browser polls the bridge directly; unset, it uses the same-origin `/api/tv-state` proxy (no CORS or mixed content on Silk). Timeouts use a plain `AbortController`, because older Silk builds lack `AbortSignal.any`.
  - **Seeded first paint (`src/lib/fallback.ts`):** `DEMO_SNAPSHOT` (Scenario 1, Collective Dad Groan) renders before any network call and whenever the live stage has no verdict yet, flagged "Demo preview". It is deterministic, so SSR and hydration match.
  - Done: `/tv` renders the seeded verdict with mcp-server and backend stopped.
  - Depends on: 4.1
  - _Requirements: 9.6, 9.8_

- [x] 4.3 10-foot Comedy Club & Live ML Scoreboard (20 min)
  - Files: `src/app/tv/page.tsx`, `src/components/tv/` (`TvStage`, `TvScreen`, `BeeTicker`, `HookedOverlay`, `Leaderboard`) and `src/components/viz/` (`DadOMeter`, `ClassBars`, `ClicheMeter`, `Waveform`, `VerdictStamp`, shared with `/`).
  - **Stage:** fixed 1920×1080 canvas scaled with a CSS `transform`, 5% overscan safe area.
    - Ticker "LIVE FROM BEE FRONTIER" with the latest utterance.
    - Scoreboard column: Dad-O-Meter, `Bedrock Text Wit /50` + `Live Room Sound /50`, Groan-O-Meter waveform with Peak dB and Awkward Silence, top comedians.
    - Verdict card spanning two columns, so the stamp fits one line at 72-88 px.
    - ML card: top-class badge, 5-class bars, k-NN Cliche Meter.
    - Writers' room: Claude Sonnet 4.6 roast, AI upgraded punchline, AgentCore Memory pill.
  - **Stage states:** `WAITING_FOR_JOKE` shows the next topic, `LISTENING_TO_CROWD` the Bee utterance plus "judges deliberating" while `is_judging`, `SCORED` the stamp, `GUARDRAIL_HOOK` the crimson HOOKED OFF STAGE overlay.
  - **Rules:** all persona copy from `persona_profiles`; text 26 px minimum; animate only `transform` / `opacity`.
  - Done: `npm run verify:ui` passes `/tv` and `/tv?preview=1` at 1280×720 and 390×844 (no overflow, no text below 26 px or outside the overscan area, zero console errors). The `--live` run checks and screenshots the densest verdict (roast + punchline + memory note).
  - Depends on: 4.2
  - _Requirements: 9.7, 10.1, 10.3_

- [x] 4.4 Synthesized SFX and D-pad remote (15 min)
  - **`src/lib/comedySfx.ts`:** Web Audio synthesis with no audio files: `applause`, `rimshot` (ba-dum-tss), `groan_horn` (sad trombone), `crickets`, `gong`. `sfx_cue` plays once per new `joke_id`, never for the verdict already on screen at load.
  - **Audio unlock:** "Enable TV SFX Audio" is focused on load; OK on it (or any arrow press) resumes the `AudioContext`.
  - **D-pad (`TvScreen`):** Left/Right move a 4 px focus ring along the control bar, OK activates, Up = next topic, Down = leaderboard, Escape/Backspace/Back dismiss. A `history.pushState` + `popstate` guard keeps Silk on `/tv`. `Dad Approved` / `Not a Dad Joke` votes go through `/api/feedback`.
  - Done: `verify:ui` drives OK, arrows, Down and Back on `/tv` with zero console errors.
  - Depends on: 4.3
  - _Requirements: 9.7, 9.9, 9.10_

- [x] 5. Track C2: Judge Control Center `/` and server route handlers (`frontend/`)
  - Superseded by the game-show rebuild (see task 4). The route handlers below are kept unchanged, except `/api/judge` `wait_for_result`.

- [x] 5.1 Live 4-second Web Audio room-acoustic extractor (15 min, starts before 4.1 lands)
  - File: `src/lib/acousticMeter.ts` with `captureRoomReaction({ seconds, onFrame, signal })`.
  - **Capture:** `getUserMedia` with echo cancellation, noise suppression and AGC off (retrying plain `{ audio: true }`); an `AnalyserNode` with `fftSize` 2048 sampled every 50 ms. `onFrame` drives the live dB meter and the 24-bar spectrum.
  - **Features:**
    - `peak_db` / `avg_db` = RMS dBFS + 100, clamped to 0-100.
    - `laugh_burst_count`: 300-3000 Hz onsets > 6 dB over the running mean, ≥ 150 ms apart.
    - `groan_energy`: 80-300 Hz share in voiced frames × voiced coverage × sustain.
    - `awkward_silence_seconds`: time below 50, capped at 4.
    - Exactly 24 `waveform_samples`; `crowd_vibe` from `SCORING_RULES.crowd_vibe_rules`.
  - **Presets:** `preset_roaring_laugh`, `preset_collective_groan`, `preset_pity_chuckle`, `preset_crickets_silence` return `SEED.acoustic_presets`.
  - **Failure:** `MicUnavailableError` → the selected preset with `source_mode: "STAGE_FALLBACK"` and an amber toast.
  - Done: `npm --prefix frontend run build` passes, and a denied mic falls back to the selected preset.
  - _Requirements: 4.5, 4.6, 4.7_

- [x] 5.2 Server route handlers with stage-safe envelopes (15 min)
  - **Routes** (`runtime = "nodejs"`, zod-validated bodies in `src/lib/server/schemas.ts`):
    - `/api/judge` → bridge `POST /api/device/trigger` `SCORE_JOKE` (async; the verdict lands in tv-state).
    - `/api/feedback` → trigger `CROWD_FEEDBACK` → backend `/ml/feedback`.
    - `/api/stage` → tv-state updates (persona, status, `agent_response` replays) and `NEXT_PROMPT` / `RESET_STAGE`.
    - `/api/bee` → Bee webhook (simulate button); `/api/tv-state` → long-poll proxy; `/api/health` → backend and bridge reachability.
  - **`src/lib/server/upstream.ts`:** `MCP_URL` / `BACKEND_URL`, the server-only `STAGE_KEY` header and 8 s timeouts. Every response is HTTP 200 `{ ok, data, upstream_ms }` or `{ ok: false, error_code, message }` (400 only for malformed input), so the stage browser never logs a red network error.
  - **Why the bridge, not the backend:** console, Bee and MCP clients share one engine path (busy guard, `show_session_id`, the bridge's own seed fallback). The browser mirror `src/lib/fallback.ts` (`replayJudgement`: heckler policy → scenario + vibe → generic) covers a dead bridge.
  - Done: with backend and bridge stopped, every route answers 200 `ok: false` and the console replays the seed fixture with `RUNTIME_FIXTURE`; with both running, Scenario 1 returns a live Bedrock verdict.
  - Depends on: 4.1, 5.1
  - _Requirements: 3.8, 12.1, 12.5_

- [x] 5.3 Judge Control Center page (15 min)
  - Files: `src/app/page.tsx`, `src/components/judge/` (`CommandBar`, `JokeComposer`, `PipelinePulse`, `TrainerBar`, `ResultCard`, `BeeFeed`) and `src/components/ui/` (`primitives`, `Toasts`).
  - **Command bar:** "Powered by Amazon Bedrock ML, AgentCore & Kiro" pill, persona switcher (`/api/stage`), 3 demo scenarios (Scenario 3 = heckler, 5 s pause, Turn 4), "New show" (`RESET_STAGE`), and the Inspector toggle with latency and the active model.
  - **Turn flow:** `/api/judge`, then wait up to 30 s for the new verdict on tv-state (the bridge's backend timeout is 25 s). Stage Safe Fallback mode, a dead bridge, a refusal or a late verdict become a local `replayJudgement` + `pushReplayToTv`, with an amber toast instead of an error.
  - **Bee hands-free:** a new live `latest_bee_utterance` (`auto_score: false`) fills the composer. In hands-free mode it is judged with `input_source: "BEE_FRONTIER"`: a 4 s room capture when the live mic is the selected reaction source, else the selected preset. "Simulate a Bee utterance" posts to the real webhook, so it takes the same path.
  - **Teach the Model:** `Confirm Dad Joke` / `Not a Dad Joke` → toast "ML Centroid vN updated in real time!"; disabled on the seeded preview and on guardrail-redacted verdicts.
  - **Session:** `show_session_id` is adopted from tv-state and kept in `sessionStorage` (≥ 33 chars; a local id when offline).
  - Done: `verify:ui` (offline and `--live`) runs Scenario 1, Teach the Model, Scenario 3 + Turn 4, View 2 and Scenario 2 with zero console or network errors; `/` passes at 1280×720 and 390×844 with no text below 16 px.
  - Depends on: 5.2
  - _Requirements: 3.8, 4.4, 4.7, 10.1_

- [x] 5.4 AWS Live ML & Engine Inspector drawer and Fire TV preview (10 min)
  - **`src/components/judge/InspectorDrawer.tsx`:**
    - `Live AWS Cloud` ↔ `Stage Safe Fallback` mode toggle, plus endpoint and health pills.
    - ML: embedding model and 1024 dims, cosine-softmax probabilities, softmax T, k-NN nearest joke vs the threshold, centroid version.
    - Agent: models, Guardrail PASS / INTERVENED, `routing_reason`, per-stage latency bars, expandable Strands tool JSON traces, memory provider and hits, AWS services, fallbacks and the STAGE-SAFE REPLAY badge.
  - **`src/components/judge/ArchitectureModal.tsx`:** `/architecture-diagram.png` (rendered from `src/lib/architectureSvg.ts` by `npm run render:architecture`) with the inline SVG as fallback, plus the Zero-Rewrite Enterprise Scale Path.
  - **`src/components/judge/TvPreview.tsx`:** a 16:9 `<iframe src="/tv?preview=1">` (no SFX, no D-pad capture) and a link to `/tv`.
  - Done: `verify:ui` opens the drawer, finds the diagnostics and tool traces, and loads the 1600×900 PNG.
  - Depends on: 5.3
  - _Requirements: 11.2, 11.3, 11.4_

---

## Wave 2: Integration & Shift-Left QA (target 2:25 to 2:55 PM PT)

- [ ] 6. Integrate the stack and prove it with `scripts/smoke_test.py` (6/6 PASS)

- [x] 6.1 Cross-platform stack launcher `scripts/dev_all.py` + `scripts/dev-all.ps1` (B, 10 min)
  - **Processes:** backend `backend/.venv` python `backend/server.py` (port 8080), mcp-server `npm --prefix mcp-server run dev` (8081), frontend `npm --prefix frontend run dev` (3000). `npm` / `node` / `uv` resolved with `shutil.which`.
  - **Shared wiring:** loads the gitignored repo-root `.env` then `.env.local` (shell wins; template `.env.example`) and passes one consistent set to all three: `MCP_SERVER_URL`, `BACKEND_URL`, `MCP_URL`, `NEXT_PUBLIC_API_URL`, `STAGE_KEY`, `PYTHONUTF8=1`, and `ALLOWED_DEV_ORIGINS` = the LAN IP for Silk. Service URLs use `127.0.0.1`, never `localhost` (a refused `::1` costs ~2 s per request on Windows). `--offline` sets `DJC_OFFLINE=1`.
  - **First run:** creates `backend/.venv` with `uv` and runs `npm ci` when deps are missing; refuses to start when 8080/8081/3000 are busy.
  - **Logs and health:** `[backend]`/`[mcp]`/`[web]` prefixed lines; waits for both `/health` URLs and the web port, then prints the local and LAN `/tv` URLs, the guardrail / AgentCore Memory status and the wiring (with a warning if the shell points elsewhere).
  - **Shutdown:** Ctrl+C stops every child tree (`CREATE_NEW_PROCESS_GROUP` + `taskkill /T` on Windows, `start_new_session` + `killpg` elsewhere). `scripts/dev-all.ps1` is a 3-line PowerShell wrapper.
  - Done: on Windows 11 the stack comes up healthy live and `--offline`, and a real console Ctrl+C stops everything in 2.5 s with all 3 ports released. The POSIX path still needs one macOS/Linux run.
  - _Requirements: 12.2_

- [x] 6.2 Shift-left 6-gate smoke test `scripts/smoke_test.py` (A1, 15 min)
  - **Gates** (design §11): Bedrock ML classifier + View 1, live online ML adaptation, memory + k-NN cliche + routing, View 2 B2B keynote, Bee webhook + Fire TV MCP, guardrail + session survival + fallback.
  - **Implementation:** standard-library HTTP, `contracts/models.py` validation of every payload (re-runs under `backend/.venv` for Pydantic), fresh ≥ 33-char sessions per run, an independent `x-scoring-rules` oracle (room score, total, verdict + SFX), one tv-state long-poll watcher for the < 1 s Fire TV check, and a throwaway bridge with a dead backend for the stage-safe fallback check. Gates run in parallel (the 1 → 2 → 3 chain shares a session).
  - **Flags:** `--backend-url` (default `http://localhost:8080`), `--mcp-url` (default `http://localhost:8081`), `--offline`, `--stage-key`. Live mode fails on any model fallback and needs a real `INTERVENED`. `--target agentcore` moves to task 7.2.
  - **Output:** one PASS/FAIL line per gate and `N/6 PASS in T s`, ASCII only; exit code 0 only on 6/6.
  - Done: `python scripts/smoke_test.py` → `6/6 PASS in 14.6 s` (live AWS) and `python scripts/smoke_test.py --offline` → `6/6 PASS in 2.0 s`.
  - Depends on: 6.1
  - _Requirements: 2.6, 3.3, 5.5, 8.4, 9.1, 9.5, 12.5_

- [x] 6.3 End-to-end wiring through the UI (A2 + C2, 15 min)
  - With `python scripts/dev_all.py` running live AWS, `npm --prefix frontend run verify:ui -- --live` drives the hero path in a real Chromium: fresh show → S1 → Confirm (centroid version moves on `/` and `/tv`) → Inspector + architecture → S3 heckler → Turn 4 → View 2 keynote line (keynote copy) → S2 with memory callback on `/tv`.
  - Fixes found here: the backend's Fire TV broadcast built a new `httpx.Client` per verdict (~0.5-2 s of CA-bundle loading), now pooled and warmed at startup (`/tv` +0 ms); `/tv` now shows `ML CENTROID vN` and toasts every vote from any device; backend default port 8080 across the stack; guardrail + AgentCore Memory provisioned by `infra/provision.py --write-env`.
  - Done: the hero path ran twice in a row with fresh show sessions, 49/49 PASS each, zero console or network errors.
  - Depends on: 6.1
  - _Requirements: 3.8, 9.6, 9.7, 10.1_

- [x] 6.4 Calibrate the k-NN cliche threshold on live embeddings (A1, 5 min)
  - Live top-1 cliche similarity, threshold 78: Nova S1 37.6% / S2 90.0%; Titan v2 S1 19.7% / S2 90.3%. Heckler, Turn 4 and the keynote line stay below 53% on both.
  - Kept 78 (the brief's value, steering `02`) for both models instead of the midpoint: S2 flags and S1 does not on either, so no contract change was needed.
  - Done: live S2 has `is_cliche_repeat: true` and S1 has `false` (smoke gate 3).
  - Depends on: 6.2
  - _Requirements: 2.2, 2.6_

- [ ] 6.5 Fire TV Silk check over LAN (C1, 10 min)
  - On the Fire TV Stick 4K Max, open Silk at the LAN `/tv` URL that `dev_all.py` prints (allow the Windows firewall prompt for Node on port 3000).
  - Verify: scale and overscan, legibility at 10 feet, D-pad focus, Back guard, the "Enable TV SFX Audio" unlock and all 5 SFX.
  - Done when: the TV shows a live verdict from the Judge page within 1 s.
  - Depends on: 6.3
  - _Requirements: 9.6, 9.9, 9.10_

- [x] 6.6 Wave 2 gate (A1, 3 min)
  - `python scripts/smoke_test.py --offline` (stack started with `dev_all.py --offline`) → `6/6 PASS`.
  - `python scripts/smoke_test.py` (live AWS, local target) → `6/6 PASS`.
  - Also green after the Wave 2 changes: backend smoke 21/21, `verify-mcp` 19/19, `verify:ui` 47/47 offline.
  - Depends on: 6.2, 6.3, 6.4
  - _Requirements: 12.2, 12.5_

---

## Wave 3: Ship Gate & Stage Polish (target 2:55 to 3:50 PM PT, code freeze 3:50)

Task 7.1 touches only `infra/`, so it may start as soon as its owner finishes Wave 1.

- [ ] 7. Provision, deploy, document and freeze

- [x] 7.1 Idempotent AWS provisioning `infra/provision.py` (A2, 15 min)
  - **As built (Wave 3 ship gate brief):** `python infra/setup_aws_resources.py`, idempotent, writes non-secret IDs to the gitignored `.env.deployed`.
    - DynamoDB `dad-joke-classifier-state` (`pk`/`sk`, `PAY_PER_REQUEST`).
    - S3 `dad-joke-classifier-assets-<account-id>`: private, public access blocked, TLS-only, SSE, CORS GET/HEAD for `*.amplifyapp.com` + localhost. Holds `ml/centroids-snapshot.json` and the host bundle.
    - Guardrail `dad-joke-classifier-bouncer` v1: filters as below, denied topic "Offensive heckling", managed PROFANITY + heckler words, EMAIL anonymized. ApplyGuardrail rehearsal: S1, S2, Turn 4 and the keynote line pass; the heckler is blocked.
    - AgentCore Memory `DadJokeClassifierMemory` (summary, user-preference and semantic strategies, 30-day expiry).
    - Stage key in SSM SecureString `/dad-joke-classifier/stage-key`; least-privilege runtime policy in `infra/agentcore/policies/` (gitignored).
    - The Wave 2 `infra/provision.py` resources (`djc-stage-bouncer`, `djc_comedy_memory`) are superseded.
  - Uses boto3 in `us-east-1` and is safe to re-run (find-by-name first). It provisions:
  - **DynamoDB:** table `djc-stage` (`pk` S, `sk` S, `PAY_PER_REQUEST`), waiting until active.
  - **S3:** not needed (online centroids persist in DynamoDB `djc-stage` under `pk=ML#ONLINE_CENTROIDS`).
  - **Bedrock Guardrail** `djc-stage-bouncer`:
    - Input content filters `HIGH` for SEXUAL, VIOLENCE, HATE, INSULTS, MISCONDUCT and PROMPT_ATTACK (PROMPT_ATTACK output `NONE`; INSULTS output `LOW`).
    - Managed PROFANITY list + `SEED.guardrail_seed.heckler_word_list`, with blocked messaging from `guardrail_seed`.
    - `create_guardrail_version` → version `1`.
  - **AgentCore Memory** `djc_comedy_memory`: `bedrock_agentcore.memory.MemoryClient(region_name="us-east-1").create_memory_and_wait(...)`, short-term only.
  - **Outputs:**
    - Prints `KEY=value` lines (`BEDROCK_GUARDRAIL_ID`, `BEDROCK_GUARDRAIL_VERSION`, `AGENTCORE_MEMORY_ID`, `DJC_TABLE_NAME`) for `.env.local`.
    - Writes least-privilege IAM policy JSON (exact ARNs, no wildcards on actions) to `infra/out/` (gitignored) for the AgentCore execution role, the mcp-server Lambda role and the Amplify compute role.
  - Progress (Wave 2): `infra/provision.py` already provisions the guardrail `djc-stage-bouncer` v1 and AgentCore Memory `djc_comedy_memory` idempotently (`--write-env` fills the repo-root `.env`); a second run reports both as existing. Still to do: DynamoDB `djc-stage` and the IAM policy JSON.
  - Done when: a second run reports every resource as existing, and `python scripts/hook_guard.py` stays clean.
  - _Requirements: 3.6, 7.2, 8.1_

- [x] 7.2 Deploy the backend with `agentcore deploy` (A2, 15 min)
  - **As built:** `python infra/deploy_agentcore.py` stages `backend/` into `infra/agentcore/app/djcjudge` (`scripts/stage_agentcore.py`), runs `agentcore deploy --yes` and verifies with `agentcore invoke` (session `r2r26-dadjoke-shipgate-session-0001`).
    - Runtime `DadJokeClassifier_default_djcjudge` (CodeZip, Python 3.12, HTTP) with the guardrail, memory and table env vars.
    - S1 invoke: `PEAK_GROAN_ACHIEVED` 73/100, Nova 1024-dim, Claude Sonnet 4.6 narrative, `AGENTCORE_MEMORY`, `fallback_used` empty.
    - The public bridge runs `BACKEND_MODE=agentcore`: live UI turns report `AGENTCORE_RUNTIME` in `aws_services_used` with no fallbacks.
  - **CLI:** `npm install -g @aws/agentcore` (uninstall the legacy starter toolkit if present), then `python scripts/sync_contracts.py`, which copies `contracts/models.py` + the 3 JSON files into `backend/vendor/contracts/` (gitignored).
  - **Project:** create the AgentCore project in `infra/agentcore/` with a Python HTTP runtime whose code location is `backend/` (entrypoint `app.py`). If the CLI insists on `app/<name>/`, extend `sync_contracts.py --stage-agentcore` to copy `backend/` there (gitignored).
  - **Verify locally:** `agentcore dev`.
  - **Deploy:** `agentcore deploy`. Attach the `infra/out/` execution-role policy and set `BEDROCK_GUARDRAIL_ID`, `BEDROCK_GUARDRAIL_VERSION`, `AGENTCORE_MEMORY_ID`, `DJC_TABLE_NAME`, `MCP_SERVER_URL` and `STAGE_KEY` on the runtime.
  - **Warm-up:** `agentcore invoke` with the S1 `AgentCoreInvocationPayload`.
  - Done when: `uv run --project backend python scripts/smoke_test.py --target agentcore --runtime-arn <arn>` prints `6/6 PASS`.
  - Depends on: 7.1
  - _Requirements: 6.10, 7.2_

- [x] 7.3 Deploy `mcp-server/` to AWS Lambda + Function URL with DynamoDB state (B, 15 min)
  - **As built (deviation):** `python infra/deploy_cloud_host.py` runs backend (8080), mcp-server (8081) and frontend (3000) on one EC2 t3.medium (AL2023, IMDSv2, SSM-managed, no SSH) behind 3 CloudFront distributions for HTTPS.
    - Why not Lambda: the bridge holds in-memory stage state, stateful MCP sessions and 20 s long-polls. App Runner is closed to new customers.
    - The security group admits only the CloudFront origin-facing prefix list. The account had no default VPC, so the script created one.
    - The backend is public, so `/invocations` and `/ml/feedback` now require `x-stage-key`.
    - Verified over HTTPS: `/health` 200 on both, MCP `initialize` (protocol `2025-11-25`) exposes `Mcp-Session-Id`, the `bee stream` body shape is accepted with `?key=`, and `scripts/smoke_test.py` reports 6/6 PASS.
  - **`mcp-server/src/state/dynamo.ts`:** `DynamoTvStateStore` (`@aws-sdk/lib-dynamodb`) using item `pk=TV#main`, `sk=STATE`, conditional on `state_version`. It is selected by `DJC_TABLE_NAME`.
  - **Packaging:** bundle with `esbuild` to `mcp-server/dist/`. Run the Express server unchanged behind the AWS Lambda Web Adapter layer; its bootstrap runs on Lambda's Linux runtime, not on dev machines.
  - **`infra/deploy_mcp_lambda.py`** (boto3, idempotent): Node.js 22+ runtime, the role from `infra/out/`, env `STAGE_KEY`, `DJC_TABLE_NAME`, `CORS_ORIGINS`, and a Function URL with `AuthType NONE`. Auth is the app-level stage key; CORS is configured in Express only, never on the Function URL as well.
  - **Bee:** configure the Bee webhook to `https://<function-url>/api/device/bee-webhook?key=<STAGE_KEY>`.
  - **Plan B:** serve everything from the presenter laptop over LAN HTTP.
  - Done when: `/health`, an MCP `initialize` and a Bee webhook succeed against `https://<function-url>` (state is in-memory per process, so use reserved concurrency 1 or the DynamoDB store).
  - Depends on: 7.1
  - _Requirements: 9.1, 9.3_

- [ ] 7.4 Deploy the frontend on AWS Amplify Gen 2 Hosting (C1, 10 min)
  - Progress (Wave 3): root `amplify.yml` is written; it also copies the console env vars into `.env.production` so SSR route handlers can read them.
  - Still to do: connect the GitHub repo in the Amplify console (operator step, needs the code pushed to `main`).
  - Interim HTTPS frontend: the CloudFront `web` distribution from 7.3. `verify:ui -- --url <web> --live` reports 49/49 PASS against it.
  - **`amplify.yml`** at the repo root, exactly as in steering `03` (`appRoot: frontend`, `baseDirectory: .next`). Platform `WEB_COMPUTE`; env `AMPLIFY_MONOREPO_APP_ROOT=frontend`.
  - **App env vars:**
    - `NEXT_PUBLIC_MCP_URL`, `NEXT_PUBLIC_API_URL`, `MCP_URL`, `BACKEND_URL`
    - `STAGE_KEY` (server-side)
    - `BACKEND_MODE=agentcore`, `AGENTCORE_RUNTIME_ARN`
  - **Compute role:** an IAM compute role with only `bedrock-agentcore:InvokeAgentRuntime` on the runtime ARN.
  - Done when: the Amplify URL `/tv` loads in Silk on the Fire TV over HTTPS and shows a live verdict.
  - Depends on: 7.2, 7.3
  - _Requirements: 9.6_

- [x] 7.5 Official architecture diagram `docs/ARCHITECTURE.md` (C2, 10 min)
  - **As built:** `docs/architecture-diagram.svg` (also `frontend/public/` + PNG), rendered from `frontend/src/lib/architectureSvg.ts` by `npm --prefix frontend run render:architecture`. The Inspector modal loads the SVG. `docs/ARCHITECTURE.md` embeds it with the data flow and services table.
  - Content: the design §2 diagram, a numbered data-flow list (Bee → bridge → judge → AgentCore → Bedrock ML → TV), and an AWS services table (Bedrock Runtime, Nova Multimodal Embeddings, Nova 2 Lite, Claude Sonnet 4.6, Guardrails, AgentCore Runtime, AgentCore Memory, DynamoDB, S3, Lambda, Amplify).
  - Optional: a PNG export at `docs/architecture.png`.
  - Done when: the diagram renders on GitHub.
  - _Requirements: 11.4_

- [x] 7.6 Compliance audit (A1, 8 min)
  - **As built:** `python scripts/compliance_audit.py` prints the 5-check matrix (MIT LICENSE, `.kiro/` tracked, zero secrets in tracked + pending files including the live stage key, English-only, disclosure + Submission Period affirmation): 5/5 PASS. The AKIA scan of the full git history prints nothing; `hook_guard --repo-hygiene` is OK.
  - `python scripts/hook_guard.py --repo-hygiene` → OK.
  - `git log --all -p -G "AKIA[0-9A-Z]{16}" --oneline` → prints nothing.
  - `git ls-files .kiro` lists steering, hooks and specs.
  - Update `docs/PREEXISTING_DISCLOSURE.md` with every direct dependency actually installed (`backend/uv.lock`, `mcp-server/package-lock.json`, `frontend/package-lock.json`) and the Lambda Web Adapter.
  - Confirm English-only UI copy and docs.
  - Done when: all checks pass and the disclosure matches the lockfiles.
  - _Requirements: 12.6, 12.7, 12.8_

- [ ] 7.7 English `README.md` (A1, 10 min)
  - Progress: `README.md` is written (hero, rubric mapping, 30-second judge guide, architecture + ML table, Kiro workflow, zero-rewrite path, quickstart, disclosure). Still to do: the macOS/Linux quickstart run, the backup video URL, and the Amplify URL swap.
  - Sections: one-paragraph pitch, the rubric mapping, an architecture link, the AWS services used, and a quickstart with one command per line (`uv`, `python`, `npm`; never `python3`).
  - Also: env var names (no values), the demo click path, MIT license and disclosure links.
  - Done when: a teammate on macOS/Linux follows the quickstart to a running `dev_all.py --offline`.
  - _Requirements: 12.8_

- [ ] 7.8 Stage pitch kit `docs/PITCH_KIT.md` + rehearsal (C2 leads, whole team, 15 min)
  - Progress: written as `docs/PITCH_AND_DEMO_KIT.md` (60/90/120 s scripts with stage cues, 75 s backup video plan, fallback playbook, top 7 judge Q&A). The stage joke and the S1 -> live joke -> S2 order were rehearsed on live Bedrock. Still to do: 2 timed runs on the real Bee Frontier + Fire TV.
  - **Script:** 120 s, mapped to the rubric (35/30/25/10).
  - **Click path:** S1 → Confirm → S2 → Confirm → S3 → Turn 4 → View 2 → Inspector.
  - **Fallback playbook:**
    - backend down → STAGE-SAFE REPLAY
    - mic fails → presets
    - Bee fails → scenario buttons
    - TV fails → `/` preview
  - **Pre-show checklist:** fresh show session, one warm-up turn, TV audio unlocked, volume check.
  - **Judge Q&A:** cites only live telemetry.
  - **Rehearsal:** at least 2 timed full runs on the real Bee Frontier + Fire TV, with zero false Guardrail ejections on S1, S2 and Turn 4.
  - Done when: two consecutive rehearsals finish under 120 s.
  - Depends on: 7.4
  - _Requirements: 8.6, 12.1_

- [ ] 7.9 Code freeze at 3:50 PM PT (A1, 5 min)
  - `uv run --project backend python scripts/smoke_test.py --strict-aws --target agentcore --runtime-arn <arn>` → `6/6 PASS`.
  - `python scripts/hook_guard.py --repo-hygiene` → OK.
  - Push to `main` and tag `v1.0.0-reinvent-hackathon`.
  - Depends on: 7.2, 7.3, 7.4, 7.6, 7.7
  - _Requirements: 12.8_
