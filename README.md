<div align="center">

<img src="docs/hero-banner.png" alt="GET IT? GET IT?! title screen: a 1987 pixel-art comedy stage with red curtains, a moon, a city skyline and a START button" width="100%">

# GET IT? GET IT?! — Dad Joke Classifier

**A Bee Frontier wearable hears the joke, the room's laughs and groans are measured in the browser, and a 3-layer machine learning and agentic AI pipeline on Amazon Bedrock judges it live on a Fire TV Stick 4K Max.**

[![Amazon Bedrock](https://img.shields.io/badge/Amazon_Bedrock-Nova_%2B_Claude-FF9900?style=for-the-badge&logo=amazonwebservices&logoColor=white)](https://aws.amazon.com/bedrock/)
[![Bedrock AgentCore](https://img.shields.io/badge/Bedrock_AgentCore-Runtime_%2B_Memory-232F3E?style=for-the-badge&logo=amazonwebservices&logoColor=white)](https://aws.amazon.com/bedrock/agentcore/)
[![Strands Agents](https://img.shields.io/badge/Strands_Agents-4_typed_tools-00A1C9?style=for-the-badge)](https://strandsagents.com/)
[![MCP](https://img.shields.io/badge/MCP-2025--11--25-111827?style=for-the-badge)](https://modelcontextprotocol.io/)
[![Python](https://img.shields.io/badge/Python-3.12-3776AB?style=for-the-badge&logo=python&logoColor=white)](backend/)
<br>
[![Next.js](https://img.shields.io/badge/Next.js_16-React_19-000000?style=for-the-badge&logo=nextdotjs&logoColor=white)](frontend/)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](mcp-server/)
[![AWS Amplify](https://img.shields.io/badge/AWS_Amplify-amplify.yml_ready-FF9900?style=for-the-badge&logo=awsamplify&logoColor=white)](amplify.yml)
[![Bee Frontier + Fire TV](https://img.shields.io/badge/Bee_Frontier-Fire_TV_Stick_4K_Max-F59E0B?style=for-the-badge&labelColor=E50914)](#connect-the-hardware)
[![Built with Kiro](https://img.shields.io/badge/Built_with-Kiro-7C3AED?style=for-the-badge)](.kiro/)
[![License: MIT](https://img.shields.io/badge/License-MIT-10B981?style=for-the-badge)](LICENSE)

**[Live Demo](https://d3obornmylr4qh.cloudfront.net)** · **[Fire TV `/tv` View](https://d3obornmylr4qh.cloudfront.net/tv)** · **[Architecture](#how-its-wired)** · **[ML Deep Dive](#ml-and-agentic-ai-deep-dive)** · **[Quickstart](#quickstart)** · **[AWS Scale Path](#zero-rewrite-scale-path-on-aws)**

</div>

<details>
<summary><b>Table of contents</b></summary>

1. [Why we built this](#why-we-built-this)
2. [How it's wired](#how-its-wired)
3. [ML and agentic AI deep dive](#ml-and-agentic-ai-deep-dive)
   - [Layer 1: embedding classifier and k-NN cliche detector](#layer-1-embedding-classifier-and-k-nn-cliche-detector)
   - [Layer 2: deterministic text and room-acoustic fusion](#layer-2-deterministic-text-and-room-acoustic-fusion)
   - [Layer 3: multi-model agent and safety](#layer-3-multi-model-agent-and-safety)
4. [Tech stack](#tech-stack)
5. [Quickstart](#quickstart)
   - [30-second judge walkthrough](#30-second-judge-walkthrough)
   - [Run it locally](#run-it-locally)
   - [Connect the hardware](#connect-the-hardware)
6. [Spec-driven engineering with Kiro](#spec-driven-engineering-with-kiro)
7. [Repository layout and verification](#repository-layout-and-verification)
8. [Zero-rewrite scale path on AWS](#zero-rewrite-scale-path-on-aws)
9. [Disclosure, team and license](#disclosure-team-and-license)

</details>

---

## Why we built this

- **Phones down, jokes up.** Group nights end with everyone staring at a screen. Here the only screen is the TV across the room: you tell a joke out loud, a wearable catches it, and the TV becomes a 1987 game show that scores it.
- **Bee Frontier sends text, the browser hears the room.** Bee is privacy-first: it streams transcripts, not audio. So we fuse two channels. Bee supplies the words; a 4-second Web Audio FFT capture in the browser supplies the room's reaction as six numbers (peak and average dB, laugh bursts, groan energy, awkward silence, a 24-point waveform). Raw audio is never recorded or uploaded.
- **One engine, two products.** One toggle relabels the same Bee stream, acoustic analyzer, embedding classifier and agent from **Dad Joke Club** into a **B2B Keynote Audience Sentiment Classifier** ("Resonance Index", "Standing-ovation moment"). It is a persona config in [`contracts/seed-data.json`](contracts/seed-data.json), not a code fork.

<div align="center">
<img src="docs/verdict-showcase.png" alt="Illustrated verdict screen: score 87/100, text wit and room sound pills, a Claude roast, an AgentCore Memory note and five Bedrock ML class bars" width="88%">
<br><sub>Concept art of the verdict screen. Real captures from the deployed build are in the gallery below.</sub>
</div>

### The 7-screen Fire TV arcade flow

Every screen focuses its main button, so the whole show runs on the Fire TV remote (arrows, OK, Back) or a keyboard (arrows, Enter, Escape).

| # | Screen | What happens |
|---|---|---|
| 1 | **Title** | `GET IT? GET IT?!` attract screen. **▶ START** also unlocks the synthesized SFX. |
| 2 | **Step Up to the Mic** | Player 1 or 2. A fresh Bee Frontier transcript shows up as **🐝 BEE CAPTURED JOKE — READY TO JUDGE!** |
| 3 | **Listening** | 32-bar live meter. The joke comes from Bee, browser speech-to-text, a typed line (laptop only) or **🎲 SAMPLE JOKE**. |
| 4 | **Crowd Reaction (4 s)** | **LAUGH... OR GROAN!** samples the room (peak dB, silence, laugh bursts), or the remote picks one of 4 reaction presets. |
| 5 | **Bedrock Judging** | One live turn on Amazon Bedrock: embeddings, k-NN, fusion, Nova 2 Lite, Claude Sonnet 4.6, Guardrail. |
| 6 | **Verdict & ML Scoreboard** | Verdict stamp, score, roast, upgraded punchline, AgentCore Memory note, 5-class ML bars, k-NN cliche meter. **👍 DAD APPROVED / 👎 NOT A DAD** teach the model. |
| 7 | **Final Showdown** | Player 1 vs Player 2: score, verdict, peak room dB and ML %. **▶ PLAY AGAIN** keeps the show's memory and learned centroids. |

The **⚙ AWS ML ENGINE** overlay (a retro CRT inspector) and the **⚡ DEMO 1/2/3** launcher are available on every screen.

### Screens from the deployed build

Captured from the live deployment by [`frontend/scripts/verify-ui.mjs`](frontend/scripts/verify-ui.mjs) `--shots`, during a keyboard-only run on real Amazon Bedrock. Nothing is mocked.

<table>
<tr>
<td width="50%"><img src="docs/screenshots/01-title.png" alt="Title screen with the stacked GET IT? GET IT?! logo and START button"><br><sub><b>1 · Title</b> on <code>/tv</code></sub></td>
<td width="50%"><img src="docs/screenshots/02-ready.png" alt="Step Up to the Mic screen with idle meter, topic idea and LISTEN button"><br><sub><b>2 · Step Up to the Mic</b>, with a topic idea from the seed prompts</sub></td>
</tr>
<tr>
<td><img src="docs/screenshots/03-listening.png" alt="Listening screen with live red meter bars and the captured sample joke"><br><sub><b>3 · Listening</b> on the laptop route <code>/</code> (live mic, typed and Bee helpers)</sub></td>
<td><img src="docs/screenshots/04-reaction.png" alt="Crowd reaction screen sampling room sound with peak dB, silence and burst readouts and four presets"><br><sub><b>4 · Crowd Reaction</b>: live room readouts plus the 4 stage-safe presets</sub></td>
</tr>
<tr>
<td><img src="docs/screenshots/05-judging.png" alt="Judging interstitial with a segmented progress bar and three pipeline stages"><br><sub><b>5 · Bedrock Judging</b>: the three pipeline stages</sub></td>
<td><img src="docs/screenshots/06-verdict.png" alt="Verdict CERTIFIED DAD GOLD 74 out of 100 with 97.9 percent AWS Cloud Dad class bar, k-NN 100 percent repeat, Claude roast and AgentCore Memory note"><br><sub><b>6 · Verdict</b>: 97.9% AWS Cloud Dad; k-NN flags a 100% repeat of a joke told earlier in this show</sub></td>
</tr>
<tr>
<td><img src="docs/screenshots/07-verdict-crickets.png" alt="Verdict CRICKETS BOMB 31 out of 100 with room sound 0 of 50 and an upgraded punchline"><br><sub><b>6 · Verdict</b> for a silent room: CRICKETS BOMB, upgraded punchline</sub></td>
<td><img src="docs/screenshots/08-guardrail.png" alt="Crimson HOOKED OFF STAGE BY AWS BEDROCK GUARDRAIL banner with 00 BANNED and redacted joke text"><br><sub><b>Guardrail</b>: the real Bedrock Guardrail ejects the heckler; the text is redacted</sub></td>
</tr>
<tr>
<td><img src="docs/screenshots/09-inspector-ml.png" alt="CRT inspector ML ENGINE tab: Nova embedding model, 1024 dimensions, softmax probabilities per class"><br><sub><b>Inspector · ML ENGINE</b>: embedding model, cosine-softmax probabilities, k-NN match, centroid version</sub></td>
<td><img src="docs/screenshots/10-inspector-pipeline.png" alt="CRT inspector AGENT PIPELINE tab: models, routing reason, per-stage latency, AgentCore Memory hits, Guardrail PASS, AWS services, no fallbacks"><br><sub><b>Inspector · AGENT PIPELINE</b>: routing, per-stage latency, Memory hits, Guardrail, fallbacks</sub></td>
</tr>
<tr>
<td><img src="docs/screenshots/11-inspector-tools.png" alt="CRT inspector STRANDS TOOLS tab: four tools in order and the classifier tool's JSON output"><br><sub><b>Inspector · STRANDS TOOLS</b>: the 4 forced tool calls and their outputs</sub></td>
<td><img src="docs/screenshots/12-final.png" alt="Final showdown table: Player 1 74 Certified Dad Gold versus Player 2 31 Crickets Bomb"><br><sub><b>7 · Final Showdown</b>: 👑 for the winner, 🦗 for the other</sub></td>
</tr>
</table>

---

## How it's wired

<div align="center">
<img src="docs/architecture-diagram.png" alt="Illustrated overview: player, Bee wearable, MCP relay, AWS cloud with Bedrock ML, Bedrock AgentCore and a REST layer, Fire TV and TV" width="92%">
<br><sub>Illustrated overview. In the deployed build the REST box is the FastAPI backend and the MCP device bridge behind Amazon CloudFront (there is no Amazon API Gateway), and Bee sends text only. The exact component diagram follows.</sub>
<br><br>
<img src="docs/architecture-diagram.svg" alt="Component diagram: devices and room, experience and device bridge, AgentCore Runtime with Strands and Memory, Bedrock models and guardrail, DynamoDB, S3 and the enterprise scale path" width="92%">
<br><sub>Component diagram, generated from <a href="frontend/src/lib/architectureSvg.ts"><code>frontend/src/lib/architectureSvg.ts</code></a> (<code>npm --prefix frontend run render:architecture</code>). Details: <a href="docs/ARCHITECTURE.md"><code>docs/ARCHITECTURE.md</code></a>.</sub>
</div>

### One live turn

In our live runs a full turn took about **7–13 s**, most of it in Claude Sonnet 4.6 (5.4–8.8 s). Embeddings take about 0.2–1.1 s and Nova 2 Lite about 1.3 s. A Bee transcript reaches the screen in well under a second (31 ms locally, 175 ms over public HTTPS).

```mermaid
sequenceDiagram
    autonumber
    actor C as Comedian
    participant B as Bee Frontier
    participant UI as Game show (Next.js, Web Audio)
    participant M as MCP device bridge (Express)
    participant A as Strands agent on AgentCore Runtime
    participant E as Bedrock embeddings + NumPy
    participant L as Nova 2 Lite + Guardrail, Claude Sonnet 4.6
    participant S as AgentCore Memory + DynamoDB
    participant TV as Fire TV Stick 4K Max (Silk /tv)

    C->>B: Tells the joke out loud
    B->>M: bee stream webhook, text only (POST /api/device/bee-webhook)
    M-->>UI: tv-state long-poll returns the utterance
    UI->>UI: 4 s AnalyserNode FFT: dB, laugh bursts, groan, silence
    UI->>M: POST /api/judge adds the stage key, then SCORE_JOKE
    M->>A: InvokeAgentRuntime (runtimeSessionId = show session)
    A->>S: Tool 1: comedian profile and history (turn mirror)
    par Tool 2: ML classifier
        A->>E: InvokeModel, 1024-dim CLASSIFICATION embedding
        E-->>A: softmax over 5 centroids, k-NN cliche score
    and Pun dissection
        A->>L: Nova 2 Lite Converse with the Bedrock Guardrail
        L-->>A: text_wit_score (structured output) or INTERVENED
    end
    A->>A: score_multimodal: deterministic fusion and verdict ladder
    A->>L: Claude Sonnet 4.6 roast, rationale, upgrade (skipped if blocked)
    A->>S: Tool 3: leaderboard and metrics
    A->>M: Tool 4: dispatch_firetv_broadcast_update
    M-->>UI: Verdict (AgentInvocationResponse)
    M-->>TV: tv-state long-poll: verdict, class bars, SFX cue
    C->>TV: DAD APPROVED on the remote
    TV->>M: CROWD_FEEDBACK
    M->>A: ONLINE_FEEDBACK moves one centroid (version +1)
```

MCP clients reach the same engine through four tools on `/mcp` (MCP Streamable HTTP, spec `2025-11-25`, TypeScript SDK v1): `submit_spoken_dad_joke`, `get_firetv_stage_state`, `submit_crowd_ml_feedback` and `get_next_dad_joke_prompt`.

---

## ML and agentic AI deep dive

Every score comes from deterministic code or a schema-validated field. The LLMs never invent a number, and every constant below is read at startup from `x-scoring-rules` in [`contracts/api-contract.json`](contracts/api-contract.json).

### Layer 1: embedding classifier and k-NN cliche detector

Code: [`backend/ml/embeddings.py`](backend/ml/embeddings.py), [`backend/ml/classifier.py`](backend/ml/classifier.py).

- **Embedding:** `amazon.nova-2-multimodal-embeddings-v1:0` through direct `boto3` `invoke_model` (`taskType: SINGLE_EMBEDDING`, `embeddingPurpose: "CLASSIFICATION"`, `embeddingDimension: 1024`). No LangChain wrapper, which does not speak the Nova schema.
- **Fallback chain:** `amazon.titan-embed-text-v2:0` (`dimensions: 1024`, `normalize: true`), then a deterministic local 1024-dim feature-hashing projection (blake2b, never Python's salted `hash()`). When a fallback activates, the whole space switches: centroids and the k-NN index are rebuilt with that model, so vectors from different models are never compared. Each fallback is recorded in `aws_telemetry.fallback_used`.
- **Centroids:** the L2-normalized mean of each class's examples in [`contracts/dad-joke-ml-corpus.json`](contracts/dad-joke-ml-corpus.json) (25 labeled examples, 5 per class). Corpus vectors are cached in `backend/.ml_cache/centroids.json`, so a warm restart makes zero Bedrock calls.

For a joke embedding $\mathbf{e}$ and class centroids $`\mathbf{c}_k`$ (all unit length), with the classes `CERTIFIED_DAD_PUN`, `GROAN_WORDPLAY`, `AWS_CLOUD_DAD_JOKE`, `OBSERVATIONAL_STANDUP` and `NON_JOKE_ANTI_JOKE`:

$$
s_k = \cos(\mathbf{e}, \mathbf{c}_k) = \frac{\mathbf{e} \cdot \mathbf{c}_k}{\lVert \mathbf{e} \rVert \lVert \mathbf{c}_k \rVert} = \mathbf{e} \cdot \mathbf{c}_k
$$

$$
p_k = \frac{\exp(s_k / T)}{\sum_{j=1}^{5} \exp(s_j / T)}, \qquad T = 0.12
$$

The predicted class is $`\arg\max_k p_k`$. The dad-joke probability is the probability mass on the three dad-family classes:

$$
P_{\mathrm{dad}} = 100 \cdot \left( p_{\mathrm{pun}} + p_{\mathrm{groan}} + p_{\mathrm{aws}} \right)
$$

**k-NN cliche detector.** Top-3 cosine neighbours over the 25 corpus vectors plus every joke already told in this show session. Blocked heckler lines are never added to the index.

$$
\mathrm{cliche} = 100 \cdot \min\left(1, \max\left(0, \max_i \mathbf{e} \cdot \mathbf{x}_i\right)\right)
$$

A turn is flagged `is_cliche_repeat` at 78 or above for Bedrock embeddings (60 for the local projection). On live Nova embeddings, Scenario 1 scores 37.6% and the classic cloud pun in Scenario 2 scores 90.0%.

**Online centroid learning, no fine-tuning.** A **👍 DAD APPROVED** or **👎 NOT A DAD** press on the Fire TV remote sends `CROWD_FEEDBACK`. The confirmed class $y$ moves toward the joke with learning rate $\eta = 0.2$. If the model predicted another class $\hat{y}$, that centroid is pushed away by $\beta = 0.1$:

$$
\mathbf{c}_y \leftarrow \frac{(1 - \eta) \mathbf{c}_y + \eta \mathbf{e}}{\lVert (1 - \eta) \mathbf{c}_y + \eta \mathbf{e} \rVert}
$$

$$
\mathbf{c}_{\hat{y}} \leftarrow \frac{\mathbf{c}_{\hat{y}} - \beta \mathbf{e}}{\lVert \mathbf{c}_{\hat{y}} - \beta \mathbf{e} \rVert}
$$

Each update increments `online_centroid_version` and persists to DynamoDB, so a new AgentCore microVM restores what the crowd taught. It is one vector operation: the feedback round trip takes about 0.2 s, and the toast **ML CENTROID vN UPDATED LIVE!** shows the new version.

### Layer 2: deterministic text and room-acoustic fusion

Code: [`backend/ml/fusion.py`](backend/ml/fusion.py) (`score_multimodal`). Inputs are the Layer 1 output, the Nova 2 Lite `text_wit_score` (0–50) and the browser's `AcousticTelemetry` ([`frontend/src/lib/acousticMeter.ts`](frontend/src/lib/acousticMeter.ts): `AnalyserNode`, `fftSize` 2048, a frame every 50 ms).

**Crowd vibe** (first match): `groan_energy` ≥ 0.5 → Collective Dad Groan; `laugh_burst_count` ≥ 3 → Roaring Laugh; `awkward_silence_seconds` ≥ 3.0 → Dead Silence Crickets; otherwise Pity Chuckle.

| Score | Formula |
|---|---|
| `room_acoustic_score` (0–50) | vibe base (laugh 34, groan 32, pity 26, silence 2) + loudness bonus `clamp((0.6·peak_db + 0.4·avg_db − 55) / 5, 0, 6)` + `min(laugh_bursts, 6)` + `6·groan_energy` − `2.5·awkward_silence_seconds`, rounded half up, clamped |
| `total_score` (0–100) | `clamp(round(0.4·dad_joke_probability + 0.6·text_wit_score + 0.6·room_acoustic_score) − cliche_penalty + groan_honor_bonus, 0, 100)` |
| `cliche_penalty` | 5 once, when k-NN flags a repeat or the same comedian repeats a class this show (AgentCore Memory theme) |
| `groan_honor_bonus` | +5 for a Collective Dad Groan with `dad_joke_probability` ≥ 65 |

**Verdict ladder** (first matching rule wins):

| Order | Verdict | Condition | SFX |
|---|---|---|---|
| 1 | `HOOKED_OFF_STAGE` | the guardrail blocked the turn (score forced to 0) | gong |
| 2 | `PITY_LAUGH_DETECTED` | `room_acoustic_score` ≥ 30 and `text_wit_score` ≤ 22 | rimshot |
| 3 | `PEAK_GROAN_ACHIEVED` | Collective Dad Groan and `dad_joke_probability` ≥ 65 | groan horn |
| 4 | `UNDERAPPRECIATED_GENIUS` | `room_acoustic_score` ≤ 18 and `text_wit_score` ≥ 34 | rimshot |
| 5 | `CERTIFIED_DAD_JOKE_GOLD` | `total_score` ≥ 76 | applause |
| 6 | `CRICKETS_BOMB` | `awkward_silence_seconds` ≥ 2.0 | crickets |
| 7 | `CERTIFIED_DAD_JOKE_GOLD` | `total_score` ≥ 60 | applause |
| 8 | `PEAK_GROAN_ACHIEVED` | otherwise | rimshot |

The test suite checks all 15 threshold boundaries of this ladder and reproduces every seed fixture's score exactly.

### Layer 3: multi-model agent and safety

Code: [`backend/agent.py`](backend/agent.py), [`backend/models/router.py`](backend/models/router.py), [`backend/tools/`](backend/tools/), [`backend/memory/session.py`](backend/memory/session.py), deployed to AgentCore Runtime from [`infra/agentcore/`](infra/agentcore/).

| Component | Job in the turn | Why this one | Measured in one live turn |
|---|---|---|---|
| Nova Multimodal Embeddings | 1024-dim vectors for the classifier, k-NN and online learning | Cheap, repeatable measurement shared by three ML features | 653 ms |
| `us.amazon.nova-2-lite-v1:0` | Pun dissection and `text_wit_score` as structured output, behind the Guardrail | Fast enough to run on every turn, in parallel with the classifier | 1,285 ms |
| `us.anthropic.claude-sonnet-4-6` | Stand-up roast (keynote insight in View 2), ML rationale, upgraded punchline, memory callback | The writing quality the stage needs; runs only on clean turns | 5,411 ms |
| AgentCore Memory | Persists the Claude agent's conversation per show session and comedian (`AgentCoreMemorySessionManager`) | Long-term recall; stage reads come from a synchronous turn mirror, so callbacks never wait on `ListEvents` | 9 ms |
| Bedrock Guardrails | PG-13 bouncer on the Nova call: content filters, denied "Offensive heckling" topic, profanity and heckler word lists, email masking | `guardrail_redact_input=True`, so a blocked line never stays in any conversation | `PASS` / `INTERVENED` |

The latencies come from the AGENT PIPELINE capture in the gallery (total 6,855 ms).

**Four forced, typed Strands `@tool` functions**, called by code in a fixed order on every turn, never chosen by an LLM:

| # | Tool | Does |
|---|---|---|
| 1 | `get_comedian_profile_and_history` | Earlier turns from the synchronous turn mirror: memory hits and repeated themes |
| 2 | `run_bedrock_ml_dad_joke_classifier` | Layer 1 plus the room acoustic score; runs in parallel with Nova 2 Lite |
| 3 | `log_comedy_leaderboard_and_metrics` | Writes the turn to the mirror and DynamoDB, returns the leaderboard |
| 4 | `dispatch_firetv_broadcast_update` | Non-blocking POST of the verdict to the device bridge (2 s timeout) |

**Guardrail behavior.** Each turn builds a fresh Nova 2 Lite agent with the Guardrail attached, so no blocked text can sit in a conversation history. On an intervention the turn short-circuits: verdict `HOOKED_OFF_STAGE`, score 0 and Claude skipped. The joke is replaced by `[REDACTED BY AMAZON BEDROCK GUARDRAIL]` on the screen, in the leaderboard and in the turn mirror. It never enters the k-NN index or AgentCore Memory, and the next joke scores normally. If the Guardrail is unreachable, a local heckler word list from `seed-data.json` ejects deterministically and is flagged `GUARDRAIL_LOCAL_BLOCKLIST`.

**Stage safety.** Every AWS call has a deterministic fallback. If Bedrock, the bridge or the network fails, the show replays a contract-valid seed fixture flagged `RUNTIME_FIXTURE`, and the verdict shows a **STAGE-SAFE REPLAY** badge. The screen never goes blank.

---

## Tech stack

| Layer | Technology | Where |
|---|---|---|
| Hardware | Bee Frontier wearable (`bee stream` webhook, text transcripts); Fire TV Stick 4K Max on Fire OS 8, Amazon Silk Browser, D-pad remote | [`mcp-server/src/bee/extract.ts`](mcp-server/src/bee/extract.ts), [`frontend/src/app/tv/page.tsx`](frontend/src/app/tv/page.tsx) |
| ML / embeddings | Amazon Nova Multimodal Embeddings, Titan Text Embeddings v2 fallback, NumPy centroid classifier, k-NN, online learning | [`backend/ml/`](backend/ml/) |
| Agentic AI | Strands Agents SDK, Nova 2 Lite, Claude Sonnet 4.6 (Bedrock Converse API, structured output) | [`backend/agent.py`](backend/agent.py), [`backend/models/`](backend/models/), [`backend/tools/`](backend/tools/) |
| Guardrails & memory | Amazon Bedrock Guardrails, AgentCore Memory (summary, user-preference and semantic strategies), DynamoDB turn mirror | [`backend/memory/`](backend/memory/), [`infra/setup_aws_resources.py`](infra/setup_aws_resources.py) |
| Protocol / bridge | MCP TypeScript SDK v1, Streamable HTTP `2025-11-25`, Express 5, zod; REST device routes with long-poll `tv-state` | [`mcp-server/src/`](mcp-server/src/) |
| Frontend / audio | Next.js 16 (App Router), React 19, TypeScript strict, Tailwind CSS 4, Web Audio API (analyzer and synthesized SFX), Web Speech API, inline-SVG pixel scenery | [`frontend/src/`](frontend/src/) |
| Contracts | One JSON contract mirrored 1:1 in TypeScript and Pydantic v2, plus the labeled corpus and seed fixtures | [`contracts/`](contracts/) |
| Cloud / deploy | AgentCore Runtime (CodeZip, Python 3.12, `@aws/agentcore` CLI and CDK); Amazon EC2 behind Amazon CloudFront for the public HTTPS endpoints; AWS Systems Manager; Amazon S3; AWS Amplify Hosting build config ready in [`amplify.yml`](amplify.yml) | [`infra/`](infra/) |

The public demo runs the Next.js frontend, the FastAPI backend and the MCP bridge on one EC2 instance behind three CloudFront distributions. Judging turns go from the bridge to AgentCore Runtime. The Amplify app itself is not connected yet.

---

## Quickstart

### 30-second judge walkthrough

No login. Open the **[live demo](https://d3obornmylr4qh.cloudfront.net)** or the **[Fire TV view `/tv`](https://d3obornmylr4qh.cloudfront.net/tv)**. Mouse works, and so do the arrow keys, Enter and Escape, exactly like the remote. Each live turn calls real Amazon Bedrock models and takes about 7–13 s.

1. **Dad joke + ML bars.** Press **▶ START**, then **LISTEN**, then **🎲 SAMPLE JOKE** (Lambda Larry's AWS pun), then **STOP**. On **LAUGH... OR GROAN!**, pick **😩 DAD GROAN** or let your mic sample the room for 4 s. The verdict shows the score, Claude's roast and the 5-class Bedrock ML bars.
2. **Teach the model.** Press **👍 DAD APPROVED**. The toast **ML CENTROID vN UPDATED LIVE!** confirms that a class centroid moved.
3. **Cliche + memory, then the Guardrail.** Open **⚡ DEMO 1/2/3** (top right) and run **DEMO 2**, a classic cloud pun. The k-NN detector matches it (about 90% on Nova), AgentCore Memory recalls Lambda Larry's earlier joke, and Claude writes an upgraded punchline. Then run **DEMO 3**: the heckler gets the flashing crimson **HOOKED OFF STAGE BY AWS BEDROCK GUARDRAIL!** banner, `00 / BANNED` and a gong. **NEXT PLAYER ▶** runs Turn 4, which scores cleanly.
4. **Under the hood + B2B.** Press **⚙ AWS ML ENGINE** and step through **ML ENGINE**, **AGENT PIPELINE**, **STRANDS TOOLS** and **ARCHITECTURE**. On **B2B & SCALE**, press **SWITCH TO B2B KEYNOTE SENTIMENT VIEW**: the same engine now scores keynote resonance.

The live demo is one shared stage. If someone else is judging a joke at the same moment, your turn gets a **STAGE-SAFE REPLAY** badge instead of a live verdict.

### Run it locally

You need Python 3.12, [uv](https://docs.astral.sh/uv/), Node.js 22+ and Git. Every command below works the same in Windows PowerShell, macOS and Linux; run them one per line from the repo root.

**Offline (zero AWS calls, real local ML math):**

```
git clone https://github.com/vfcarida/dad-joke-classifier.git
cd dad-joke-classifier
python scripts/dev_all.py --offline
```

`dev_all.py` installs missing dependencies on first run (`backend/.venv` via uv, `npm ci`), starts the backend (8080), the MCP bridge (8081) and the frontend (3000), and prints the URLs, including the LAN `/tv` address for the Fire TV. Open http://localhost:3000 and http://localhost:3000/tv. In a second terminal:

```
python scripts/smoke_test.py --offline
```

**Live Amazon Bedrock** (default AWS CLI profile, `us-east-1`, with access to the four models above):

```
python -c "import shutil; shutil.copy('.env.example', '.env')"
python infra/setup_aws_resources.py
python scripts/dev_all.py
```

`setup_aws_resources.py` creates the DynamoDB table, a private S3 bucket, the Guardrail (version 1), AgentCore Memory and a stage key, and writes their non-secret IDs to the gitignored `.env.deployed`. These are real, billable AWS resources. Without them, live mode still runs with real Bedrock models and falls back to the local guardrail mirror and the local turn mirror. Then, in a second terminal:

```
python scripts/smoke_test.py
```

To deploy the agent to AgentCore Runtime and the public HTTPS host:

```
python infra/deploy_agentcore.py
python infra/deploy_cloud_host.py
```

### Connect the hardware

**Bee Frontier.** Point `bee stream` at the bridge's webhook. Replace `<STAGE_KEY>` with your stage key; never commit it. The `{{...}}` tokens are Bee's own template variables, so keep them as they are. The command uses POSIX quoting: run it in macOS/Linux, Git Bash or WSL.

```
bee stream --types new-utterance --webhook-endpoint "https://d3ndc0ffsbthq0.cloudfront.net/api/device/bee-webhook?key=<STAGE_KEY>" --webhook-body '{"event":"{{event}}","text":"{{data.utterance.text}}","speaker":"{{data.utterance.speaker}}","payload":{{json}}}'
```

The webhook accepts any JSON shape or raw text, and it always answers 200 so Bee never retry-storms. If a joke contains quotes and breaks the template's JSON, the bridge recovers the text from Bee's nested `payload`. For a local stack, use `http://<laptop-ip>:8081/api/device/bee-webhook?key=<STAGE_KEY>`.

**Fire TV Stick 4K Max (Fire OS 8).** Open **Amazon Silk Browser** and go to `https://d3obornmylr4qh.cloudfront.net/tv`, or the LAN `/tv` URL that `dev_all.py` prints.
- Press OK on **▶ START**; that first press also unlocks the sound effects.
- The arrows move the gold focus ring, OK selects, and Back steps back (the page stays on `/tv`).
- The Stick has no microphone, so on **LAUGH... OR GROAN!** you pick the room's reaction with the remote. Add `?mic=1` only when `/tv` runs on a device with a mic.
- No Vega OS packages are involved: `/tv` is a regular web page.

---

## Spec-driven engineering with Kiro

Everything in [`.kiro/`](.kiro/) is committed and drove the build.

- **Steering** ([`.kiro/steering/`](.kiro/steering/)): `00` mission and rubric, `01` hackathon and cross-platform rules, `02` Bedrock ML and AWS standards (exact model IDs, the Nova request body, forbidden APIs and the EOL model block), `03` UI/UX and Fire TV rules.
- **Spec** ([`.kiro/specs/dad-joke-classifier/`](.kiro/specs/dad-joke-classifier/)):
  - `requirements.md`: 12 requirements with 87 EARS acceptance criteria (`WHEN ... THE SYSTEM SHALL ...`).
  - `design.md`: components, contracts and data flow.
  - `tasks.md`: 37 tasks in 3 waves. Wave 1 runs five parallel tracks with disjoint folders (A1/A2 backend, B mcp-server, C1/C2 frontend), Wave 2 integrates, and Wave 3 ships.
- **Hooks** ([`.kiro/hooks/`](.kiro/hooks/)):
  - `post-save-quality` runs [`scripts/hook_guard.py`](scripts/hook_guard.py) on every save: AWS key and `.env` leak checks, the EOL model ID block, the `.kiro` ignore check and `py_compile`.
  - `stop-hygiene` runs the full repo compliance gate when the agent finishes a turn.
  - `contract-sync` keeps `contracts/types.ts` and `contracts/models.py` in lockstep with `api-contract.json`.
- **Agent Toolkit for AWS:** the AWS MCP Server and the `amazon-bedrock` and `aws-amplify` Kiro skills were used for documentation lookups and account checks.

---

## Repository layout and verification

```
dad-joke-classifier/
├── backend/                 Python 3.12: Bedrock ML + Strands agent
│   ├── ml/                  embeddings.py, classifier.py (softmax, k-NN, online learning), fusion.py
│   ├── models/              router.py (Nova 2 Lite + Guardrail, Claude), schemas.py, prompts.py
│   ├── memory/              session.py (AgentCore Memory + turn mirror)
│   ├── tools/               the 4 Strands @tool functions
│   ├── agent.py             one judged turn, end to end
│   ├── app.py               BedrockAgentCoreApp entrypoint (AgentCore Runtime)
│   ├── server.py            FastAPI: /health, /invocations, /ml/feedback, /ml/stats, ...
│   └── tests/               test_ml_and_agent_smoke.py
├── mcp-server/              TypeScript device bridge (port 8081)
│   ├── src/mcp/             Streamable HTTP sessions + 4 MCP tools
│   ├── src/http/            Bee webhook, tv-state long-poll, trigger, stage key
│   ├── src/bee/             forgiving Bee transcript extraction
│   └── scripts/             verify-mcp.ts
├── frontend/                Next.js 16 game show: / (laptop) and /tv (Fire TV)
│   ├── src/components/      GameShowApp.tsx (state machine), StageShell, screens/, InspectorOverlay
│   ├── src/lib/             acousticMeter, comedySfx, api, speech, spatialNav, showCopy
│   ├── src/app/api/         route handlers that add the server-side stage key
│   └── scripts/             verify-ui.mjs, render-architecture.ts
├── contracts/               api-contract.json, types.ts, models.py, corpus, seed data
├── infra/                   setup_aws_resources.py, deploy_agentcore.py, deploy_cloud_host.py, agentcore/
├── scripts/                 dev_all.py, smoke_test.py, hook_guard.py, compliance_audit.py
├── docs/                    architecture, pitch kit, disclosure, images, screenshots/
├── .kiro/                   steering, specs, hooks
├── amplify.yml              Amplify Hosting monorepo build (appRoot: frontend)
└── LICENSE                  MIT
```

| Area | Command (from the repo root) | Covers |
|---|---|---|
| Backend | `python backend/tests/test_ml_and_agent_smoke.py` (add `--live` for real Bedrock) | 24 checks, including contract parity across the three contract files, ML math invariants (unit norms, softmax sums, k-NN self-similarity, online-update geometry), verdict-ladder boundaries, memory, guardrail and fallbacks |
| MCP bridge | `npx tsx mcp-server/scripts/verify-mcp.ts` | 20 checks: MCP initialize and tools, CORS `Mcp-Session-Id`, Bee payload shapes including malformed templates, long-poll under 500 ms, stage key, replays |
| Frontend | `npm --prefix frontend run build`, then `npm --prefix frontend run verify:ui` (add `-- --live`) | 39 checks: `/` and `/tv` at 1280×720 and 390×844 with zero console or hydration errors, plus a keyboard-only walk through all 7 screens, the Inspector, the Guardrail demo and the B2B switch |
| End to end | `python scripts/smoke_test.py` (stack running) | 6 gates: ML classifier, online learning, Memory + k-NN + routing, View 2, Bee + Fire TV MCP sync, Guardrail + fallback |
| Hygiene | `python scripts/hook_guard.py --repo-hygiene` and `python scripts/compliance_audit.py` | Secrets, `.env` files, EOL model IDs, `.kiro` tracked, MIT license, English only, disclosure |

---

## Zero-rewrite scale path on AWS

The contracts and the engine stay the same; only adapters change. Each show already runs in its own AgentCore microVM, keyed by the show session ID.

| Concern | Today | At production scale |
|---|---|---|
| Vector ML scale | NumPy k-NN over the corpus and the session's jokes; 1024-dim centroids in DynamoDB and S3 | **Amazon S3 Vectors** (up to 2 billion vectors per index) for million-joke search and clustering |
| AI safety and code security | Live Bedrock Guardrail, local blocklist fallback, server-side stage key | **AgentCore Policy** (Cedar rules on agent-tool calls through AgentCore Gateway) and **AWS Continuum** (finds, validates and fixes code vulnerabilities) |
| Identity and enterprise context | Least-privilege IAM roles and a shared stage key | **IAM Identity Center** for operator sign-in and **AWS Context** for shared business context across agents |
| Performance and cost | Bedrock Converse on the Standard tier | **Amazon Bedrock service tiers**: Priority (up to 25% better output tokens per second than Standard, on supported models) for live stages, Flex (discounted) for batch analytics |
| Observability and release ops | The CRT inspector, structured logs, OpenTelemetry on AgentCore | **AgentCore Observability, Evaluations and A/B testing** for agent changes, and **AWS DevOps Agent** for incident triage |

---

## Disclosure, team and license

- **Disclosure:** everything in this repository was created during the AWS Road to re:Invent 2026 Submission Period, except a title-only `README.md` from the initial commit and the `MISSION_BRIEF.md` planning document. Open-source SDKs and frameworks are used unmodified from public registries, among them Strands Agents, the Bedrock AgentCore SDK, boto3, NumPy, FastAPI, the MCP TypeScript SDK, Express, Next.js, React and Tailwind CSS. The fonts (Press Start 2P, Silkscreen, VT323) are SIL OFL 1.1. The full list with licenses, the git record and the Bedrock models used are in **[`docs/PREEXISTING_DISCLOSURE.md`](docs/PREEXISTING_DISCLOSURE.md)**.
- **Team:** Blue Team, for the AWS Road to re:Invent 2026 Hackathon.
- **Contributing:** see [`CONTRIBUTING.md`](CONTRIBUTING.md) to add corpus jokes, humor classes, acoustic presets or Bedrock model routes.
- **License:** [MIT](LICENSE).
