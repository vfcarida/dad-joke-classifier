---
inclusion: always
---

# Hackathon Build Rules, Cross-Platform OS Rules and Compliance

## YAGNI vertical slice (~3 h left, code freeze 3:50 PM PT)
Build the thinnest end-to-end path first, then deepen it. Nothing outside the 3-step hero demo gets built.

The executable plan is `.kiro/specs/dad-joke-classifier/tasks.md`: 3 waves, disjoint folders per track.

| By (PT) | Milestone |
|---|---|
| 1:30 PM | `contracts/` frozen (done): `api-contract.json`, `types.ts`, `models.py`, `dad-joke-ml-corpus.json`, `seed-data.json`. Every track codes against these files. |
| 2:25 PM | **Wave 1** (max 55 min): tracks A1/A2 `backend/`, B `mcp-server/`, C1/C2 `frontend/` each run standalone with deterministic fallbacks. |
| 2:55 PM | **Wave 2**: `python scripts/dev_all.py` runs the whole stack; `python scripts/smoke_test.py` reports 6/6 PASS against real Bedrock. |
| 3:30 PM | **Wave 3**: AWS provisioned, `agentcore deploy`, Amplify + mcp-server live, Fire TV verified. Feature freeze; rehearsal only after this. |
| 3:50 PM | Code freeze: push to `main`, `python scripts/hook_guard.py --repo-hygiene` passes. |

- **If behind, cut in this order:** View 2 polish → live mic (keep the 4 presets) → DynamoDB mirror (keep the local mirror) → deployed Runtime. As a last resort, run the same `BedrockAgentCoreApp` with `agentcore dev`; it is still real Bedrock.
- **Forbidden:** user accounts, admin panels, extra personas, test frameworks beyond the one smoke script (`scripts/smoke_test.py`), and speculative abstractions.
- **Definition of done** for any change: the 3 scenarios still run, and the change works with every AWS call failing (fallback path).

## Cross-platform rules (Windows 11 lead + macOS/Linux teammates)
- **Python:** ALWAYS `python ...` or `uv run python ...`. NEVER `python3`. Target Python 3.12. Manage deps with `uv`.
- **File I/O:** ALWAYS pass `encoding="utf-8"` to `open()`, `Path.read_text()`, `Path.write_text()` and `subprocess.run(..., text=True)`. Use `pathlib.Path`; never hand-join paths with `/` or `\`.
- **No BOMs:** Windows PowerShell 5.1 `Set-Content -Encoding utf8` / `Out-File` write a UTF-8 BOM, which breaks steering front matter and JSON. Create files from the editor, Python or Node.
- **Windows file names:** never contain `:` (model IDs do: sanitize `amazon.nova-2-multimodal-embeddings-v1:0` before using it as a cache file name).
- **Console output:** keep it ASCII, or call `sys.stdout.reconfigure(encoding="utf-8")`. The Windows console can crash on emoji.
- **Scripts:** write them in Python or Node. NEVER bash-only `.sh`. `package.json` scripts must not use `rm -rf`, `cp`, `export VAR=` or `&&`-dependent shell tricks; call a Node/Python script instead.
- **Docs:** shell commands in docs go one per line, so they run in PowerShell, bash and zsh.

## Compliance (disqualification risks)
- **Language:** English only in code, comments, UI copy, docs and commit messages.
- **`.kiro/`:** committed at repo root. NEVER add `.kiro` to `.gitignore`. The repo `.gitignore` re-includes it with `!.kiro/`.
- **License and disclosure:** MIT `LICENSE` at root. Maintain `docs/PREEXISTING_DISCLOSURE.md`: add any third-party code, asset, dataset or dependency the moment it enters the repo.
- **Secrets:** ZERO committed. No AWS keys, tokens or `.env*` files; only `.env.example` with placeholder names. Credentials come from the default AWS CLI profile / IAM role. Resource IDs (guardrail ID, memory ID, stage key) come from environment variables.
- Never log secrets, credentials or full request headers.

## Craftsmanship (Tie-Breaker #1)
- **Layout:** `contracts/` (single source of API truth), `backend/` (Python ML + Strands agent), `mcp-server/` (TypeScript device bridge), `frontend/` (Next.js), `infra/` (idempotent provisioning), `scripts/` (cross-platform tooling), `docs/`.
- **Contracts:** snake_case field names match 1:1 across `api-contract.json`, `types.ts` and `models.py`. Change the JSON first, then both mirrors.
- **LLM output:** forced tool calling / structured output only (`structured_output_model` with Pydantic). ZERO regex or string parsing of LLM prose. Every numeric score comes from a deterministic tool or a schema-validated field.
- **Fallbacks:** every AWS call has a deterministic, stage-safe fallback and records it in `aws_telemetry.fallback_used`. The demo never shows a stack trace or an empty screen.
- **Infra:** no Cognito, no VPC, no custom domains. Protect write endpoints with a shared stage key from env, checked server-side.
- **Code style:** small single-purpose modules, type hints / strict TypeScript, explicit timeouts on network calls, structured logs.
