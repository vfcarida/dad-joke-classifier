---
inclusion: always
---

# UI/UX & Fire TV Standards (`frontend/`)

## Stack and hosting
- **Stack:** Next.js (App Router) + React 19 + TypeScript (strict) + Tailwind CSS. Fonts via `next/font/google` (self-hosted at build): `Press_Start_2P` (display), `Silkscreen` (HUD), `VT323` (transcripts, roasts, CRT). No UI kits; scenery is inline SVG + CSS (no image files).
- **Hosting:** AWS Amplify Gen 2 Hosting, platform `WEB_COMPUTE`, monorepo `amplify.yml` at repo root (set `AMPLIFY_MONOREPO_APP_ROOT=frontend`):
```yaml
version: 1
applications:
  - appRoot: frontend
    frontend:
      phases:
        preBuild: { commands: [npm ci] }
        build: { commands: [npm run build] }
      artifacts: { baseDirectory: .next, files: ["**/*"] }
      cache: { paths: [node_modules/**/*, .next/cache/**/*] }
```
- **Layout:** code lives in `frontend/src/`:
  - `app/`: `/` and `/tv` pages, route handlers.
  - `components/`: `GameShowApp.tsx` (state machine), `StageShell.tsx`, `InspectorOverlay.tsx`, `HudBar.tsx`, `screens/`, `arcade/`, `stage/`.
  - `lib/`: `acousticMeter`, `comedySfx`, `api`, `speech`, `spatialNav`, `showCopy`, `turn`, `fallback`.
  - Template: `frontend/.env.example`.
- **Config and secrets:**
  - Browser (public): `NEXT_PUBLIC_API_URL` (backend, shown in the Inspector) and `NEXT_PUBLIC_MCP_URL` (mcp-server). With `NEXT_PUBLIC_MCP_URL` unset, the browser long-polls through the same-origin `/api/tv-state` proxy (no CORS or mixed content on Silk).
  - Server only: `MCP_URL`, `BACKEND_URL`, `STAGE_KEY`. The stage key never reaches the browser, so every write goes through a route handler that adds it: `src/app/api/{judge,feedback,stage,bee}` (see `x-endpoints`), plus read-only `tv-state` and `health`.
  - Route handlers always answer HTTP 200 `{ ok, data, upstream_ms }` or `{ ok: false, error_code, message }` (400 only for malformed input), so the stage browser never logs a red network error.
- **Turn orchestration:** `/api/judge` sends `SCORE_JOKE` with `wait_for_result: true` to mcp-server `POST /api/device/trigger`, which runs the backend (`BACKEND_MODE=http` or `agentcore`) and answers with `agent_response`. The bridge gives the backend 25 s, then answers with its own stage-safe replay.
  - Stage Safe Fallback mode, an unreachable bridge or a refusal make the client replay `contracts/seed-data.json` → `stage_safe_fallbacks` locally (`src/lib/fallback.ts`, `RUNTIME_FIXTURE`) and push it to tv-state via `/api/stage` `agent_response`.
  - Control calls time out after 6 s; the judge call allows 28 s because a real Bedrock turn takes 6-9 s.
- **Copy:** all on-screen arcade text lives in `src/lib/showCopy.ts`, keyed by `persona_mode`. View 2 verdict headlines, class and reaction labels come from `seed-data.json` → `persona_profiles`; presets from `acoustic_presets`. Never hardcode show text in components.
- All UI copy in English.

## Routes `/` and `/tv`: GET IT? GET IT?! game show
One client-side state machine (`GameShowApp`) on both routes:
- **`/tv`** is the Fire TV Stick 4K Max in Silk: pure D-pad, no mouse-only helpers, and the room mic off unless `?mic=1`. The Stick has no mic, and a permission prompt mid-show would stall the remote.
- **`/`** is the laptop console: it adds the typed-joke input and the 🐝 SIMULATE BEE button, and uses the live room mic.

**Screens** (`title → ready → listening → reaction → judging → verdict → ready (P2) → … → final`):
1. **Title:** ON AIR badge, marquee, stacked `GET IT?` / `GET IT?!` logo, ▶ START.
2. **Ready** (`PLAYER n OF 2`, STEP UP TO THE MIC): idle 32-bar meter and a topic hint. A new `latest_bee_utterance` with `auto_score: false` shows 🐝 BEE CAPTURED JOKE with a one-click USE IT. `auto_score: true` utterances are scored by mcp-server, so the console must not capture them.
3. **Listening:** live 32 bars from the mic (procedural without one). The joke comes from Bee (wins), else Web Speech, typed text, or a 🎲 SAMPLE JOKE. STOP with no joke uses a sample.
4. **Reaction** (LAUGH... OR GROAN!): 4 s `MicSession.capture()` with live PEAK / SILENCE / BURSTS readouts, plus 4 preset buttons. A preset, or the timer ending, judges at once.
5. **Judging:** 3 labelled pipeline stages, shown for at least 2 s.
6. **Verdict:**
   - Stamp per `verdict_tag`, or the flashing crimson HOOKED OFF STAGE banner with `00 / BANNED` + gong.
   - Score, wit and room pills, Claude roast (first 1-2 sentences), upgraded punchline and AgentCore Memory note.
   - 5-class Bedrock ML bars, k-NN cliche meter and a 24-sample room waveform.
   - Badges: "HEARD BY BEE FRONTIER" when `input_source` is `BEE_FRONTIER`; "STAGE-SAFE REPLAY" on `RUNTIME_FIXTURE`.
   - Actions: NEXT PLAYER / FINAL RESULTS, 👍 DAD APPROVED, 👎 NOT A DAD, ⚙ AWS ML ENGINE.
