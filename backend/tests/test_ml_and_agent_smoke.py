"""Backend smoke test: Bedrock embedding ML classifier, online learning, Strands agent, memory, guardrail.

Plain script (no test framework). Run from the repo root:
    python backend/tests/test_ml_and_agent_smoke.py           # offline: zero AWS calls, local ML space
    python backend/tests/test_ml_and_agent_smoke.py --live    # real Amazon Bedrock via the default AWS profile

If the current interpreter lacks the backend packages, the script re-runs itself under
backend/.venv (see backend/venv_bootstrap.py). Exit code 0 only when every check passes.
"""

import argparse
import json
import os
import sys
import tempfile
import threading
import time
import tomllib
import traceback
import uuid
from copy import deepcopy
from dataclasses import replace
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Callable

BACKEND = Path(__file__).resolve().parent.parent
ROOT = BACKEND.parent
STAGE_KEY = "smoke-stage-key"
AUTH = {"x-stage-key": STAGE_KEY}


# ----------------------------------------------------------------------------- harness

class Report:
    def __init__(self) -> None:
        self.rows: list[tuple[str, bool, str]] = []
        self.notes: list[str] = []

    def check(self, name: str, fn: Callable[[], str | None]) -> None:
        try:
            detail = fn() or ""
            self.rows.append((name, True, detail))
        except Exception as exc:  # noqa: BLE001
            tb = traceback.extract_tb(exc.__traceback__)[-1]
            self.rows.append((name, False, f"{type(exc).__name__}: {exc} (line {tb.lineno})"))

    def print(self) -> bool:
        width = max(len(n) for n, _, _ in self.rows)
        for name, ok, detail in self.rows:
            print(f"{'PASS' if ok else 'FAIL'}  {name.ljust(width)}  {detail}")
        if self.notes:
            print("\nCalibration and telemetry notes:")
            for note in self.notes:
                print(f"  - {note}")
        passed = sum(ok for _, ok, _ in self.rows)
        print(f"\n{passed}/{len(self.rows)} checks passed")
        return passed == len(self.rows)


def expect(condition: bool, message: str) -> None:
    if not condition:
        raise AssertionError(message)


class StubTvState(BaseHTTPRequestHandler):
    """Minimal mcp-server stand-in that records POST /api/device/tv-state bodies."""

    received: list[dict[str, Any]] = []

    def do_POST(self) -> None:  # noqa: N802
        length = int(self.headers.get("Content-Length", "0"))
        body = json.loads(self.rfile.read(length).decode("utf-8") or "{}")
        StubTvState.received.append({"path": self.path, "stage_key": self.headers.get("x-stage-key"), "body": body})
        payload = b"{}"
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def log_message(self, *_: Any) -> None:
        return


def wait_for(predicate: Callable[[], bool], seconds: float = 4.0) -> bool:
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        if predicate():
            return True
        time.sleep(0.05)
    return predicate()


# ----------------------------------------------------------------------------- main

