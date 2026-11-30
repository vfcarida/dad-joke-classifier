"""Idempotent public HTTPS deploy of backend/ (FastAPI), mcp-server/ and frontend/ on one host.

Why one host: the device bridge keeps live stage state, stateful MCP sessions and 20-second
tv-state long-polls in memory, so it needs a long-running process (Lambda runs one request per
instance; App Runner is closed to new customers). The FastAPI backend sits next to it so its
Fire TV broadcast is a loopback call.

  EC2 t3.medium (Amazon Linux 2023, default VPC, IMDSv2, least-privilege instance role)
    :8080 backend FastAPI  -> CloudFront <api>.cloudfront.net
    :8081 mcp-server       -> CloudFront <mcp>.cloudfront.net  (BACKEND_MODE=agentcore -> AgentCore Runtime)
    :3000 Next.js          -> CloudFront <web>.cloudfront.net  (interim URL until Amplify is connected)
  The security group admits only the CloudFront origin-facing prefix list. Config (incl. STAGE_KEY)
  lives in an SSM SecureString; code ships as a zip in the assets bucket; updates run over SSM.

Usage (repo root, after setup_aws_resources.py and deploy_agentcore.py):
    python infra/deploy_cloud_host.py
    python infra/deploy_cloud_host.py --backend-mode http     # bridge -> on-host FastAPI instead
"""

import argparse
import hashlib
import io
import json
import sys
import time
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from venv_bootstrap import ensure_backend_env  # noqa: E402

ensure_backend_env()

import boto3  # noqa: E402
from botocore.config import Config  # noqa: E402
from botocore.exceptions import ClientError  # noqa: E402

REGION = "us-east-1"
CLIENT_CONFIG = Config(connect_timeout=3, read_timeout=30, retries={"max_attempts": 3, "mode": "adaptive"})
NAME = "dad-joke-classifier-host"
TAGS = {"project": "dad-joke-classifier", "stage": "reinvent-2026-hackathon"}
INSTANCE_TYPE = "t3.medium"
AMI_PARAMETER = "/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64"
HOST_ENV_PARAMETER = "/dad-joke-classifier/host-env"
BUNDLE_KEY = "deploy/app-bundle.zip"
ENV_DEPLOYED = ROOT / ".env.deployed"
ENV_LOCAL = ROOT / ".env.local"
PORTS = {"api": 8080, "mcp": 8081, "web": 3000}
CACHING_DISABLED = "4135ea2d-6df8-44a3-9df3-4b5a84be39ad"  # Managed-CachingDisabled
CACHING_OPTIMIZED = "658327ea-f89d-4fab-a63d-7e88639e58f6"  # Managed-CachingOptimized
ALL_VIEWER_EXCEPT_HOST = "b689b0a8-53d0-40ab-baf2-68738e2966ac"  # Managed-AllViewerExceptHostHeader
NOVA_EMBED = "amazon.nova-2-multimodal-embeddings-v1:0"
TITAN_EMBED = "amazon.titan-embed-text-v2:0"
PROFILES = {"us.amazon.nova-2-lite-v1:0": "amazon.nova-2-lite-v1:0", "us.anthropic.claude-sonnet-4-6": "anthropic.claude-sonnet-4-6"}
PROFILE_REGIONS = ("us-east-1", "us-east-2", "us-west-2")

# Repo content shipped to the host (code only: no env files, caches, venvs or node_modules).
BUNDLE_ROOTS = ("backend", "contracts", "mcp-server", "frontend")
EXCLUDED_PARTS = {".venv", "node_modules", ".next", "dist", "__pycache__", ".ml_cache", "vendor", "tests", ".pytest_cache"}


def log(message: str) -> None:
    print(f"[host] {message}", flush=True)


def aws(service: str):
    return boto3.client(service, region_name=REGION, config=CLIENT_CONFIG)


def read_env(path: Path) -> dict[str, str]:
    values: dict[str, str] = {}
    if path.exists():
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
        out.append(f"{key}={pending.pop(key)}" if "=" in line and key in pending else line)
    out.extend(f"{k}={v}" for k, v in pending.items())
    ENV_DEPLOYED.write_text("\n".join(out) + "\n", encoding="utf-8")


