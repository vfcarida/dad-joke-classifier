---
inclusion: always
---

# UI/UX & Fire TV Standards (`frontend/`)

## Stack and hosting
- **Stack:** Next.js (App Router) + React 19 + TypeScript (strict) + Tailwind CSS + `lucide-react` icons. No other UI kits.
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
- **Layout:** code lives in `frontend/src/` (`app/`, `components/{tv,judge,viz,ui}/`, `lib/`). Template: `frontend/.env.example`.
- **Config and secrets:**
  - Browser (public): `NEXT_PUBLIC_API_URL` (backend, shown in the Inspector) and `NEXT_PUBLIC_MCP_URL` (mcp-server). With `NEXT_PUBLIC_MCP_URL` unset, the browser long-polls through the same-origin `/api/tv-state` proxy (no CORS or mixed content on Silk).
  - Server only: `MCP_URL`, `BACKEND_URL`, `STAGE_KEY`. The stage key never reaches the browser, so every write goes through a route handler that adds it: `src/app/api/{judge,feedback,stage,bee}` (see `x-endpoints`), plus read-only `tv-state` and `health`.
  - Route handlers always answer HTTP 200 `{ ok, data, upstream_ms }` or `{ ok: false, error_code, message }` (400 only for malformed input), so the stage browser never logs a red network error.
- **Turn orchestration:** `/api/judge` sends `SCORE_JOKE` (async) to mcp-server `POST /api/device/trigger`; the verdict arrives through tv-state. Stage Safe Fallback mode, an unreachable bridge, a refusal or no verdict within 30 s → the console replays `contracts/seed-data.json` → `stage_safe_fallbacks` locally (`src/lib/fallback.ts`, `RUNTIME_FIXTURE`) and pushes it to the TV via `/api/stage` `agent_response`.
- **Persona copy:** all persona-specific labels, headlines and preset names come from `seed-data.json` → `persona_profiles` / `acoustic_presets`. Never hardcode them in components.
- All UI copy in English.

## Route `/tv`: Comedy Club & Live ML Scoreboard (Fire TV Stick 4K Max, Silk Browser)
**Layout:**
- Zero chrome, fullscreen, 16:9.
- Lay out on a fixed 1920×1080 stage scaled with a CSS `transform` to fit the viewport. Silk's CSS viewport and pixel ratio vary.
- Keep content inside a 5% overscan safe area.
- Backdrop `#090B14`. Typography 26 px minimum (labels) to 72 px+ (score, verdict) at 1080p scale. High contrast, no thin fonts.

**Elements:**
- Animated 0-100 Dad-O-Meter.
- 5-class ML probability bars, labelled with class names and %.
- Live room acoustic waveform from `waveform_samples`.
- Giant verdict stamp from `device_payload.headline` in `device_payload.spotlight_color`. `HOOKED_OFF_STAGE` gets the crimson spotlight (`#DC143C`).
- Roast, upgraded punchline, memory callback, cliche %, `online_centroid_version`, leaderboard, `suggested_topic`, and a "Heard by Bee Frontier" badge when `input_source` is `BEE_FRONTIER`.
- Render from `TvStateSnapshot`: `latest_device_payload`, `latest_judgement` and `latest_telemetry`.
- `stage_status` drives the screen:
  - `WAITING_FOR_JOKE`: prompt / topic.
  - `LISTENING_TO_CROWD`: show `latest_bee_utterance` text, plus a "judges deliberating" state while `is_judging`.
  - `SCORED`: verdict.
  - `GUARDRAIL_HOOK`: crimson ejection.

**SFX:**
- Synthesized with the Web Audio API (oscillators + noise buffers, no audio files): applause, rimshot, groan horn, crickets, gong.
- Browsers block audio until a user gesture. The "Enable TV SFX Audio" control-bar button has focus on load, so the first OK unlocks the `AudioContext` (any arrow press also does).
- Play `device_payload.sfx_cue` once per new `joke_id`.

**D-pad:**
- ArrowUp/Down/Left/Right move focus. Enter activates, Escape/Back dismisses.
- Intercept Silk Back with a `history.pushState` + `popstate` guard so it doesn't leave `/tv`.
- Visible 4 px focus ring.

**Sync:**
- Long-poll `GET {NEXT_PUBLIC_MCP_URL}/api/device/tv-state?since=<state_version>&wait_ms=20000` (or the `/api/tv-state` proxy) for `TvStateSnapshot` in a loop with `cache: "no-store"`. Updates arrive in < 500 ms. On an error, wait 1 s and retry (plain GET without `since` also works).
- Re-render only when `state_version` changes.
- Keep the last good state on network errors, never blank. Before the first live verdict, render the seeded Scenario 1 preview (`DEMO_SNAPSHOT`, flagged "Demo preview").
- Use plain `AbortController` timeouts; older Silk builds lack `AbortSignal.any`.

