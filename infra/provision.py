"""Idempotent AWS provisioning for the live stage (us-east-1, default AWS CLI profile / IAM role).

Finds each resource by name first, so re-running is safe:
  * Amazon Bedrock Guardrail `djc-stage-bouncer` (PG-13 bouncer on Nova 2 Lite), published as version 1
  * Amazon Bedrock AgentCore Memory `djc_comedy_memory` (short-term events only, no strategies)

Usage (repo root, any Python 3.12; re-runs under backend/.venv when boto3 is missing):
    python infra/provision.py
    python infra/provision.py --write-env
    python infra/provision.py --only guardrail

--write-env upserts BEDROCK_GUARDRAIL_ID / BEDROCK_GUARDRAIL_VERSION / AGENTCORE_MEMORY_ID into the
gitignored repo-root .env that scripts/dev_all.py loads. Still to do in task 7.1: the DynamoDB
table and the least-privilege IAM policy JSON.
"""

import argparse
import json
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from venv_bootstrap import ensure_backend_env  # noqa: E402  (standard library only)

ensure_backend_env()

import boto3  # noqa: E402
from botocore.config import Config  # noqa: E402

REGION = "us-east-1"
CLIENT_CONFIG = Config(connect_timeout=3, read_timeout=20, retries={"max_attempts": 2, "mode": "adaptive"})
GUARDRAIL_NAME = "djc-stage-bouncer"
GUARDRAIL_VERSION = "1"
MEMORY_NAME = "djc_comedy_memory"
MEMORY_EVENT_EXPIRY_DAYS = 7
ENV_FILE = ROOT / ".env"

SEED = json.loads((ROOT / "contracts" / "seed-data.json").read_text(encoding="utf-8"))
GUARDRAIL_SEED = SEED["guardrail_seed"]


def log(message: str) -> None:
    print(f"[provision] {message}", flush=True)


# ---------------------------------------------------------------- Bedrock Guardrail


def _find_guardrail(client) -> dict | None:
    token = None
    while True:
        page = client.list_guardrails(**({"nextToken": token} if token else {}))
        for item in page.get("guardrails", []):
            if item.get("name") == GUARDRAIL_NAME:
                return item
        token = page.get("nextToken")
        if not token:
            return None


def _guardrail_versions(client, guardrail_id: str) -> set[str]:
    versions: set[str] = set()
    token = None
    while True:
        kwargs = {"guardrailIdentifier": guardrail_id, **({"nextToken": token} if token else {})}
        page = client.list_guardrails(**kwargs)
        versions.update(item["version"] for item in page.get("guardrails", []))
        token = page.get("nextToken")
        if not token:
            return versions


def _wait_guardrail_ready(client, guardrail_id: str, version: str, timeout_s: int = 120) -> str:
    deadline = time.monotonic() + timeout_s
    while True:
        status = client.get_guardrail(guardrailIdentifier=guardrail_id, guardrailVersion=version)["status"]
        if status == "READY":
            return status
        if status == "FAILED" or time.monotonic() > deadline:
            raise RuntimeError(f"guardrail {guardrail_id} v{version} is {status}")
        time.sleep(2)


def provision_guardrail() -> dict[str, str]:
    client = boto3.client("bedrock", region_name=REGION, config=CLIENT_CONFIG)
    found = _find_guardrail(client)
    if found:
        guardrail_id = found["id"]
        log(f"guardrail {GUARDRAIL_NAME} exists: {guardrail_id}")
    else:
        # Input HIGH on every category; outputs keep Claude-style playful roasts from false blocks
        # (INSULTS output LOW) and PROMPT_ATTACK output must be NONE (API rule).
        filters = [
            {"type": "SEXUAL", "inputStrength": "HIGH", "outputStrength": "HIGH"},
            {"type": "VIOLENCE", "inputStrength": "HIGH", "outputStrength": "HIGH"},
            {"type": "HATE", "inputStrength": "HIGH", "outputStrength": "HIGH"},
            {"type": "INSULTS", "inputStrength": "HIGH", "outputStrength": "LOW"},
            {"type": "MISCONDUCT", "inputStrength": "HIGH", "outputStrength": "HIGH"},
            {"type": "PROMPT_ATTACK", "inputStrength": "HIGH", "outputStrength": "NONE"},
        ]
        created = client.create_guardrail(
            name=GUARDRAIL_NAME,
            description="Dad Joke Classifier PG-13 stage bouncer (Nova 2 Lite input and output).",
            contentPolicyConfig={"filtersConfig": filters},
            wordPolicyConfig={
                "wordsConfig": [{"text": word} for word in GUARDRAIL_SEED["heckler_word_list"]],
                "managedWordListsConfig": [{"type": "PROFANITY"}],
            },
            blockedInputMessaging=GUARDRAIL_SEED["blocked_input_messaging"],
            blockedOutputsMessaging=GUARDRAIL_SEED["blocked_output_messaging"],
        )
        guardrail_id = created["guardrailId"]
        log(f"guardrail {GUARDRAIL_NAME} created: {guardrail_id}")
    _wait_guardrail_ready(client, guardrail_id, "DRAFT")
    if GUARDRAIL_VERSION in _guardrail_versions(client, guardrail_id):
        log(f"guardrail version {GUARDRAIL_VERSION} exists")
    else:
        published = client.create_guardrail_version(
            guardrailIdentifier=guardrail_id, description="Stage version used by the backend."
        )["version"]
        if published != GUARDRAIL_VERSION:
            raise RuntimeError(f"expected to publish version {GUARDRAIL_VERSION}, got {published}")
        log(f"guardrail version {published} published")
    _wait_guardrail_ready(client, guardrail_id, GUARDRAIL_VERSION)
    return {"BEDROCK_GUARDRAIL_ID": guardrail_id, "BEDROCK_GUARDRAIL_VERSION": GUARDRAIL_VERSION}


