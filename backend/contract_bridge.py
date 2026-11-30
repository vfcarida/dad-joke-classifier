"""Single import point for the frozen contracts.

Resolves `../contracts` (repo checkout) first, then `./vendor/contracts` (AgentCore deploy
bundle created by scripts/sync_contracts.py), re-exports every Pydantic contract model and
loads the shared JSON data with UTF-8 decoding.
"""

import json
import sys
from pathlib import Path
from typing import Any

_BACKEND_DIR = Path(__file__).resolve().parent
_CANDIDATES = (_BACKEND_DIR.parent, _BACKEND_DIR / "vendor")

for _root in _CANDIDATES:
    if (_root / "contracts" / "models.py").is_file():
        CONTRACTS_DIR = _root / "contracts"
        if str(_root) not in sys.path:
            sys.path.insert(0, str(_root))
        break
else:  # pragma: no cover - deploy misconfiguration
    raise RuntimeError("contracts/ not found; run `python scripts/sync_contracts.py` before deploying")

from contracts.models import *  # noqa: E402,F401,F403  (re-export the frozen contract)
from contracts import models as contract_models  # noqa: E402


def _load(name: str) -> dict[str, Any]:
    return json.loads((CONTRACTS_DIR / name).read_text(encoding="utf-8"))


API_CONTRACT: dict[str, Any] = _load("api-contract.json")
SCORING_RULES: dict[str, Any] = API_CONTRACT["x-scoring-rules"]
CORPUS: dict[str, Any] = _load("dad-joke-ml-corpus.json")
SEED: dict[str, Any] = _load("seed-data.json")
PERSONA_PROFILES: dict[str, Any] = SEED["persona_profiles"]

__all__ = [name for name in dir(contract_models) if not name.startswith("_")] + [
    "API_CONTRACT",
    "CONTRACTS_DIR",
    "CORPUS",
    "PERSONA_PROFILES",
    "SCORING_RULES",
    "SEED",
    "contract_models",
]
