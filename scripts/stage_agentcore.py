"""Stage backend/ into the AgentCore CLI project (infra/agentcore/app/djcjudge/) for `agentcore deploy`.

The CLI deploys a runtime from its codeLocation folder as a direct code deploy (CodeZip): it installs
[project].dependencies with uv for ARM64 Linux and zips them with the code. This script copies the
backend modules plus a vendored copy of contracts/ there and writes the pyproject.toml the CLI
reads, so backend/ stays the single source of truth. The staged folder is generated (gitignored).

Usage (repo root):
    python scripts/stage_agentcore.py
then, in infra/agentcore:
    agentcore deploy --yes
"""

import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BACKEND = ROOT / "backend"
RUNTIME_NAME = "djcjudge"
TARGET = ROOT / "infra" / "agentcore" / "app" / RUNTIME_NAME
MODULES = ("agent.py", "app.py", "config.py", "contract_bridge.py", "device.py", "narrative.py", "stage_fallback.py", "venv_bootstrap.py")
PACKAGES = ("ml", "models", "memory", "tools")
IGNORE = shutil.ignore_patterns("__pycache__", "*.pyc", ".pytest_cache")

PYPROJECT = """[build-system]
requires = ["hatchling"]
build-backend = "hatchling.build"

[project]
name = "djcjudge"
version = "1.3.0"
description = "Dad Joke Classifier judge: Bedrock embedding ML classifier + Strands agent (generated from backend/)"
requires-python = ">=3.12,<3.13"
dependencies = [
{dependencies}
    "aws-opentelemetry-distro ~= 0.21.0",
]

[tool.hatch.build.targets.wheel]
packages = ["."]

[tool.agentcore]
entrypoint = "app.py"
"""


def backend_dependencies() -> list[str]:
    lines = (BACKEND / "requirements.txt").read_text(encoding="utf-8").splitlines()
    return [line.strip() for line in lines if line.strip() and not line.lstrip().startswith("#")]


def main() -> int:
    subprocess.run([sys.executable, str(ROOT / "scripts" / "sync_contracts.py")], check=True, text=True, encoding="utf-8")
    keep = {"README.md", "AGENTS.md"}  # docs written by `agentcore add runtime`
    if TARGET.exists():
        for child in TARGET.iterdir():
            if child.name in keep:
                continue
            shutil.rmtree(child) if child.is_dir() else child.unlink()
    TARGET.mkdir(parents=True, exist_ok=True)
    for name in MODULES:
        shutil.copy2(BACKEND / name, TARGET / name)
    for package in PACKAGES:
        shutil.copytree(BACKEND / package, TARGET / package, ignore=IGNORE)
    shutil.copytree(BACKEND / "vendor" / "contracts", TARGET / "vendor" / "contracts", ignore=IGNORE)
    deps = "\n".join(f'    "{dep}",' for dep in backend_dependencies())
    (TARGET / "pyproject.toml").write_text(PYPROJECT.format(dependencies=deps), encoding="utf-8")
    files = sum(1 for p in TARGET.rglob("*") if p.is_file())
    print(f"staged backend -> {TARGET.relative_to(ROOT).as_posix()} ({files} files, entrypoint app.py)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