# ---------------------------------------------------------------- IAM


def host_policy(account: str, env: dict[str, str]) -> dict:
    models = [f"arn:aws:bedrock:{REGION}::foundation-model/{NOVA_EMBED}", f"arn:aws:bedrock:{REGION}::foundation-model/{TITAN_EMBED}"]
    for profile, model in PROFILES.items():
        models.append(f"arn:aws:bedrock:{REGION}:{account}:inference-profile/{profile}")
        models.extend(f"arn:aws:bedrock:{region}::foundation-model/{model}" for region in PROFILE_REGIONS)
    bucket = env["DJC_ASSETS_BUCKET"]
    statements = [
        {"Sid": "BedrockModels", "Effect": "Allow", "Action": ["bedrock:InvokeModel", "bedrock:InvokeModelWithResponseStream"], "Resource": models},
        {"Sid": "StageGuardrail", "Effect": "Allow", "Action": ["bedrock:ApplyGuardrail"],
         "Resource": [f"arn:aws:bedrock:{REGION}:{account}:guardrail/{env['BEDROCK_GUARDRAIL_ID']}"]},
        {"Sid": "ComedyMemory", "Effect": "Allow",
         "Action": ["bedrock-agentcore:CreateEvent", "bedrock-agentcore:GetEvent", "bedrock-agentcore:ListEvents",
                    "bedrock-agentcore:ListSessions", "bedrock-agentcore:RetrieveMemoryRecords",
                    "bedrock-agentcore:ListMemoryRecords", "bedrock-agentcore:GetMemoryRecord", "bedrock-agentcore:GetMemory"],
         "Resource": [f"arn:aws:bedrock-agentcore:{REGION}:{account}:memory/{env['AGENTCORE_MEMORY_ID']}"]},
        {"Sid": "StageState", "Effect": "Allow", "Action": ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:Query"],
         "Resource": [f"arn:aws:dynamodb:{REGION}:{account}:table/{env['DJC_TABLE_NAME']}"]},
        {"Sid": "DeployArtifacts", "Effect": "Allow", "Action": ["s3:GetObject"],
         "Resource": [f"arn:aws:s3:::{bucket}/deploy/*", f"arn:aws:s3:::{bucket}/ml/*"]},
        {"Sid": "HostConfig", "Effect": "Allow", "Action": ["ssm:GetParameter"],
         "Resource": [f"arn:aws:ssm:{REGION}:{account}:parameter{HOST_ENV_PARAMETER}"]},
    ]
    if env.get("AGENTCORE_RUNTIME_ARN"):
        arn = env["AGENTCORE_RUNTIME_ARN"]
        statements.append({"Sid": "JudgeRuntime", "Effect": "Allow", "Action": ["bedrock-agentcore:InvokeAgentRuntime"], "Resource": [arn, f"{arn}/*"]})
    return {"Version": "2012-10-17", "Statement": statements}


def ensure_role(account: str, env: dict[str, str]) -> str:
    iam = aws("iam")
    trust = {"Version": "2012-10-17", "Statement": [{"Effect": "Allow", "Principal": {"Service": "ec2.amazonaws.com"}, "Action": "sts:AssumeRole",
                                                     "Condition": {"StringEquals": {"aws:SourceAccount": account}}}]}
    try:
        iam.get_role(RoleName=NAME)
        log(f"IAM role {NAME} exists")
    except iam.exceptions.NoSuchEntityException:
        iam.create_role(RoleName=NAME, AssumeRolePolicyDocument=json.dumps(trust), Description="Dad Joke Classifier stage host",
                        Tags=[{"Key": k, "Value": v} for k, v in TAGS.items()])
        log(f"IAM role {NAME} created")
    iam.attach_role_policy(RoleName=NAME, PolicyArn="arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore")
    iam.put_role_policy(RoleName=NAME, PolicyName="dad-joke-classifier-host", PolicyDocument=json.dumps(host_policy(account, env)))
    try:
        iam.get_instance_profile(InstanceProfileName=NAME)
    except iam.exceptions.NoSuchEntityException:
        iam.create_instance_profile(InstanceProfileName=NAME)
        iam.add_role_to_instance_profile(InstanceProfileName=NAME, RoleName=NAME)
        log(f"instance profile {NAME} created")
    return NAME


