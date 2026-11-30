"""Cross-platform local stack runner: backend (8080) + mcp-server (8081) + frontend (3000).

Usage (repo root; identical on Windows 11 PowerShell, macOS and Linux):
    python scripts/dev_all.py
    python scripts/dev_all.py --offline

* Shared wiring: loads the gitignored repo-root .env then .env.local (shell variables win) and passes
  one consistent set of URLs, ports and STAGE_KEY to all three services.
* Installs missing deps once: backend/.venv via uv, node_modules via `npm ci`.
* Waits for backend and mcp-server /health, then prints the URLs (including the LAN /tv for Silk).
* Ctrl+C stops every child process tree (taskkill /T on Windows, process groups elsewhere).
Standard library only.
"""

import argparse
import json
import os
import re
import shutil
import signal
import socket
import subprocess
import sys
import threading
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BACKEND_DIR = ROOT / "backend"
IS_WINDOWS = os.name == "nt"
PORTS = {"backend": 8080, "mcp": 8081, "web": 3000}
HEALTH_TIMEOUT_S = 120
ANSI = re.compile(r"\x1b\[[0-9;?]*[A-Za-z]")
PRINT_LOCK = threading.Lock()

sys.path.insert(0, str(BACKEND_DIR))
from venv_bootstrap import REQUIRED_MODULES, venv_python  # noqa: E402  (standard library only)


def say(prefix: str, message: str) -> None:
    with PRINT_LOCK:
        print(f"[{prefix}] {message}", flush=True)


# ---------------------------------------------------------------- env wiring


def read_env_file(path: Path) -> dict[str, str]:
    values: dict[str, str] = {}
    try:
        lines = path.read_text(encoding="utf-8-sig").splitlines()
    except OSError:
        return values
    for line in lines:
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key, value = key.strip(), value.strip().strip('"').strip("'")
        if key and value:
            values[key] = value
    return values


def lan_ip() -> str | None:
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as probe:
            probe.connect(("192.0.2.1", 9))  # TEST-NET address: no packet is sent for UDP connect
            address = probe.getsockname()[0]
            return None if address.startswith("127.") else address
    except OSError:
        return None


def service_envs(offline: bool) -> tuple[dict[str, dict[str, str]], dict[str, str]]:
    # .env.deployed (resource IDs from infra/) < .env < .env.local < the shell
    files = {**read_env_file(ROOT / ".env.deployed"), **read_env_file(ROOT / ".env"), **read_env_file(ROOT / ".env.local")}
    shared = {**files, **os.environ}  # the shell wins over the files
    shared.update(PYTHONUTF8="1", PYTHONIOENCODING="utf-8", NEXT_TELEMETRY_DISABLED="1")
    shared.setdefault("AWS_REGION", "us-east-1")
    if offline:
        shared["DJC_OFFLINE"] = "1"
    backend_url = shared.get("BACKEND_URL") or f"http://127.0.0.1:{PORTS['backend']}"
    mcp_url = shared.get("MCP_URL") or f"http://127.0.0.1:{PORTS['mcp']}"
    ip = lan_ip()

    backend = dict(shared, PORT=str(PORTS["backend"]), HOST="127.0.0.1")
    backend.setdefault("MCP_SERVER_URL", mcp_url)
    mcp = dict(shared, PORT=str(PORTS["mcp"]), HOST="0.0.0.0", BACKEND_URL=backend_url)
    mcp.setdefault("BACKEND_MODE", "http")
    web = dict(shared, PORT=str(PORTS["web"]), MCP_URL=mcp_url, BACKEND_URL=backend_url)
    web.setdefault("NEXT_PUBLIC_API_URL", f"http://localhost:{PORTS['backend']}")
    if ip:
        web.setdefault("ALLOWED_DEV_ORIGINS", ip)
    wiring = {
        "backend -> mcp": backend["MCP_SERVER_URL"],
        "mcp -> backend": mcp["BACKEND_URL"],
        "web -> mcp": web["MCP_URL"],
        "web -> backend": web["BACKEND_URL"],
    }
    local = {f"http://127.0.0.1:{PORTS['mcp']}", f"http://127.0.0.1:{PORTS['backend']}"}
    overridden = [f"{link} = {url}" for link, url in wiring.items() if url.rstrip("/") not in local]
    info = {
        "lan_ip": ip or "",
        "stage_key": "set" if shared.get("STAGE_KEY") else "unset (open writes)",
        "wiring": " | ".join(f"{link} {url}" for link, url in wiring.items()),
        "overridden": "; ".join(overridden),
    }
    return {"backend": backend, "mcp": mcp, "web": web}, info