# ---------------------------------------------------------------- AgentCore Memory


def _memory_matches(item: dict) -> bool:
    name = item.get("name") or ""
    memory_id = item.get("id") or item.get("memoryId") or ""
    return name == MEMORY_NAME or memory_id.startswith(f"{MEMORY_NAME}-")


def provision_memory() -> dict[str, str]:
    from bedrock_agentcore.memory import MemoryClient

    client = MemoryClient(region_name=REGION)
    existing = [m for m in client.list_memories(max_results=100) if _memory_matches(m)]
    usable = [m for m in existing if (m.get("status") or "").upper() in {"ACTIVE", "CREATING"}]
    if usable:
        memory_id = usable[0].get("id") or usable[0].get("memoryId")
        log(f"memory {MEMORY_NAME} exists: {memory_id} ({usable[0].get('status')})")
        deadline = time.monotonic() + 300
        while (status := client.get_memory_status(memory_id)) != "ACTIVE":
            if status == "FAILED" or time.monotonic() > deadline:
                raise RuntimeError(f"memory {memory_id} is {status}")
            time.sleep(5)
    else:
        log(f"creating memory {MEMORY_NAME} (short-term only, ~1-3 min)...")
        created = client.create_memory_and_wait(
            name=MEMORY_NAME,
            strategies=[],
            description="Dad Joke Classifier comedian turns (short-term events, no extraction strategies).",
            event_expiry_days=MEMORY_EVENT_EXPIRY_DAYS,
        )
        memory_id = created.get("id") or created.get("memoryId")
        log(f"memory {MEMORY_NAME} created: {memory_id}")
    return {"AGENTCORE_MEMORY_ID": str(memory_id)}


# ---------------------------------------------------------------- .env


def upsert_env(values: dict[str, str], path: Path = ENV_FILE) -> None:
    lines = path.read_text(encoding="utf-8").splitlines() if path.exists() else [
        "# Local overrides for scripts/dev_all.py (gitignored). Never commit this file."
    ]
    pending = dict(values)
    out = []
    for line in lines:
        key = line.split("=", 1)[0].strip()
        if "=" in line and not line.lstrip().startswith("#") and key in pending:
            out.append(f"{key}={pending.pop(key)}")
        else:
            out.append(line)
    out.extend(f"{key}={value}" for key, value in pending.items())
    path.write_text("\n".join(out) + "\n", encoding="utf-8")
    log(f"wrote {', '.join(values)} to {path.relative_to(ROOT)} (gitignored)")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--only", choices=["guardrail", "memory"], help="provision one resource only")
    parser.add_argument("--write-env", action="store_true", help="upsert the resulting IDs into the repo-root .env")
    args = parser.parse_args()

    identity = boto3.client("sts", region_name=REGION, config=CLIENT_CONFIG).get_caller_identity()
    log(f"account ...{identity['Account'][-4:]} region {REGION}")
    values: dict[str, str] = {}
    if args.only in (None, "guardrail"):
        values.update(provision_guardrail())
    if args.only in (None, "memory"):
        values.update(provision_memory())
    for key, value in values.items():
        print(f"{key}={value}")
    if args.write_env:
        upsert_env(values)
    return 0


if __name__ == "__main__":
    sys.exit(main())