# ---------------------------------------------------------------- network


def default_vpc() -> str:
    """The account's AWS default VPC; recreated (CreateDefaultVpc: no custom subnets, NAT or peering) if it was deleted."""
    ec2 = aws("ec2")
    vpcs = ec2.describe_vpcs(Filters=[{"Name": "isDefault", "Values": ["true"]}])["Vpcs"]
    if vpcs:
        return vpcs[0]["VpcId"]
    vpc = ec2.create_default_vpc()["Vpc"]["VpcId"]
    log(f"no default VPC in {REGION}: recreated the AWS default VPC {vpc}")
    ec2.get_waiter("vpc_available").wait(VpcIds=[vpc])
    return vpc


def ensure_security_group() -> str:
    ec2 = aws("ec2")
    vpc = default_vpc()
    found = ec2.describe_security_groups(Filters=[{"Name": "group-name", "Values": [NAME]}, {"Name": "vpc-id", "Values": [vpc]}])["SecurityGroups"]
    if found:
        group = found[0]["GroupId"]
        log(f"security group {NAME} exists: {group}")
        return group
    group = ec2.create_security_group(GroupName=NAME, Description="Dad Joke Classifier origin: CloudFront only", VpcId=vpc,
                                      TagSpecifications=[{"ResourceType": "security-group", "Tags": [{"Key": "Name", "Value": NAME}]}])["GroupId"]
    prefix = ec2.describe_managed_prefix_lists(Filters=[{"Name": "prefix-list-name", "Values": ["com.amazonaws.global.cloudfront.origin-facing"]}])["PrefixLists"][0]["PrefixListId"]
    # One rule (the CloudFront prefix list weighs ~55 of the 60 rules per group): ports 3000-8081, CloudFront only.
    ec2.authorize_security_group_ingress(GroupId=group, IpPermissions=[{
        "IpProtocol": "tcp", "FromPort": PORTS["web"], "ToPort": PORTS["mcp"],
        "PrefixListIds": [{"PrefixListId": prefix, "Description": "CloudFront origin-facing only"}],
    }])
    log(f"security group {NAME} created: {group} (CloudFront {prefix} -> tcp {PORTS['web']}-{PORTS['mcp']})")
    return group


# ---------------------------------------------------------------- code + config


def build_bundle() -> tuple[bytes, str]:
    buffer = io.BytesIO()
    count = 0
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        for top in BUNDLE_ROOTS:
            for path in sorted((ROOT / top).rglob("*")):
                rel = path.relative_to(ROOT)
                if not path.is_file() or EXCLUDED_PARTS & set(rel.parts) or path.name.startswith(".env") or path.name == "next-env.d.ts":
                    continue
                info = zipfile.ZipInfo(rel.as_posix(), date_time=(2026, 1, 1, 0, 0, 0))
                info.external_attr = 0o644 << 16
                info.compress_type = zipfile.ZIP_DEFLATED
                archive.writestr(info, path.read_bytes())
                count += 1
    data = buffer.getvalue()
    digest = hashlib.sha256(data).hexdigest()[:16]
    log(f"bundle: {count} files, {len(data) // 1024} KiB, sha256 {digest}")
    return data, digest


def put_host_env(values: dict[str, str]) -> None:
    body = "\n".join(f"{k}={v}" for k, v in values.items()) + "\n"
    aws("ssm").put_parameter(Name=HOST_ENV_PARAMETER, Value=body, Type="SecureString", Overwrite=True,
                             Description="Dad Joke Classifier host environment (includes the stage key)")
    log(f"host config -> SSM SecureString {HOST_ENV_PARAMETER} ({len(values)} keys)")


