"""Local mirror of the Bedrock Guardrail word policy (GUARDRAIL_LOCAL_BLOCKLIST).

Used before the cloud guardrail is provisioned, while offline, or when the guardrail call fails,
so Scenario 3 ejects the heckler deterministically on any laptop. The cloud guardrail is always
authoritative when it is configured and reachable.
"""

import re
from dataclasses import dataclass

from contract_bridge import SEED


@dataclass(frozen=True)
class PolicyDecision:
    blocked: bool
    matched_terms: tuple[str, ...]


class LocalGuardrailPolicy:
    def __init__(self, terms: list[str] | None = None) -> None:
        source = terms if terms is not None else SEED["guardrail_seed"]["heckler_word_list"]
        self.terms = tuple(sorted({t.strip().lower() for t in source if t.strip()}))
        self._patterns = [(t, re.compile(r"\b" + r"\s+".join(map(re.escape, t.split())) + r"\b", re.IGNORECASE)) for t in self.terms]

    def evaluate(self, text: str) -> PolicyDecision:
        matched = tuple(term for term, pattern in self._patterns if pattern.search(text))
        return PolicyDecision(blocked=bool(matched), matched_terms=matched)
