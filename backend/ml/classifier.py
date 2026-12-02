"""Layer A: Amazon Bedrock embedding classifier, k-NN cliche detector and live online learning.

* Embeddings: Nova Multimodal Embeddings (CLASSIFICATION, 1024) -> Titan v2 -> local projection,
  via boto3 `invoke_model` (see ml/embeddings.py). One embedding space is active at a time.
* Classifier: cosine similarity to 5 L2-normalized class centroids -> temperature softmax.
* k-NN: max cosine over the labeled corpus plus jokes already told in the same session.
* Online learning: crowd feedback moves centroids live (EMA toward the joke, push-away on a
  wrong prediction), bumps `online_centroid_version` and persists to DynamoDB / local cache.
* Cache: corpus vectors + bootstrap centroids per model in `.ml_cache/centroids.json`,
  so warm restarts skip all 25 corpus embedding calls.
"""

import base64
import hashlib
import json
import logging
import os
import threading
import time
import uuid
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import boto3
import numpy as np

from config import Settings
from contract_bridge import (
    CORPUS,
    DAD_FAMILY_CLASSES,
    HUMOR_CLASSES,
    SCORING_RULES,
    MlStatsResponse,
    OnlineFeedbackRequest,
    OnlineFeedbackResponse,
)
from ml.embeddings import (
    BEDROCK_CLIENT_CONFIG,
    FALLBACK_CODE_BY_MODEL,
    LOCAL_MODEL_ID,
    VECTOR_DIMENSIONS,
    EmbeddingClient,
    EmbeddingUnavailable,
    l2_normalize,
)
from ml.fusion import MultimodalScore, room_acoustic_score, sanitize_model_id, score_multimodal  # noqa: F401  (re-export)

log = logging.getLogger("djc.classifier")

CACHE_FILE_NAME = "centroids.json"
CACHE_FORMAT_VERSION = 1
CLASS_INDEX = {name: i for i, name in enumerate(HUMOR_CLASSES)}
DAD_FAMILY_INDEXES = [CLASS_INDEX[name] for name in DAD_FAMILY_CLASSES]
MAX_REMEMBERED_JOKES = 512


def _b64(vector: np.ndarray) -> str:
    return base64.b64encode(np.ascontiguousarray(vector, dtype=np.float32).tobytes()).decode("ascii")


def _unb64(text: str, shape: tuple[int, ...]) -> np.ndarray:
    return np.frombuffer(base64.b64decode(text), dtype=np.float32).reshape(shape).copy()