DEPLOY_SCRIPT = r"""#!/bin/bash
# Installs or updates the Dad Joke Classifier stack on this host (idempotent; run as root).
set -euo pipefail
export HOME=/root PATH=/usr/local/bin:$PATH UV_PYTHON_INSTALL_DIR=/opt/uv-python
REGION=us-east-1 BUCKET=__BUCKET__ APP=/opt/djc
id djc >/dev/null 2>&1 || useradd --system --create-home --shell /sbin/nologin djc
install -d -m 700 /etc/djc
aws ssm get-parameter --region $REGION --name __HOST_ENV__ --with-decryption --query Parameter.Value --output text > /etc/djc/host.env.new
chmod 600 /etc/djc/host.env.new && mv /etc/djc/host.env.new /etc/djc/host.env
aws s3 cp --region $REGION s3://$BUCKET/__BUNDLE__ /tmp/app-bundle.zip --only-show-errors
mkdir -p $APP && unzip -oq /tmp/app-bundle.zip -d $APP
cd $APP/backend
[ -x .venv/bin/python ] || uv venv --python 3.12 .venv
uv pip install --python .venv/bin/python -q -r requirements.txt
mkdir -p .ml_cache
[ -f .ml_cache/centroids.json ] || aws s3 cp --region $REGION s3://$BUCKET/ml/centroids-snapshot.json .ml_cache/centroids.json --only-show-errors || true
cd $APP/mcp-server && npm ci --no-audit --no-fund --loglevel=error && npm run build --silent
cd $APP/frontend && set -a && . /etc/djc/host.env && set +a && npm ci --no-audit --no-fund --loglevel=error && npm run build
chown -R djc:djc $APP
systemctl daemon-reload
systemctl enable djc-backend djc-mcp djc-web
systemctl restart djc-backend djc-mcp djc-web
echo "djc-deploy done $(date -u +%FT%TZ)"
"""

UNIT = """[Unit]
Description=Dad Joke Classifier {name}
After=network-online.target
Wants=network-online.target

[Service]
User=djc
WorkingDirectory={workdir}
Environment={environment}
EnvironmentFile=/etc/djc/host.env
ExecStart={command}
Restart=always
RestartSec=2

[Install]
WantedBy=multi-user.target
"""

UNITS = {
    "djc-backend": UNIT.format(name="backend (FastAPI :8080)", workdir="/opt/djc",
                               environment="PORT=8080 HOST=0.0.0.0 PYTHONUTF8=1 MCP_SERVER_URL=http://127.0.0.1:8081",
                               command="/opt/djc/backend/.venv/bin/python backend/server.py"),
    "djc-mcp": UNIT.format(name="device bridge (MCP :8081)", workdir="/opt/djc/mcp-server",
                           environment="PORT=8081 HOST=0.0.0.0 BACKEND_URL=http://127.0.0.1:8080 NODE_ENV=production",
                           command="/usr/local/bin/node dist/server.cjs"),
    "djc-web": UNIT.format(name="frontend (Next.js :3000)", workdir="/opt/djc/frontend",
                           environment="PORT=3000 MCP_URL=http://127.0.0.1:8081 BACKEND_URL=http://127.0.0.1:8080 NODE_ENV=production NEXT_TELEMETRY_DISABLED=1",
                           command="/usr/local/bin/node node_modules/next/dist/bin/next start -p 3000 -H 0.0.0.0"),
}


def user_data(bucket: str) -> str:
    script = DEPLOY_SCRIPT.replace("__BUCKET__", bucket).replace("__HOST_ENV__", HOST_ENV_PARAMETER).replace("__BUNDLE__", BUNDLE_KEY)
    units = "\n".join(f"cat > /etc/systemd/system/{name}.service <<'UNIT_EOF'\n{body}UNIT_EOF" for name, body in UNITS.items())
    return f"""#!/bin/bash
set -euxo pipefail
exec > >(tee -a /var/log/djc-bootstrap.log) 2>&1
dnf install -y -q unzip tar xz
NODE_TARBALL=$(curl -fsSL https://nodejs.org/dist/latest-v22.x/SHASUMS256.txt | grep -o 'node-v22[^ ]*-linux-x64.tar.xz' | head -1)
curl -fsSL "https://nodejs.org/dist/latest-v22.x/$NODE_TARBALL" -o /tmp/node.tar.xz
mkdir -p /opt/node && tar -xJf /tmp/node.tar.xz -C /opt/node --strip-components=1
ln -sf /opt/node/bin/node /usr/local/bin/node && ln -sf /opt/node/bin/npm /usr/local/bin/npm && ln -sf /opt/node/bin/npx /usr/local/bin/npx
curl -LsSf https://astral.sh/uv/install.sh | env UV_INSTALL_DIR=/usr/local/bin UV_NO_MODIFY_PATH=1 sh
{units}
cat > /usr/local/bin/djc-deploy <<'DEPLOY_EOF'
{script}DEPLOY_EOF
chmod 755 /usr/local/bin/djc-deploy
/usr/local/bin/djc-deploy
"""


