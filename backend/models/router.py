"""Multi-model router on the Bedrock Converse API via Strands `BedrockModel`.

* Nova 2 Lite (`us.amazon.nova-2-lite-v1:0`): fast pun dissection + text wit, with the Bedrock
  Guardrail attached when BEDROCK_GUARDRAIL_ID is set (`guardrail_redact_input=True`). A fresh
  agent per turn keeps every joke isolated, so a blocked heckler can never poison the next turn.
* Claude Sonnet 4.6 (`us.anthropic.claude-sonnet-4-6`): roast / keynote insight, ML rationale,
  upgraded punchline and memory callback. One agent per (session, comedian, persona), persisted
  through AgentCore Memory when AGENTCORE_MEMORY_ID is set.

Every call uses structured output (forced tool use), so no prose is parsed. Any failure returns
an outcome with a fallback code instead of raising, so the HTTP layer never sees a 500.
"""

import logging
import threading
import time
from collections import OrderedDict
from dataclasses import dataclass, field
from typing import Any

from botocore.config import Config
from strands import Agent
from strands.agent.conversation_manager import SlidingWindowConversationManager
from strands.models import BedrockModel

from config import Settings
from contract_bridge import SCORING_RULES
from memory.session import TurnMemory
from ml.embeddings import aws_error_code
from models.guardrail_policy import LocalGuardrailPolicy
from models.prompts import NOVA_SYSTEM_PROMPT, claude_system_prompt, claude_user_prompt, nova_user_prompt
from models.schemas import PunDissection, RoastOutput

log = logging.getLogger("djc.router")

ROUTING = SCORING_RULES["routing"]
NOVA_LITE_MODEL_ID = ROUTING["nova_lite_model_id"]
CLAUDE_MODEL_ID = ROUTING["claude_model_id"]
REDACTED_MARKER = SCORING_RULES["redacted_joke_text"]
MODEL_CLIENT_CONFIG = Config(connect_timeout=3, read_timeout=30, retries={"max_attempts": 2, "mode": "adaptive"})
MAX_CACHED_AGENTS = 64


@dataclass
class NovaOutcome:
    dissection: PunDissection | None
    guardrail_status: str
    blocked: bool
    blocked_by_local_policy: bool
    model_called: bool
    guardrail_attached: bool
    fallback_used: list[str] = field(default_factory=list)
    latency_ms: int = 0
    error: str | None = None
    error_code: str | None = None
    matched_terms: tuple[str, ...] = ()


@dataclass
class ClaudeOutcome:
    output: RoastOutput | None
    model_called: bool
    used_agentcore_memory: bool
    fallback_used: list[str] = field(default_factory=list)
    latency_ms: int = 0
    error: str | None = None
    error_code: str | None = None


def _text_of(message: dict[str, Any]) -> str:
    return " ".join(block.get("text", "") for block in message.get("content", []) if isinstance(block, dict))


class _AgentCache:
    """LRU of Strands agents with one lock each (a Strands agent rejects concurrent invocations)."""

    def __init__(self) -> None:
        self._items: OrderedDict[Any, tuple[Agent, threading.Lock]] = OrderedDict()
        self._lock = threading.Lock()

    def get(self, key: Any, factory: Any) -> tuple[Agent, threading.Lock]:
        with self._lock:
            if key in self._items:
                self._items.move_to_end(key)
                return self._items[key]
            item = (factory(), threading.Lock())
            self._items[key] = item
            while len(self._items) > MAX_CACHED_AGENTS:
                self._items.popitem(last=False)
            return item


