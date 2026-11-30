"""Run backend entry scripts under backend/.venv when the current interpreter lacks the deps.

Lets the plain commands work from any Python 3.12 on Windows, macOS and Linux:
    python backend/server.py
    python backend/tests/test_ml_and_agent_smoke.py
Standard library only, so it can run before any third-party import.
"""

import importlib.util
import os
import subprocess
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent
REQUIRED_MODULES = ("strands", "bedrock_agentcore", "boto3", "numpy", "fastapi", "uvicorn", "pydantic", "httpx")
_REEXEC_FLAG = "DJC_VENV_REEXEC"


def venv_python() -> Path | None:
    for parts in (("Scripts", "python.exe"), ("bin", "python")):
        candidate = BACKEND_DIR / ".venv" / Path(*parts)
        if candidate.is_file():
            return candidate
    return None


def ensure_backend_env() -> None:
    missing = [name for name in REQUIRED_MODULES if importlib.util.find_spec(name) is None]
    if not missing:
        return
    target = venv_python()
    if target is not None and not os.environ.get(_REEXEC_FLAG):
        env = dict(os.environ, **{_REEXEC_FLAG: "1"})
        raise SystemExit(subprocess.call([str(target), *sys.argv], env=env))
    sys.stderr.write(
        f"Missing backend packages: {', '.join(missing)}\n"
        "Install them with:\n"
        "  uv venv backend/.venv --python 3.12\n"
        "  uv pip install --python backend/.venv -r backend/requirements.txt\n"
        "or into the current interpreter:\n"
        "  python -m pip install -r backend/requirements.txt\n"
    )
    raise SystemExit(2)
