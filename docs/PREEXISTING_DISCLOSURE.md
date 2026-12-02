# Pre-existing Work & Open-Source Disclosure

Required by the AWS Road to re:Invent 2026 Hackathon rules. **Keep this file current.** Add a row the moment any third-party code, asset, dataset or dependency enters the repo.

## Affirmation

The Blue Team affirms that all application code (`backend/`, `mcp-server/`, `frontend/`, `infra/`, `scripts/`), the API contracts (`contracts/`), the labeled ML reference corpus (`contracts/dad-joke-ml-corpus.json`), the demo seed data, the Kiro steering, spec and hook artifacts (`.kiro/`), the UI, the architecture diagram and the docs were newly created during the AWS Road to re:Invent 2026 Submission Period. The only exceptions are the two items in section 1 and the third-party open-source packages and services in sections 3 and 5, which are used unmodified and none of which is vendored into this repository.

## 1. Work that existed before the Submission Period

| Item | Origin | Notes |
|---|---|---|
| `README.md` (title only) | Repo initial commit `f319013` | GitHub repository scaffold. Replaced by the submission README. |
| `MISSION_BRIEF.md` | Team planning document | Challenge inputs, rubric and architecture plan. No application code. |

Git record, for verification:

| Commit | Date (UTC) | Content |
|---|---|---|
| `f319013` | 2026-11-29 21:16 | `README.md` title only (2 lines) |
| `37a9bee` | 2026-11-30 15:47 | First commit of the event build: contracts, `.kiro/`, backend, mcp-server, frontend, scripts (136 files) |
| `b8ee622` | 2026-11-30 22:58 | Wave 3: AWS provisioning, AgentCore deploy, public HTTPS host, `amplify.yml`, architecture diagram |
| later commits | 2026-11-30 to 2026-12-01 | Game-show frontend, engineering audit fixes, submission README, screenshots, pitch kit, disclosure updates |

## 2. Built during the event with AI assistance

| Item | Tooling |
|---|---|
| `.kiro/steering/`, `.kiro/hooks/`, `.kiro/specs/`, `contracts/`, `docs/`, `LICENSE`, `.gitignore`, `amplify.yml` | Kiro (AI-assisted IDE), reviewed by the team |
| `backend/`, `mcp-server/`, `frontend/`, `infra/`, `scripts/` | Kiro (AI-assisted IDE), reviewed by the team |

## 3. Third-party open-source dependencies

Every direct dependency, copied from the manifests below with the license of the installed package. All are installed unmodified from public registries (PyPI, npm); none is vendored into this repository. Transitive dependencies keep their own licenses and are pinned in the committed `package-lock.json` files.

### `backend/requirements.txt` (= `backend/pyproject.toml`, PyPI)

| Package | Version (manifest) | Kind | License | Used for |
|---|---|---|---|---|
| `strands-agents` | `>=1.60` | runtime | Apache-2.0 | agent orchestration, typed `@tool` functions, Bedrock Converse models |
| `bedrock-agentcore[strands-agents]` | `>=1.20` | runtime | Apache-2.0 | `BedrockAgentCoreApp` entrypoint and the AgentCore Memory session manager |
| `boto3` | `>=1.40` | runtime | Apache-2.0 | AWS SDK: Bedrock `invoke_model`, DynamoDB; also `infra/` scripts |
| `numpy` | `>=2.1` | runtime | BSD-3-Clause (bundles 0BSD, MIT, Zlib parts) | cosine similarity, softmax, k-NN and online centroid math |
| `fastapi` | `>=0.115` | runtime | MIT | `backend/server.py` HTTP entrypoint |
| `uvicorn` | `>=0.32` | runtime | BSD-3-Clause | ASGI server for `backend/server.py` |
| `pydantic` | `>=2.11,<3` | runtime | MIT | contract models (`contracts/models.py`) and structured LLM output |
| `httpx` | `>=0.27` | runtime | BSD-3-Clause | non-blocking Fire TV broadcast; FastAPI test client |

AgentCore Runtime build only: `scripts/stage_agentcore.py` adds `aws-opentelemetry-distro` `~= 0.21.0` (Apache-2.0, traces for AgentCore Observability) and builds with `hatchling` (MIT).

### `mcp-server/package.json` (npm)

| Package | Version (manifest) | Kind | License | Used for |
|---|---|---|---|---|
| `@aws-sdk/client-bedrock-agentcore` | `^3.1180.0` | runtime | Apache-2.0 | `InvokeAgentRuntime` when `BACKEND_MODE=agentcore` |
| `@modelcontextprotocol/sdk` | `^1.32.2` | runtime | MIT | MCP Streamable HTTP server (spec 2025-11-25), v1.x line |
| `cors` | `^2.8.5` | runtime | MIT | CORS (exposes `Mcp-Session-Id`) |
| `express` | `^5.1.0` | runtime | MIT | HTTP layer: `/mcp`, Bee webhook, tv-state, trigger |
| `zod` | `^4.1.0` | runtime | MIT | MCP tool and request schemas |
| `@types/cors` | `^2.8.19` | dev | MIT | type definitions |
| `@types/express` | `^5.0.3` | dev | MIT | type definitions |
| `@types/node` | `^22.18.0` | dev | MIT | type definitions |
| `esbuild` | `^0.25.0` | dev | MIT | production bundle (`npm run build`) |
| `tsx` | `^4.20.0` | dev | MIT | dev runner and `scripts/verify-mcp.ts` |
| `typescript` | `^5.9.0` | dev | Apache-2.0 | strict type checking |