# ---------------------------------------------------------------- prerequisites


def tool(name: str) -> str:
    found = shutil.which(name)
    if not found:
        raise SystemExit(f"'{name}' was not found on PATH. Install it and re-run.")
    return found


def run_setup(prefix: str, command: list[str]) -> None:
    say(prefix, f"setup: {Path(command[0]).stem} {' '.join(command[1:])}")
    result = subprocess.run(command, cwd=ROOT, text=True, encoding="utf-8", errors="replace")
    if result.returncode != 0:
        raise SystemExit(f"[{prefix}] setup failed (exit {result.returncode})")


def backend_python() -> str:
    """backend/.venv python, created with uv when neither it nor the current interpreter has the deps."""
    venv = venv_python()
    if venv is not None:
        return str(venv)
    import importlib.util

    if all(importlib.util.find_spec(name) is not None for name in REQUIRED_MODULES):
        return sys.executable
    uv = tool("uv")
    run_setup("backend", [uv, "venv", str(BACKEND_DIR / ".venv"), "--python", "3.12"])
    run_setup("backend", [uv, "pip", "install", "--python", str(BACKEND_DIR / ".venv"), "-r", str(BACKEND_DIR / "requirements.txt")])
    venv = venv_python()
    if venv is None:
        raise SystemExit("backend/.venv was not created")
    return str(venv)


def ensure_node_modules(npm: str, folder: str, prefix: str) -> None:
    if not (ROOT / folder / "node_modules").is_dir():
        run_setup(prefix, [npm, "ci", "--prefix", folder])


