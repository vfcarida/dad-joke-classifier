"""Deploy the Strands judge (backend/app.py) to Amazon Bedrock AgentCore Runtime with the AgentCore CLI.

Idempotent. Steps:
  1. stage backend/ + vendored contracts into infra/agentcore/app/djcjudge (scripts/stage_agentcore.py)
  2. write the runtime's least-privilege policy (exact ARNs from .env.deployed) to infra/agentcore/policies/
  3. declare the CodeZip runtime in infra/agentcore/agentcore/agentcore.json (Python 3.12, HTTP, env vars)
  4. `agentcore deploy --yes` (bootstraps CDK on first use)
  5. record AGENTCORE_RUNTIME_ARN in .env.deployed
  6. verify with `agentcore invoke` on Scenario 1 (session r2r26-dadjoke-shipgate-session-0001)

Usage (repo root, after python infra/setup_aws_resources.py):
    python infra/deploy_agentcore.py
    python infra/deploy_agentcore.py --verify-only
"""

import argparse
import json
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from venv_bootstrap import ensure_backend_env  # noqa: E402

ensure_backend_env()

import boto3  # noqa: E402
from botocore.config import Config  # noqa: E402

REGION = "us-east-1"
CLIENT_CONFIG = Config(connect_timeout=3, read_timeout=30, retries={"max_attempts": 2, "mode": "adaptive"})
PROJECT = ROOT / "infra" / "agentcore"
SPEC = PROJECT / "agentcore" / "agentcore.json"
RUNTIME = "djcjudge"
POLICY = PROJECT / "policies" / f"{RUNTIME}-runtime.json"
SESSION_ID = "r2r26-dadjoke-shipgate-session-0001"
ENV_DEPLOYED = ROOT / ".env.deployed"
NOVA_EMBED = "amazon.nova-2-multimodal-embeddings-v1:0"
TITAN_EMBED = "amazon.titan-embed-text-v2:0"
PROFILES = {"us.amazon.nova-2-lite-v1:0": "amazon.nova-2-lite-v1:0", "us.anthropic.claude-sonnet-4-6": "anthropic.claude-sonnet-4-6"}
PROFILE_REGIONS = ("us-east-1", "us-east-2", "us-west-2")


def log(message: str) -> None:
    print(f"[agentcore] {message}", flush=True)


def read_env(path: Path) -> dict[str, str]:
    values: dict[str, str] = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        if "=" in line and not line.lstrip().startswith("#"):
            key, value = line.split("=", 1)
            values[key.strip()] = value.strip()
    return values


def upsert_env(values: dict[str, str]) -> None:
    lines = ENV_DEPLOYED.read_text(encoding="utf-8").splitlines()
    pending = dict(values)
    out = []
    for line in lines:
        key = line.split("=", 1)[0].strip()
        if "=" in line and key in pending:
            out.append(f"{key}={pending.pop(key)}")
        else:
            out.append(line)
    out.extend(f"{k}={v}" for k, v in pending.items())
    ENV_DEPLOYED.write_text("\n".join(out) + "\n", encoding="utf-8")


