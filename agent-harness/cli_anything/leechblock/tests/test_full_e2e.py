"""Run against a separate, disposable Chrome for Testing instance and loopback HTTP."""

import concurrent.futures
import contextlib
import hashlib
import json
import os
import queue
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest


def _resolve_cli(name):
    executable = shutil.which(name)
    if executable:
        return [executable]
    if os.environ.get("CLI_ANYTHING_FORCE_INSTALLED") == "1":
        raise RuntimeError(f"Install {name} before running this test")
    return [sys.executable, "-m", "cli_anything.leechblock"]


def wait_for(probe, description, timeout=20):
    until = time.monotonic() + timeout
    while time.monotonic() < until:
        result = probe()
        if result:
            return result
        time.sleep(0.1)
    pytest.fail("Timed out waiting for " + description)


class TestCLISubprocess:
    def test_offline(self, tmp_path):
        env = {**os.environ, "LEECHBLOCK_RUNTIME_DIR": str(tmp_path / "sockets")}
        cmd = _resolve_cli("cli-anything-leechblock")
        assert subprocess.run([*cmd, "--help"], capture_output=True).returncode == 0
        res = subprocess.run([*cmd, "--json", "status"], env=env, capture_output=True, text=True)
        assert res.returncode != 0
        assert "未连接" in json.loads(res.stdout)["error"]

    def test_chrome_rules(self, tmp_path):
        chrome = os.environ.get("LEECHBLOCK_TEST_CHROME") or shutil.which("chrome-for-testing")
        assert chrome and Path(chrome).is_file(), "Set LEECHBLOCK_TEST_CHROME to Chrome for Testing"
        repo = Path(__file__).resolve().parents[4]
        ext = tmp_path / "extension"
        shutil.copytree(repo, ext, ignore=shutil.ignore_patterns(
            ".git", "_metadata", "__pycache__", "*.egg-info", ".pytest_cache"))
        # Chromium derives the ID of an unpacked extension from its absolute path.
        digest = hashlib.sha256(str(ext.resolve()).encode()).hexdigest()[:32]
        eid = "".join(chr(ord("a") + int(c, 16)) for c in digest)
        nav = queue.Queue()
        events = queue.Queue()
        requests = []

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def send(self, body, content="text/plain"):
                self.send_response(200)
                self.send_header("Content-Type", content)
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                self.wfile.write(body.encode())

            def do_GET(self):
                if self.path == "/next":
                    try:
                        url = nav.get_nowait()
                    except queue.Empty:
                        url = ""
                    self.send(url)
                else:
                    requests.append((self.headers.get("Host", "").split(":")[0], self.path))
                    self.send("<title>test origin</title>", "text/html")

            def do_POST(self):
                events.put(self.rfile.read(int(self.headers["Content-Length"])).decode())
                self.send("ok")

        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        origin = f"http://127.0.0.1:{server.server_port}"
        test_hook = r"""
            const testOrigin = ORIGIN;
            const reportTest = text => fetch(testOrigin + "/event", {method: "POST", body: text});
            chrome.webNavigation.onCommitted.addListener(event => {
                if (event.frameId === 0 && event.url === chrome.runtime.getURL("agent-blocked.html"))
                    reportTest("blocked");
                if (event.frameId === 0 && event.url.startsWith(chrome.runtime.getURL("")) &&
                    new URL(event.url).pathname.endsWith("/blocked.html"))
                    reportTest("ordinary-group");
            });
            setInterval(async () => {
                const url = await (await fetch(testOrigin + "/next")).text();
                if (url && new URL(url).hostname.endsWith(".test")) chrome.tabs.create({url});
            }, 200);
            const manualPattern = "manual.test:" + new URL(testOrigin).port + "/";
            chrome.storage.local.set({
                sites1: manualPattern, blockRE1: getRegExpSites(manualPattern, false).block,
                times1: ALL_DAY_TIMES, days1: Array(7).fill(true)
            }).then(() => { retrieveOptions(true); reportTest("started"); });
        """.replace("ORIGIN", json.dumps(origin))
        with (ext / "background.js").open("a") as script:
            script.write("\n" + test_hook)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()

        # A short private directory stays within the macOS Unix socket path limit.
        with tempfile.TemporaryDirectory(prefix="lb-e2e-", dir="/tmp") as sockets, contextlib.ExitStack() as stack:
            data = Path(sockets) / "profile"
            stack.callback(server.server_close)
            stack.callback(server.shutdown)
            env = {**os.environ, "LEECHBLOCK_RUNTIME_DIR": sockets}
            cli = _resolve_cli("cli-anything-leechblock")

            def call(*args, expect=0):
                proc = subprocess.run([*cli, "--json", *args], capture_output=True, text=True, env=env, timeout=12)
                assert (proc.returncode == 0) == (expect == 0), (proc.stdout, proc.stderr)
                return json.loads(proc.stdout)

            manifest = call("install-host", "--extension-id", eid, "--user-data-dir", str(data))["manifest"]
            assert json.loads(Path(manifest).read_text())["allowed_origins"] == [f"chrome-extension://{eid}/"]

            def launch():
                log = stack.enter_context((tmp_path / "chrome.log").open("ab"))
                proc = subprocess.Popen([chrome, "--headless=new", "--no-first-run", "--no-default-browser-check",
                    "--disable-background-networking", "--no-proxy-server",
                    "--host-resolver-rules=MAP *.test 127.0.0.1",
                    "--user-data-dir=" + str(data), "--load-extension=" + str(ext),
                    "--disable-extensions-except=" + str(ext), "about:blank"], env=env, stdout=log, stderr=log)
                def stop():
                    if proc.poll() is None:
                        proc.terminate()
                        try:
                            proc.wait(timeout=8)
                        except subprocess.TimeoutExpired:
                            proc.kill()
                            proc.wait(timeout=4)
                stack.callback(stop)
                return stop

            def event(expected):
                seen = []
                def take():
                    while not events.empty():
                        seen.append(events.get_nowait())
                    return expected in seen
                wait_for(take, "Chrome event " + expected)

            def online():
                wait_for(lambda: call("profiles")["profiles"], "native host")
                assert call("status")["connected"] is True

            stop = launch()
            event("started")
            assert call("profiles")["profiles"] == []
            stop()

            # Grant only this disposable fixture the native capability at test startup.
            manifest_file = ext / "manifest.json"
            config = json.loads(manifest_file.read_text())
            config["optional_permissions"].remove("nativeMessaging")
            config["permissions"].append("nativeMessaging")
            manifest_file.write_text(json.dumps(config))
            stop = launch()
            event("started")
            online()
            assert call("list")["domains"] == []
            assert call("block", "example.test", "--dry-run")["dryRun"]
            assert call("list")["domains"] == []
            assert call("block", "example.test", "not/a/domain", expect=1)["error"]
            assert call("list")["domains"] == []
            assert call("block", "EXAMPLE.test.")["changed"] == ["example.test"]
            assert call("block", "example.test")["changed"] == []
            assert call("check", "live.example.test")["blockedByAgent"]
            assert not call("check", "notexample.test")["blockedByAgent"]
            with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
                list(pool.map(lambda d: call("block", d), ["two.test", "three.test", "four.test", "five.test"]))
            assert set(call("list")["domains"]) == {"example.test","two.test","three.test","four.test","five.test"}

            def navigate(host, path):
                nav.put(f"http://{host}:{server.server_port}/{path}")

            navigate("open.test", "playing")
            wait_for(lambda: ("open.test", "/playing") in requests, "already-open page")
            assert call("block", "open.test")["changed"] == ["open.test"]
            event("blocked")
            navigate("live.example.test", "blocked")
            event("blocked")
            assert ("live.example.test", "/blocked") not in requests
            navigate("notexample.test", "allowed")
            wait_for(lambda: ("notexample.test", "/allowed") in requests, "unrelated HTTP page")
            stop()
            wait_for(lambda: not call("profiles")["profiles"], "native host exit")
            launch()
            event("started")
            online()
            assert call("check", "example.test")["blockedByAgent"]
            navigate("example.test", "restart")
            event("blocked")
            assert ("example.test", "/restart") not in requests
            assert call("unblock", "example.test")["changed"] == ["example.test"]
            assert not call("check", "live.example.test")["blockedByAgent"]
            navigate("live.example.test", "restored")
            wait_for(lambda: ("live.example.test", "/restored") in requests, "restored HTTP page")
            call("block", "manual.test")
            call("unblock", "manual.test")
            assert not call("check", "manual.test")["blockedByAgent"]
            navigate("manual.test", "ordinary")
            event("ordinary-group")
