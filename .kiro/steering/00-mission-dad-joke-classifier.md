---
inclusion: always
---

# Mission: Dad Joke Classifier (Blue Team)

Sources of truth, in order:
1. `MISSION_BRIEF.md` (authoritative).
2. `contracts/` (frozen field names, enums and `x-scoring-rules` constants).
3. `docs/STRATEGY_BLUEPRINT.md` (why the formulas look the way they do).
4. `.kiro/specs/dad-joke-classifier/` (requirements, design and wave tasks).

This file is a distilled mirror. If it disagrees with them, they win; fix this file.

## What we are building
A multimodal AI + ML comedy judge on Amazon Bedrock (`us-east-1`). A spoken dad joke is classified by a real embedding classifier, fused with the room's acoustic reaction, roasted by a multi-model agent, and shown on a 10-foot Fire TV scoreboard.

## Judging (100 pts) and tie-breaker
| Category | Pts | What it rewards |
|---|---|---|
| Unconventional creativity | 35 | Originality, audacity, playful disregard for the obvious use case |
| Technical novelty | 30 | Surprising combination of Amazon Device(s) + real AI & ML on Amazon Bedrock |
| Entertainment excellence | 25 | Delight, humor and wow factor of the live pitch and demo |
| Device & service integration | 10 | Devices and AWS services are essential, not bolted on |

Tie-Breaker #1: quality of implementation, code craftsmanship, effective use and representation of AWS services. Requirements: public GitHub repo (`https://github.com/vfcarida/dad-joke-classifier`), English only, `.kiro/` committed at root, MIT license, open-source disclosure. Pitch limit: 120 s. Build window: 12:30-4:25 PM PT. Code freeze target: 3:50 PM PT.

## Dual-device flow (both devices are essential)
1. **Bee Frontier Edition** (wearable) streams TEXT transcripts (`utterance.text`, `utterance.speaker`, `timestamp`) to `POST /api/device/bee-webhook` (`?auto_score=true` scores hands-free). Raw audio never leaves Bee. Extract fields from JSON flexibly. One-click simulated Bee joke buttons exist for stage safety.
2. **Judge Control Center** (`/`) captures 4 s of post-punchline room audio with the Web Audio `AnalyserNode`. It extracts `peak_db`, `avg_db`, `laugh_burst_count`, `groan_energy`, `awkward_silence_seconds` and `waveform_samples`. It also has 4 reaction presets: Roaring Laugh, Collective Dad Groan, Pity Chuckle, Dead Silence Crickets.
3. **Backend brain:** Strands agent on Bedrock AgentCore Runtime runs Layers A-C and returns score, verdict, roast and telemetry.
4. **Fire TV Stick 4K Max** (Fire OS 8, Android-based, NOT Vega OS) shows the fullscreen 16:9 `/tv` arena in Amazon Silk Browser. It long-polls `mcp-server/` `GET /api/device/tv-state?since=` (updates land in < 500 ms), takes D-pad input and plays synthesized SFX. No `.vpkg`.

## AI + ML pipeline (3 layers, not a prompt wrapper)
- **Layer A (ML):** Nova Multimodal Embeddings (1024-dim, `CLASSIFICATION`) → NumPy cosine + temperature softmax over 5 classes `CERTIFIED_DAD_PUN`, `GROAN_WORDPLAY`, `AWS_CLOUD_DAD_JOKE`, `OBSERVATIONAL_STANDUP`, `NON_JOKE_ANTI_JOKE`. Adds a k-NN cliche detector and online centroid learning from `DAD_APPROVED` / `NOT_A_DAD_JOKE` feedback.
- **Layer B (fusion):** `dad_joke_probability` + Nova 2 Lite Text Wit (0-50) + Room Acoustic Score (0-50) → Final Score 0-100 via deterministic rules. Verdicts: `CERTIFIED_DAD_JOKE_GOLD`, `PEAK_GROAN_ACHIEVED`, `PITY_LAUGH_DETECTED`, `UNDERAPPRECIATED_GENIUS`, `CRICKETS_BOMB`, `HOOKED_OFF_STAGE`.
- **Layer C (agentic):** `us.amazon.nova-2-lite-v1:0` (pun dissection, Text Wit) + `us.anthropic.claude-sonnet-4-6` (roast, ML explanation, upgraded punchline). Adds AgentCore Memory (streaks, repeated themes, room taste) and Bedrock Guardrails (PG-13 bouncer).
- **4 forced, typed Strands tools, in order:** `get_comedian_profile_and_history`, `run_bedrock_ml_dad_joke_classifier`, `log_comedy_leaderboard_and_metrics`, `dispatch_firetv_broadcast_update`. Deterministic fusion (`score_multimodal`) runs between tools 2 and 3.

## Two views, one engine
- **View 1: Dad Joke Classifier.** Phones-down comedy club and Groan-O-Meter on Fire TV.
- **View 2: Keynote Sentiment Classifier B2B.** The same Bee stream, acoustic extractor, embedding classifier and AgentCore pipeline, reused as a keynote engagement and topic-resonance monitor (e.g. AWS re:Invent). It is a persona config swap, not a code fork.

## 3-step hero demo (must work every time)
1. **Scenario 1.** AWS dad pun + Collective Groan / Pity Chuckle → embeddings, 5-class bars, k-NN, Nova + Claude fusion → Dad-O-Meter, chart, waveform, verdict stamp and SFX on TV. Then **Teach the Model** increments the centroid version live.
2. **Scenario 2.** A repeated cloud pun gets flagged by k-NN + AgentCore Memory (-5 cliche penalty) and Claude delivers an upgraded punchline. **Scenario 3** is a heckler line that triggers the real Bedrock Guardrail: crimson HOOKED OFF STAGE BY AWS BEDROCK GUARDRAIL + gong. Turn 4 still works cleanly.
3. **Flip to View 2** and open the **AWS Live ML & Engine Inspector**: embedding telemetry, cosine/softmax scores, model routing, Strands tool traces, Memory hits, Guardrail trace and the Zero-Rewrite AWS Enterprise Scale Path.

## Stats rule
Only cite live telemetry produced by our own system: cosine confidence, class probabilities, k-NN cliche %, room peak dB and silence seconds, centroid version, Memory hits, Bedrock latency (ms). Never invent external statistics.