# ---------------------------------------------------------------- EC2


def find_instance() -> dict | None:
    reservations = aws("ec2").describe_instances(Filters=[
        {"Name": "tag:Name", "Values": [NAME]}, {"Name": "instance-state-name", "Values": ["pending", "running", "stopping", "stopped"]},
    ])["Reservations"]
    instances = [i for r in reservations for i in r["Instances"]]
    return instances[0] if instances else None


def launch_instance(group: str, bucket: str) -> dict:
    ec2 = aws("ec2")
    ami = aws("ssm").get_parameter(Name=AMI_PARAMETER)["Parameter"]["Value"]
    for attempt in range(12):  # a fresh instance profile takes a few seconds to propagate
        try:
            instance = ec2.run_instances(
                ImageId=ami, InstanceType=INSTANCE_TYPE, MinCount=1, MaxCount=1,
                IamInstanceProfile={"Name": NAME}, SecurityGroupIds=[group], UserData=user_data(bucket),
                MetadataOptions={"HttpTokens": "required", "HttpEndpoint": "enabled", "HttpPutResponseHopLimit": 2},
                BlockDeviceMappings=[{"DeviceName": "/dev/xvda", "Ebs": {"VolumeSize": 20, "VolumeType": "gp3", "Encrypted": True, "DeleteOnTermination": True}}],
                TagSpecifications=[{"ResourceType": "instance", "Tags": [{"Key": "Name", "Value": NAME}, *({"Key": k, "Value": v} for k, v in TAGS.items())]}],
            )["Instances"][0]
            break
        except ClientError as error:
            if "instance profile" not in str(error).lower() or attempt == 11:
                raise
            time.sleep(5)
    log(f"launched {instance['InstanceId']} ({INSTANCE_TYPE}, {ami})")
    ec2.get_waiter("instance_running").wait(InstanceIds=[instance["InstanceId"]])
    return ec2.describe_instances(InstanceIds=[instance["InstanceId"]])["Reservations"][0]["Instances"][0]


def redeploy_over_ssm(instance_id: str) -> None:
    ssm = aws("ssm")
    command = ssm.send_command(InstanceIds=[instance_id], DocumentName="AWS-RunShellScript", TimeoutSeconds=1800,
                               Parameters={"commands": ["/usr/local/bin/djc-deploy"]}, Comment="djc redeploy")["Command"]["CommandId"]
    log(f"SSM redeploy {command} on {instance_id} ...")
    while True:
        time.sleep(10)
        try:
            result = ssm.get_command_invocation(CommandId=command, InstanceId=instance_id)
        except ssm.exceptions.InvocationDoesNotExist:
            continue
        if result["Status"] not in {"Pending", "InProgress", "Delayed"}:
            tail = "\n".join((result.get("StandardOutputContent") or "").strip().splitlines()[-5:])
            if result["Status"] != "Success":
                raise SystemExit(f"redeploy {result['Status']}: {tail}\n{(result.get('StandardErrorContent') or '')[-1500:]}")
            log(f"redeploy done: {tail}")
            return


# ---------------------------------------------------------------- CloudFront


