"""Fast, cross-platform repository guard used by the Kiro hooks in .kiro/hooks/.

Usage:
    python scripts/hook_guard.py                 # PostFileSave hook: fast safety checks
    python scripts/hook_guard.py --repo-hygiene  # Stop hook: safety + hackathon compliance

Default checks:
    * hardcoded AWS access keys / secret keys (matched values are masked in output)
    * .env files git would commit (tracked, or untracked and not ignored)
    * the EOL Claude Sonnet 4 (2025-05-14) model ID in code/config files
      (Markdown is exempt so steering docs can name the ID they forbid)
    * .kiro/ ignored by .gitignore or any other git exclude source
    * `python -m py_compile` on .py files under backend/ and contracts/

--repo-hygiene adds:
    * every .kiro/steering/*.md starts on line 1 with the `inclusion: always` front matter
    * every .kiro/hooks/*.json is a valid "version": "v1" hook file
    * MIT LICENSE, docs/PREEXISTING_DISCLOSURE.md, and .env files ignored by git

Exit codes: 0 clean, 1 findings (listed on stderr). On the Stop hook, exit 1 asks the
agent for another turn. If the identical findings repeat LOOP_LIMIT times in a row, the
script exits 2 instead, which ends the turn and stops a credit-burning fix loop.

The script never reads STDIN, so it behaves the same from a hook, a terminal or CI.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import subprocess
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SELF = Path(__file__).resolve()

SKIP_DIRS = {
    ".git", "node_modules", ".next", ".venv", "venv", "__pycache__",
    ".ml_cache", "dist", "build", "cdk.out", ".amplify",
}
MAX_SCAN_BYTES = 2_000_000
MAX_REPORTED = 30
LOOP_LIMIT = 3
PY_COMPILE_BATCH = 50

AWS_ACCESS_KEY_RE = re.compile(r"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b")
AWS_SECRET_KEY_RE = re.compile(
    r"(?i)aws_secret_access_key[\"']?\s*[:=]\s*[\"']?([A-Za-z0-9/+]{40})(?![A-Za-z0-9/+])"
)
# Built by concatenation so this file never contains the literal it hunts for.
EOL_MODEL_MARKER = "claude-sonnet-4-" + "20250514"
EOL_EXEMPT_SUFFIXES = {".md"}
ENV_TEMPLATES = {".env.example", ".env.sample", ".env.template"}
PY_COMPILE_DIRS = ("backend", "contracts")

STEERING_DIR = ROOT / ".kiro" / "steering"
HOOKS_DIR = ROOT / ".kiro" / "hooks"
EXPECTED_STEERING = (
    "00-mission-dad-joke-classifier.md",
    "01-hackathon-and-os-rules.md",
    "02-bedrock-ml-and-aws-standards.md",
    "03-ui-ux-and-firetv-standards.md",
)
FRONT_MATTER = ["---", "inclusion: always", "---"]
VALID_TRIGGERS = {
    "SessionStart", "SessionEnd", "Stop", "SubagentStop", "UserPromptSubmit",
    "PreToolUse", "PostToolUse", "PermissionRequest",
    "PostFileCreate", "PostFileSave", "PostFileDelete",
    "PreTaskExec", "PostTaskExec", "PreCompact", "PostCompact", "Manual",
}


class Findings:
    def __init__(self) -> None:
        self.items: list[str] = []

    def add(self, check: str, where: str, message: str) -> None:
        self.items.append(f"[{check}] {where}: {message}")

    def __bool__(self) -> bool:
        return bool(self.items)


def rel(path: Path) -> str:
    try:
        return path.resolve().relative_to(ROOT).as_posix()
    except ValueError:
        return path.as_posix()


def mask(secret: str) -> str:
    return secret[:4] + "*" * 8


def run_git(args: list[str], stdin: str | None = None) -> subprocess.CompletedProcess[bytes] | None:
    try:
        return subprocess.run(
            ["git", *args],
            cwd=ROOT,
            input=stdin.encode("utf-8") if stdin is not None else None,
            capture_output=True,
            timeout=15,
            check=False,
        )
    except (OSError, subprocess.SubprocessError):
        return None


def list_candidate_files() -> tuple[list[Path], bool]:
    """Files git would commit: tracked plus untracked-not-ignored. Falls back to a walk."""
    result = run_git(["ls-files", "-z", "--cached", "--others", "--exclude-standard"])
    if result is not None and result.returncode == 0:
        names = result.stdout.decode("utf-8", errors="replace").split("\0")
        files = sorted({ROOT / name for name in names if name})
        return [f for f in files if f.is_file()], True

    files: list[Path] = []
    for path in ROOT.rglob("*"):
        if any(part in SKIP_DIRS for part in path.relative_to(ROOT).parts):
            continue
        if path.is_file():
            files.append(path)
    return sorted(files), False


def read_text(path: Path) -> str | None:
    try:
        if path.stat().st_size > MAX_SCAN_BYTES:
            return None
        data = path.read_bytes()
    except OSError:
        return None
    if b"\0" in data[:8192]:
        return None  # binary
    return data.decode("utf-8", errors="replace")


def gitignore_lines() -> list[str]:
    gitignore = ROOT / ".gitignore"
    if not gitignore.is_file():
        return []
    return gitignore.read_text(encoding="utf-8", errors="replace").splitlines()


# ---------------------------------------------------------------- default checks


def check_content(files: list[Path], findings: Findings) -> None:
    for path in files:
        text = read_text(path)
        if text is None:
            continue
        scan_eol = path.suffix.lower() not in EOL_EXEMPT_SUFFIXES and path.resolve() != SELF
        has_key = AWS_ACCESS_KEY_RE.search(text) or AWS_SECRET_KEY_RE.search(text)
        has_eol = scan_eol and EOL_MODEL_MARKER in text
        if not (has_key or has_eol):
            continue
        for lineno, line in enumerate(text.splitlines(), start=1):
            where = f"{rel(path)}:{lineno}"
            for match in AWS_ACCESS_KEY_RE.finditer(line):
                if not match.group(0).endswith("EXAMPLE"):
                    findings.add("secret", where, f"hardcoded AWS access key {mask(match.group(0))}")
            for match in AWS_SECRET_KEY_RE.finditer(line):
                if "EXAMPLE" not in match.group(1):
                    findings.add("secret", where, f"hardcoded AWS secret key {mask(match.group(1))}")
            if scan_eol and EOL_MODEL_MARKER in line:
                findings.add(
                    "eol-model", where,
                    "EOL Claude Sonnet 4 (20250514) ID; use us.anthropic.claude-sonnet-4-6",
                )


def is_env_file(path: Path) -> bool:
    name = path.name
    return (name == ".env" or name.startswith(".env.")) and name not in ENV_TEMPLATES


def check_env_leaks(files: list[Path], used_git: bool, findings: Findings) -> None:
    env_files = [f for f in files if is_env_file(f)]
    if not env_files:
        return
    if used_git:
        for path in env_files:
            findings.add("env-leak", rel(path), "git would commit this env file; untrack it and keep it ignored")
        return
    patterns = {line.strip() for line in gitignore_lines()}
    if not patterns & {".env", ".env*", ".env.*"}:
        for path in env_files:
            findings.add("env-leak", rel(path), "env file present and .gitignore has no .env pattern")


def kiro_pattern(line: str) -> bool:
    """True when a .gitignore line would ignore .kiro/ or its contents."""
    stripped = line.strip()
    if not stripped or stripped.startswith("#") or stripped.startswith("!"):
        return False
    normalized = stripped.lstrip("/")
    if normalized.startswith("**/"):
        normalized = normalized[3:]
    normalized = normalized.rstrip("/")
    for suffix in ("/**", "/*"):
        if normalized.endswith(suffix):
            normalized = normalized[: -len(suffix)]
    return normalized == ".kiro" or normalized.startswith(".kiro/")


def check_kiro_not_ignored(used_git: bool, findings: Findings) -> None:
    reported: set[str] = set()
    for lineno, line in enumerate(gitignore_lines(), start=1):
        if kiro_pattern(line):
            reported.add(f".gitignore:{lineno}")
            findings.add("kiro-ignored", f".gitignore:{lineno}", f"'{line.strip()}' ignores .kiro/ (must stay committed)")
    if not used_git:
        return
    kiro_dir = ROOT / ".kiro"
    kiro_files = [rel(p) for p in kiro_dir.rglob("*") if p.is_file()] if kiro_dir.is_dir() else []
    if not kiro_files:
        return
    # -v prints "<source>:<line>:<pattern>\t<path>"; "!" patterns mean NOT ignored.
    result = run_git(["check-ignore", "--no-index", "-v", "--stdin"], stdin="\n".join(kiro_files) + "\n")
    if result is None:
        return
    hits: dict[str, tuple[str, int]] = {}
    for row in result.stdout.decode("utf-8", errors="replace").splitlines():
        meta, _, _path = row.partition("\t")
        source, _, rest = meta.partition(":")
        lineno, _, pattern = rest.partition(":")
        if not pattern or pattern.startswith("!"):
            continue
        source_label = rel(Path(source)) if Path(source).is_absolute() else source
        key = f"{source_label}:{lineno}"
        hits[key] = (pattern, hits.get(key, (pattern, 0))[1] + 1)
    for key, (pattern, count) in hits.items():
        if key not in reported:
            findings.add("kiro-ignored", key, f"pattern '{pattern}' ignores {count} .kiro/ file(s) (must stay committed)")


def check_py_compile(files: list[Path], findings: Findings) -> int:
    targets = [
        rel(f) for f in files
        if f.suffix == ".py" and rel(f).split("/", 1)[0] in PY_COMPILE_DIRS
    ]
    for start in range(0, len(targets), PY_COMPILE_BATCH):
        batch = targets[start:start + PY_COMPILE_BATCH]
        try:
            result = subprocess.run(
                [sys.executable, "-m", "py_compile", *batch],
                cwd=ROOT, capture_output=True, text=True, encoding="utf-8",
                errors="replace", timeout=60, check=False,
            )
        except (OSError, subprocess.SubprocessError) as exc:
            findings.add("py-compile", "backend/ contracts/", f"could not run py_compile: {exc}")
            return 0
        if result.returncode != 0:
            detail = (result.stderr or result.stdout).strip().splitlines()[-20:]
            findings.add("py-compile", "backend/ + contracts/", " | ".join(line.strip() for line in detail))
    return len(targets)


# ---------------------------------------------------------------- hygiene checks


def check_steering(findings: Findings) -> None:
    if not STEERING_DIR.is_dir():
        findings.add("steering", ".kiro/steering/", "directory missing")
        return
    for name in EXPECTED_STEERING:
        if not (STEERING_DIR / name).is_file():
            findings.add("steering", f".kiro/steering/{name}", "expected steering file missing")
    for path in sorted(STEERING_DIR.glob("*.md")):
        data = path.read_bytes()
        if data.startswith(b"\xef\xbb\xbf"):
            findings.add("steering", rel(path), "UTF-8 BOM before front matter; save without BOM")
            data = data[3:]
        head = [line.rstrip() for line in data.decode("utf-8", errors="replace").splitlines()[:3]]
        if head != FRONT_MATTER:
            findings.add("steering", rel(path), "lines 1-3 must be exactly '---' / 'inclusion: always' / '---'")


def check_hooks(findings: Findings) -> None:
    hook_files = sorted(HOOKS_DIR.glob("*.json")) if HOOKS_DIR.is_dir() else []
    if not hook_files:
        findings.add("hooks", ".kiro/hooks/", "no hook JSON files found")
        return
    for path in hook_files:
        where = rel(path)
        try:
            raw = path.read_bytes()
            if raw.startswith(b"\xef\xbb\xbf"):
                findings.add("hooks", where, "UTF-8 BOM at file start; save without BOM")
                raw = raw[3:]
            doc = json.loads(raw.decode("utf-8"))
        except (OSError, UnicodeDecodeError, json.JSONDecodeError) as exc:
            findings.add("hooks", where, f"invalid JSON: {exc}")
            continue
        if not isinstance(doc, dict) or doc.get("version") != "v1":
            findings.add("hooks", where, 'top-level "version" must be "v1"')
            continue
        hooks = doc.get("hooks")
        if not isinstance(hooks, list) or not hooks:
            findings.add("hooks", where, '"hooks" must be a non-empty array')
            continue
        for index, hook in enumerate(hooks):
            label = f"{where} hooks[{index}]"
            if not isinstance(hook, dict):
                findings.add("hooks", label, "hook must be an object")
                continue
            if not isinstance(hook.get("name"), str) or not hook["name"].strip():
                findings.add("hooks", label, '"name" is required')
            if hook.get("trigger") not in VALID_TRIGGERS:
                findings.add("hooks", label, f'unknown "trigger" {hook.get("trigger")!r}')
            matcher = hook.get("matcher")
            if matcher is not None:
                try:
                    re.compile(matcher)
                except (re.error, TypeError) as exc:
                    findings.add("hooks", label, f'"matcher" is not a valid regex: {exc}')
            action = hook.get("action")
            if not isinstance(action, dict) or action.get("type") not in {"command", "agent"}:
                findings.add("hooks", label, '"action.type" must be "command" or "agent"')
                continue
            field = "command" if action["type"] == "command" else "prompt"
            if not isinstance(action.get(field), str) or not action[field].strip():
                findings.add("hooks", label, f'"action.{field}" is required for type {action["type"]!r}')
            if field == "command" and re.search(r"(^|\s)python3(\s|$)", action.get("command", "")):
                findings.add("hooks", label, "use 'python', never 'python3'")


def check_compliance_files(used_git: bool, findings: Findings) -> None:
    license_file = ROOT / "LICENSE"
    if not license_file.is_file():
        findings.add("license", "LICENSE", "missing MIT LICENSE at repo root")
    elif "MIT License" not in license_file.read_text(encoding="utf-8", errors="replace"):
        findings.add("license", "LICENSE", "LICENSE is not the MIT License")
    if not (ROOT / "docs" / "PREEXISTING_DISCLOSURE.md").is_file():
        findings.add("disclosure", "docs/PREEXISTING_DISCLOSURE.md", "open-source / pre-existing disclosure missing")
    if not (ROOT / ".gitignore").is_file():
        findings.add("gitignore", ".gitignore", "missing")
        return
    if used_git:
        for probe in (".env", ".env.local", "backend/.env"):
            result = run_git(["check-ignore", "--no-index", "-q", probe])
            if result is not None and result.returncode == 1:
                findings.add("gitignore", ".gitignore", f"'{probe}' would not be ignored; add '.env*'")


# ---------------------------------------------------------------- loop guard + main


def loop_guard_exit(findings: Findings) -> int:
    """Exit 1 normally; exit 2 once identical Stop-hook findings repeat LOOP_LIMIT times."""
    state_file = Path(tempfile.gettempdir()) / f"hook_guard_{hashlib.sha1(str(ROOT).encode('utf-8')).hexdigest()[:12]}.json"
    if not findings:
        state_file.unlink(missing_ok=True)
        return 0
    fingerprint = hashlib.sha256("\n".join(sorted(findings.items)).encode("utf-8")).hexdigest()
    count = 1
    try:
        state = json.loads(state_file.read_text(encoding="utf-8"))
        if state.get("fingerprint") == fingerprint:
            count = int(state.get("count", 0)) + 1
    except (OSError, ValueError):
        pass
    try:
        state_file.write_text(json.dumps({"fingerprint": fingerprint, "count": count}), encoding="utf-8")
    except OSError:
        pass
    if count >= LOOP_LIMIT:
        print(f"hook_guard: same findings {count}x in a row; not requesting another agent turn. Fix manually.", file=sys.stderr)
        return 2
    return 1


def main() -> int:
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="replace")

    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--repo-hygiene", action="store_true", help="also run hackathon compliance checks")
    args = parser.parse_args()

    started = time.perf_counter()
    findings = Findings()
    files, used_git = list_candidate_files()

    check_content(files, findings)
    check_env_leaks(files, used_git, findings)
    check_kiro_not_ignored(used_git, findings)
    compiled = check_py_compile(files, findings)
    if args.repo_hygiene:
        check_steering(findings)
        check_hooks(findings)
        check_compliance_files(used_git, findings)

    mode = "repo-hygiene" if args.repo_hygiene else "default"
    elapsed = time.perf_counter() - started
    if not findings:
        if args.repo_hygiene:
            loop_guard_exit(findings)
        print(f"hook_guard: OK mode={mode} files={len(files)} py_compiled={compiled} ({elapsed:.2f}s)")
        return 0

    print(f"hook_guard: {len(findings.items)} finding(s) mode={mode} ({elapsed:.2f}s)", file=sys.stderr)
    for item in findings.items[:MAX_REPORTED]:
        print(f"- {item}", file=sys.stderr)
    if len(findings.items) > MAX_REPORTED:
        print(f"- ... {len(findings.items) - MAX_REPORTED} more", file=sys.stderr)
    print("Fix the findings above, then re-run: python scripts/hook_guard.py" + (" --repo-hygiene" if args.repo_hygiene else ""), file=sys.stderr)
    return loop_guard_exit(findings) if args.repo_hygiene else 1


if __name__ == "__main__":
    sys.exit(main())