7. **Final:** 2-player table (score, verdict, peak dB, ML %), 👑 on the higher score, 🦗 on the lower. PLAY AGAIN keeps the show session, so Memory and centroids carry over.
- **Inspector (CRT overlay):** tabs ML ENGINE, AGENT PIPELINE, STRANDS TOOLS, B2B & SCALE (persona switch + Zero-Rewrite Enterprise Scale Path), ARCHITECTURE. It also holds the engine-mode switch. Before any turn it shows the seeded Scenario 1 response, flagged DEMO PREVIEW.
- **HUD (top right):** ⚡ DEMO 1/2/3 launcher (`seed-data.json` → `demo_scenarios`, with their `scenario_id`), ⚙ AWS ENGINE, 🔊 SFX ON/OFF. A two-turn demo (Scenario 3) starts a fresh match: the heckler is Player 1 and Turn 4 is Player 2.
- **Online ML feedback:** the vote buttons send `crowd_vote` via `/api/feedback` → `CROWD_FEEDBACK`; mcp-server builds the `OnlineFeedbackRequest` for the latest verdict.
  - Toast "ML CENTROID vN UPDATED LIVE!".
  - One vote per verdict. Disabled on guardrail-ejected verdicts and stage-safe replays.

**Layout:**
- Fixed 1920×1080 stage scaled with a CSS `transform` to fit the viewport (Silk's CSS viewport and pixel ratio vary).
- Content stays inside the curtains and the 5% overscan safe area.
- Typography: 26 px minimum at 1080p scale, no thin fonts.

**Palette:**
- Sky: 5 hard-stop bands, `#080518` → `#140D33`.
- Crimson curtains and valance with a `#F8C943` trim.
- Gold `#FFD147`, coral `#FF5C6C`, cyan `#3DE0D0`, alert `#FF2E43`, cream moon `#F5E8B5`.
- HUD boxes: `rgba(8,5,24,0.85)` with a 2 px `#2E225C` border.

**SFX:**
- Synthesized with Web Audio (no audio files): applause, rimshot, groan horn, crickets, gong, plus blip / select / coin.
- The first key press or click unlocks the `AudioContext`; START is focused on load.
- Play `sfx_cue` once per new `joke_id`.

**D-pad:**
- `src/lib/spatialNav.ts`: arrows move focus between `[data-nav]` targets by edge gap, inside the open overlay or else the whole stage.
- Every screen focuses its `[data-autofocus]` primary CTA on entry. A focused button that gets disabled hands focus to the CTA.
- Enter activates; Escape / Backspace / Silk Back close overlays or step back.
- Silk Back is caught with a `history.pushState` + `popstate` guard on `/tv`.
- Focus ring: 4 px solid `#FFD147` + `scale(1.04)`.

**Sync:**
- Long-poll `tv-state?since=<state_version>&wait_ms=20000` (direct or via the `/api/tv-state` proxy) with `cache: "no-store"`; on an error, wait 1 s and retry.
- Use plain `AbortController` timeouts; older Silk builds lack `AbortSignal.any`.

**Performance:** animate only `transform` / `opacity`. No `backdrop-filter`, blur or large shadows. One `requestAnimationFrame` loop (the 32-bar meter writes transforms to the DOM directly).

**Verify:** `npm --prefix frontend run build`, then these must report all PASS:
- `npm --prefix frontend run verify:ui` (offline).
- `npm --prefix frontend run verify:ui -- --live` (or `-- --url http://localhost:3000 --live` against `dev_all.py`).
- Coverage: `/` and `/tv` at 1280×720 and 390×844 with zero console or hydration errors, plus the keyboard-only 7-screen walkthrough on both routes. Add `-- --shots <dir>` for screenshots.

## Room-acoustic analyzer (`src/lib/acousticMeter.ts`)
- Open the mic once per turn with `getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } })`. It needs HTTPS + a user gesture.
- Analyse with an `AnalyserNode` (`fftSize = 2048`), sampled every 50 ms. Produce `AcousticTelemetry`:
  - `peak_db` / `avg_db`: RMS dBFS + 100, clamped to 0-100.
  - `laugh_burst_count`: 300-3000 Hz onsets more than 6 dB above the running mean, at least 150 ms apart.
  - `groan_energy`: share of 80-300 Hz energy in voiced frames, 0-1.
  - `awkward_silence_seconds`: time below 50 on the 0-100 scale, capped at 4.
  - `waveform_samples`: exactly 24 values, 0-1 (the live meter shows 32 bars).
  - `crowd_vibe`: derived with `x-scoring-rules.crowd_vibe_rules`.
- Presets: `preset_roaring_laugh`, `preset_collective_groan`, `preset_pity_chuckle`, `preset_crickets_silence` (`seed-data.json` → `acoustic_presets`).

## Shared UI rules
- **Contract types:** import from `contracts/types.ts` only, via the `@contracts/*` path alias → `../contracts/*`. Never redefine contract types locally.
- **Fallback badge:** when `aws_telemetry.fallback_used` contains `RUNTIME_FIXTURE`, the verdict and the Inspector show "STAGE-SAFE REPLAY".
- **States:** every async action has loading, success and fallback states. Never show stack traces, raw errors or an empty screen.
- **Accessibility:** buttons have text labels and emoji / icons are decorative (`aria-hidden`). Meet WCAG AA contrast on the dark theme.