**Verify:** `npm --prefix frontend run build`, then `npm --prefix frontend run verify:ui` (offline) and `-- --live` (backend + mcp-server running) must report all PASS: `/`, `/tv` and `/tv?preview=1` at 1280×720 and 390×844 with zero console or hydration errors, plus the hero-demo click-through.

**Performance:** animate only `transform` / `opacity`. No `backdrop-filter`, heavy blur or large shadows. One `requestAnimationFrame` loop.

## Route `/`: Judge Control Center
- **Top persona switcher:** `View 1: Dad Joke Classifier` ↔ `View 2: Keynote Sentiment Classifier B2B`. It sets `persona_mode` (`DAD_JOKE_CLUB` | `KEYNOTE_SENTIMENT_B2B`) via `POST /api/stage` and on each turn; the engine stays the same.
- **Bee flow:** the console long-polls `tv-state` too. A new `latest_bee_utterance.utterance_id` with `auto_score: false` fills the joke box. In hands-free mode (default on) it is judged at once via `/api/judge` with `input_source: "BEE_FRONTIER"`: a 4 s mic capture when the live mic is the selected reaction source, else the selected preset. `auto_score: true` utterances are already being scored by mcp-server. "Simulate a Bee utterance" posts to the real webhook, so it takes the same path.
- **Show session:** use `TvStateSnapshot.show_session_id` for every judge and feedback call. "New Show" sends `RESET_STAGE` to `POST /api/device/trigger` via `/api/stage`.
- **Live 4-second room-acoustic mic:**
  - Open the mic with `getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } })`. This needs HTTPS + a user gesture.
  - Analyse with an `AnalyserNode` (`fftSize = 2048`), sampled every ~50 ms. Produce `AcousticTelemetry`:
    - `peak_db` / `avg_db`: RMS dBFS + 100, clamped to 0-100.
    - `laugh_burst_count`: 300-3000 Hz onsets more than 6 dB above the running mean, at least 150 ms apart.
    - `groan_energy`: share of 80-300 Hz energy in voiced frames, 0-1.
    - `awkward_silence_seconds`: time below 50 on the 0-100 scale, capped at 4.
    - `waveform_samples`: exactly 24 RMS values, 0-1.
    - `crowd_vibe`: derived with `x-scoring-rules.crowd_vibe_rules`.
- **4 reaction presets:** Roaring Laugh, Collective Dad Groan, Pity Chuckle, Dead Silence Crickets. These are `seed-data.json` → `acoustic_presets` and the stage-safe default.
- **3 one-click demo scenarios** from `seed-data.json` → `demo_scenarios`. They use the same `/api/judge` path as a live Bee utterance, with their `scenario_id` (so a replay shows the matching fixture). Scenario 3 runs the heckler, pauses 5 s on the ejection, then runs Turn 4.
- **Online ML feedback:** `Confirm Dad Joke` / `Not a Dad Joke` send `crowd_vote` via `/api/feedback` → trigger `CROWD_FEEDBACK`; mcp-server builds the `OnlineFeedbackRequest` for the latest verdict.
  - Confirm sends `DAD_APPROVED` with the predicted class if it is dad-family, else `CERTIFIED_DAD_PUN`.
  - Not-a-dad-joke sends `NOT_A_DAD_JOKE` with `OBSERVATIONAL_STANDUP` if predicted, else `NON_JOKE_ANTI_JOKE`.
  - Show the new `online_centroid_version` (toast "ML Centroid vN updated in real time!"). Disabled on the seeded preview and on guardrail-redacted verdicts.
- **Fire TV live preview:** a scaled 16:9 `<iframe src="/tv?preview=1">` (`preview=1` = no SFX, no D-pad capture).
- **Collapsible "AWS Live ML & Engine Inspector" drawer:**
  - Content: `ml_classification` + `aws_telemetry`, cosine/softmax scores, k-NN neighbours, model routing, Strands tool JSON traces, Memory hits, Guardrail trace and fallbacks.
  - A "Zero-Rewrite AWS Enterprise Scale Path" panel.

## Shared UI rules
- **Contract types:** import from `contracts/types.ts` only, via the `@contracts/*` path alias → `../contracts/*`. Never redefine contract types locally.
- **Fallback badge:** when `aws_telemetry.fallback_used` contains `RUNTIME_FIXTURE`, the Inspector shows a "STAGE-SAFE REPLAY" badge.
- **States:** every async action has loading, success and fallback states. Never show stack traces or raw JSON errors on `/tv`.
- **Accessibility:** buttons have text labels and icons are decorative (`aria-hidden`). Meet WCAG AA contrast on the dark theme.
