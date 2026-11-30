"""Comedy memory: AgentCore Memory session managers + an eventual-consistency-proof turn mirror.

Stage reads (memory hits, repeated themes, callbacks, leaderboard) come only from the
synchronous in-memory mirror, optionally written through to DynamoDB, so a Turn-2 callback
never depends on AgentCore Memory `ListEvents` catching up. AgentCore Memory persists the
Claude agent's conversation (via AgentCoreMemorySessionManager) for real cross-turn context.
"""

import hashlib
import logging
import re
import threading
import time
from collections import OrderedDict
from dataclasses import asdict, dataclass
from typing import Any

import boto3

from config import Settings
from contract_bridge import SESSION_ID_MIN_LENGTH, LeaderboardEntry, SCORING_RULES
from ml.embeddings import BEDROCK_CLIENT_CONFIG

log = logging.getLogger("djc.memory")

_INVALID = re.compile(r"[^A-Za-z0-9_-]+")
MAX_SESSION_ID_LENGTH = 256
MAX_CACHED_MANAGERS = 64


def normalize_session_id(raw: str | None) -> str:
    """Sanitize to the contract pattern and pad deterministically to >= 33 characters."""
    base = _INVALID.sub("-", (raw or "").strip()).strip("-_") or "djc-session"
    if not base[0].isalnum():
        base = "s" + base
    base = base[:MAX_SESSION_ID_LENGTH]
    if len(base) >= SESSION_ID_MIN_LENGTH:
        return base
    digest = hashlib.sha256(base.encode("utf-8")).hexdigest()
    padded = f"{base}-{digest}"
    return padded[: max(SESSION_ID_MIN_LENGTH, len(base) + 9)]


@dataclass(frozen=True)
class TurnRecord:
    session_id: str
    actor_id: str
    comedian_name: str
    persona_mode: str
    joke_id: str
    joke_text: str
    predicted_class: str
    total_score: int
    dad_joke_probability: float
    verdict_tag: str
    recorded_at_ms: int


class TurnMemory:
    """Synchronous turn mirror (in-memory + optional DynamoDB) plus AgentCore Memory wiring."""

    def __init__(self, settings: Settings, dynamodb_table: Any | None = None) -> None:
        self.settings = settings
        self._lock = threading.RLock()
        self._turns: dict[str, list[TurnRecord]] = {}
        self._table = dynamodb_table
        self._managers: OrderedDict[tuple[str, str], Any] = OrderedDict()
        self._memory_failed = False
        self.latest_session_id: str | None = None
        self.dynamodb_writes = 0

    # ------------------------------------------------------------------ provider status

    @property
    def agentcore_memory_enabled(self) -> bool:
        return bool(self.settings.memory_id) and self.settings.aws_calls_allowed and not self._memory_failed

    @property
    def dynamodb_enabled(self) -> bool:
        return bool(self.settings.table_name) and self.settings.aws_calls_allowed

    @property
    def memory_provider(self) -> str:
        if self.agentcore_memory_enabled:
            return "AGENTCORE_MEMORY"
        if self.dynamodb_enabled:
            return "DYNAMODB_MIRROR"
        return "LOCAL_MIRROR"

    def fallback_codes(self) -> list[str]:
        return [] if self.agentcore_memory_enabled else ["MEMORY_LOCAL_MIRROR"]

    # ------------------------------------------------------------------ AgentCore Memory

    def session_manager(self, session_id: str, actor_id: str, persona_mode: str) -> Any | None:
        """One AgentCoreMemorySessionManager per Claude agent, or None (local mirror only)."""
        if not self.agentcore_memory_enabled:
            return None
        key = (session_id, actor_id, persona_mode)
        with self._lock:
            if key in self._managers:
                self._managers.move_to_end(key)
                return self._managers[key]
            try:
                from bedrock_agentcore.memory.integrations.strands.config import AgentCoreMemoryConfig
                from bedrock_agentcore.memory.integrations.strands.session_manager import AgentCoreMemorySessionManager

                config = AgentCoreMemoryConfig(
                    memory_id=self.settings.memory_id, session_id=normalize_session_id(session_id), actor_id=actor_id
                )
                manager = AgentCoreMemorySessionManager(
                    config, region_name=self.settings.aws_region, boto_client_config=BEDROCK_CLIENT_CONFIG
                )
            except Exception as exc:  # noqa: BLE001 - never block the show on memory
                log.warning("AgentCore Memory unavailable, using local mirror: %s", type(exc).__name__)
                self._memory_failed = True
                return None
            self._managers[key] = manager
            while len(self._managers) > MAX_CACHED_MANAGERS:
                _, old = self._managers.popitem(last=False)
                close = getattr(old, "close", None)
                if callable(close):
                    try:
                        close()
                    except Exception:  # noqa: BLE001
                        pass
            return manager

    def mark_memory_failed(self) -> None:
        self._memory_failed = True

    # ------------------------------------------------------------------ mirror

    def history(self, session_id: str, actor_id: str | None = None) -> list[TurnRecord]:
        with self._lock:
            turns = list(self._turns.get(session_id, []))
        return [t for t in turns if actor_id is None or t.actor_id == actor_id]

    def record(self, record: TurnRecord) -> bool:
        """Write synchronously to the mirror; returns True if DynamoDB was written too."""
        with self._lock:
            self._turns.setdefault(record.session_id, []).append(record)
            self.latest_session_id = record.session_id
        return self._put_dynamodb(record)

    def _put_dynamodb(self, record: TurnRecord) -> bool:
        if not self.dynamodb_enabled:
            return False
        try:
            if self._table is None:
                resource = boto3.resource("dynamodb", region_name=self.settings.aws_region, config=BEDROCK_CLIENT_CONFIG)
                self._table = resource.Table(self.settings.table_name)
            item = {k: v for k, v in asdict(record).items() if k != "dad_joke_probability"}
            item.update(
                pk=f"SESSION#{record.session_id}",
                sk=f"TURN#{record.recorded_at_ms:013d}#{record.joke_id}",
                dad_joke_probability=str(record.dad_joke_probability),
            )
            self._table.put_item(Item=item)
            self.dynamodb_writes += 1
            return True
        except Exception as exc:  # noqa: BLE001
            log.warning("DynamoDB turn mirror write failed: %s", type(exc).__name__)
            return False

    def leaderboard(self, session_id: str | None) -> list[LeaderboardEntry]:
        if not session_id:
            return []
        streak_min = SCORING_RULES["memory"]["streak_min_score"]
        stats: dict[str, dict[str, Any]] = {}
        for turn in self.history(session_id):
            row = stats.setdefault(turn.actor_id, {"name": turn.comedian_name, "scores": []})
            row["name"] = turn.comedian_name
            row["scores"].append(turn.total_score)
        rows = []
        for row in stats.values():
            scores = row["scores"]
            streak = 0
            for score in reversed(scores):
                if score < streak_min:
                    break
                streak += 1
            rows.append(
                {
                    "comedian_name": row["name"],
                    "jokes_told": len(scores),
                    "best_score": max(scores),
                    "average_score": round(sum(scores) / len(scores), 1),
                    "current_streak": streak,
                }
            )
        rows.sort(key=lambda r: (-r["best_score"], -r["average_score"], r["comedian_name"]))
        return [LeaderboardEntry(rank=i + 1, **r) for i, r in enumerate(rows[:10])]


def now_ms() -> int:
    return int(time.time() * 1000)