def runtime_policy(account: str, env: dict[str, str]) -> dict:
    models = [f"arn:aws:bedrock:{REGION}::foundation-model/{NOVA_EMBED}", f"arn:aws:bedrock:{REGION}::foundation-model/{TITAN_EMBED}"]
    for profile, model in PROFILES.items():
        models.append(f"arn:aws:bedrock:{REGION}:{account}:inference-profile/{profile}")
        models.extend(f"arn:aws:bedrock:{region}::foundation-model/{model}" for region in PROFILE_REGIONS)
    memory_arn = f"arn:aws:bedrock-agentcore:{REGION}:{account}:memory/{env['AGENTCORE_MEMORY_ID']}"
    return {
        "Version": "2012-10-17",
        "Statement": [
            {"Sid": "BedrockModels", "Effect": "Allow", "Action": ["bedrock:InvokeModel", "bedrock:InvokeModelWithResponseStream"], "Resource": models},
            {"Sid": "StageGuardrail", "Effect": "Allow", "Action": ["bedrock:ApplyGuardrail"],
             "Resource": [f"arn:aws:bedrock:{REGION}:{account}:guardrail/{env['BEDROCK_GUARDRAIL_ID']}"]},
            {"Sid": "ComedyMemory", "Effect": "Allow",
             "Action": ["bedrock-agentcore:CreateEvent", "bedrock-agentcore:GetEvent", "bedrock-agentcore:ListEvents",
                        "bedrock-agentcore:ListSessions", "bedrock-agentcore:RetrieveMemoryRecords",
                        "bedrock-agentcore:ListMemoryRecords", "bedrock-agentcore:GetMemoryRecord", "bedrock-agentcore:GetMemory"],
             "Resource": [memory_arn]},
            {"Sid": "StageState", "Effect": "Allow", "Action": ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:Query"],
             "Resource": [f"arn:aws:dynamodb:{REGION}:{account}:table/{env['DJC_TABLE_NAME']}"]},
        ],
    }


def declare_runtime(env: dict[str, str]) -> None:
    spec = json.loads(SPEC.read_text(encoding="utf-8"))
    env_vars = {
        "BEDROCK_GUARDRAIL_ID": env["BEDROCK_GUARDRAIL_ID"],
        "BEDROCK_GUARDRAIL_VERSION": env["BEDROCK_GUARDRAIL_VERSION"],
        "AGENTCORE_MEMORY_ID": env["AGENTCORE_MEMORY_ID"],
        "DJC_TABLE_NAME": env["DJC_TABLE_NAME"],
        "DJC_ML_CACHE_DIR": "/tmp/djc-ml-cache",
        "PYTHONUTF8": "1",
    }
    runtime = {
        "name": RUNTIME,
        "build": "CodeZip",
        "entrypoint": "app.py",
        "codeLocation": f"app/{RUNTIME}",
        "runtimeVersion": "PYTHON_3_12",
        "envVars": [{"name": k, "value": v} for k, v in env_vars.items()],
        "networkMode": "PUBLIC",
        "protocol": "HTTP",
        "description": "Dad Joke Classifier judge: Bedrock ML classifier + Strands agent (Nova 2 Lite, Claude Sonnet 4.6)",
        # Resolved relative to codeLocation; kept outside it so the policy is not zipped with the code.
        "additionalPolicies": [f"../../policies/{POLICY.name}"],
        # One show session (= one microVM) survives a break between rehearsal and pitch.
        "lifecycleConfiguration": {"idleRuntimeSessionTimeout": 3600, "maxLifetime": 28800},
    }
    runtimes = [r for r in spec.get("runtimes", []) if r.get("name") != RUNTIME]
    spec["runtimes"] = [*runtimes, runtime]
    SPEC.write_text(json.dumps(spec, indent=2) + "\n", encoding="utf-8")
    log(f"declared runtime {RUNTIME} in {SPEC.relative_to(ROOT).as_posix()}")


def agentcore_cli() -> str:
    cli = shutil.which("agentcore")
    if not cli:
        raise SystemExit("AgentCore CLI not found: npm install -g @aws/agentcore")
    return cli


def run(args: list[str]) -> subprocess.CompletedProcess:
    env = {**__import__("os").environ, "NO_COLOR": "1", "AWS_REGION": REGION}
    return subprocess.run([agentcore_cli(), *args], cwd=PROJECT, env=env, text=True, encoding="utf-8", errors="replace", capture_output=True)


def deploy() -> None:
    log("agentcore deploy --yes (CDK bootstrap on first use, then CodeZip build + runtime) ...")
    result = run(["deploy", "--yes"])
    tail = "\n".join((result.stdout + result.stderr).strip().splitlines()[-25:])
    print(tail)
    if result.returncode != 0:
        raise SystemExit(f"agentcore deploy failed (exit {result.returncode})")


