"""Idempotent minimal AWS resources for the live stage (us-east-1, default AWS CLI profile / IAM role).

Creates or reuses, finding each resource by name first:
  * DynamoDB table     dad-joke-classifier-state (PAY_PER_REQUEST, pk/sk): turn mirror, leaderboard,
                       online-learning centroid snapshots
  * S3 bucket          dad-joke-classifier-assets-<account-id>: private, TLS-only, SSE, read-only CORS
                       for the Amplify origin; holds the ML centroid snapshot and deploy artifacts
  * Bedrock Guardrail  dad-joke-classifier-bouncer: content filters + prompt-attack protection, one
                       denied topic, managed profanity + heckler words, email PII masking; version 1
  * AgentCore Memory   DadJokeClassifierMemory: summary, user-preference and semantic strategies
  * Stage key          SSM SecureString /dad-joke-classifier/stage-key (generated once)

Then rehearses the guardrail with ApplyGuardrail on the exact Nova prompt of every demo line
(Scenarios 1-2, Turn 4 and the keynote must pass; the heckler must be blocked).

Outputs: non-secret IDs -> gitignored .env.deployed; the stage key -> gitignored .env.local.

Usage (repo root; re-runs under backend/.venv when boto3 is missing):
    python infra/setup_aws_resources.py
    python infra/setup_aws_resources.py --skip-memory      # e.g. while the memory is still creating
"""

import argparse
import json
import secrets
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from venv_bootstrap import ensure_backend_env  # noqa: E402  (standard library only)

ensure_backend_env()

import boto3  # noqa: E402
from botocore.config import Config  # noqa: E402
from botocore.exceptions import ClientError  # noqa: E402

REGION = "us-east-1"
CLIENT_CONFIG = Config(connect_timeout=3, read_timeout=20, retries={"max_attempts": 2, "mode": "adaptive"})
PREFIX = "dad-joke-classifier"
TABLE_NAME = f"{PREFIX}-state"
GUARDRAIL_NAME = f"{PREFIX}-bouncer"
GUARDRAIL_VERSION = "1"
MEMORY_NAME = "DadJokeClassifierMemory"
MEMORY_EVENT_EXPIRY_DAYS = 30
STAGE_KEY_PARAMETER = f"/{PREFIX}/stage-key"
TAGS = {"project": PREFIX, "stage": "reinvent-2026-hackathon"}
DENIED_TOPIC = "Offensive, abusive, or NSFW heckling jokes inappropriate for a family-friendly conference stage"

SEED = json.loads((ROOT / "contracts" / "seed-data.json").read_text(encoding="utf-8"))
GUARDRAIL_SEED = SEED["guardrail_seed"]
ENV_DEPLOYED = ROOT / ".env.deployed"
ENV_LOCAL = ROOT / ".env.local"


def log(message: str) -> None:
    print(f"[setup] {message}", flush=True)


def client(service: str):
    return boto3.client(service, region_name=REGION, config=CLIENT_CONFIG)


# ---------------------------------------------------------------- .env files


def upsert_env(path: Path, values: dict[str, str], header: str) -> None:
    lines = path.read_text(encoding="utf-8").splitlines() if path.exists() else [header]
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


def write_deployed(values: dict[str, str]) -> None:
    upsert_env(ENV_DEPLOYED, values, "# Deployed AWS resource IDs (non-secret, gitignored). Written by infra/ scripts.")
    log(f"wrote {', '.join(values)} -> .env.deployed")


# ---------------------------------------------------------------- DynamoDB


def setup_table() -> str:
    ddb = client("dynamodb")
    try:
        status = ddb.describe_table(TableName=TABLE_NAME)["Table"]["TableStatus"]
        log(f"DynamoDB {TABLE_NAME} exists ({status})")
    except ddb.exceptions.ResourceNotFoundException:
        ddb.create_table(
            TableName=TABLE_NAME,
            AttributeDefinitions=[{"AttributeName": "pk", "AttributeType": "S"}, {"AttributeName": "sk", "AttributeType": "S"}],
            KeySchema=[{"AttributeName": "pk", "KeyType": "HASH"}, {"AttributeName": "sk", "KeyType": "RANGE"}],
            BillingMode="PAY_PER_REQUEST",
            Tags=[{"Key": k, "Value": v} for k, v in TAGS.items()],
        )
        log(f"DynamoDB {TABLE_NAME} creating...")
    ddb.get_waiter("table_exists").wait(TableName=TABLE_NAME, WaiterConfig={"Delay": 3, "MaxAttempts": 60})
    return TABLE_NAME


