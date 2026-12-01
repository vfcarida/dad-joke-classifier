"""Official rules compliance audit: LICENSE, .kiro tracking, secret hygiene, English-only, disclosure.

Usage (from the repo root):
    python scripts/compliance_audit.py

Scans every tracked file plus every untracked file that `git add -A` would stage, so it audits
exactly what the next push would publish. Never prints secret values, only file names and rule ids.
Exit code 0 when every check passes, 1 otherwise.
"""
from __future__ import annotations

import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.stdout.reconfigure(encoding="utf-8")

SECRET_RULES = {
    "aws-access-key-id": re.compile(rb"\b(AKIA|ASIA)[0-9A-Z]{16}\b"),
    "aws-secret-access-key": re.compile(rb"(?i)aws_secret_access_key\s*[=:]\s*['\"]?[A-Za-z0-9/+=]{40}"),
    "aws-session-token": re.compile(rb"(?i)aws_session_token\s*[=:]\s*['\"]?[A-Za-z0-9/+=]{100,}"),
    "private-key-block": re.compile(rb"-----BEGIN (RSA |EC |OPENSSH |)PRIVATE KEY-----"),
    "github-token": re.compile(rb"\bgh[pousr]_[A-Za-z0-9]{36,}\b"),
    "bearer-token": re.compile(rb"(?i)authorization:\s*bearer\s+[A-Za-z0-9._-]{20,}"),
}
FORBIDDEN_PATHS = (
    re.compile(r"(^|/)\.env(?!\.example$)[^/]*$"),
    re.compile(r"(^|/)\.ml_cache/"),
    re.compile(r"(^|/)\.venv/"),
    re.compile(r"(^|/)node_modules/"),
    re.compile(r"(^|/)cdk\.out/"),
    re.compile(r"\.(pem|key|p12|pfx)$"),
)
# Common Portuguese/Spanish words that should never appear in English-only code, UI or docs.
NON_ENGLISH = re.compile(
    r"(?i)\b(n[aã]o|voc[eê]|est[aá]|tamb[eé]m|obrigad[oa]|ol[aá]|pergunta|resposta|usu[aá]rio|"
    r"configura[cç][aã]o|piada|risada|plateia|n[uú]mero|aten[cç][aã]o|execute tudo|permiss[aã]o)\b"
)
TEXT_SUFFIXES = {".py", ".ts", ".tsx", ".mjs", ".js", ".json", ".md", ".yml", ".yaml", ".toml", ".txt", ".css", ".svg", ".example"}
# MISSION_BRIEF.md is the pre-existing planning input; this script holds the word list itself.
ENGLISH_EXEMPT = {"MISSION_BRIEF.md", "scripts/compliance_audit.py"}


def git(*args: str) -> str:
    return subprocess.run(["git", *args], cwd=ROOT, capture_output=True, text=True, encoding="utf-8", check=True).stdout


def publishable_files() -> list[str]:
    tracked = git("ls-files").splitlines()
    pending = [m.group(1) for m in re.finditer(r"^add '(.+)'$", git("add", "-A", "--dry-run"), re.M)]
    return sorted({p for p in tracked + pending if (ROOT / p).is_file()})


def stage_key() -> bytes:
    for name in (".env.local", ".env", ".env.deployed"):
        path = ROOT / name
        if path.is_file():
            for line in path.read_text(encoding="utf-8").splitlines():
                if line.startswith("STAGE_KEY=") and len(line) > len("STAGE_KEY=") + 8:
                    return line.split("=", 1)[1].strip().encode("utf-8")
    return b""


def main() -> int:
    files = publishable_files()
    results: list[tuple[str, bool, str]] = []

    lic = ROOT / "LICENSE"
    lic_ok = lic.is_file() and lic.read_text(encoding="utf-8").startswith("MIT License") and "LICENSE" in files
    results.append(("1. MIT LICENSE at repo root (tracked)", lic_ok, "LICENSE starts with 'MIT License'" if lic_ok else "missing or not MIT"))

    kiro = [f for f in files if f.startswith(".kiro/")]
    groups = {g: any(f.startswith(f".kiro/{g}/") for f in kiro) for g in ("steering", "specs", "hooks")}
    ignored = subprocess.run(["git", "check-ignore", "-q", ".kiro/steering/00-mission-dad-joke-classifier.md"], cwd=ROOT).returncode == 0
    kiro_ok = all(groups.values()) and not ignored
    results.append(("2. .kiro/ steering, specs, hooks tracked, not ignored", kiro_ok,
                    f"{len(kiro)} files; " + ", ".join(f"{g}={'yes' if v else 'NO'}" for g, v in groups.items()) + f"; ignored={ignored}"))

    key = stage_key()
    hits: list[str] = []
    for f in files:
        if any(rule.search(f) for rule in FORBIDDEN_PATHS):
            hits.append(f"{f} (forbidden path)")
            continue
        data = (ROOT / f).read_bytes()
        hits += [f"{f} ({rule_id})" for rule_id, rule in SECRET_RULES.items() if rule.search(data)]
        if key and key in data:
            hits.append(f"{f} (live stage key)")
    results.append(("3. Zero secrets, .env*, .ml_cache in publishable files", not hits,
                    f"{len(files)} files scanned, live stage key checked={bool(key)}" if not hits else "; ".join(hits)))

    words: list[str] = []
    for f in files:
        path = ROOT / f
        if f in ENGLISH_EXEMPT or (path.suffix not in TEXT_SUFFIXES and path.name not in TEXT_SUFFIXES):
            continue
        for n, line in enumerate(path.read_text(encoding="utf-8", errors="replace").splitlines(), 1):
            if m := NON_ENGLISH.search(line):
                words.append(f"{f}:{n} '{m.group(0)}'")
    results.append(("4. English-only code, UI copy, docs, scripts", not words,
                    "no non-English words found" if not words else "; ".join(words[:10])))

    disclosure = ROOT / "docs" / "PREEXISTING_DISCLOSURE.md"
    text = disclosure.read_text(encoding="utf-8") if disclosure.is_file() else ""
    needed = ["strands-agents", "bedrock-agentcore", "boto3", "numpy", "fastapi", "uvicorn", "pydantic", "httpx",
              "@modelcontextprotocol/sdk", "express", "cors", "zod", "@aws-sdk/client-bedrock-agentcore", "esbuild", "tsx",
              "next", "react", "lucide-react", "server-only", "tailwindcss", "playwright-core", "typescript"]
    missing = [p for p in needed if f"`{p}" not in text]
    affirmed = "Submission Period" in text
    disc_ok = bool(text) and not missing and affirmed and "docs/PREEXISTING_DISCLOSURE.md" in files
    results.append(("5. Pre-existing & open-source disclosure", disc_ok,
                    "all direct dependencies listed, Submission Period affirmation present" if disc_ok
                    else f"missing={missing} affirmation={affirmed}"))

    width = max(len(name) for name, _, _ in results)
    print("Official Rules Compliance Matrix")
    for name, ok, detail in results:
        print(f"{'PASS' if ok else 'FAIL'}  {name.ljust(width)}  {detail}")
    passed = sum(ok for _, ok, _ in results)
    print(f"{passed}/{len(results)} PASS")
    return 0 if passed == len(results) else 1


if __name__ == "__main__":
    raise SystemExit(main())
