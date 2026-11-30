"""Embedding providers: Nova Multimodal Embeddings -> Titan Text Embeddings v2 -> local projection.

Bedrock is called with `boto3.client("bedrock-runtime").invoke_model()` directly. LangChain's
BedrockEmbeddings is intentionally not used: it does not speak the Nova request schema.
"""

import hashlib
import json
import logging
import re
import threading
from typing import Any

import boto3
import numpy as np
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError

from config import Settings

log = logging.getLogger("djc.embeddings")

NOVA_MODEL_ID = "amazon.nova-2-multimodal-embeddings-v1:0"
TITAN_MODEL_ID = "amazon.titan-embed-text-v2:0"
LOCAL_MODEL_ID = "local.ngram-hash-projection-v1"
VECTOR_DIMENSIONS = 1024
BEDROCK_MODEL_IDS = (NOVA_MODEL_ID, TITAN_MODEL_ID)
FALLBACK_CODE_BY_MODEL = {TITAN_MODEL_ID: "EMBEDDING_TITAN_V2", LOCAL_MODEL_ID: "EMBEDDING_LOCAL_PROJECTION"}

BEDROCK_CLIENT_CONFIG = Config(connect_timeout=3, read_timeout=20, retries={"max_attempts": 2, "mode": "adaptive"})


class EmbeddingUnavailable(RuntimeError):
    """A Bedrock embedding model could not produce a vector (access, network, throttling, schema)."""

    def __init__(self, message: str, code: str = "Unavailable") -> None:
        super().__init__(message)
        self.code = code


def aws_error_code(exc: BaseException) -> str:
    """Best-effort AWS error code from an exception chain (ClientError code, botocore class, or type)."""
    current: BaseException | None = exc
    for _ in range(6):
        if current is None:
            break
        if isinstance(current, ClientError):
            return str(current.response.get("Error", {}).get("Code") or "ClientError")
        if isinstance(current, BotoCoreError):
            return type(current).__name__
        if type(current).__name__ == "ModelThrottledException":
            return "ThrottlingException"
        current = current.__cause__ or current.__context__
    return type(exc).__name__


TRANSIENT_AWS_ERRORS = frozenset(
    {
        "ThrottlingException",
        "ServiceUnavailableException",
        "ModelNotReadyException",
        "ModelTimeoutException",
        "InternalServerException",
        "EndpointConnectionError",
        "ConnectTimeoutError",
        "ReadTimeoutError",
        "ConnectionClosedError",
    }
)


def nova_request_body(text: str) -> dict[str, Any]:
    return {
        "schemaVersion": "nova-multimodal-embed-v1",
        "taskType": "SINGLE_EMBEDDING",
        "singleEmbeddingParams": {
            "embeddingPurpose": "CLASSIFICATION",
            "embeddingDimension": VECTOR_DIMENSIONS,
            "text": {"truncationMode": "END", "value": text},
        },
    }


def titan_request_body(text: str) -> dict[str, Any]:
    return {"inputText": text, "dimensions": VECTOR_DIMENSIONS, "normalize": True}


def l2_normalize(vector: np.ndarray) -> np.ndarray:
    norm = float(np.linalg.norm(vector))
    if not np.isfinite(norm) or norm == 0.0:
        raise ValueError("cannot normalize a zero or non-finite vector")
    return (vector / norm).astype(np.float32)


# ----------------------------------------------------------------------------- local projection

_TOKEN = re.compile(r"[a-z0-9]+")
_STOPWORDS = frozenset(
    "a an the and or but so to of in on at for with by from as is it its this that these those "
    "i im id ive ill you youd youre he she we they me my your our their was were be been being are am "
    "do does did not no yes if then than just would could should will can".split()
)
_AWS_LEXICON = frozenset(
    "aws amazon cloud clouds lambda ec2 s3 glacier dynamodb iam cloudwatch serverless region regions "
    "availability zone zones bedrock kinesis sqs sns vpc gateway eks ecs fargate kubernetes container "
    "containers server servers instance instances database databases partition bucket buckets reinvent "
    "uptime backup backups deploy deployment latency throughput api".split()
)