class ModelRouter:
    def __init__(self, settings: Settings, memory: TurnMemory) -> None:
        self.settings = settings
        self.memory = memory
        self.local_policy = LocalGuardrailPolicy()
        self._claude_agents = _AgentCache()
        self._models_lock = threading.Lock()
        self._nova: BedrockModel | None = None
        self._claude: BedrockModel | None = None
        self._guardrail_broken = False

    # ------------------------------------------------------------------ shared Bedrock models

    @property
    def guardrail_configured(self) -> bool:
        return bool(self.settings.guardrail_id) and self.settings.aws_calls_allowed and not self._guardrail_broken

    @property
    def _status_without_cloud(self) -> str:
        return "ERROR" if self.settings.guardrail_id and self._guardrail_broken else "NOT_CONFIGURED"

    def _disable_broken_guardrail(self, error: str) -> None:
        log.error("Bedrock Guardrail %s v%s rejected (%s); local policy mirror is the bouncer from now on",
                  self.settings.guardrail_id, self.settings.guardrail_version, error[:120])
        with self._models_lock:
            self._guardrail_broken = True
            self._nova = None  # rebuilt without the guardrail on next use

    def nova_model(self) -> BedrockModel:
        with self._models_lock:
            if self._nova is None:
                config: dict[str, Any] = {
                    "model_id": NOVA_LITE_MODEL_ID,
                    "max_tokens": ROUTING["nova_lite_max_tokens"],
                    "temperature": 0.2,
                }
                if self.guardrail_configured:
                    config.update(
                        guardrail_id=self.settings.guardrail_id,
                        guardrail_version=self.settings.guardrail_version,
                        guardrail_trace="enabled",
                        guardrail_redact_input=True,
                        guardrail_redact_input_message=REDACTED_MARKER,
                        guardrail_latest_message=True,
                    )
                self._nova = BedrockModel(
                    region_name=self.settings.aws_region, boto_client_config=MODEL_CLIENT_CONFIG, **config
                )
            return self._nova

    def claude_model(self) -> BedrockModel:
        with self._models_lock:
            if self._claude is None:
                self._claude = BedrockModel(
                    region_name=self.settings.aws_region,
                    boto_client_config=MODEL_CLIENT_CONFIG,
                    model_id=CLAUDE_MODEL_ID,
                    max_tokens=ROUTING["claude_max_tokens"],
                    temperature=0.7,
                )
            return self._claude

    # ------------------------------------------------------------------ Nova 2 Lite

    def dissect_pun(self, session_id: str, joke_text: str, persona_mode: str) -> NovaOutcome:
        started = time.perf_counter()

        def outcome(**kwargs: Any) -> NovaOutcome:
            kwargs.setdefault("latency_ms", int((time.perf_counter() - started) * 1000))
            return NovaOutcome(**kwargs)

        def local_block(status: str, model_called: bool, attached: bool, **extra: Any) -> NovaOutcome | None:
            decision = self.local_policy.evaluate(joke_text)
            if not decision.blocked:
                return None
            return outcome(
                dissection=None, guardrail_status=status, blocked=True, blocked_by_local_policy=True,
                model_called=model_called, guardrail_attached=attached,
                fallback_used=["GUARDRAIL_LOCAL_BLOCKLIST"], matched_terms=decision.matched_terms, **extra,
            )

        cloud = self.guardrail_configured
        if not cloud:
            # No usable cloud guardrail: mirror its word policy before any model sees the text.
            blocked = local_block(self._status_without_cloud, False, False)
            if blocked:
                return blocked
        if not self.settings.aws_calls_allowed:
            return outcome(
                dissection=None, guardrail_status="NOT_CONFIGURED", blocked=False, blocked_by_local_policy=False,
                model_called=False, guardrail_attached=False, fallback_used=["NOVA_LITE_DETERMINISTIC"],
                error="AWS calls disabled",
            )

        dissection, stop_reason, error, code, redacted = self._call_nova(joke_text, persona_mode)
        if cloud and code == "ValidationException" and "guardrail" in (error or "").lower():
            # Wrong guardrail id/version: keep Nova live without it; the local mirror becomes the bouncer.
            self._disable_broken_guardrail(error or "")
            cloud = False
            blocked = local_block("ERROR", True, False, error=error, error_code=code)
            if blocked:
                return blocked
            dissection, stop_reason, error, code, redacted = self._call_nova(joke_text, persona_mode)

        if cloud and (stop_reason == "guardrail_intervened" or redacted):
            return outcome(
                dissection=None, guardrail_status="INTERVENED", blocked=True, blocked_by_local_policy=False,
                model_called=True, guardrail_attached=True,
            )
        if dissection is not None:
            return outcome(
                dissection=dissection, guardrail_status="NONE" if cloud else self._status_without_cloud, blocked=False,
                blocked_by_local_policy=False, model_called=True, guardrail_attached=cloud,
            )

        log.warning("Nova 2 Lite fallback: %s", error or stop_reason)
        status = "ERROR" if cloud else self._status_without_cloud
        if cloud:
            blocked = local_block(status, True, True, error=error, error_code=code)
            if blocked:
                return blocked
        return outcome(
            dissection=None, guardrail_status=status, blocked=False, blocked_by_local_policy=False,
            model_called=True, guardrail_attached=cloud, fallback_used=["NOVA_LITE_DETERMINISTIC"],
            error=error or f"no structured output (stop_reason={stop_reason})", error_code=code,
        )

    def _call_nova(
        self, joke_text: str, persona_mode: str
    ) -> tuple[PunDissection | None, str | None, str | None, str | None, bool]:
        """One isolated Nova 2 Lite call: (dissection, stop_reason, error, error_code, input_redacted)."""
        agent = Agent(
            model=self.nova_model(),
            system_prompt=NOVA_SYSTEM_PROMPT,
            callback_handler=None,
            retry_strategy=None,
            name="nova-pun-dissector",
        )
        stop_reason: str | None = None
        dissection: PunDissection | None = None
        error: str | None = None
        code: str | None = None
        try:
            result = agent(nova_user_prompt(joke_text, persona_mode), structured_output_model=PunDissection)
            stop_reason = result.stop_reason
            if isinstance(result.structured_output, PunDissection):
                dissection = result.structured_output
        except Exception as exc:  # noqa: BLE001 - StructuredOutputException, throttling, access, network
            code = aws_error_code(exc)
            error = f"{type(exc).__name__}: {str(exc)[:200]}"
        # With guardrail_redact_input=True, Strands rewrites the blocked user turn to our marker.
        redacted = any(m.get("role") == "user" and REDACTED_MARKER in _text_of(m) for m in agent.messages)
        return dissection, stop_reason, error, code, redacted

    # ------------------------------------------------------------------ Claude Sonnet 4.6

    def write_roast(self, session_id: str, actor_id: str, persona_mode: str, facts: dict[str, Any]) -> ClaudeOutcome:
        started = time.perf_counter()
        if not self.settings.aws_calls_allowed:
            return ClaudeOutcome(None, False, False, ["CLAUDE_SONNET_DETERMINISTIC"], 0, "AWS calls disabled")

        def factory(with_memory: bool) -> Agent:
            kwargs: dict[str, Any] = {}
            manager = self.memory.session_manager(session_id, actor_id, persona_mode) if with_memory else None
            if manager is not None:
                kwargs["session_manager"] = manager
            agent = Agent(
                model=self.claude_model(),
                system_prompt=claude_system_prompt(persona_mode),
                conversation_manager=SlidingWindowConversationManager(window_size=8),
                callback_handler=None,
                retry_strategy=None,
                name="claude-roast-writer",
                agent_id=f"claude-{persona_mode.lower().replace('_', '-')}",
                **kwargs,
            )
            agent.djc_uses_agentcore_memory = manager is not None  # type: ignore[attr-defined]
            return agent

        try:
            agent, lock = self._claude_agents.get((session_id, actor_id, persona_mode), lambda: factory(True))
        except Exception as exc:  # noqa: BLE001 - AgentCore Memory restore can fail at construction
            log.warning("Claude agent with AgentCore Memory failed (%s); continuing without it", aws_error_code(exc))
            self.memory.mark_memory_failed()
            agent, lock = self._claude_agents.get((session_id, actor_id, persona_mode, "no-memory"), lambda: factory(False))
        uses_memory = bool(getattr(agent, "djc_uses_agentcore_memory", False))

        output: RoastOutput | None = None
        error: str | None = None
        code: str | None = None
        with lock:
            try:
                result = agent(claude_user_prompt(facts), structured_output_model=RoastOutput)
                if isinstance(result.structured_output, RoastOutput):
                    output = result.structured_output
                else:
                    error = f"no structured output (stop_reason={result.stop_reason})"
            except Exception as exc:  # noqa: BLE001
                code = aws_error_code(exc)
                error = f"{type(exc).__name__}: {str(exc)[:160]}"
        latency = int((time.perf_counter() - started) * 1000)
        if output is None:
            log.warning("Claude Sonnet 4.6 fallback: %s", error)
            return ClaudeOutcome(None, True, uses_memory, ["CLAUDE_SONNET_DETERMINISTIC"], latency, error, code)
        return ClaudeOutcome(output, True, uses_memory, [], latency)
