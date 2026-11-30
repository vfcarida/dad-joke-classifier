"""Copy the frozen contracts into backend/vendor/contracts/ for the AgentCore deploy bundle.

backend/contract_bridge.py prefers the repo's ../contracts, so local dev never reads this copy.
Run before `agentcore deploy`:
    python scripts/sync_contracts.py
"""

import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "contracts"
TARGET = ROOT / "backend" / "vendor" / "contracts"
FILES = ("__init__.py", "models.py", "api-contract.json", "dad-joke-ml-corpus.json", "seed-data.json")


def main() -> int:
    TARGET.mkdir(parents=True, exist_ok=True)
    for name in FILES:
        src = SOURCE / name
        if name == "__init__.py" and not src.exists():
            (TARGET / name).write_text('"""Vendored copy of contracts/ (generated; do not edit)."""\n', encoding="utf-8")
            continue
        shutil.copy2(src, TARGET / name)
    print(f"synced {len(FILES)} files -> {TARGET.relative_to(ROOT).as_posix()}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