def ensure_distribution(role: str, origin_dns: str) -> str:
    cloudfront = aws("cloudfront")
    comment = f"dad-joke-classifier-{role}"
    existing = [d for d in cloudfront.list_distributions().get("DistributionList", {}).get("Items", []) if d.get("Comment") == comment]
    origin = {
        "Id": "host", "DomainName": origin_dns,
        "CustomOriginConfig": {"HTTPPort": PORTS[role], "HTTPSPort": 443, "OriginProtocolPolicy": "http-only",
                               "OriginReadTimeout": 60, "OriginKeepaliveTimeout": 5,
                               "OriginSslProtocols": {"Quantity": 1, "Items": ["TLSv1.2"]}},
    }
    methods = {"Quantity": 7, "Items": ["GET", "HEAD", "OPTIONS", "PUT", "PATCH", "POST", "DELETE"],
               "CachedMethods": {"Quantity": 2, "Items": ["GET", "HEAD"]}}
    default = {"TargetOriginId": "host", "ViewerProtocolPolicy": "redirect-to-https", "AllowedMethods": methods,
               "CachePolicyId": CACHING_DISABLED, "OriginRequestPolicyId": ALL_VIEWER_EXCEPT_HOST, "Compress": True}
    behaviors = {"Quantity": 0}
    if role == "web":  # hashed Next.js assets are immutable: cache them at the edge for the Fire TV
        behaviors = {"Quantity": 1, "Items": [{
            "PathPattern": "/_next/static/*", "TargetOriginId": "host", "ViewerProtocolPolicy": "redirect-to-https",
            "AllowedMethods": {"Quantity": 2, "Items": ["GET", "HEAD"], "CachedMethods": {"Quantity": 2, "Items": ["GET", "HEAD"]}},
            "CachePolicyId": CACHING_OPTIMIZED, "Compress": True,
        }]}
    config = {
        "CallerReference": comment, "Comment": comment, "Enabled": True, "PriceClass": "PriceClass_100", "HttpVersion": "http2",
        "Origins": {"Quantity": 1, "Items": [origin]}, "DefaultCacheBehavior": default, "CacheBehaviors": behaviors,
    }
    if existing:
        dist_id = existing[0]["Id"]
        current = cloudfront.get_distribution_config(Id=dist_id)
        if current["DistributionConfig"]["Origins"]["Items"][0]["DomainName"] != origin_dns:
            updated = current["DistributionConfig"]
            updated["Origins"] = config["Origins"]
            cloudfront.update_distribution(Id=dist_id, IfMatch=current["ETag"], DistributionConfig=updated)
            log(f"CloudFront {comment}: origin -> {origin_dns}")
        domain = existing[0]["DomainName"]
        log(f"CloudFront {comment} exists: https://{domain}")
        return domain
    created = cloudfront.create_distribution_with_tags(DistributionConfigWithTags={
        "DistributionConfig": config, "Tags": {"Items": [{"Key": k, "Value": v} for k, v in TAGS.items()]}})
    domain = created["Distribution"]["DomainName"]
    log(f"CloudFront {comment} created: https://{domain} (deploying, ~5 min)")
    return domain


# ---------------------------------------------------------------- verify