def _features(text: str) -> dict[str, float]:
    lowered = text.lower().replace("'", "").replace("\u2019", "")
    tokens = _TOKEN.findall(lowered)
    content = [t for t in tokens if t not in _STOPWORDS] or tokens
    feats: dict[str, float] = {}

    def add(name: str, weight: float) -> None:
        feats[name] = feats.get(name, 0.0) + weight

    for token in content:
        add("w:" + token, 1.0)
        padded = f"<{token}>"
        for i in range(len(padded) - 2):
            add("c:" + padded[i:i + 3], 0.25)
    for left, right in zip(content, content[1:]):
        add(f"b:{left}_{right}", 0.8)
    aws_hits = sum(token in _AWS_LEXICON for token in tokens)
    if aws_hits:
        add("x:aws-domain", 1.5 * min(aws_hits, 3))
    if "?" in text:
        add("x:question-answer", 1.0)
    if not feats:
        add("x:empty", 1.0)
    return feats


def local_projection(text: str) -> np.ndarray:
    """Deterministic 1024-dim signed feature-hashing projection (blake2b, never the salted hash())."""
    vector = np.zeros(VECTOR_DIMENSIONS, dtype=np.float64)
    for feature, weight in _features(text).items():
        h = int.from_bytes(hashlib.blake2b(feature.encode("utf-8"), digest_size=8).digest(), "little")
        sign = 1.0 if (h >> 63) & 1 else -1.0
        vector[h % VECTOR_DIMENSIONS] += sign * weight
    return l2_normalize(vector)


# ----------------------------------------------------------------------------- client


class EmbeddingClient:
    """Produces L2-normalized float32 vectors of shape (1024,) for a given embedding model."""

    def __init__(self, settings: Settings, bedrock_client: Any | None = None) -> None:
        self._settings = settings
        self._client = bedrock_client
        self._lock = threading.Lock()
        self.bedrock_calls = 0

    @property
    def chain(self) -> tuple[str, ...]:
        if not self._settings.aws_calls_allowed:
            return (LOCAL_MODEL_ID,)
        return (NOVA_MODEL_ID, TITAN_MODEL_ID, LOCAL_MODEL_ID)

    def _bedrock(self) -> Any:
        with self._lock:
            if self._client is None:
                self._client = boto3.client(
                    "bedrock-runtime", region_name=self._settings.aws_region, config=BEDROCK_CLIENT_CONFIG
                )
            return self._client

    def embed(self, text: str, model_id: str) -> np.ndarray:
        if model_id == LOCAL_MODEL_ID:
            return local_projection(text)
        if model_id not in BEDROCK_MODEL_IDS:
            raise ValueError(f"unknown embedding model {model_id}")
        if not self._settings.aws_calls_allowed:
            raise EmbeddingUnavailable("AWS calls disabled (DJC_OFFLINE / DEMO_OFFLINE_FALLBACK)", "Offline")
        body = nova_request_body(text) if model_id == NOVA_MODEL_ID else titan_request_body(text)
        try:
            response = self._bedrock().invoke_model(
                modelId=model_id, body=json.dumps(body), contentType="application/json", accept="application/json"
            )
            self.bedrock_calls += 1
            payload = json.loads(response["body"].read())
            raw = payload["embeddings"][0]["embedding"] if model_id == NOVA_MODEL_ID else payload["embedding"]
            vector = np.asarray(raw, dtype=np.float64)
            if vector.shape != (VECTOR_DIMENSIONS,):
                raise ValueError(f"{model_id} returned shape {vector.shape}")
            return l2_normalize(vector)
        except (ClientError, BotoCoreError, KeyError, IndexError, TypeError, ValueError) as exc:
            code = aws_error_code(exc)
            log.warning("embedding model %s unavailable: %s", model_id, code)
            raise EmbeddingUnavailable(f"{model_id}: {code}", code) from exc
