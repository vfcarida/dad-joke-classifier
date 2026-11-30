"""Runtime settings, read from environment variables (never from committed files)."""

import os
from dataclasses import dataclass, field
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent


def load_env_file(path: Path) -> int:
    """Load KEY=VALUE lines from a gitignored env file without overriding existing variables."""
    try:
        lines = path.read_text(encoding="utf-8").splitlines()
    except OSError:
        return 0
    loaded = 0
    for line in lines:
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key, value = key.strip(), value.strip().strip('"').strip("'")
        if key and value and key not in os.environ:
            os.environ[key] = value
            loaded += 1
    return loaded


def _flag(name: str) -> bool:
    return os.environ.get(name, "").strip().lower() in {"1", "true", "yes", "on"}


def _opt(name: str) -> str | None:
    value = os.environ.get(name, "").strip()
    return value or None


@dataclass(frozen=True)
class Settings:
    aws_region: str = "us-east-1"
    offline: bool = False                  # DJC_OFFLINE: real local ML math, zero AWS calls
    demo_offline_fallback: bool = False    # DEMO_OFFLINE_FALLBACK: replay seed-data fixtures for turns
    guardrail_id: str | None = None
    guardrail_version: str = "1"
    memory_id: str | None = None
    table_name: str | None = None
    mcp_server_url: str | None = None
    stage_key: str | None = None
    ml_cache_dir: Path = field(default=BACKEND_DIR / ".ml_cache")
    cors_origins: tuple[str, ...] = ("*",)

    @property
    def aws_calls_allowed(self) -> bool:
        return not (self.offline or self.demo_offline_fallback)

    @classmethod
    def from_env(cls) -> "Settings":
        cache_dir = _opt("DJC_ML_CACHE_DIR")
        origins = _opt("CORS_ORIGINS")
        return cls(
            aws_region=_opt("AWS_REGION") or _opt("AWS_DEFAULT_REGION") or "us-east-1",
            offline=_flag("DJC_OFFLINE"),
            demo_offline_fallback=_flag("DEMO_OFFLINE_FALLBACK"),
            guardrail_id=_opt("BEDROCK_GUARDRAIL_ID"),
            guardrail_version=_opt("BEDROCK_GUARDRAIL_VERSION") or "1",
            memory_id=_opt("AGENTCORE_MEMORY_ID"),
            table_name=_opt("DJC_TABLE_NAME"),
            mcp_server_url=(_opt("MCP_SERVER_URL") or "").rstrip("/") or None,
            stage_key=_opt("STAGE_KEY"),
            ml_cache_dir=Path(cache_dir) if cache_dir else BACKEND_DIR / ".ml_cache",
            cors_origins=tuple(o.strip() for o in origins.split(",") if o.strip()) if origins else ("*",),
        )