def port_in_use(port: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
        probe.settimeout(0.3)
        return probe.connect_ex(("127.0.0.1", port)) == 0


# ---------------------------------------------------------------- processes


class Service:
    def __init__(self, name: str, command: list[str], env: dict[str, str]) -> None:
        self.name = name
        flags: dict = {}
        if IS_WINDOWS:
            flags["creationflags"] = subprocess.CREATE_NEW_PROCESS_GROUP  # Ctrl+C reaches only us
        else:
            flags["start_new_session"] = True  # own process group, stopped with killpg
        self.proc = subprocess.Popen(
            command, cwd=ROOT, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
            stdin=subprocess.DEVNULL, text=True, encoding="utf-8", errors="replace", bufsize=1, **flags,
        )
        threading.Thread(target=self._pump, name=f"log-{name}", daemon=True).start()

    def _pump(self) -> None:
        assert self.proc.stdout is not None
        for line in self.proc.stdout:
            line = ANSI.sub("", line).rstrip()
            if line:
                say(self.name, line)

    @property
    def exited(self) -> int | None:
        return self.proc.poll()

    def stop(self) -> None:
        if self.proc.poll() is not None:
            return
        if IS_WINDOWS:
            subprocess.run(["taskkill", "/PID", str(self.proc.pid), "/T", "/F"], capture_output=True, text=True, encoding="utf-8", errors="replace")
        else:
            try:
                os.killpg(self.proc.pid, signal.SIGTERM)
            except ProcessLookupError:
                return
        try:
            self.proc.wait(timeout=8)
        except subprocess.TimeoutExpired:
            if not IS_WINDOWS:
                os.killpg(self.proc.pid, signal.SIGKILL)
            self.proc.wait(timeout=5)


def http_ok(url: str, timeout: float = 3.0) -> str | None:
    try:
        with urllib.request.urlopen(url, timeout=timeout) as response:  # noqa: S310 - local URLs only
            return response.read().decode("utf-8", errors="replace") if response.status < 500 else None
    except (OSError, ValueError):
        return None


def wait_until(check, services: list[Service], what: str, timeout_s: float = HEALTH_TIMEOUT_S):
    deadline = time.monotonic() + timeout_s
    while time.monotonic() < deadline:
        for service in services:
            if service.exited is not None:
                raise RuntimeError(f"{service.name} exited with code {service.exited} while waiting for {what}")
        result = check()
        if result:
            return result
        time.sleep(0.5)
    raise RuntimeError(f"timed out after {timeout_s:.0f} s waiting for {what}")


def _interrupt(*_: object) -> None:
    raise KeyboardInterrupt


def feature(health: dict, key: str) -> str:
    """'on' only when configured AND usable: offline mode makes zero AWS calls whatever .env says."""
    if not health.get(key):
        return "off (local mirror)"
    return "off (offline: local mirror)" if health.get("offline") else "on"


def warm_routes() -> None:
    """Compile / and /tv in the background so the first browser visit is instant."""
    for path in ("/", "/tv"):
        http_ok(f"http://127.0.0.1:{PORTS['web']}{path}", timeout=120)


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    parser = argparse.ArgumentParser(description="Run backend, mcp-server and frontend together.")
    parser.add_argument("--offline", action="store_true", help="backend with DJC_OFFLINE=1 (real local ML math, zero AWS calls)")
    args = parser.parse_args()

    busy = [f"{name} :{port}" for name, port in PORTS.items() if port_in_use(port)]
    if busy:
        say("dev", f"port already in use: {', '.join(busy)}. Stop the other process (or a previous dev_all) first.")
        return 1

    npm = tool("npm")
    tool("node")
    python = backend_python()
    ensure_node_modules(npm, "mcp-server", "mcp")
    ensure_node_modules(npm, "frontend", "web")
    envs, info = service_envs(args.offline)

    services: list[Service] = []
    stopping = threading.Event()

    def stop_all(*_: object) -> None:
        if stopping.is_set():
            return
        stopping.set()
        say("dev", "stopping all services...")
        for service in reversed(services):
            service.stop()
        say("dev", "all services stopped.")

    if not IS_WINDOWS:
        signal.signal(signal.SIGTERM, _interrupt)  # `kill <pid>` cleans up like Ctrl+C

    try:
        services.append(Service("backend", [python, str(BACKEND_DIR / "server.py")], envs["backend"]))
        services.append(Service("mcp", [npm, "--prefix", "mcp-server", "run", "dev"], envs["mcp"]))
        services.append(Service("web", [npm, "--prefix", "frontend", "run", "dev"], envs["web"]))

        backend_health = wait_until(lambda: http_ok(f"http://127.0.0.1:{PORTS['backend']}/health"), services, "backend /health")
        wait_until(lambda: http_ok(f"http://127.0.0.1:{PORTS['mcp']}/health"), services, "mcp-server /health")
        wait_until(lambda: port_in_use(PORTS["web"]), services, "frontend :3000")
        threading.Thread(target=warm_routes, name="warm-routes", daemon=True).start()

        health = json.loads(backend_health)
        lan = f"http://{info['lan_ip']}:{PORTS['web']}/tv" if info["lan_ip"] else "(no LAN address found)"
        banner = [
            "",
            f"Dad Joke Classifier stack is up ({'OFFLINE: zero AWS calls' if health.get('offline') else 'live AWS, us-east-1'})",
            f"  Judge Control Center   http://localhost:{PORTS['web']}",
            f"  Fire TV stage          http://localhost:{PORTS['web']}/tv",
            f"  Fire TV over LAN       {lan}",
            f"  Backend                http://localhost:{PORTS['backend']}/health",
            f"  Device bridge (MCP)    http://localhost:{PORTS['mcp']}/health",
            f"  Embeddings {health.get('embedding_model_id')} | Guardrail {feature(health, 'guardrail_configured')}"
            f" | AgentCore Memory {feature(health, 'agentcore_memory_configured')} | stage key {info['stage_key']}",
            f"  Wiring: {info['wiring']}",
            *([f"  WARNING: not the local stack ({info['overridden']}); set by the shell or .env"] if info["overridden"] else []),
            "  Smoke test: python scripts/smoke_test.py",
            "Press Ctrl+C to stop all services.",
            "",
        ]
        with PRINT_LOCK:
            print("\n".join(banner), flush=True)

        while True:
            for service in services:
                if service.exited is not None:
                    say("dev", f"{service.name} exited with code {service.exited}; stopping the stack.")
                    return 1
            time.sleep(0.5)
    except KeyboardInterrupt:
        return 0
    except RuntimeError as error:
        say("dev", f"startup failed: {error}")
        return 1
    finally:
        stop_all()


if __name__ == "__main__":
    sys.exit(main())