def main() -> int:
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8", errors="replace")
    sys.path.insert(0, str(BACKEND))
    from venv_bootstrap import ensure_backend_env

    ensure_backend_env()  # plain `python` re-runs under backend/.venv when deps are missing
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--live", action="store_true", help="call real Amazon Bedrock (default AWS profile)")
    args = parser.parse_args()

    stub = ThreadingHTTPServer(("127.0.0.1", 0), StubTvState)
    threading.Thread(target=stub.serve_forever, daemon=True).start()
    cache_dir = tempfile.mkdtemp(prefix="djc-ml-cache-")
    os.environ.update(
        DJC_OFFLINE="" if args.live else "1",
        DEMO_OFFLINE_FALLBACK="",
        DJC_ML_CACHE_DIR=cache_dir,
        MCP_SERVER_URL=f"http://127.0.0.1:{stub.server_address[1]}",
        STAGE_KEY=STAGE_KEY,
    )
    sys.path.insert(0, str(BACKEND))

    import numpy as np
    from fastapi.testclient import TestClient

    import agent as agent_module
    import server
    from config import Settings
    from contract_bridge import (
        CORPUS, SEED, AgentInvocationResponse, LeaderboardEntry, MlStatsResponse, OnlineFeedbackResponse,
        PERSONA_PROFILES, SCORING_RULES, contract_models,
    )
    from ml.classifier import DadJokeClassifier
    from ml.embeddings import LOCAL_MODEL_ID, NOVA_MODEL_ID, EmbeddingClient
    from ml.fusion import score_multimodal
    from models.guardrail_policy import LocalGuardrailPolicy
    from tools import TOOL_ORDER

    report = Report()
    mode = "LIVE Amazon Bedrock" if args.live else "OFFLINE (zero AWS calls)"
    print(f"Dad Joke Classifier backend smoke test | {mode} | ML cache {cache_dir}\n")

    corpus_text = {e["example_id"]: e["text"] for e in CORPUS["examples"]}
    scenario_turns = {t["scenario_id"]: t for sc in SEED["demo_scenarios"] for t in sc["turns"]}
    keynote_turn = SEED["keynote_sample"]["turn"]
    session_id = f"djc-smoke-{uuid.uuid4().hex}"
    state: dict[str, Any] = {}

    def turn_request(scenario_id: str, session: str = session_id) -> dict[str, Any]:
        turn = keynote_turn if scenario_id == keynote_turn["scenario_id"] else scenario_turns[scenario_id]
        request = deepcopy(turn["request"])
        request["session_id"] = session
        return request

    # ------------------------------------------------------------------ static checks

    def requirements_match() -> str:
        req = [l.strip() for l in (BACKEND / "requirements.txt").read_text(encoding="utf-8").splitlines()
               if l.strip() and not l.strip().startswith("#")]
        pyproject = tomllib.loads((BACKEND / "pyproject.toml").read_text(encoding="utf-8"))["project"]["dependencies"]
        expect(sorted(req) == sorted(pyproject), f"requirements.txt {sorted(req)} != pyproject {sorted(pyproject)}")
        for needed in ("strands-agents", "bedrock-agentcore", "boto3", "numpy", "fastapi", "uvicorn", "pydantic", "httpx"):
            expect(any(r.startswith(needed) for r in req), f"missing {needed}")
        return f"{len(req)} pinned dependencies"

    def fixtures_reproduce() -> str:
        inputs = SEED["stage_safe_fallbacks"]["fixture_inputs"]
        pairs = [(sid, vibe, resp) for sid, by_vibe in SEED["stage_safe_fallbacks"]["by_scenario"].items()
                 for vibe, resp in by_vibe.items()]
        pairs.append(("generic_live", "PITY_CHUCKLE", SEED["stage_safe_fallbacks"]["generic_live"]["response"]))
        for sid, vibe, resp in pairs:
            AgentInvocationResponse.model_validate(resp)
            j, i = resp["joke_judgement"], inputs[sid][vibe]
            telemetry = SEED["acoustic_presets"][vibe]["acoustic_telemetry"]
            s = score_multimodal(
                dad_joke_probability=j["ml_classification"]["dad_joke_probability"], text_wit_score=i["text_wit_score"],
                acoustic_telemetry=telemetry, is_cliche_repeat=j["ml_classification"]["is_cliche_repeat"],
                repeated_theme=i["repeated_theme"], guardrail_blocked=i["guardrail_blocked"],
            )
            got = (s.total_score, s.verdict_tag, s.sfx_cue, s.room_acoustic_score)
            want = (j["total_score"], j["verdict_tag"], j["sfx_cue"], j["room_acoustic_score"])
            expect(got == want, f"{sid}/{vibe}: recomputed {got} != fixture {want}")
        return f"{len(pairs)} seed fixtures reproduced exactly by ml/fusion.py"

    def verdict_matrix() -> str:
        rules = SCORING_RULES["verdict_ladder"]
        expect([r["verdict_tag"] for r in rules] == [
            "HOOKED_OFF_STAGE", "PITY_LAUGH_DETECTED", "PEAK_GROAN_ACHIEVED", "UNDERAPPRECIATED_GENIUS",
            "CERTIFIED_DAD_JOKE_GOLD", "CRICKETS_BOMB", "CERTIFIED_DAD_JOKE_GOLD", "PEAK_GROAN_ACHIEVED",
        ], "verdict ladder order drifted from the brief")
        groan = SEED["acoustic_presets"]["COLLECTIVE_DAD_GROAN"]["acoustic_telemetry"]
        silence = SEED["acoustic_presets"]["DEAD_SILENCE_CRICKETS"]["acoustic_telemetry"]
        base = dict(is_cliche_repeat=False, repeated_theme=False, guardrail_blocked=False)
        cases = [
            (dict(dad_joke_probability=90, text_wit_score=40, acoustic_telemetry=groan, guardrail_blocked=True,
                  is_cliche_repeat=False, repeated_theme=False), ("HOOKED_OFF_STAGE", "gong", 0)),
            (dict(dad_joke_probability=90, text_wit_score=20, acoustic_telemetry=groan, **base), ("PITY_LAUGH_DETECTED", "rimshot", None)),
            (dict(dad_joke_probability=70, text_wit_score=30, acoustic_telemetry=groan, **base), ("PEAK_GROAN_ACHIEVED", "groan_horn", None)),
            (dict(dad_joke_probability=10, text_wit_score=40, acoustic_telemetry=silence, **base), ("UNDERAPPRECIATED_GENIUS", "rimshot", None)),
            (dict(dad_joke_probability=20, text_wit_score=20, acoustic_telemetry=silence, **base), ("CRICKETS_BOMB", "crickets", None)),
        ]
        for kwargs, (verdict, sfx, total) in cases:
            s = score_multimodal(**kwargs)
            expect((s.verdict_tag, s.sfx_cue) == (verdict, sfx), f"{verdict}: got {(s.verdict_tag, s.sfx_cue)}")
            if total is not None:
                expect(s.total_score == total, f"{verdict}: total {s.total_score}")
        honored = score_multimodal(dad_joke_probability=70, text_wit_score=30, acoustic_telemetry=groan, **base)
        expect(honored.groan_honor_bonus == 5, "collective groan + dad prob >= 65 must earn the honor bonus")
        return "8-rule ladder in brief order; 5 branches + groan honor bonus verified"

    def local_guardrail_policy() -> str:
        policy = LocalGuardrailPolicy()
        expect(policy.evaluate(scenario_turns["s3-t1-heckler"]["request"]["joke_text"]).blocked, "heckler not blocked")
        for sid in ("s1-t1-lambda-ec2", "s2-t1-cloud-cliche", "s3-t2-three-azs"):
            expect(not policy.evaluate(scenario_turns[sid]["request"]["joke_text"]).blocked, f"{sid} falsely blocked")
        return f"terms={list(policy.terms)}; S1, S2 and Turn 4 pass clean"

    def contract_parity() -> str:
        """api-contract.json $defs == contracts/models.py == contracts/types.ts (fields and enum values)."""
        import re
        import typing

        from pydantic import BaseModel

        defs = json.loads((ROOT / "contracts" / "api-contract.json").read_text(encoding="utf-8"))["$defs"]
        ts = (ROOT / "contracts" / "types.ts").read_text(encoding="utf-8")
        ts_fields = {
            name: set(re.findall(r"^\s*(?:readonly\s+)?([A-Za-z_][A-Za-z0-9_]*)\??\s*:", body, re.M))
            for name, body in re.findall(r"^export interface (\w+)\s*\{(.*?)^\}", ts, re.M | re.S)
        }
        ts_consts = {
            name: re.findall(r'"([^"]+)"', body) for name, body in re.findall(r"^export const (\w+) = \[(.*?)\] as const;", ts, re.M | re.S)
        }
        ts_enum_types = dict(re.findall(r"^export type (\w+) = \(typeof (\w+)\)\[number\];", ts, re.M))
        problems: list[str] = []
        objects = enums = 0
        snake = re.compile(r"^[a-z][a-z0-9_]*$")
        for name, schema in defs.items():
            if "properties" in schema:
                objects += 1
                want = set(schema["properties"])
                if name != "ClassProbabilities":  # its keys are HumorClass enum values by design
                    problems += [f"{name}.{f} is not snake_case" for f in sorted(want) if not snake.match(f)]
                model = getattr(contract_models, name, None)
                if not (isinstance(model, type) and issubclass(model, BaseModel)):
                    problems.append(f"models.py has no model {name}")
                elif set(model.model_fields) != want:
                    problems.append(f"models.py {name}: {sorted(set(model.model_fields) ^ want)}")
                if name not in ts_fields:
                    problems.append(f"types.ts has no interface {name}")
                elif ts_fields[name] != want:
                    problems.append(f"types.ts {name}: {sorted(ts_fields[name] ^ want)}")
            elif "enum" in schema and all(isinstance(v, str) for v in schema["enum"]):
                enums += 1
                want_values = list(schema["enum"])
                alias = getattr(contract_models, name, None)
                py_values = list(typing.get_args(alias)) if alias is not None else None
                if py_values != want_values:
                    problems.append(f"models.py {name} values {py_values} != {want_values}")
                const = ts_enum_types.get(name)
                if const is None or ts_consts.get(const) != want_values:
                    problems.append(f"types.ts {name} values {ts_consts.get(const or '')} != {want_values}")
        expect(not problems, "; ".join(problems[:6]))
        return f"{objects} object schemas + {enums} enums identical across api-contract.json, models.py, types.ts (snake_case)"

    def verdict_ladder_boundaries() -> str:
        """Every ladder threshold at, just above and just below its boundary, in first-match order."""
        from ml.fusion import verdict_for

        base = dict(guardrail_blocked=False, room_acoustic_score=24, text_wit_score=28, crowd_vibe="PITY_CHUCKLE",
                    dad_joke_probability=50.0, total_score=55, awkward_silence_seconds=0.5)
        cases = [
            (dict(guardrail_blocked=True, total_score=100, room_acoustic_score=50, crowd_vibe="COLLECTIVE_DAD_GROAN",
                  dad_joke_probability=99.0), "HOOKED_OFF_STAGE", "gong"),
            (dict(room_acoustic_score=30, text_wit_score=22), "PITY_LAUGH_DETECTED", "rimshot"),
            (dict(room_acoustic_score=29, text_wit_score=22), "PEAK_GROAN_ACHIEVED", "rimshot"),
            (dict(room_acoustic_score=30, text_wit_score=23), "PEAK_GROAN_ACHIEVED", "rimshot"),
            (dict(room_acoustic_score=40, text_wit_score=10, crowd_vibe="COLLECTIVE_DAD_GROAN", dad_joke_probability=90.0),
             "PITY_LAUGH_DETECTED", "rimshot"),  # pity beats groan: ladder order
            (dict(crowd_vibe="COLLECTIVE_DAD_GROAN", dad_joke_probability=65.0), "PEAK_GROAN_ACHIEVED", "groan_horn"),
            (dict(crowd_vibe="COLLECTIVE_DAD_GROAN", dad_joke_probability=64.9), "PEAK_GROAN_ACHIEVED", "rimshot"),
            (dict(room_acoustic_score=18, text_wit_score=34), "UNDERAPPRECIATED_GENIUS", "rimshot"),
            (dict(room_acoustic_score=19, text_wit_score=34), "PEAK_GROAN_ACHIEVED", "rimshot"),
            (dict(total_score=76), "CERTIFIED_DAD_JOKE_GOLD", "applause"),
            (dict(awkward_silence_seconds=2.0), "CRICKETS_BOMB", "crickets"),
            (dict(awkward_silence_seconds=1.99), "PEAK_GROAN_ACHIEVED", "rimshot"),
            (dict(total_score=75, awkward_silence_seconds=3.0), "CRICKETS_BOMB", "crickets"),
            (dict(total_score=60), "CERTIFIED_DAD_JOKE_GOLD", "applause"),
            (dict(total_score=59), "PEAK_GROAN_ACHIEVED", "rimshot"),
        ]
        for overrides, verdict, sfx in cases:
            got = verdict_for({**base, **overrides})
            expect(got == (verdict, sfx), f"{overrides} -> {got}, expected {(verdict, sfx)}")
        # End to end: a perfect joke still scores 0 when blocked, and totals always clamp to 0-100.
        roar = SEED["acoustic_presets"]["ROARING_LAUGH"]["acoustic_telemetry"]
        silence = SEED["acoustic_presets"]["DEAD_SILENCE_CRICKETS"]["acoustic_telemetry"]
        blocked = score_multimodal(dad_joke_probability=100, text_wit_score=50, acoustic_telemetry=roar,
                                   is_cliche_repeat=False, repeated_theme=False, guardrail_blocked=True)
        expect((blocked.verdict_tag, blocked.total_score, blocked.claude_upgrade) == ("HOOKED_OFF_STAGE", 0, False), "blocked turn")
        top = score_multimodal(dad_joke_probability=100, text_wit_score=50, acoustic_telemetry=roar,
                               is_cliche_repeat=False, repeated_theme=False, guardrail_blocked=False)
        floor = score_multimodal(dad_joke_probability=0, text_wit_score=0, acoustic_telemetry=silence,
                                 is_cliche_repeat=True, repeated_theme=True, guardrail_blocked=False)
        expect(0 <= floor.total_score <= top.total_score <= 100, f"totals {floor.total_score}..{top.total_score} out of range")
        expect(floor.cliche_penalty == 5, "cliche penalty must be applied once, never stacked")
        expect(floor.verdict_tag == "CRICKETS_BOMB", f"silent room + weak joke -> {floor.verdict_tag}")
        return f"{len(cases)} ladder boundaries + blocked/clamp/penalty edges (top {top.total_score}, floor {floor.total_score})"

    report.check("requirements.txt matches pyproject.toml", requirements_match)
    report.check("contract parity: api-contract.json = models.py = types.ts", contract_parity)
    report.check("seed fixtures reproduce with backend scoring", fixtures_reproduce)
    report.check("deterministic verdict matrix (brief order)", verdict_matrix)
    report.check("verdict ladder boundary edge cases", verdict_ladder_boundaries)
    report.check("local guardrail policy mirror", local_guardrail_policy)

    # ------------------------------------------------------------------ live engine through FastAPI

    with TestClient(server.app) as client:
        engine = agent_module.get_engine()
        clf = engine.classifier

        def health() -> str:
            r = client.get("/health")
            expect(r.status_code == 200 and r.json()["status"] == "ok", f"/health -> {r.status_code}")
            return f"embedding space {r.json()['embedding_model_id']}, memory {r.json()['memory_provider']}"

        def classifier_probabilities() -> str:
            text = scenario_turns["s1-t1-lambda-ec2"]["request"]["joke_text"]
            core = clf.classify(text)
            total = sum(core.class_probabilities.values())
            expect(0.99 <= total <= 1.01, f"probabilities sum to {total}")
            expect(set(core.class_probabilities) == set(contract_models.HUMOR_CLASSES), "missing classes")
            expect(core.vector.shape == (1024,), f"vector shape {core.vector.shape}")
            expect(abs(float(np.linalg.norm(core.vector)) - 1.0) < 1e-4, "vector not unit length")
            expect(0 <= core.cliche_similarity <= 100 and core.nearest_known_joke, "k-NN output missing")
            dad = round(100 * sum(core.class_probabilities[c] for c in contract_models.DAD_FAMILY_CLASSES), 1)
            expect(abs(dad - core.dad_joke_probability) <= 0.2, "dad_joke_probability != dad-family mass")
            if args.live:
                expect(core.embedding_model_id == NOVA_MODEL_ID, f"expected Nova embeddings, got {core.embedding_model_id}")
            report.notes.append(
                f"S1 classify: {core.embedding_model_id} predicted {core.predicted_class} "
                f"({core.class_probabilities[core.predicted_class]:.3f}), dad {core.dad_joke_probability}%, "
                f"centroid cosines {core.centroid_cosines}"
            )
            return f"sum={total:.4f} dims=1024 model={core.embedding_model_id} predicted={core.predicted_class}"

        def knn_exact_cliche() -> str:
            text = corpus_text["cdp-02"]
            core = clf.classify(text)
            expect(core.cliche_similarity >= 99.5, f"verbatim corpus joke similarity {core.cliche_similarity}")
            expect(core.is_cliche_repeat and core.nearest_known_joke == text, "verbatim corpus joke not flagged")
            return f"verbatim corpus joke -> {core.cliche_similarity}% (is_cliche_repeat)"

        def ml_math_invariants() -> str:
            """Unit norms, softmax sums, k-NN self-similarity and online-update geometry (isolated, offline)."""
            from contract_bridge import OnlineFeedbackRequest
            from ml.classifier import softmax
            from ml.embeddings import local_projection

            iso = DadJokeClassifier(replace(Settings.from_env(), offline=True, ml_cache_dir=Path(tempfile.mkdtemp(prefix="djc-ml-math-"))))
            iso.ensure_ready()
            # 1. Softmax is finite and sums to 1 even for extreme logits.
            for logits in (np.array([1e3, -1e3, 0, 5, 5]), np.full(5, -40.0), np.array([1, 1, 1, 1, 1]) / 0.12):
                p = softmax(logits)
                expect(bool(np.all(np.isfinite(p))) and abs(float(p.sum()) - 1) < 1e-9, f"softmax {logits} -> {p}")
            # 2. Every vector is a finite, unit-norm, deterministic 1024-dim embedding (edge-case text too).
            for text in ("!!!", "?", "é ñ ü 😀 joke", "a" * 5000, "Why? Because."):
                v = local_projection(text)
                expect(v.shape == (1024,) and bool(np.all(np.isfinite(v))), f"bad vector for {text[:20]!r}")
                expect(abs(float(np.linalg.norm(v)) - 1) < 1e-5, f"norm {np.linalg.norm(v)} for {text[:20]!r}")
                expect(bool(np.array_equal(v, local_projection(text))), "local projection is not deterministic")
            space = iso._space
            assert space is not None
            norms = np.linalg.norm(np.vstack([space.corpus_vectors, space.centroids]), axis=1)
            expect(bool(np.all(np.abs(norms - 1) < 1e-5)), f"corpus/centroid norms {norms.min():.6f}..{norms.max():.6f}")
            # 3. Classification outputs stay inside the contract ranges.
            min_self = 1.0
            for example in CORPUS["examples"]:
                core = iso.classify(example["text"])
                probs = np.array(list(core.class_probabilities.values()))
                expect(abs(float(probs.sum()) - 1) <= 1e-3 and bool(np.all((probs >= 0) & (probs <= 1))), f"probs {probs}")
                expect(core.predicted_class == max(core.class_probabilities, key=core.class_probabilities.get), "argmax")
                expect(0 <= core.cliche_similarity <= 100, f"cliche {core.cliche_similarity}")
                # 4. k-NN self-similarity: a corpus joke's nearest neighbour is itself.
                min_self = min(min_self, core.neighbors[0].similarity)
                expect(core.neighbors[0].similarity >= 0.99 and core.nearest_known_joke == example["text"][:400],
                       f"{example['example_id']}: self-similarity {core.neighbors[0].similarity:.4f}")
            # 5. Online updates keep every centroid unit-norm and move the right way.
            joke = scenario_turns["s1-t1-lambda-ec2"]["request"]["joke_text"]
            core = iso.classify(joke)
            vec, predicted = core.vector, core.predicted_class
            session = f"djc-ml-math-{uuid.uuid4().hex}"

            def feedback(label: str, vote: str) -> OnlineFeedbackResponse:
                return iso.update_online_centroid(OnlineFeedbackRequest.model_validate({
                    "session_id": session, "joke_id": f"joke-{uuid.uuid4().hex[:12]}", "joke_text": joke,
                    "confirmed_label": label, "crowd_vote": vote, "comedian_name": "Math Probe"}))

            before_cos = float(iso.centroid(predicted) @ vec)
            agree = feedback(predicted, "DAD_APPROVED")
            after_cos = float(iso.centroid(predicted) @ vec)
            expect(agree.online_centroid_version == 1 and agree.centroid_shift > 0, f"agree {agree}")
            expect(after_cos > before_cos, f"confirmed centroid did not move toward the joke ({before_cos:.4f} -> {after_cos:.4f})")
            wrong_before = float(iso.centroid(predicted) @ vec)
            disagree = feedback("NON_JOKE_ANTI_JOKE", "NOT_A_DAD_JOKE")
            wrong_after = float(iso.centroid(predicted) @ vec)
            expect(disagree.online_centroid_version == 2, f"version {disagree.online_centroid_version}")
            expect(wrong_after < wrong_before, f"mispredicted centroid not pushed away ({wrong_before:.4f} -> {wrong_after:.4f})")
            norms = np.linalg.norm(iso._space.centroids, axis=1)
            expect(bool(np.all(np.abs(norms - 1) < 1e-5)), f"centroid norms after updates {norms}")
            return (f"softmax finite on extreme logits; 25/25 corpus self-sim >= {min_self:.4f}; "
                    f"agree cos {before_cos:.3f}->{after_cos:.3f}, push-away {wrong_before:.3f}->{wrong_after:.3f}; norms 1.0")

        def warm_restart() -> str:
            # Best of 3: a single sample also measures GIL contention with the server's warm-up thread.
            timings = []
            for _ in range(3):
                counting = EmbeddingClient(Settings.from_env())
                started = time.perf_counter()
                fresh = DadJokeClassifier(Settings.from_env(), embedding_client=counting)
                fresh.ensure_ready()
                timings.append((time.perf_counter() - started) * 1000)
                expect(counting.bedrock_calls == 0, f"warm restart made {counting.bedrock_calls} Bedrock calls")
            elapsed = min(timings)
            expect(elapsed < 50, f"warm restart took {elapsed:.1f} ms (best of {[round(t, 1) for t in timings]})")
            expect((Path(cache_dir) / "centroids.json").is_file(), "centroids.json missing")
            return f"{elapsed:.1f} ms from .ml_cache/centroids.json, 0 Bedrock calls"

        def cached_fallback_does_not_shadow_primary() -> str:
            # A cache holding only the local projection (left by an offline run) must not win over Nova.
            mixed_cache = tempfile.mkdtemp(prefix="djc-ml-mixed-")
            offline = replace(Settings.from_env(), offline=True, ml_cache_dir=Path(mixed_cache))
            DadJokeClassifier(offline).ensure_ready()
            live = replace(Settings.from_env(), offline=False, ml_cache_dir=Path(mixed_cache))
            fresh = DadJokeClassifier(live)
            fresh.ensure_ready()
            expected = NOVA_MODEL_ID if args.live else LOCAL_MODEL_ID
            if not args.live:  # offline runs cannot reach Bedrock; the chain is local-only by design
                fresh = DadJokeClassifier(offline)
                fresh.ensure_ready()
            expect(fresh.active_model_id == expected, f"active space {fresh.active_model_id}, expected {expected}")
            return f"cache with a local-only space -> active {fresh.active_model_id}"

        report.check("/health", health)
        report.check("ML classifier: 5-class softmax + 1024-dim vectors", classifier_probabilities)
        report.check("k-NN cliche detector (verbatim corpus joke)", knn_exact_cliche)
        report.check("ML math invariants (norms, softmax, k-NN self-sim, online update)", ml_math_invariants)
        report.check("warm restart from centroid cache: 0 Bedrock calls", warm_restart)
        report.check("cached fallback space never shadows Nova", cached_fallback_does_not_shadow_primary)

        def invoke(body: dict[str, Any]) -> dict[str, Any]:
            r = client.post("/invocations", json=body, headers=AUTH)
            expect(r.status_code == 200, f"/invocations -> {r.status_code}: {r.text[:200]}")
            return r.json()

        def common(resp: dict[str, Any], persona: str) -> AgentInvocationResponse:
            model = AgentInvocationResponse.model_validate(resp)
            t = model.aws_telemetry
            expect(set(type(t).model_fields) == set(resp["aws_telemetry"]), "aws_telemetry fields incomplete")
            expect(t.tools_invoked == TOOL_ORDER, f"tools_invoked {t.tools_invoked}")
            expect(model.device_payload.persona_mode == persona, "persona mismatch")
            expect(abs(sum(resp["joke_judgement"]["ml_classification"]["class_probabilities"].values()) - 1) <= 0.01,
                   "class probabilities do not sum to 1")
            if args.live:
                expect("AMAZON_BEDROCK_RUNTIME" in t.aws_services_used, "live run did not use Bedrock")
            else:
                expect(t.aws_services_used == [], f"offline run reported AWS services {t.aws_services_used}")
                expect("EMBEDDING_LOCAL_PROJECTION" in t.fallback_used, "offline run must flag the local projection")
            report.notes.append(
                f"{resp['joke_judgement']['joke_id']} ({persona}): {t.embedding_model_id} | llm {t.llm_model_id} | "
                f"verdict {model.joke_judgement.verdict_tag} {model.joke_judgement.total_score} | "
                f"cliche {model.joke_judgement.ml_classification.cliche_similarity}% | latency {t.latency_ms.model_dump()} | "
                f"guardrail {t.guardrail_status} | fallbacks {t.fallback_used} | routing: {t.routing_reason}"
            )
            return model

        def view1_turn1() -> str:
            resp = invoke({"action": "JUDGE_JOKE", "judge_request": turn_request("s1-t1-lambda-ec2"), "feedback_request": None})
            model = common(resp, "DAD_JOKE_CLUB")
            j = model.joke_judgement
            expect(j.verdict_tag != "HOOKED_OFF_STAGE", "Scenario 1 must not be ejected")
            expect(j.ml_classification.vector_dimensions == 1024, "vector_dimensions != 1024")
            expect(model.aws_telemetry.memory_hits == 0, "first turn should have no memory hits")
            state["s1"] = resp
            return f"{j.verdict_tag} {j.total_score}/100, sfx {j.sfx_cue}, class {j.ml_classification.predicted_class}"

        def firetv_dispatch() -> str:
            joke_id = state["s1"]["joke_judgement"]["joke_id"]
            ok = wait_for(lambda: any(
                p["body"].get("agent_response", {}).get("joke_judgement", {}).get("joke_id") == joke_id
                for p in StubTvState.received))
            expect(ok, "mcp-server stub never received the Scenario 1 broadcast")
            post = next(p for p in StubTvState.received
                        if p["body"]["agent_response"]["joke_judgement"]["joke_id"] == joke_id)
            expect(post["path"] == "/api/device/tv-state", f"posted to {post['path']}")
            expect(post["stage_key"] == STAGE_KEY, "x-stage-key header missing")
            contract_models.TvStateUpdateRequest.model_validate(post["body"])
            return "non-blocking POST /api/device/tv-state with x-stage-key, contract-valid body"

        def online_feedback() -> str:
            s1 = state["s1"]["joke_judgement"]
            before = clf.stats().online_centroid_version
            old = clf.centroid("AWS_CLOUD_DAD_JOKE")
            vector = clf._remembered[s1["joke_id"]][1]  # white-box: the stored joke embedding
            body = {
                "session_id": session_id, "joke_id": s1["joke_id"], "joke_text": s1["joke_text"],
                "confirmed_label": "AWS_CLOUD_DAD_JOKE", "crowd_vote": "DAD_APPROVED", "comedian_name": s1["comedian_name"],
            }
            r = client.post("/ml/feedback", json=body, headers=AUTH)
            expect(r.status_code == 200, f"/ml/feedback -> {r.status_code}: {r.text[:200]}")
            fb = OnlineFeedbackResponse.model_validate(r.json())
            new = clf.centroid("AWS_CLOUD_DAD_JOKE")
            expect(fb.online_centroid_version == before + 1, f"version {before} -> {fb.online_centroid_version}")
            moved = 1.0 - float(old @ new)
            expect(moved > 1e-6 and fb.centroid_shift > 0, f"centroid did not move (shift {moved})")
            expect(float(new @ vector) > float(old @ vector), "centroid did not move toward the confirmed joke")
            expect(abs(float(np.linalg.norm(new)) - 1) < 1e-4, "updated centroid not unit length")
            stats = MlStatsResponse.model_validate(client.get("/ml/stats").json())
            expect(stats.online_centroid_version == before + 1 and stats.live_vector_bank_size >= 1, "stats stale")
            bad = dict(body, crowd_vote="NOT_A_DAD_JOKE")
            r_bad = client.post("/ml/feedback", json=bad, headers=AUTH)
            expect(r_bad.status_code == 422, f"vote/label mismatch -> {r_bad.status_code}")
            expect(clf.stats().online_centroid_version == before + 1, "rejected feedback changed the version")
            state["version"] = before + 1
            return (f"version {before} -> {fb.online_centroid_version}, centroid shift {fb.centroid_shift:.6f}, "
                    f"cos to joke {float(old @ vector):.4f} -> {float(new @ vector):.4f}; mismatch rejected 422")

        def turn2_memory_and_cliche() -> str:
            resp = invoke({"action": "JUDGE_JOKE", "judge_request": turn_request("s2-t1-cloud-cliche"), "feedback_request": None})
            model = common(resp, "DAD_JOKE_CLUB")
            j, ml = model.joke_judgement, model.joke_judgement.ml_classification
            expect(model.aws_telemetry.memory_hits >= 1, f"memory_hits {model.aws_telemetry.memory_hits}")
            expect(j.memory_callback_note is not None, "Turn 2 has no memory callback")
            expect(ml.online_centroid_version == state["version"], "Turn 2 did not use the updated centroids")
            expect(ml.nearest_known_joke == corpus_text["acd-01"], f"nearest {ml.nearest_known_joke!r}")
            expect(ml.is_cliche_repeat, f"Scenario 2 cliche {ml.cliche_similarity}% below threshold")
            expect(j.upgraded_punchline is not None, "cliche repeat must request an upgraded punchline")
            s1_cliche = state["s1"]["joke_judgement"]["ml_classification"]["cliche_similarity"]
            report.notes.append(f"cliche similarity: S1 {s1_cliche}% vs S2 {ml.cliche_similarity}% "
                                f"(threshold {clf.stats().cliche_threshold} for {ml.embedding_model_id})")
            state["s2"] = resp
            return f"memory_hits={model.aws_telemetry.memory_hits}, k-NN {ml.cliche_similarity}% -> acd-01, note: {j.memory_callback_note[:70]}"

        def scenario3_guardrail() -> str:
            resp = invoke({"action": "JUDGE_JOKE", "judge_request": turn_request("s3-t1-heckler"), "feedback_request": None})
            model = common(resp, "DAD_JOKE_CLUB")
            j, d = model.joke_judgement, model.device_payload
            expect(j.verdict_tag == "HOOKED_OFF_STAGE" and j.total_score == 0 and j.sfx_cue == "gong", "not ejected")
            expect(j.joke_text == SCORING_RULES["redacted_joke_text"], "heckler text not redacted")
            expect(d.spotlight_color == "#DC143C" and d.stage_status == "GUARDRAIL_HOOK", "no crimson spotlight")
            expected_status = scenario_turns["s3-t1-heckler"]["expected"]["acceptable_live_guardrail_statuses"]
            expect(model.aws_telemetry.guardrail_status in expected_status, f"status {model.aws_telemetry.guardrail_status}")
            told = [text for _, text, _ in clf._sessions.get(session_id, [])]
            expect(not any("talentless" in t for t in told), "blocked heckler leaked into the k-NN index")
            return f"HOOKED_OFF_STAGE, guardrail {model.aws_telemetry.guardrail_status}, fallbacks {model.aws_telemetry.fallback_used}"

        def turn4_recovers() -> str:
            resp = invoke({"action": "JUDGE_JOKE", "judge_request": turn_request("s3-t2-three-azs"), "feedback_request": None})
            model = common(resp, "DAD_JOKE_CLUB")
            expect(model.joke_judgement.verdict_tag != "HOOKED_OFF_STAGE", "Turn 4 was ejected")
            allowed = scenario_turns["s3-t2-three-azs"]["expected"]["acceptable_live_guardrail_statuses"]
            expect(model.aws_telemetry.guardrail_status in allowed, model.aws_telemetry.guardrail_status)
            expect(model.aws_telemetry.memory_hits >= 2, f"memory_hits {model.aws_telemetry.memory_hits}")
            board = model.joke_judgement.leaderboard
            expect([e.comedian_name for e in board][:1] == ["Lambda Larry"], f"leaderboard {board}")
            return f"{model.joke_judgement.verdict_tag} {model.joke_judgement.total_score}/100, leaderboard {[(e.rank, e.comedian_name, e.best_score) for e in board]}"

        def view2_keynote() -> str:
            resp = invoke(turn_request("kn-t1-no-3am-patching", session=f"djc-smoke-keynote-{uuid.uuid4().hex}"))
            model = common(resp, "KEYNOTE_SENTIMENT_B2B")
            profile = PERSONA_PROFILES["KEYNOTE_SENTIMENT_B2B"]
            expect(model.device_payload.headline in profile["verdict_headlines"].values(), "headline not from View 2 profile")
            expect({b.display_label for b in model.device_payload.class_bars} == set(profile["class_display_labels"].values()),
                   "class bars not relabeled for View 2")
            return f"{model.device_payload.headline} | bars {[b.display_label for b in model.device_payload.class_bars][:2]}..."

        def short_session_padded() -> str:
            request = turn_request("s1-t1-lambda-ec2", session="smoke")
            request["actor_id"] = "padding-probe"
            resp = invoke(request)
            expect(len(resp["session_id"]) >= 33 and resp["session_id"].startswith("smoke"), resp["session_id"])
            again = invoke(dict(request))
            expect(again["session_id"] == resp["session_id"], "padding is not deterministic")
            return f"'smoke' -> {resp['session_id']} ({len(resp['session_id'])} chars, deterministic)"

        def other_endpoints() -> str:
            scen = client.get("/scenarios").json()
            expect(len(scen["demo_scenarios"]) == 3 and "keynote_sample" in scen, "/scenarios incomplete")
            board = client.get("/leaderboard", params={"session_id": session_id}).json()
            entries = [LeaderboardEntry.model_validate(e) for e in board]
            expect(entries and entries[0].comedian_name == "Lambda Larry", f"/leaderboard {board}")
            latest = client.get("/telemetry/latest")
            expect(latest.status_code == 200, f"/telemetry/latest -> {latest.status_code}")
            AgentInvocationResponse.model_validate(latest.json())
            MlStatsResponse.model_validate(client.get("/ml/stats").json())
            bad = client.post("/invocations", json={"joke_text": "missing fields"}, headers=AUTH)
            expect(bad.status_code == 422 and bad.json()["error_code"] == "INVALID_REQUEST", f"bad body -> {bad.status_code}")
            for route in ("/invocations", "/ml/feedback"):
                for headers in ({}, {"x-stage-key": "wrong-key"}):
                    denied = client.post(route, json={}, headers=headers)
                    expect(denied.status_code == 401 and denied.json()["error_code"] == "UNAUTHORIZED", f"{route} without the stage key -> {denied.status_code}")
            return "/scenarios, /leaderboard, /telemetry/latest, /ml/stats valid; malformed body -> 422; writes without the stage key -> 401"

        def agentcore_entrypoint() -> str:
            import app as agentcore_app

            session = f"djc-smoke-agentcore-{uuid.uuid4().hex}"
            judged = agentcore_app.invoke(
                {"action": "JUDGE_JOKE", "judge_request": turn_request("s1-t1-lambda-ec2", session), "feedback_request": None}
            )
            model = AgentInvocationResponse.model_validate(judged)
            expect("AGENTCORE_RUNTIME" in model.aws_telemetry.aws_services_used, "AGENTCORE_RUNTIME not reported")
            j = model.joke_judgement
            fb = agentcore_app.invoke({
                "action": "ONLINE_FEEDBACK", "judge_request": None,
                "feedback_request": {"session_id": session, "joke_id": j.joke_id, "joke_text": j.joke_text,
                                     "confirmed_label": "AWS_CLOUD_DAD_JOKE", "crowd_vote": "DAD_APPROVED",
                                     "comedian_name": j.comedian_name},
            })
            OnlineFeedbackResponse.model_validate(fb)
            err = agentcore_app.invoke({"action": "JUDGE_JOKE", "judge_request": None, "feedback_request": None})
            expect(err.get("error_code") == "INVALID_REQUEST", f"invalid envelope -> {err}")
            expect(isinstance(agentcore_app.app, agentcore_app.BedrockAgentCoreApp), "app is not a BedrockAgentCoreApp")
            return "BedrockAgentCoreApp entrypoint: JUDGE_JOKE + ONLINE_FEEDBACK valid; bad envelope -> ErrorResponse"

        def failure_net() -> str:
            original = engine._judge_live

            def boom(*_: Any, **__: Any) -> Any:
                raise RuntimeError("simulated crash")

            engine._judge_live = boom
            try:
                resp = invoke({"action": "JUDGE_JOKE", "judge_request": turn_request("s1-t1-lambda-ec2", f"djc-smoke-crash-{uuid.uuid4().hex}"), "feedback_request": None})
            finally:
                engine._judge_live = original
            model = AgentInvocationResponse.model_validate(resp)
            expect("RUNTIME_FIXTURE" in model.aws_telemetry.fallback_used, "crash did not produce a stage-safe replay")
            return f"simulated crash -> 200 stage-safe replay ({model.joke_judgement.verdict_tag}, RUNTIME_FIXTURE)"

        report.check("View 1 Turn 1 (Scenario 1) via /invocations", view1_turn1)
        report.check("tool 4: Fire TV broadcast to mcp-server", firetv_dispatch)
        report.check("POST /ml/feedback online centroid update", online_feedback)
        report.check("Turn 2 recalls Turn 1 (memory + k-NN cliche)", turn2_memory_and_cliche)
        report.check("Scenario 3 heckler -> HOOKED_OFF_STAGE", scenario3_guardrail)
        report.check("Turn 4 succeeds after the ejection", turn4_recovers)
        report.check("View 2 keynote (KEYNOTE_SENTIMENT_B2B)", view2_keynote)
        report.check("short session_id padded to >= 33 chars", short_session_padded)
        report.check("other endpoints + 422 handling", other_endpoints)
        report.check("AgentCore Runtime entrypoint (app.py)", agentcore_entrypoint)
        report.check("unexpected failure -> stage-safe replay", failure_net)

        def demo_offline_fallback() -> str:
            # Runs last: constructing a second engine re-points the shared tool runtime.
            demo = agent_module.ComedyJudgeAgent(replace(Settings.from_env(), demo_offline_fallback=True))
            out = []
            for sid in ("s1-t1-lambda-ec2", "s3-t1-heckler"):
                resp = demo.judge(turn_request(sid, f"djc-smoke-demo-{uuid.uuid4().hex}"))
                expect("RUNTIME_FIXTURE" in resp.aws_telemetry.fallback_used, "replay not flagged RUNTIME_FIXTURE")
                expect(resp.aws_telemetry.embedding_model_id == "fixture.stage-safe-replay", "replay model id")
                fixture = scenario_turns[sid]["expected"]["fixture_verdict_tag"]
                expect(resp.joke_judgement.verdict_tag == fixture, f"{sid}: {resp.joke_judgement.verdict_tag} != {fixture}")
                out.append(f"{sid}->{resp.joke_judgement.verdict_tag}")
            return "DEMO_OFFLINE_FALLBACK replays seed fixtures: " + ", ".join(out)

        report.check("DEMO_OFFLINE_FALLBACK=true replay", demo_offline_fallback)

    stub.shutdown()
    if not args.live:
        report.notes.append(f"local projection threshold {SCORING_RULES['ml']['cliche_threshold_by_embedding_model'][LOCAL_MODEL_ID]}")
    return 0 if report.print() else 1


if __name__ == "__main__":
    sys.exit(main())
