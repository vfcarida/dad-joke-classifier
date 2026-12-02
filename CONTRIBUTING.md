# Contributing

Thanks for helping the judges groan louder. Issues and pull requests are welcome from anywhere; please write them, and all code, comments and UI copy, in English. Contributions are licensed under the [MIT License](LICENSE).

## Ground rules

- `contracts/api-contract.json` is the source of truth. Change it first, then mirror the change 1:1 in `contracts/types.ts` and `contracts/models.py` (snake_case fields). The backend suite fails on any drift.
- Use `python` (never `python3`), pass `encoding="utf-8"` to all file I/O, and keep scripts in Python or Node so they run on Windows, macOS and Linux.
- Every AWS call needs a deterministic fallback, so the show still works with no AWS access at all (`python scripts/dev_all.py --offline`).
- Never commit secrets or `.env` files; only `.env.example` placeholders.

## Add jokes or a humor class

- **More examples:** append to `contracts/dad-joke-ml-corpus.json` with a unique `example_id`, a `humor_class`, the `text`, `is_classic_cliche` and `theme_tags`. The centroid cache rebuilds itself when the corpus changes.
- **A new class:** add it to the `HumorClass` enum (plus `DAD_FAMILY_CLASSES` if it is a dad joke), give it at least 5 corpus examples, add display labels to both personas in `contracts/seed-data.json` → `persona_profiles`, include it in every fixture's `class_probabilities`, and add a label and color in `frontend/src/lib/showCopy.ts` and `frontend/src/components/screens/VerdictScreen.tsx`.

## Add or tune an acoustic preset

- **Tune one:** edit its numbers in `contracts/seed-data.json` → `acoustic_presets`. Seed fixtures must still reproduce exactly (`fixture_inputs`).
- **A new reaction:** add a `CrowdVibe` value, a detection rule in `x-scoring-rules.crowd_vibe_rules`, a base score in `room_acoustic_score.base_by_crowd_vibe`, the preset itself, persona labels, and a generator in `frontend/src/lib/acousticMeter.ts` with its emoji in `frontend/src/lib/showCopy.ts`.

## Add a Bedrock model route

- LLMs: set the model ID and `max_tokens` in `x-scoring-rules.routing`, add it to `LlmModelId`, and route it in `backend/models/router.py` with structured output only (no prose parsing). Always set `max_tokens`; end-of-life model IDs are blocked by `scripts/hook_guard.py`.
- Embeddings: add the ID to `EmbeddingModelId`, a threshold in `ml.cliche_threshold_by_embedding_model`, and a request body in `backend/ml/embeddings.py`. One embedding space is active at a time; never mix vectors from two models.

## Before you open a pull request

```
python backend/tests/test_ml_and_agent_smoke.py
npx tsx mcp-server/scripts/verify-mcp.ts
npm --prefix frontend run build
npm --prefix frontend run verify:ui
python scripts/hook_guard.py --repo-hygiene
```
