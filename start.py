#!/usr/bin/env python3
"""Start CubePilot (backend + frontend) with one command on Windows, macOS or Linux.

    Linux/macOS:  python3 start.py    (or ./start.sh)
    Windows:      py start.py         (or double-click start.bat)

First run installs everything; later runs reinstall only when the dependency
lists change. Ctrl+C stops both servers.

Options (environment variables):
    CUBEPILOT_API_PORT   backend port   (default 8000, or the next free one)
    CUBEPILOT_WEB_PORT   website port   (default 5173, or the next free one)
    CUBEPILOT_NO_BROWSER=1   don't open a browser tab
"""

import hashlib
import os
import shutil
import signal
import socket
import subprocess
import sys
import time
import urllib.request
import webbrowser
from pathlib import Path

ROOT = Path(__file__).resolve().parent
BACKEND, FRONTEND = ROOT / "backend", ROOT / "frontend"
VENV = BACKEND / ".venv"
VENV_PY = VENV / ("Scripts/python.exe" if os.name == "nt" else "bin/python")

COMPILER_HELP = {
    "nt": 'Install "Microsoft C++ Build Tools" (workload: Desktop development with C++) from\n'
          "  https://visualstudio.microsoft.com/visual-cpp-build-tools/ , then run this again.",
    "darwin": "Install Apple's command line tools:  xcode-select --install  , then run this again.",
    "linux": "Install a C compiler and Python headers, e.g.\n"
             "  Fedora: sudo dnf install gcc python3-devel     Debian/Ubuntu: sudo apt install build-essential python3-dev",
}


def fail(msg: str) -> None:
    print(f"[x] {msg}")
    sys.exit(1)


def step(msg: str) -> None:
    print(f"--> {msg}", flush=True)


def stamp_ok(stamp: Path, source: Path) -> bool:
    return stamp.exists() and stamp.read_text().strip() == hashlib.sha256(source.read_bytes()).hexdigest()


def write_stamp(stamp: Path, source: Path) -> None:
    stamp.write_text(hashlib.sha256(source.read_bytes()).hexdigest())


def check_tools() -> str:
    if sys.version_info < (3, 12):
        fail(f"Python 3.12 or newer is required (this is {sys.version.split()[0]}). Get it from https://www.python.org/downloads/")
    npm, node = shutil.which("npm"), shutil.which("node")
    if not npm or not node:
        fail("Node.js is not installed. Install the LTS version from https://nodejs.org/ and run this again.")
    major, minor = (int(x) for x in subprocess.run([node, "--version"], capture_output=True, text=True).stdout.strip().lstrip("v").split(".")[:2])
    if not ((major == 20 and minor >= 19) or (major == 22 and minor >= 12) or major >= 23):
        fail(f"Node.js 20.19+ or 22.12+ is required (found {major}.{minor}). Install the LTS version from https://nodejs.org/")
    return npm


def install(npm: str) -> None:
    req = BACKEND / "requirements.txt"
    if not VENV_PY.exists() or not stamp_ok(VENV / ".cubepilot-deps", req):
        step("Installing Python packages (first run can take a few minutes)...")
        if not VENV_PY.exists():
            subprocess.check_call([sys.executable, "-m", "venv", str(VENV)])
        if subprocess.call([str(VENV_PY), "-m", "pip", "install", "-q", "-r", str(req)]) != 0:
            key = "nt" if os.name == "nt" else ("darwin" if sys.platform == "darwin" else "linux")
            fail("Installing Python packages failed. The usual cause is a missing C compiler, which the\n"
                 "  'kociemba' solver package needs once to build.\n  " + COMPILER_HELP[key])
        write_stamp(VENV / ".cubepilot-deps", req)

    lock = FRONTEND / "package-lock.json"
    if not stamp_ok(FRONTEND / "node_modules" / ".cubepilot-deps", lock):
        step("Installing website packages...")
        if subprocess.call([npm, "ci", "--no-audit", "--no-fund", "--loglevel=error"], cwd=FRONTEND) != 0:
            fail("npm ci failed (see messages above). Check your internet connection and Node.js version.")
        write_stamp(FRONTEND / "node_modules" / ".cubepilot-deps", lock)


def port_in_use(port: int) -> bool:
    for host in ("127.0.0.1", "::1"):
        try:
            with socket.create_connection((host, port), timeout=0.3):
                return True
        except OSError:
            pass
    return False


def pick_port(var: str, default: int) -> int:
    """A port set by the user is used as-is; otherwise the default, or the next free port after it."""
    if os.environ.get(var):
        port = int(os.environ[var])
        if port_in_use(port):
            fail(f"Port {port} ({var}) is already in use. Choose another, or unset {var} to pick one automatically.")
        return port
    for port in range(default, default + 50):
        if not port_in_use(port):
            if port != default:
                step(f"Port {default} is busy (another program is using it), using {port} instead.")
            return port
    fail(f"No free port found between {default} and {default + 49}. Close some programs and try again.")


def responds(url: str) -> bool:
    try:
        with urllib.request.urlopen(url, timeout=1):
            return True
    except OSError:
        return False


def main() -> None:
    os.chdir(ROOT)
    npm = check_tools()
    install(npm)
    api_port = pick_port("CUBEPILOT_API_PORT", 8000)
    web_port = pick_port("CUBEPILOT_WEB_PORT", 5173)
    url = f"http://localhost:{web_port}"

    # Make closing the terminal / `kill` run the cleanup below, like Ctrl+C does.
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
    if hasattr(signal, "SIGHUP"):
        signal.signal(signal.SIGHUP, lambda *_: sys.exit(0))

    env = {**os.environ, "CUBEPILOT_API_PORT": str(api_port), "CUBEPILOT_WEB_PORT": str(web_port)}
    procs = [
        subprocess.Popen([str(VENV_PY), "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1",
                          "--port", str(api_port), "--log-level", "warning"], cwd=BACKEND, env=env),
        # node + vite.js directly (not npx/npm): same on every OS and nothing left behind on exit.
        subprocess.Popen([shutil.which("node"), "node_modules/vite/bin/vite.js", "--port", str(web_port),
                          "--strictPort", "--logLevel", "warn"], cwd=FRONTEND, env=env),
    ]
    try:
        for _ in range(120):
            if any(p.poll() is not None for p in procs):
                fail("A server failed to start (see messages above).")
            if responds(f"http://127.0.0.1:{api_port}/api/health") and responds(url):
                break
            time.sleep(0.5)
        else:
            fail("CubePilot did not start within 60 seconds (see messages above).")
        print(f"[ok] CubePilot is running: {url}   (press Ctrl+C to stop)", flush=True)
        if not os.environ.get("CUBEPILOT_NO_BROWSER"):
            webbrowser.open(url)
        while all(p.poll() is None for p in procs):
            time.sleep(0.5)
        fail("A server stopped unexpectedly (see messages above).")
    except KeyboardInterrupt:
        pass
    finally:
        for p in procs:
            if p.poll() is None:
                p.terminate()
        for p in procs:
            try:
                p.wait(timeout=5)
            except subprocess.TimeoutExpired:
                p.kill()
        print("\nCubePilot stopped.")


if __name__ == "__main__":
    main()