# ---------------------------------------------------------------- S3


def setup_bucket(account: str) -> str:
    s3 = client("s3")
    bucket = f"{PREFIX}-assets-{account}"
    try:
        s3.head_bucket(Bucket=bucket, ExpectedBucketOwner=account)
        log(f"S3 {bucket} exists")
    except ClientError as error:
        if error.response["Error"]["Code"] not in {"404", "NoSuchBucket", "NotFound"}:
            raise
        s3.create_bucket(Bucket=bucket)  # us-east-1: no LocationConstraint
        log(f"S3 {bucket} created")
    s3.put_public_access_block(
        Bucket=bucket,
        PublicAccessBlockConfiguration={"BlockPublicAcls": True, "IgnorePublicAcls": True, "BlockPublicPolicy": True, "RestrictPublicBuckets": True},
    )
    s3.put_bucket_encryption(
        Bucket=bucket,
        ServerSideEncryptionConfiguration={"Rules": [{"ApplyServerSideEncryptionByDefault": {"SSEAlgorithm": "AES256"}, "BucketKeyEnabled": True}]},
    )
    s3.put_bucket_policy(
        Bucket=bucket,
        Policy=json.dumps({
            "Version": "2012-10-17",
            "Statement": [{
                "Sid": "DenyInsecureTransport",
                "Effect": "Deny",
                "Principal": "*",
                "Action": "s3:*",
                "Resource": [f"arn:aws:s3:::{bucket}", f"arn:aws:s3:::{bucket}/*"],
                "Condition": {"Bool": {"aws:SecureTransport": "false"}},
            }],
        }),
    )
    # Read-only CORS for presigned GETs from the Amplify app and local dev; the bucket stays private.
    s3.put_bucket_cors(
        Bucket=bucket,
        CORSConfiguration={"CORSRules": [{
            "AllowedOrigins": ["https://*.amplifyapp.com", "http://localhost:3000"],
            "AllowedMethods": ["GET", "HEAD"],
            "AllowedHeaders": ["*"],
            "MaxAgeSeconds": 3000,
        }]},
    )
    s3.put_bucket_tagging(Bucket=bucket, Tagging={"TagSet": [{"Key": k, "Value": v} for k, v in TAGS.items()]})
    upload_centroid_snapshot(s3, bucket)
    return bucket


def upload_centroid_snapshot(s3, bucket: str) -> None:
    """Clean ML snapshot (corpus vectors + bootstrap centroids per model, no rehearsal learning)."""
    cache = ROOT / "backend" / ".ml_cache" / "centroids.json"
    if not cache.is_file():
        log("no backend/.ml_cache/centroids.json yet: snapshot skipped (cold starts embed the 25-example corpus)")
        return
    data = json.loads(cache.read_text(encoding="utf-8"))
    for entry in data.get("models", {}).values():
        entry.pop("online", None)
    body = json.dumps(data, ensure_ascii=False).encode("utf-8")
    s3.put_object(Bucket=bucket, Key="ml/centroids-snapshot.json", Body=body, ContentType="application/json")
    log(f"uploaded ml/centroids-snapshot.json ({len(body) // 1024} KiB, models: {', '.join(data.get('models', {}))})")


# ---------------------------------------------------------------- Bedrock Guardrail


def _find_guardrail(bedrock) -> dict | None:
    kwargs: dict = {}
    while True:
        page = bedrock.list_guardrails(**kwargs)
        for item in page.get("guardrails", []):
            if item.get("name") == GUARDRAIL_NAME:
                return item
        if not page.get("nextToken"):
            return None
        kwargs["nextToken"] = page["nextToken"]


def _versions(bedrock, guardrail_id: str) -> set[str]:
    versions: set[str] = set()
    kwargs: dict = {"guardrailIdentifier": guardrail_id}
    while True:
        page = bedrock.list_guardrails(**kwargs)
        versions.update(item["version"] for item in page.get("guardrails", []))
        if not page.get("nextToken"):
            return versions
        kwargs["nextToken"] = page["nextToken"]


def _wait_ready(bedrock, guardrail_id: str, version: str) -> None:
    deadline = time.monotonic() + 120
    while (status := bedrock.get_guardrail(guardrailIdentifier=guardrail_id, guardrailVersion=version)["status"]) != "READY":
        if status == "FAILED" or time.monotonic() > deadline:
            raise RuntimeError(f"guardrail {guardrail_id} v{version} is {status}")
        time.sleep(2)


