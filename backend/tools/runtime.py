"""Shared components the Strands tools operate on (set once by the agent at startup)."""

from dataclasses import dataclass, field
from typing import Any

from config import Settings
from memory.session import TurnMemory
from ml.classifier import DadJokeClassifier


@dataclass
class ToolRuntime:
    settings: Settings
    classifier: DadJokeClassifier
    memory: TurnMemory
    last_dispatch: dict[str, Any] = field(default_factory=dict)


_RUNTIME: ToolRuntime | None = None


def set_runtime(runtime: ToolRuntime) -> None:
    global _RUNTIME
    _RUNTIME = runtime


def get_runtime() -> ToolRuntime:
    if _RUNTIME is None:
        raise RuntimeError("tool runtime not initialized; construct agent.ComedyJudgeAgent first")
    return _RUNTIME