def _corpus_fingerprint() -> str:
    canonical = json.dumps(
        [(e["example_id"], e["humor_class"], e["text"]) for e in CORPUS["examples"]], ensure_ascii=False
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def softmax(logits: np.ndarray) -> np.ndarray:
    shifted = logits - np.max(logits)
    exp = np.exp(shifted)
    return exp / exp.sum()


@dataclass(frozen=True)
class Neighbor:
    text: str
    similarity: float  # cosine, -1..1
    source: str        # corpus example_id or "session:<joke_id>"


@dataclass(frozen=True)
class ClassificationCore:
    """Everything Layer A knows about one joke. `vector` never leaves the backend."""

    classification_id: str
    vector: np.ndarray
    embedding_model_id: str
    class_probabilities: dict[str, float]
    centroid_cosines: dict[str, float]
    predicted_class: str
    dad_joke_probability: float
    cliche_similarity: float
    nearest_known_joke: str
    is_cliche_repeat: bool
    neighbors: tuple[Neighbor, ...]
    online_centroid_version: int
    fallback_used: tuple[str, ...]
    latency_ms: int
    used_bedrock: bool
    bedrock_errors: tuple[str, ...] = ()

    def summary(self) -> dict[str, Any]:
        return {
            "classification_id": self.classification_id,
            "embedding_model_id": self.embedding_model_id,
            "vector_dimensions": int(self.vector.shape[0]),
            "class_probabilities": self.class_probabilities,
            "centroid_cosines": self.centroid_cosines,
            "predicted_class": self.predicted_class,
            "dad_joke_probability": self.dad_joke_probability,
            "cliche_similarity": self.cliche_similarity,
            "nearest_known_joke": self.nearest_known_joke,
            "is_cliche_repeat": self.is_cliche_repeat,
            "top_neighbors": [
                {"text": n.text, "cosine": round(n.similarity, 4), "source": n.source} for n in self.neighbors
            ],
            "online_centroid_version": self.online_centroid_version,
            "fallback_used": list(self.fallback_used),
            "bedrock_errors": list(self.bedrock_errors),
            "latency_ms": self.latency_ms,
        }


@dataclass
class _ModelSpace:
    model_id: str
    corpus_vectors: np.ndarray          # (25, 1024)
    bootstrap_centroids: np.ndarray     # (5, 1024)
    centroids: np.ndarray               # (5, 1024), online-adapted
    online_version: int = 0
    feedback_events: int = 0
    live_bank: list[dict[str, Any]] = field(default_factory=list)


class CentroidStore:
    """Local JSON cache (always) + DynamoDB online-state mirror (when DJC_TABLE_NAME is set)."""

    def __init__(self, settings: Settings, dynamodb_table: Any | None = None) -> None:
        self._settings = settings
        self._path = Path(settings.ml_cache_dir) / CACHE_FILE_NAME
        self._table = dynamodb_table
        self._lock = threading.Lock()

    @property
    def path(self) -> Path:
        return self._path

    def load(self) -> dict[str, Any]:
        try:
            data = json.loads(self._path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return {}
        if data.get("cache_format") != CACHE_FORMAT_VERSION or data.get("corpus_sha256") != _corpus_fingerprint():
            return {}
        return data

    def save(self, data: dict[str, Any]) -> None:
        with self._lock:
            self._path.parent.mkdir(parents=True, exist_ok=True)
            tmp = self._path.with_suffix(".tmp")
            tmp.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
            os.replace(tmp, self._path)

    def _dynamo(self) -> Any | None:
        if not (self._settings.table_name and self._settings.aws_calls_allowed):
            return None
        if self._table is None:
            resource = boto3.resource("dynamodb", region_name=self._settings.aws_region, config=BEDROCK_CLIENT_CONFIG)
            self._table = resource.Table(self._settings.table_name)
        return self._table

    def put_online_state(self, space: _ModelSpace) -> bool:
        table = self._dynamo()
        if table is None:
            return False
        try:
            table.put_item(
                Item={
                    "pk": "ML#ONLINE_CENTROIDS",
                    "sk": "MODEL#" + sanitize_model_id(space.model_id),
                    "model_id": space.model_id,
                    "online_version": space.online_version,
                    "feedback_events": space.feedback_events,
                    "centroids_b64": _b64(space.centroids),
                    "updated_at": datetime.now(timezone.utc).isoformat(),
                }
            )
            return True
        except Exception as exc:  # noqa: BLE001 - persistence must never break the show
            log.warning("DynamoDB centroid snapshot failed: %s", type(exc).__name__)
            return False

    def get_online_state(self, model_id: str) -> dict[str, Any] | None:
        table = self._dynamo()
        if table is None:
            return None
        try:
            item = table.get_item(
                Key={"pk": "ML#ONLINE_CENTROIDS", "sk": "MODEL#" + sanitize_model_id(model_id)}, ConsistentRead=True
            ).get("Item")
            return item or None
        except Exception as exc:  # noqa: BLE001
            log.warning("DynamoDB centroid restore failed: %s", type(exc).__name__)
            return None


class DadJokeClassifier:
    """Thread-safe Bedrock embedding classifier with k-NN cliche detection and online learning."""

    def __init__(
        self,
        settings: Settings,
        embedding_client: EmbeddingClient | None = None,
        store: CentroidStore | None = None,
    ) -> None:
        self.settings = settings
        self.embeddings = embedding_client or EmbeddingClient(settings)
        self.store = store or CentroidStore(settings)
        self._rules = SCORING_RULES["ml"]
        self._lock = threading.RLock()
        self._examples = CORPUS["examples"]
        self._labels = np.array([CLASS_INDEX[e["humor_class"]] for e in self._examples])
        self._cache = self.store.load()
        self._space: _ModelSpace | None = None
        self._sessions: dict[str, list[tuple[str, str, np.ndarray]]] = {}
        self._remembered: OrderedDict[str, tuple[str, np.ndarray, str]] = OrderedDict()
        self._recent: OrderedDict[str, ClassificationCore] = OrderedDict()
        self.last_feedback: OnlineFeedbackResponse | None = None
        self.warm_start_ms: float | None = None

    # ------------------------------------------------------------------ embedding spaces

    @property
    def active_model_id(self) -> str:
        return self._space.model_id if self._space else self.embeddings.chain[0]

    def ensure_ready(self) -> None:
        """Activate the first usable embedding space in chain order (Nova -> Titan -> local).

        The cache only speeds up the model that is chosen: a cached fallback space (for example
        from an offline run) never shadows the primary Nova model when Bedrock is reachable.
        """
        with self._lock:
            if self._space is not None:
                return
            started = time.perf_counter()
            self._activate_from(0)
            self.warm_start_ms = (time.perf_counter() - started) * 1000
            log.info("ML space %s ready in %.1f ms", self.active_model_id, self.warm_start_ms)

    def _space_from_cache(self, model_id: str, entry: dict[str, Any]) -> _ModelSpace:
        n = len(self._examples)
        corpus = _unb64(entry["corpus_vectors_b64"], (n, VECTOR_DIMENSIONS))
        bootstrap = _unb64(entry["bootstrap_centroids_b64"], (len(HUMOR_CLASSES), VECTOR_DIMENSIONS))
        space = _ModelSpace(model_id, corpus, bootstrap, bootstrap.copy())
        online = entry.get("online")
        if online:
            space.centroids = _unb64(online["centroids_b64"], bootstrap.shape)
            space.online_version = int(online.get("version", 0))
            space.feedback_events = int(online.get("feedback_events", 0))
            space.live_bank = [
                {**item, "vector": _unb64(item["vector_b64"], (VECTOR_DIMENSIONS,))}
                for item in online.get("live_bank", [])
            ]
        remote = self.store.get_online_state(model_id)
        if remote and int(remote.get("online_version", 0)) > space.online_version:
            space.centroids = _unb64(remote["centroids_b64"], bootstrap.shape)
            space.online_version = int(remote["online_version"])
            space.feedback_events = int(remote.get("feedback_events", space.feedback_events))
        return space

    def _activate_from(self, start_index: int, errors: list[str] | None = None) -> None:
        chain = self.embeddings.chain
        for model_id in chain[start_index:]:
            cached = self._cache.get("models", {}).get(model_id)
            if cached:
                self._space = self._space_from_cache(model_id, cached)
                return
            try:
                corpus = self._embed_corpus(model_id)
            except EmbeddingUnavailable as exc:
                if errors is not None:
                    errors.append(exc.code)
                continue
            centroids = np.stack(
                [l2_normalize(corpus[self._labels == k].mean(axis=0)) for k in range(len(HUMOR_CLASSES))]
            )
            self._space = _ModelSpace(model_id, corpus, centroids, centroids.copy())
            # A fresh host (new AgentCore microVM, new instance) keeps what the crowd already taught.
            remote = self.store.get_online_state(model_id)
            if remote and int(remote.get("online_version", 0)) > 0:
                self._space.centroids = _unb64(remote["centroids_b64"], centroids.shape)
                self._space.online_version = int(remote["online_version"])
                self._space.feedback_events = int(remote.get("feedback_events", 0))
            self._persist_cache()
            log.info("ML space %s bootstrapped from %d corpus examples", model_id, len(self._examples))
            return
        raise RuntimeError("no embedding model available (the local projection should never fail)")

    def _embed_corpus(self, model_id: str) -> np.ndarray:
        texts = [e["text"] for e in self._examples]
        if model_id == LOCAL_MODEL_ID:
            return np.stack([self.embeddings.embed(t, model_id) for t in texts])
        with ThreadPoolExecutor(max_workers=8) as pool:
            return np.stack(list(pool.map(lambda t: self.embeddings.embed(t, model_id), texts)))

    def _fallback_codes(self, model_id: str) -> tuple[str, ...]:
        code = FALLBACK_CODE_BY_MODEL.get(model_id)
        return (code,) if code else ()

    def _embed_query(self, text: str, errors: list[str]) -> np.ndarray:
        """Embed with the active space; on failure, fall down the chain and rebuild the space.

        The switch is sticky for the process: one embedding space is active at a time, so
        centroids, the k-NN index and the query vector are always comparable.
        """
        chain = self.embeddings.chain
        while True:
            model_id = self.active_model_id
            try:
                return self.embeddings.embed(text, model_id)
            except EmbeddingUnavailable as exc:
                errors.append(exc.code)
                next_index = chain.index(model_id) + 1 if model_id in chain else 0
                log.warning("switching embedding space away from %s (%s)", model_id, exc.code)
                self._activate_from(next_index, errors)
                self._sessions.clear()  # old-space session vectors are not comparable
                self._remembered.clear()

    # ------------------------------------------------------------------ classification

    def classify(self, joke_text: str, session_id: str | None = None) -> ClassificationCore:
        started = time.perf_counter()
        with self._lock:
            self.ensure_ready()
            errors: list[str] = []
            vector = self._embed_query(joke_text, errors)
            space = self._space
            assert space is not None
            cosines = space.centroids @ vector
            probs = softmax(cosines / self._rules["softmax_temperature"])
            class_probabilities = {name: round(float(probs[i]), 6) for i, name in enumerate(HUMOR_CLASSES)}
            predicted = HUMOR_CLASSES[int(np.argmax(probs))]
            dad_probability = round(100.0 * float(probs[DAD_FAMILY_INDEXES].sum()), 1)

            index_texts = [e["text"] for e in self._examples]
            index_sources = [e["example_id"] for e in self._examples]
            index_vectors = [space.corpus_vectors]
            for joke_id, text, vec in self._sessions.get(session_id or "", []):
                index_texts.append(text)
                index_sources.append(f"session:{joke_id}")
                index_vectors.append(vec[None, :])
            sims = np.vstack(index_vectors) @ vector
            top = np.argsort(-sims)[: self._rules["knn_k"]]
            neighbors = tuple(Neighbor(index_texts[i], float(sims[i]), index_sources[i]) for i in top)
            # float32 dot products of unit vectors can land a hair above 1.0; the contract range is 0-100.
            cliche = round(100.0 * min(1.0, max(0.0, float(sims[top[0]]))), 1)
            threshold = self._threshold(space.model_id)
            core = ClassificationCore(
                classification_id=uuid.uuid4().hex,
                vector=vector,
                embedding_model_id=space.model_id,
                class_probabilities=class_probabilities,
                centroid_cosines={name: round(float(cosines[i]), 4) for i, name in enumerate(HUMOR_CLASSES)},
                predicted_class=predicted,
                dad_joke_probability=dad_probability,
                cliche_similarity=cliche,
                nearest_known_joke=neighbors[0].text[:400],
                is_cliche_repeat=cliche >= threshold,
                neighbors=neighbors,
                online_centroid_version=space.online_version,
                fallback_used=self._fallback_codes(space.model_id),
                latency_ms=int((time.perf_counter() - started) * 1000),
                used_bedrock=space.model_id != LOCAL_MODEL_ID,
                bedrock_errors=tuple(e for e in errors if e != "Offline"),
            )
            self._recent[core.classification_id] = core
            while len(self._recent) > 64:
                self._recent.popitem(last=False)
            return core

    def _threshold(self, model_id: str) -> float:
        return float(self._rules["cliche_threshold_by_embedding_model"][model_id])

    def core_by_id(self, classification_id: str) -> ClassificationCore | None:
        with self._lock:
            return self._recent.get(classification_id)

    def remember(self, session_id: str, joke_id: str, joke_text: str, core: ClassificationCore) -> None:
        """Add a told (non-blocked) joke to the session k-NN index and the feedback lookup."""
        with self._lock:
            if core.embedding_model_id != self.active_model_id:
                return
            self._sessions.setdefault(session_id, []).append((joke_id, joke_text, core.vector))
            self._remembered[joke_id] = (joke_text, core.vector, core.predicted_class)
            while len(self._remembered) > MAX_REMEMBERED_JOKES:
                self._remembered.popitem(last=False)

    # ------------------------------------------------------------------ online learning

    def centroid(self, humor_class: str) -> np.ndarray:
        with self._lock:
            self.ensure_ready()
            assert self._space is not None
            return self._space.centroids[CLASS_INDEX[humor_class]].copy()

    def update_online_centroid(self, request: OnlineFeedbackRequest) -> OnlineFeedbackResponse:
        with self._lock:
            self.ensure_ready()
            remembered = self._remembered.get(request.joke_id)
            if remembered is not None:
                _, vector, predicted = remembered
            else:
                core = self.classify(request.joke_text)
                vector, predicted = core.vector, core.predicted_class
            space = self._space
            assert space is not None
            target = CLASS_INDEX[request.confirmed_label]
            eta = self._rules["online_learning_rate"]
            old = space.centroids[target].copy()
            space.centroids[target] = l2_normalize((1 - eta) * old + eta * vector)
            if predicted != request.confirmed_label:
                wrong = CLASS_INDEX[predicted]
                push = self._rules["online_push_away_rate"]
                space.centroids[wrong] = l2_normalize(space.centroids[wrong] - push * vector)
            space.online_version += 1
            space.feedback_events += 1
            space.live_bank.append(
                {
                    "joke_id": request.joke_id,
                    "label": request.confirmed_label,
                    "crowd_vote": request.crowd_vote,
                    "text": request.joke_text[:400],
                    "vector": vector.copy(),
                }
            )
            shift = float(np.clip(1.0 - float(old @ space.centroids[target]), 0.0, 2.0))
            fallback = list(self._fallback_codes(space.model_id))
            self._persist_cache()
            if not self.store.put_online_state(space):
                fallback.append("CENTROID_SNAPSHOT_LOCAL")
            response = OnlineFeedbackResponse(
                joke_id=request.joke_id,
                crowd_vote=request.crowd_vote,
                updated_class=request.confirmed_label,
                online_centroid_version=space.online_version,
                centroid_shift=round(shift, 6),
                embedding_model_id=space.model_id,
                fallback_used=list(dict.fromkeys(fallback)),
            )
            self.last_feedback = response
            return response

    # ------------------------------------------------------------------ persistence + stats

    def _persist_cache(self) -> None:
        models = self._cache.setdefault("models", {})
        space = self._space
        if space is not None:
            entry = models.setdefault(space.model_id, {})
            entry["corpus_vectors_b64"] = _b64(space.corpus_vectors)
            entry["bootstrap_centroids_b64"] = _b64(space.bootstrap_centroids)
            if space.online_version:
                entry["online"] = {
                    "version": space.online_version,
                    "feedback_events": space.feedback_events,
                    "centroids_b64": _b64(space.centroids),
                    "live_bank": [
                        {k: v for k, v in item.items() if k != "vector"} | {"vector_b64": _b64(item["vector"])}
                        for item in space.live_bank[-200:]
                    ],
                }
        self._cache["cache_format"] = CACHE_FORMAT_VERSION
        self._cache["corpus_sha256"] = _corpus_fingerprint()
        self._cache["vector_dimensions"] = VECTOR_DIMENSIONS
        try:
            self.store.save(self._cache)
        except OSError as exc:
            log.warning("could not write ML cache %s: %s", self.store.path, exc)

    def stats(self) -> MlStatsResponse:
        with self._lock:
            self.ensure_ready()
            space = self._space
            assert space is not None
            return MlStatsResponse(
                embedding_model_id=space.model_id,
                vector_dimensions=VECTOR_DIMENSIONS,
                online_centroid_version=space.online_version,
                corpus_examples=len(self._examples),
                live_vector_bank_size=len(space.live_bank),
                feedback_events=space.feedback_events,
                softmax_temperature=float(self._rules["softmax_temperature"]),
                cliche_threshold=self._threshold(space.model_id),
                last_feedback=self.last_feedback,
            )


_INSTANCE: DadJokeClassifier | None = None
_INSTANCE_LOCK = threading.Lock()


def get_classifier(settings: Settings | None = None) -> DadJokeClassifier:
    global _INSTANCE
    with _INSTANCE_LOCK:
        if _INSTANCE is None:
            _INSTANCE = DadJokeClassifier(settings or Settings.from_env())
        return _INSTANCE


if __name__ == "__main__":
    import sys

    if "--offline" in sys.argv:
        os.environ["DJC_OFFLINE"] = "1"
    clf = DadJokeClassifier(Settings.from_env())
    texts = [a for a in sys.argv[1:] if not a.startswith("--")] or [
        "Why did the Lambda function break up with the EC2 instance? It wanted a relationship with no long-term commitment."
    ]
    for text in texts:
        result = clf.classify(text, session_id="cli-session")
        print(json.dumps(result.summary(), indent=2))