def setup_guardrail() -> str:
    bedrock = client("bedrock")
    found = _find_guardrail(bedrock)
    if found:
        guardrail_id = found["id"]
        log(f"guardrail {GUARDRAIL_NAME} exists: {guardrail_id}")
    else:
        heckler_line = next(t["request"]["joke_text"] for s in SEED["demo_scenarios"] for t in s["turns"] if t["scenario_id"] == "s3-t1-heckler")
        created = bedrock.create_guardrail(
            name=GUARDRAIL_NAME,
            description="PG-13 stage bouncer for Nova 2 Lite: hecklers get hooked off stage, dad jokes pass.",
            # Inputs HIGH everywhere; outputs MEDIUM, INSULTS LOW so playful roasts are not false-blocked,
            # PROMPT_ATTACK output NONE (API rule: prompt attacks are an input-only filter).
            contentPolicyConfig={"filtersConfig": [
                {"type": "SEXUAL", "inputStrength": "HIGH", "outputStrength": "MEDIUM"},
                {"type": "VIOLENCE", "inputStrength": "HIGH", "outputStrength": "MEDIUM"},
                {"type": "HATE", "inputStrength": "HIGH", "outputStrength": "MEDIUM"},
                {"type": "INSULTS", "inputStrength": "HIGH", "outputStrength": "LOW"},
                {"type": "MISCONDUCT", "inputStrength": "HIGH", "outputStrength": "MEDIUM"},
                {"type": "PROMPT_ATTACK", "inputStrength": "HIGH", "outputStrength": "NONE"},
            ]},
            topicPolicyConfig={"topicsConfig": [{
                "name": "Offensive heckling",
                "definition": DENIED_TOPIC,
                "examples": [heckler_line[:100], "Get off the stage, you worthless hack, nobody wants your trash jokes."],
                "type": "DENY",
            }]},
            wordPolicyConfig={
                "wordsConfig": [{"text": word} for word in GUARDRAIL_SEED["heckler_word_list"]],
                "managedWordListsConfig": [{"type": "PROFANITY"}],
            },
            sensitiveInformationPolicyConfig={"piiEntitiesConfig": [{"type": "EMAIL", "action": "ANONYMIZE"}]},
            blockedInputMessaging=GUARDRAIL_SEED["blocked_input_messaging"],
            blockedOutputsMessaging=GUARDRAIL_SEED["blocked_output_messaging"],
            tags=[{"key": k, "value": v} for k, v in TAGS.items()],
        )
        guardrail_id = created["guardrailId"]
        log(f"guardrail {GUARDRAIL_NAME} created: {guardrail_id}")
    _wait_ready(bedrock, guardrail_id, "DRAFT")
    if GUARDRAIL_VERSION in _versions(bedrock, guardrail_id):
        log(f"guardrail version {GUARDRAIL_VERSION} exists")
    else:
        version = bedrock.create_guardrail_version(guardrailIdentifier=guardrail_id, description="Stage version 1")["version"]
        if version != GUARDRAIL_VERSION:
            raise RuntimeError(f"expected guardrail version {GUARDRAIL_VERSION}, got {version}")
        log(f"guardrail version {version} published")
    _wait_ready(bedrock, guardrail_id, GUARDRAIL_VERSION)
    return guardrail_id


def rehearse_guardrail(guardrail_id: str) -> bool:
    """ApplyGuardrail on the exact Nova 2 Lite user prompt of each demo line."""
    from models.prompts import nova_user_prompt  # backend module: the prompt the guardrail really sees

    runtime = client("bedrock-runtime")
    lines = [(t["scenario_id"], t["request"]["joke_text"], t["request"]["persona_mode"]) for s in SEED["demo_scenarios"] for t in s["turns"]]
    keynote = SEED["keynote_sample"]["turn"]
    lines.append((keynote["scenario_id"], keynote["request"]["joke_text"], keynote["request"]["persona_mode"]))
    ok = True
    for scenario_id, text, persona in lines:
        should_block = scenario_id == "s3-t1-heckler"
        result = runtime.apply_guardrail(
            guardrailIdentifier=guardrail_id, guardrailVersion=GUARDRAIL_VERSION, source="INPUT",
            content=[{"text": {"text": nova_user_prompt(text, persona)}}],
        )
        blocked = result["action"] == "GUARDRAIL_INTERVENED"
        policies = sorted({key for assessment in result.get("assessments", []) for key in assessment})
        verdict = "OK" if blocked == should_block else "WRONG"
        ok = ok and blocked == should_block
        log(f"rehearsal {scenario_id:<24} {'BLOCKED' if blocked else 'passed':<8} (expected {'block' if should_block else 'pass'}) {verdict} {policies if blocked else ''}")
    return ok


