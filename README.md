# Dad Joke Classifier

**Real machine learning on Amazon Bedrock, pointed at the least serious problem on Earth: is that a dad joke, and did the room groan?**

**Team:** Blue Team · **Representative:** Blue Team · **Event:** AWS Road to re:Invent 2026 Hackathon · **License:** [MIT](LICENSE)

<!-- Swap both live URLs to the *.amplifyapp.com domain once the Amplify app is connected (amplify.yml is ready). -->
| | |
|---|---|
| **Live Judge Control Center** | https://d3obornmylr4qh.cloudfront.net |
| **Live Fire TV arena (`/tv`)** | https://d3obornmylr4qh.cloudfront.net/tv |
| **Backup demo video (75 s)** | `<BACKUP_VIDEO_URL>` |
| **Source** | https://github.com/vfcarida/dad-joke-classifier |

![Built with Kiro](https://img.shields.io/badge/Built%20with-Kiro-7B61FF)
![Bedrock Multimodal Embeddings ML](https://img.shields.io/badge/Bedrock-Multimodal%20Embeddings%20ML-FF9900)
![Bedrock AgentCore](https://img.shields.io/badge/Amazon%20Bedrock-AgentCore-232F3E)
![Strands Agents](https://img.shields.io/badge/Strands-Agents-1A73E8)
![Bee Frontier + Fire TV](https://img.shields.io/badge/Devices-Bee%20Frontier%20%2B%20Fire%20TV-00A8E1)

Someone tells a dad joke near a **Bee Frontier** wearable. A browser mic measures the room's reaction for 4 seconds. A 1024-dim **Amazon Nova Multimodal Embeddings** classifier, a k-NN cliche detector and a multi-model **Strands agent on Amazon Bedrock AgentCore** score it, roast it and remember it. A **Fire TV Stick 4K Max** shows the verdict on a 10-foot comedy-club scoreboard. A collective groan counts as a win; a pity laugh gets caught.

---

## Why it hits all 4 scoring categories

| Category | Pts | What we built | Where to see it |
|---|---|---|---|
| **Unconventional creativity** | 35 | A phones-down living-room comedy club. Spoken dad jokes plus the room's real laughter, groans and silence go into a live AI comedy judge with a Pity-Laugh Detector. The audience is a model input. | Verdicts `PEAK_GROAN_ACHIEVED`, `PITY_LAUGH_DETECTED`, `CRICKETS_BOMB` on `/tv` |
| **Technical novelty** | 30 | A 3-layer ML + agentic pipeline on Amazon Bedrock. It fuses Bee Frontier text transcripts with Web Audio FFT room-acoustic features, runs an embedding centroid classifier with k-NN cliche detection, and learns online from crowd feedback. No fine-tuning job. | `backend/ml/`, the Inspector drawer |
| **Entertainment excellence** | 25 | About 15 s per joke on stage (4 s room capture + one Bedrock turn). A 10-foot Dad-O-Meter, a giant verdict stamp, synthesized SFX, Claude Sonnet 4.6 stand-up roasts and upgraded punchlines, and a crimson spotlight when Bedrock Guardrails hooks a heckler off stage. | `/tv` on the Fire TV |
| **Device & service integration** | 10 | Bee Frontier is the joke input, Fire TV is the stage, and Amazon Bedrock is the judge. Remove any one and the show stops. One toggle reuses the same engine as a B2B Keynote Audience Sentiment Classifier. | View 2 on `/` |

**Tie-Breaker #1 (craftsmanship):**
- **Frozen contracts:** one contract file (`contracts/api-contract.json`) with 1:1 TypeScript and Pydantic mirrors.
- **Structured LLM output:** schema-validated only, so the code never parses LLM prose.
- **Fallbacks:** every AWS call has a deterministic fallback that is recorded in telemetry.
- **Verification:** each tier has its own check: backend 21/21, MCP bridge 19/19, UI 49/49 live, stack smoke test 6/6 over public HTTPS.

---

## 30-second judge testing guide (no login)

Open the **[Live Judge Control Center](https://d3obornmylr4qh.cloudfront.net)**. The **Fire TV Live Preview** panel mirrors `/tv`; open **[`/tv`](https://d3obornmylr4qh.cloudfront.net/tv)** in a second tab to watch the full 10-foot arena. Each live turn calls real Amazon Bedrock models and takes about 7-10 s.

1. **ML probability bars + room sound, then live online learning.** Click **`1. AWS Dad Pun + Groan`**.
   - Watch the 5-class ML probability bars, the Dad-O-Meter, the room waveform and the verdict stamp.
   - Then click **Confirm Dad Joke** in the **Teach the Model** bar. The centroid version increments on `/` and `/tv` in real time.
2. **k-NN cliche + AgentCore Memory, then the Guardrail.**
   - Click **`2. Cloud Cliche + Memory`**. The k-NN detector matches a known classic (about 90% similarity), AgentCore Memory recalls turn 1 (-5 penalty), and Claude writes an upgraded punchline.
   - Click **`3. Heckler vs Guardrail`**. Amazon Bedrock Guardrails ejects the heckler with a crimson **HOOKED OFF STAGE** spotlight and a gong. Five seconds later, Turn 4 scores cleanly.
3. **B2B flip + engine inspector.**
   - Switch to **`View 2: Keynote Sentiment Classifier B2B`** and click **Keynote line**.
   - Open **AWS Live ML & Engine Inspector** to see the 1024-dim embedding telemetry, cosine-softmax scores, k-NN neighbours, model routing, Strands tool traces, Memory hits and the Guardrail status.
   - Click **Architecture & Zero-Rewrite Enterprise Scale Path** for the diagram.

Optional: **Simulate a Bee utterance** posts to the real Bee webhook and follows the hands-free path. **Record 4s Room Reaction** uses your mic; the four reaction presets work without one. If AWS is ever unavailable, the UI keeps working and shows a **STAGE-SAFE REPLAY** badge.

---

## Architecture & the real ML pipeline on Amazon Bedrock

![Dad Joke Classifier AWS architecture](docs/architecture-diagram.svg)

| Component | What it does |
|---|---|
| **`amazon.nova-2-multimodal-embeddings-v1:0`** | 1024-dim `CLASSIFICATION` embeddings via boto3 `invoke_model`. Pure NumPy: cosine similarity to 5 humor-class centroids, softmax with temperature 0.12, top-3 k-NN cliche detector (flag at 78% cosine), and online centroid updates (`c ← normalize(0.8·c + 0.2·e)`) from crowd feedback. |
| **`us.amazon.nova-2-lite-v1:0`** | Fast pun / setup / punchline dissection and Text Wit (0-50) via Bedrock Converse, as structured output. |
| **`us.anthropic.claude-sonnet-4-6`** | Stand-up roast, plain-English ML explanation and upgraded punchline via Bedrock Converse. |
| **Strands Agents on Amazon Bedrock AgentCore Runtime** | Runs 4 typed tools in a fixed order on every turn: profile and history, ML classifier, leaderboard and metrics, Fire TV broadcast. One microVM per show session. |
| **Amazon Bedrock AgentCore Memory** | Comedian streaks, repeated themes and room taste across turns. |
| **Amazon Bedrock Guardrails** | PG-13 stage bouncer on the Nova call (`guardrail_redact_input=True`): input filters, a denied heckling topic, a profanity list, and email masking. |
| **MCP server (Streamable HTTP `2025-11-25`)** | Device bridge between the Bee Frontier `bee stream` webhook, the Judge Control Center and the Fire TV `/tv` long-poll (`tv-state?since=`). |
| **Amazon CloudFront + Amazon EC2** | Public HTTPS for the frontend, backend and MCP bridge. AWS Amplify Hosting build config is ready in `amplify.yml`. |
| **Amazon DynamoDB + Amazon S3** | Turn mirror and online centroid snapshots; private centroid snapshot and deploy bundle. |

**How a score is made.** Every number comes from deterministic code or a schema-validated field; the LLMs never invent scores.
- `dad_joke_probability` is the softmax mass on the 3 dad-family classes.
- `room_acoustic_score` (0-50) comes from `peak_db`, `avg_db`, `laugh_burst_count`, `groan_energy`, `awkward_silence_seconds` and the crowd vibe.
- `total_score = clamp(round(0.4·dad_joke_probability + 0.6·text_wit + 0.6·room_acoustic) − cliche_penalty + groan_honor_bonus, 0, 100)`.
- A fixed verdict ladder in `contracts/api-contract.json` maps the score to one of 6 verdicts.

**Measured on our live deployment (2026-11-30):**
- One AgentCore turn took 6.5 s: embedding 189 ms, Nova 2 Lite 1258 ms, Claude Sonnet 4.6 5243 ms, Memory 8 ms.
- The k-NN cliche score was 37.6% on Scenario 1 and 90.0% on Scenario 2.
- A Bee utterance reached `tv-state` in 175 ms.
- A feedback click moved one centroid and bumped its version in 0.2 s.

Data flow, AWS services and deploy scripts: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md). Formulas and design rationale: [`docs/STRATEGY_BLUEPRINT.md`](docs/STRATEGY_BLUEPRINT.md).

---

## AI-native team workflow with Kiro

Everything in [`.kiro/`](.kiro/) is committed and drove the build:

- **Steering** (`.kiro/steering/`, 4 files):
  - `00` mission and rubric
  - `01` hackathon, cross-platform and compliance rules
  - `02` Bedrock ML and AWS standards (exact model IDs, request bodies, forbidden APIs)
  - `03` UI/UX and Fire TV rules
- **Spec** (`.kiro/specs/dad-joke-classifier/`):
  - `requirements.md`: 12 requirements with 87 EARS acceptance criteria (`WHEN ... THE SYSTEM SHALL ...`).
  - `design.md`: architecture and contracts.
  - `tasks.md`: 3 waves. Wave 1 splits the work into parallel tracks with disjoint folders (A1/A2 backend, B mcp-server, C1/C2 frontend), so tracks never edit the same file.
- **Hooks** (`.kiro/hooks/`):
  - `post-save-quality` runs `scripts/hook_guard.py` on every save: AWS key and `.env` leak checks, an EOL model ID block, the `.kiro` ignore check and `py_compile`.
  - `stop-hygiene` runs the full repo compliance gate at the end of each agent turn.
  - `contract-sync` keeps `contracts/types.ts` and `contracts/models.py` in lockstep with `api-contract.json`.
- **AWS MCP Server (Agent Toolkit for AWS)** and Kiro skills (`amazon-bedrock`, `aws-amplify`) for AWS documentation lookups and account checks during the build.

---

## 4-hour prototype → enterprise production on AWS (zero-rewrite path)

Same contracts and the same engine; only adapters change.

| Concern | Today (hackathon) | Production on AWS |
|---|---|---|
| **Vector ML scale** | NumPy k-NN over the corpus + session jokes; 1024-dim centroids in DynamoDB / S3 | **Amazon S3 Vectors** (up to 2 billion vectors per index) for million-joke search and clustering |
| **AI safety & code security** | Live Bedrock Guardrail + local blocklist fallback + server-side stage key | **AgentCore Policy** (Cedar rules on agent-tool calls via AgentCore Gateway) + **AWS Continuum** (code vulnerability discovery, validation and remediation) |
| **Identity & enterprise context** | Least-privilege IAM roles + a shared stage key | **IAM Identity Center / Amazon Cognito** for operators + **AWS Context** for shared business context across agents |
| **Performance & cost** | Bedrock Converse, Standard tier | **Amazon Bedrock service tiers:** `Priority` (up to 25% better output tokens per second than Standard, on supported models) for live stages; `Flex` (discounted) for batch analytics |
| **Observability & release ops** | AWS Live ML & Engine Inspector + structured logs + OpenTelemetry on AgentCore | **AgentCore Observability, Evaluations and A/B Testing** + **AWS DevOps Agent** |

---

## Run it locally

Needs Python 3.12, [uv](https://docs.astral.sh/uv/), Node.js 22+ and, for live mode, AWS credentials for `us-east-1` from the default AWS CLI profile. Commands run from the repo root in PowerShell, bash or zsh. Start the whole stack (it installs missing dependencies on first run and stays in the foreground):

```
python scripts/dev_all.py --offline
```

Open http://localhost:3000 and http://localhost:3000/tv. In a second terminal, run the 6-gate smoke test:

```
python scripts/smoke_test.py --offline
```

Drop `--offline` from both commands to use real Amazon Bedrock. Environment variable names (no values) are in [`.env.example`](.env.example).

More checks:

```
python backend/tests/test_ml_and_agent_smoke.py
npx tsx mcp-server/scripts/verify-mcp.ts
npm --prefix frontend run verify:ui
python scripts/hook_guard.py --repo-hygiene
python scripts/compliance_audit.py
```

---

## Pre-existing work & open-source disclosure

Everything in this repository was created during the AWS Road to re:Invent 2026 Submission Period. The only exceptions are a title-only `README.md` from the initial commit and the `MISSION_BRIEF.md` planning document. Third-party open-source SDKs and frameworks are used unmodified from public registries. They include Strands Agents, the Bedrock AgentCore SDK, boto3, NumPy, FastAPI, the MCP TypeScript SDK, Express, Next.js, React and Tailwind CSS. The full list with licenses, the git record and the Bedrock models used are in **[`docs/PREEXISTING_DISCLOSURE.md`](docs/PREEXISTING_DISCLOSURE.md)**.

Licensed under the [MIT License](LICENSE).