def wait_healthy(urls: dict[str, str], timeout_s: int = 1500) -> None:
    deadline = time.monotonic() + timeout_s
    pending = dict(urls)
    while pending and time.monotonic() < deadline:
        for role, url in list(pending.items()):
            try:
                with urllib.request.urlopen(url, timeout=10) as response:  # noqa: S310 - our own HTTPS endpoints
                    if response.status == 200:
                        log(f"{role:<4} healthy: {url} -> HTTP 200")
                        pending.pop(role)
            except Exception:  # noqa: BLE001 - CloudFront still deploying or the host still building
                pass
        if pending:
            time.sleep(15)
    if pending:
        raise SystemExit(f"not healthy after {timeout_s // 60} min: {pending} (see /var/log/djc-bootstrap.log via SSM)")


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    env = read_env(ENV_DEPLOYED)
    parser = argparse.ArgumentParser(description="Deploy backend + mcp-server + frontend behind CloudFront.")
    parser.add_argument("--backend-mode", choices=["agentcore", "http"], default="agentcore" if env.get("AGENTCORE_RUNTIME_ARN") else "http")
    args = parser.parse_args()
    stage_key = read_env(ENV_LOCAL).get("STAGE_KEY")
    if not stage_key:
        raise SystemExit("STAGE_KEY missing from .env.local: run python infra/setup_aws_resources.py first")
    account = aws("sts").get_caller_identity()["Account"]
    bucket = env["DJC_ASSETS_BUCKET"]

    ensure_role(account, env)
    group = ensure_security_group()
    instance = find_instance()
    data, digest = build_bundle()
    aws("s3").put_object(Bucket=bucket, Key=BUNDLE_KEY, Body=data, ContentType="application/zip", Metadata={"sha256": digest})
    if instance is None:
        # Domains are needed in the host config (NEXT_PUBLIC_* are baked into the frontend build),
        # so write a placeholder config, launch, then create the distributions and the real config.
        put_host_env({"AWS_REGION": REGION})
        instance = launch_instance(group, bucket)
    origin = instance["PublicDnsName"]
    domains = {role: ensure_distribution(role, origin) for role in ("api", "mcp", "web")}
    values = {
        "AWS_REGION": REGION,
        "BEDROCK_GUARDRAIL_ID": env["BEDROCK_GUARDRAIL_ID"],
        "BEDROCK_GUARDRAIL_VERSION": env["BEDROCK_GUARDRAIL_VERSION"],
        "AGENTCORE_MEMORY_ID": env["AGENTCORE_MEMORY_ID"],
        "DJC_TABLE_NAME": env["DJC_TABLE_NAME"],
        "STAGE_KEY": stage_key,
        "CORS_ORIGINS": "*",
        "BACKEND_MODE": args.backend_mode,
        "NEXT_PUBLIC_API_URL": f"https://{domains['api']}",
        "NEXT_PUBLIC_MCP_URL": f"https://{domains['mcp']}",
    }
    if args.backend_mode == "agentcore":
        values["AGENTCORE_RUNTIME_ARN"] = env["AGENTCORE_RUNTIME_ARN"]
    put_host_env(values)
    upsert_env({
        "HOST_INSTANCE_ID": instance["InstanceId"],
        "LIVE_BACKEND_URL": f"https://{domains['api']}",
        "LIVE_MCP_URL": f"https://{domains['mcp']}",
        "LIVE_WEB_URL": f"https://{domains['web']}",
        "BRIDGE_BACKEND_MODE": args.backend_mode,
    })
    # Never race the first boot: its user-data installs Node 22 + Python 3.12 and builds once (~6-8 min).
    # The SSM redeploy then rebuilds with the final config, so NEXT_PUBLIC_* point at the CloudFront URLs.
    log("waiting for the host's SSM agent and first-boot user-data ...")
    wait_for_ssm(instance["InstanceId"])
    redeploy_over_ssm(instance["InstanceId"])
    wait_healthy({
        "api": f"https://{domains['api']}/health",
        "mcp": f"https://{domains['mcp']}/health",
        "web": f"https://{domains['web']}/api/health",
    })
    return 0


def wait_for_ssm(instance_id: str, timeout_s: int = 1200) -> None:
    """Wait until the SSM agent is online and the first-boot djc-deploy has finished."""
    ssm = aws("ssm")
    deadline = time.monotonic() + timeout_s
    while time.monotonic() < deadline:
        info = ssm.describe_instance_information(Filters=[{"Key": "InstanceIds", "Values": [instance_id]}]).get("InstanceInformationList", [])
        if info and info[0].get("PingStatus") == "Online":
            break
        time.sleep(10)
    command = ssm.send_command(InstanceIds=[instance_id], DocumentName="AWS-RunShellScript", TimeoutSeconds=1500,
                               Parameters={"commands": ["cloud-init status --wait >/dev/null; tail -n 3 /var/log/djc-bootstrap.log"]})["Command"]["CommandId"]
    while time.monotonic() < deadline:
        time.sleep(10)
        try:
            result = ssm.get_command_invocation(CommandId=command, InstanceId=instance_id)
        except ssm.exceptions.InvocationDoesNotExist:
            continue
        if result["Status"] not in {"Pending", "InProgress", "Delayed"}:
            log(f"first boot finished ({result['Status']}): {(result.get('StandardOutputContent') or '').strip()[-300:]}")
            return
    raise SystemExit("first boot did not finish in time")


if __name__ == "__main__":
    sys.exit(main())