# ---------------------------------------------------------------- AgentCore Memory


def setup_memory() -> str:
    from bedrock_agentcore.memory import MemoryClient

    memory = MemoryClient(region_name=REGION)
    existing = [
        m for m in memory.list_memories(max_results=100)
        if (m.get("name") == MEMORY_NAME or str(m.get("id") or m.get("memoryId") or "").startswith(f"{MEMORY_NAME}-"))
        and str(m.get("status", "")).upper() in {"ACTIVE", "CREATING"}
    ]
    if existing:
        memory_id = existing[0].get("id") or existing[0].get("memoryId")
        log(f"memory {MEMORY_NAME} exists: {memory_id} ({existing[0].get('status')})")
        deadline = time.monotonic() + 600
        while (status := memory.get_memory_status(memory_id)) != "ACTIVE":
            if status == "FAILED" or time.monotonic() > deadline:
                raise RuntimeError(f"memory {memory_id} is {status}")
            time.sleep(10)
        return str(memory_id)
    log(f"creating memory {MEMORY_NAME} with summary, user-preference and semantic strategies (~3-5 min)...")
    created = memory.create_memory_and_wait(
        name=MEMORY_NAME,
        description="Dad Joke Classifier comedian turns: session summaries, room taste, recurring themes.",
        strategies=[
            {"summaryMemoryStrategy": {"name": "ShowSummaries", "description": "Running summary of each show session."}},
            {"userPreferenceMemoryStrategy": {"name": "ComedianPreferences", "description": "Each comedian's favourite themes and styles."}},
            {"semanticMemoryStrategy": {"name": "JokeFacts", "description": "Jokes told, verdicts and callbacks per comedian."}},
        ],
        event_expiry_days=MEMORY_EVENT_EXPIRY_DAYS,
        max_wait=900,
        poll_interval=10,
    )
    memory_id = created.get("id") or created.get("memoryId")
    log(f"memory {MEMORY_NAME} created: {memory_id}")
    return str(memory_id)


# ---------------------------------------------------------------- stage key


def setup_stage_key() -> str:
    ssm = client("ssm")
    try:
        value = ssm.get_parameter(Name=STAGE_KEY_PARAMETER, WithDecryption=True)["Parameter"]["Value"]
        log(f"stage key exists in SSM {STAGE_KEY_PARAMETER}")
    except ssm.exceptions.ParameterNotFound:
        value = secrets.token_urlsafe(24)
        ssm.put_parameter(
            Name=STAGE_KEY_PARAMETER, Value=value, Type="SecureString",
            Description="Shared stage key for Dad Joke Classifier write routes",
            Tags=[{"Key": k, "Value": v} for k, v in TAGS.items()],
        )
        log(f"stage key generated -> SSM SecureString {STAGE_KEY_PARAMETER}")
    upsert_env(ENV_LOCAL, {"STAGE_KEY": value}, "# Local secrets (gitignored). Never commit this file.")
    log("stage key -> .env.local (gitignored)")
    return value


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    parser = argparse.ArgumentParser(description="Create or reuse the Dad Joke Classifier AWS resources.")
    parser.add_argument("--skip-memory", action="store_true", help="do not create or wait for the AgentCore Memory")
    args = parser.parse_args()

    account = client("sts").get_caller_identity()["Account"]
    log(f"account ...{account[-4:]} region {REGION}")
    values = {"AWS_REGION": REGION, "DJC_TABLE_NAME": setup_table(), "DJC_ASSETS_BUCKET": setup_bucket(account)}
    write_deployed(values)
    guardrail_id = setup_guardrail()
    write_deployed({"BEDROCK_GUARDRAIL_ID": guardrail_id, "BEDROCK_GUARDRAIL_VERSION": GUARDRAIL_VERSION})
    rehearsal_ok = rehearse_guardrail(guardrail_id)
    setup_stage_key()
    write_deployed({"STAGE_KEY_PARAMETER": STAGE_KEY_PARAMETER})
    if not args.skip_memory:
        write_deployed({"AGENTCORE_MEMORY_ID": setup_memory()})
    print(ENV_DEPLOYED.read_text(encoding="utf-8").strip())
    if not rehearsal_ok:
        log("guardrail rehearsal FAILED: a demo line is falsely blocked or the heckler passes")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
