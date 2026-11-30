# Pre-existing Work & Open-Source Disclosure

Required by the AWS Road to re:Invent 2026 Hackathon rules. **Keep this file current.** Add a row the moment any third-party code, asset, dataset or dependency enters the repo.

## 1. Work that existed before the build window (12:30 PM PT)

| Item | Origin | Notes |
|---|---|---|
| `README.md` (title only) | Repo initial commit `f319013` | GitHub repository scaffold |
| `MISSION_BRIEF.md` | Team planning document | Challenge inputs, rubric and architecture plan. No application code. |

No application code, models, datasets or UI existed before the build window. Everything else in this repository is written during the event.

## 2. Built during the event with AI assistance

| Item | Tooling |
|---|---|
| `.kiro/steering/`, `.kiro/hooks/`, `.kiro/specs/`, `contracts/`, `scripts/hook_guard.py`, `docs/STRATEGY_BLUEPRINT.md`, `LICENSE`, `.gitignore`, this file | Kiro (AI-assisted IDE), reviewed by the team |

Application code is also written with Kiro assistance and reviewed by the team.

## 3. Third-party open-source dependencies (planned; confirm on install)

| Package | Ecosystem | License | Used in |
|---|---|---|---|
| `strands-agents` | PyPI | Apache-2.0 | `backend/` agent orchestration |
| `bedrock-agentcore` | PyPI | Apache-2.0 | `backend/` AgentCore Runtime app + Memory session manager |
| `boto3` | PyPI | Apache-2.0 | `backend/`, `infra/` AWS SDK |
| `numpy` | PyPI | BSD-3-Clause (bundles 0BSD, MIT, Zlib, CC0-1.0 parts) | `backend/` ML math |
| `pydantic` | PyPI | MIT | `backend/`, `contracts/` models |
| `fastapi` | PyPI | MIT | `backend/server.py` local HTTP entrypoint |
| `uvicorn` | PyPI | BSD-3-Clause | `backend/` local ASGI server |
| `httpx` | PyPI | BSD-3-Clause | `backend/tools/firetv_dispatch.py` Fire TV broadcast; FastAPI test client |
| `zod` | npm | MIT | `mcp-server/` MCP tool input schemas; `frontend/` route handler body validation |
| `tsx`, `esbuild` | npm | MIT | `mcp-server/` dev runner and Lambda bundle; `tsx` also runs `frontend/scripts/render-architecture.ts` |
| `@aws-sdk/client-bedrock-agentcore` | npm | Apache-2.0 | `mcp-server/` (InvokeAgentRuntime) |
| `@aws-sdk/client-dynamodb`, `@aws-sdk/lib-dynamodb` | npm | Apache-2.0 | `mcp-server/` DynamoDB TV state store |
| AWS Lambda Web Adapter (layer) | AWS Labs | Apache-2.0 | runs the `mcp-server/` Express app on Lambda |
| `@modelcontextprotocol/sdk` (v1.x) | npm | MIT | `mcp-server/` |
| `express`, `cors` | npm | MIT | `mcp-server/` HTTP layer |
| `next` 16, `react` / `react-dom` 19 | npm | MIT | `frontend/` (installed) |
| `tailwindcss`, `@tailwindcss/postcss` 4 | npm | MIT | `frontend/` styling (installed) |
| `lucide-react` | npm | ISC | `frontend/` icons (installed) |
| `server-only` | npm | MIT | `frontend/` guard that keeps the stage key in server modules (installed) |
| `playwright-core` | npm | Apache-2.0 | `frontend/scripts/` dev-only: `verify-ui.mjs` and the architecture PNG render, driving a locally installed Chrome / Edge (no browser download) |
| `typescript` | npm | Apache-2.0 | `mcp-server/`, `frontend/`, `contracts/` |

Developer tools that are not shipped in the app: `@aws/agentcore` CLI, `uv`, AWS CLI v2, Git, Kiro.

## 4. Assets & data

| Item | Source | License |
|---|---|---|
| `contracts/dad-joke-ml-corpus.json` (25 labeled examples) | Written by the team during the event. The `is_classic_cliche` one-liners are widely circulated traditional dad jokes, retold in our own wording (that is the point of the cliche detector). The AWS, observational and non-joke lines are original. | MIT (this repo) |
| `contracts/seed-data.json` (demo scenarios, presets, fallbacks) | Written by the team during the event | MIT (this repo) |
| Sound effects | Synthesized at runtime with the Web Audio API (no audio files) | MIT (this repo) |
| `frontend/public/architecture-diagram.png`, `frontend/src/app/icon.svg` | Drawn by the team as SVG during the event (`frontend/src/lib/architectureSvg.ts`); the PNG is rendered from it | MIT (this repo) |
| UI typeface | System font stack (Segoe UI / Roboto / Helvetica / Arial); no font files are bundled | — |

## 5. Third-party services (not open source)

Amazon Bedrock models are accessed as managed services under AWS terms; none are redistributed:
- `amazon.nova-2-multimodal-embeddings-v1:0`
- `amazon.titan-embed-text-v2:0`
- `us.amazon.nova-2-lite-v1:0`
- `us.anthropic.claude-sonnet-4-6`

The project also uses Amazon Bedrock AgentCore (Runtime, Memory), Amazon Bedrock Guardrails, AWS Amplify Hosting, and the Bee Frontier and Fire TV devices with their platform software.