### `frontend/package.json` (npm)

| Package | Version (manifest) | Kind | License | Used for |
|---|---|---|---|---|
| `lucide-react` | `^1.84.0` | runtime | ISC | icons in the legacy console components (`src/components/{judge,tv,ui}/`, excluded from the build); not used by the game show |
| `next` | `^16.4.6` | runtime | MIT | App Router, route handlers, `next/font/google` |
| `react` | `^19.3.1` | runtime | MIT | UI |
| `react-dom` | `^19.3.1` | runtime | MIT | UI |
| `server-only` | `^0.0.1` | runtime | MIT | keeps the stage key in server modules |
| `zod` | `^4.6.7` | runtime | MIT | MCP tool and request schemas |
| `@tailwindcss/postcss` | `^4.3.5` | dev | MIT | Tailwind CSS 4 PostCSS plugin |
| `@types/node` | `^22.18.0` | dev | MIT | type definitions |
| `@types/react` | `^19.3.3` | dev | MIT | type definitions |
| `@types/react-dom` | `^19.3.0` | dev | MIT | type definitions |
| `playwright-core` | `^1.65.1` | dev | Apache-2.0 | `scripts/verify-ui.mjs` and the architecture PNG render, driving a local Chrome / Edge (no browser download) |
| `tailwindcss` | `^4.3.5` | dev | MIT | styling |
| `tsx` | `^4.23.15` | dev | MIT | runs `render-architecture.ts` |
| `typescript` | `^5.9.3` | dev | Apache-2.0 | strict type checking |

### `infra/agentcore/agentcore/cdk/package.json` (npm, generated by `agentcore create`)

| Package | Version (manifest) | Kind | License | Used for |
|---|---|---|---|---|
| `@aws/agentcore-cdk` | `1.3.0` | runtime | Apache-2.0 | AgentCore constructs for the generated CDK app |
| `aws-cdk-lib` | `~2.269.0` | runtime | Apache-2.0 | CDK app synthesized by `agentcore deploy` |
| `constructs` | `~10.7.0` | runtime | Apache-2.0 | CDK construct base classes |
| `@types/node` | `~24.13.3` | dev | MIT | type definitions |
| `aws-cdk` | `~2.1126.0` | dev | Apache-2.0 | CDK CLI used by `agentcore deploy` |
| `typescript` | `~5.9.3` | dev | Apache-2.0 | strict type checking |

Developer tools that are not shipped in the app: `@aws/agentcore` CLI, `uv`, AWS CLI v2, Git, Kiro.

## 4. Assets & data

| Item | Source | License |
|---|---|---|
| `contracts/dad-joke-ml-corpus.json` (25 labeled examples) | Written by the team during the event. The `is_classic_cliche` one-liners are widely circulated traditional dad jokes, retold in our own wording (that is the point of the cliche detector). The AWS, observational and non-joke lines are original. | MIT (this repo) |
| `contracts/seed-data.json` (demo scenarios, presets, fallbacks) | Written by the team during the event | MIT (this repo) |
| Sound effects | Synthesized at runtime with the Web Audio API (no audio files) | MIT (this repo) |
| `docs/architecture-diagram.svg`, `frontend/public/architecture-diagram.{svg,png}`, `frontend/src/app/icon.svg` | Drawn by the team as SVG during the event (`frontend/src/lib/architectureSvg.ts`); the PNG is rendered from it. Boxes use AWS category colors; no official AWS icon artwork is bundled. | MIT (this repo) |
| UI typefaces: Press Start 2P (CodeMan38), Silkscreen (Jason Kottke), VT323 (Peter Hull) | Google Fonts, downloaded at build time and self-hosted by `next/font/google` (no runtime request to Google) | SIL Open Font License 1.1 |
| `docs/hero-banner.png`, `docs/verdict-showcase.png`, `docs/architecture-diagram.png` | Concept illustrations supplied by the team for the README during the event (stylized; the README captions point to the exact diagram and real captures) | MIT (this repo) |
| `docs/screenshots/*.png` | Captured from the deployed build by `frontend/scripts/verify-ui.mjs --shots` during a live run on Amazon Bedrock | MIT (this repo) |
| Stage scenery (curtains, sky, moon, pixel skyline), game-show UI and arcade SFX | Drawn and synthesized by the team during the event as inline SVG, CSS and Web Audio code; no image or audio files | MIT (this repo) |

## 5. Third-party services (not open source)

Amazon Bedrock models are accessed as managed services under AWS terms; none are redistributed:
- `amazon.nova-2-multimodal-embeddings-v1:0`
- `amazon.titan-embed-text-v2:0`
- `us.amazon.nova-2-lite-v1:0`
- `us.anthropic.claude-sonnet-4-6`

The optional speech-to-text fallback on the Listening screen uses the browser's built-in Web Speech API; in Chrome, recognition runs on the browser vendor's speech service. Bee Frontier is the primary transcript, and the room analyzer never uploads audio.

The project also uses Amazon Bedrock AgentCore (Runtime, Memory), Amazon Bedrock Guardrails, Amazon DynamoDB, Amazon S3, Amazon EC2 (Amazon Linux 2023), Amazon CloudFront, AWS Systems Manager, AWS Amplify Hosting (build config in `amplify.yml`; the app is not connected yet), and the Bee Frontier and Fire TV devices with their platform software. The EC2 host installs Node.js 22 and `uv` from their official distributions at boot.