def runtime_arn() -> str:
    control = boto3.client("bedrock-agentcore-control", region_name=REGION, config=CLIENT_CONFIG)
    runtimes = control.list_agent_runtimes(maxResults=100).get("agentRuntimes", [])
    matches = [r for r in runtimes if RUNTIME in r.get("agentRuntimeName", "").lower()]
    if not matches:
        raise SystemExit(f"no deployed runtime named *{RUNTIME}*: {[r.get('agentRuntimeName') for r in runtimes]}")
    latest = max(matches, key=lambda r: str(r.get("lastUpdatedAt", "")))
    log(f"runtime {latest['agentRuntimeName']} ({latest.get('status')}) -> {latest['agentRuntimeArn']}")
    return latest["agentRuntimeArn"]


def find_judgement(value: object) -> dict | None:
    """The CLI's --json envelope nests the runtime body (often as a JSON string): find the judgement."""
    if isinstance(value, str):
        text = value.strip()
        if not text.startswith(("{", "[")):
            start = text.find("{")
            if start < 0:
                return None
            text = text[start:]
        try:
            value = json.loads(text)
        except ValueError:
            return None
    if isinstance(value, dict):
        if "joke_judgement" in value:
            return value
        for item in value.values():
            found = find_judgement(item) if isinstance(item, (dict, list, str)) else None
            if found:
                return found
    if isinstance(value, list):
        for item in value:
            found = find_judgement(item)
            if found:
                return found
    return None


def verify(arn: str) -> None:
    seed = json.loads((ROOT / "contracts" / "seed-data.json").read_text(encoding="utf-8"))
    request = dict(seed["demo_scenarios"][0]["turns"][0]["request"], session_id=SESSION_ID)
    payload = json.dumps({"action": "JUDGE_JOKE", "judge_request": request, "feedback_request": None}, separators=(",", ":"))
    log(f"agentcore invoke --runtime {RUNTIME} --session-id {SESSION_ID} (Scenario 1) ...")
    result = run(["invoke", "--runtime", RUNTIME, "--session-id", SESSION_ID, "--payload", payload, "--json"])
    response = find_judgement((result.stdout or "").strip())
    if result.returncode != 0 or response is None:
        print((result.stdout + result.stderr)[-2000:])
        raise SystemExit(f"agentcore invoke did not return a judgement (exit {result.returncode})")
    j, t = response["joke_judgement"], response["aws_telemetry"]
    ml = j["ml_classification"]
    log(
        f"LIVE: {j['verdict_tag']} {j['total_score']}/100 | {ml['predicted_class']} {ml['dad_joke_probability']}% dad | "
        f"{ml['embedding_model_id']} {ml['vector_dimensions']}-dim | narrative {t['llm_model_id']} | guardrail {t['guardrail_status']} | "
        f"memory {t['memory_provider']} | services {t['aws_services_used']} | fallbacks {t['fallback_used']} | {t['latency_ms']['total']} ms"
    )


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    parser = argparse.ArgumentParser(description="Deploy the judge to AgentCore Runtime with the AgentCore CLI.")
    parser.add_argument("--verify-only", action="store_true", help="skip staging and deploy; just invoke the runtime")
    args = parser.parse_args()
    env = read_env(ENV_DEPLOYED)
    if not args.verify_only:
        subprocess.run([sys.executable, str(ROOT / "scripts" / "stage_agentcore.py")], check=True, text=True, encoding="utf-8")
        account = boto3.client("sts", region_name=REGION, config=CLIENT_CONFIG).get_caller_identity()["Account"]
        POLICY.parent.mkdir(parents=True, exist_ok=True)
        POLICY.write_text(json.dumps(runtime_policy(account, env), indent=2) + "\n", encoding="utf-8")
        log(f"wrote least-privilege policy {POLICY.relative_to(ROOT).as_posix()}")
        declare_runtime(env)
        deploy()
    arn = runtime_arn()
    upsert_env({"AGENTCORE_RUNTIME_ARN": arn})
    verify(arn)
    return 0


if __name__ == "__main__":
    sys.exit(main())
