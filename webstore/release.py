#!/usr/bin/env python3
# /// script
# requires-python = ">=3.10"
# dependencies = ["google-auth[requests]>=2.40,<3"]
# ///
"""Build Focus Actions and operate its Chrome Web Store item using API v2."""

import argparse
import hashlib
import io
import json
import os
import re
import subprocess
import sys
import tempfile
import time
import zipfile
from contextlib import contextmanager, nullcontext
from pathlib import Path, PurePosixPath
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, Request, build_opener

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT.parent / "安装包"
ORIGIN = "https://chromewebstore.googleapis.com"
SCOPE = "https://www.googleapis.com/auth/chromewebstore"
MODES = {"staged": "STAGED_PUBLISH", "auto": "DEFAULT_PUBLISH"}
ASSETS = {
    "actions": {".js", ".css"}, "fonts": {".woff2"}, "icons": {".ico", ".png"},
    "images": {".png", ".svg"}, "jquery-ui": {".js", ".css", ".png"}, "themes": {".css"},
}


class StoreError(Exception):
    def __init__(self, message, *, completed=None):
        super().__init__(message)
        self.completed = completed


def git(*args):
    process = subprocess.run(["git", "-C", str(ROOT), *args], capture_output=True)
    if process.returncode:
        raise StoreError(process.stderr.decode(errors="replace").strip())
    return process.stdout


def private_dir():
    return Path(git("rev-parse", "--path-format=absolute", "--git-common-dir").decode().strip())


def atomic_write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as out:
        temporary = Path(out.name)
        try:
            out.write(data)
            out.close()
            os.replace(temporary, path)
        finally:
            temporary.unlink(missing_ok=True)


def runtime_path(name, locales):
    path = PurePosixPath(name)
    if len(path.parts) == 1:
        return name in {"LICENSE", "manifest.json"} or path.suffix in {".html", ".js", ".css"}
    directory = path.parts[0]
    if directory == "_locales":
        return len(path.parts) == 3 and path.name == "messages.json"
    if directory in locales:
        return len(path.parts) == 2 and path.suffix == ".html"
    return directory in ASSETS and (path.suffix in ASSETS[directory] or path.name == "LICENSE")


def package(ref="HEAD", output=OUTPUT):
    commit = git("rev-parse", "--verify", "--end-of-options", ref + "^{commit}").decode().strip()
    entries = git("ls-tree", "-rz", commit).decode().rstrip("\0").split("\0")
    modes = {name: header.split()[0] for header, name in (entry.split("\t", 1) for entry in entries)}
    locales = {p.split("/")[1] for p in modes if re.fullmatch(r"_locales/[^/]+/messages\.json", p)}
    files = sorted(p for p in modes if runtime_path(p, locales))
    if any(modes[p] not in {"100644", "100755"} for p in files):
        raise StoreError("Runtime assets must be regular files in Git.")
    snapshot = git("archive", "--format=zip", commit, "--", *files)
    result = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(snapshot)) as src, zipfile.ZipFile(result, "w") as dst:
        manifest = json.loads(src.read("manifest.json"))
        version = manifest["version"]
        if not re.fullmatch(r"(?:0|[1-9][0-9]{0,4})(?:\.(?:0|[1-9][0-9]{0,4})){0,3}", version):
            raise StoreError("Invalid manifest version.")
        numbers = list(map(int, version.split(".")))
        if not any(numbers) or max(numbers) > 65535 or manifest.get("manifest_version") != 3:
            raise StoreError("Expected a valid Manifest V3 package.")
        if manifest["icons"]["128"] not in files:
            raise StoreError("The store icon is missing from the package.")
        for name in files:
            info = zipfile.ZipInfo(name)  # Fixed timestamps keep identical releases reproducible.
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            dst.writestr(info, src.read(name), compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
    data = result.getvalue()
    path = output / f"LeechBlockNG-chrome-{version}.zip"
    atomic_write(path, data)
    return {"version": version, "commit": commit, "path": str(path),
            "sha256": hashlib.sha256(data).hexdigest(), "files": len(files)}, data


def validate_target(publisher, item):
    if not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}", publisher or ""):
        raise StoreError("请先 configure 开发者后台的 Publisher ID。")
    if not re.fullmatch(r"[a-p]{32}", item or ""):
        raise StoreError("请 configure 商店草稿的 32 位 Item ID，可从商品的 Package 页取得。")
    if item == "blaaajhemilngeeffpbfkdjjoefldkok":
        raise StoreError("这是上游项目的商店编号，请使用自己分支的商店商品编号。")
    return f"publishers/{publisher}/items/{item}"


def configuration():
    path = private_dir() / "chrome-webstore.json"
    config = json.loads(path.read_text()) if path.exists() else {}
    if "CWS_PUBLISHER_ID" in os.environ or "CWS_ITEM_ID" in os.environ:
        config["publisher"] = os.getenv("CWS_PUBLISHER_ID")
        config["item"] = os.getenv("CWS_ITEM_ID")
    return validate_target(config.get("publisher"), config.get("item")), config.get("credentials_file")


def access_token(credentials_file):
    if token := os.getenv("CWS_ACCESS_TOKEN"):
        return token
    try:
        import google.auth
        from google.auth.exceptions import GoogleAuthError
        from google.auth.transport.requests import Request as GoogleRequest
        from google.oauth2 import service_account
    except ImportError as error:
        raise StoreError("请用 uv run webstore/release.py 运行，以加载 Google 认证库。") from error
    try:
        if credentials_file:
            creds = service_account.Credentials.from_service_account_file(credentials_file, scopes=[SCOPE])
        else:
            creds, _ = google.auth.default(scopes=[SCOPE])
        creds.refresh(GoogleRequest())
        return creds.token
    except (GoogleAuthError, ValueError, OSError) as error:
        raise StoreError(f"Google 授权不可用（{type(error).__name__}）。请核对发布者绑定的服务账号和本机凭据。") from error


class NoRedirect(HTTPRedirectHandler):
    # Never forward a publisher's bearer token to a redirect destination.
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class Store:
    def __init__(self, target, token):
        self.target = target
        self.token = token
        self.opener = build_opener(NoRedirect())

    def call(self, method, body=None, *, media=False):
        path = ("/upload/v2/" if media else "/v2/") + self.target + ":" + method
        headers = {"Authorization": "Bearer " + self.token}
        if media:
            headers["Content-Type"] = "application/zip"
        elif body is not None:
            headers["Content-Type"] = "application/json"
            body = json.dumps(body).encode()
        request = Request(ORIGIN + path, data=body, headers=headers)
        try:
            with self.opener.open(request, timeout=90) as response:
                result = json.loads(response.read() or b"{}")
        except HTTPError as error:
            try:
                detail = json.loads(error.read()).get("error", {}).get("message", "")
            except (ValueError, AttributeError):
                detail = ""
            raise StoreError(f"Google {method} HTTP {error.code}: {detail[:1200]}") from error
        except (URLError, OSError, ValueError) as error:
            raise StoreError(f"{method} 的远端结果未确认。先查 status 和商店后台，再决定是否重试。") from error
        if not isinstance(result, dict) or result.get("name", self.target) != self.target:
            raise StoreError("Unexpected item in Chrome Web Store response.")
        if result.get("itemId", self.target.split("/")[-1]) != self.target.split("/")[-1]:
            raise StoreError("Unexpected item ID in Chrome Web Store response.")
        return result

    def status(self):
        return self.call("fetchStatus")

    def upload(self, data, version, timeout):
        result = self.call("upload", data, media=True)
        state = result.get("uploadState")
        if result.get("crxVersion") and result["crxVersion"] != version:
            raise StoreError("商店确认的上传版本与 ZIP 版本不一致。")
        if state in {"IN_PROGRESS", "UPLOAD_IN_PROGRESS"}:
            deadline = time.monotonic() + timeout
            while state in {None, "UPLOAD_STATE_UNSPECIFIED", "IN_PROGRESS", "UPLOAD_IN_PROGRESS"}:
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    raise StoreError("上传仍待确认。使用 status 核对上传结果后再提审。")
                time.sleep(min(4, remaining))
                state = self.status().get("lastAsyncUploadState")
        if state != "SUCCEEDED":
            raise StoreError(f"上传未成功，Google 返回 {state!r}。")
        return {**result, "uploadState": state}

    def submit(self, mode, *, staged=False, version=None):
        revision = self.status().get("submittedItemRevisionStatus", {})
        state = revision.get("state")
        if staged:
            if state != "STAGED":
                raise StoreError(f"需要已审核待发布的版本，当前状态为 {state!r}。")
            if version not in [ch.get("crxVersion") for ch in revision.get("distributionChannels", [])]:
                raise StoreError("待发布版本与指定版本不一致，请核对 status。")
        elif state in {"PENDING_REVIEW", "STAGED"}:
            raise StoreError(f"已有提交处于 {state}。请先查看 status。")
        result = self.call("publish", {"publishType": MODES[mode], "blockOnWarnings": True})
        if result.get("state") not in {"PENDING_REVIEW", "STAGED", "PUBLISHED", "PUBLISHED_TO_TESTERS"}:
            raise StoreError("Google 未确认提交或发布。请查看后台。 " +
                             json.dumps(result, ensure_ascii=False)[:1600])
        return result


@contextmanager
def release_lock():
    import fcntl
    with (private_dir() / "chrome-webstore.lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError as error:
            raise StoreError("此仓库有另一条商店发布命令正在运行。") from error
        yield


def run(args):
    if args.command == "build":
        return package(args.ref, args.output_dir)[0]
    if args.command == "configure":
        target = validate_target(args.publisher_id, args.item_id)
        config = {"publisher": args.publisher_id, "item": args.item_id}
        if args.credentials_file:
            path = args.credentials_file.expanduser().resolve(strict=True)
            if not path.is_file():
                raise StoreError("请选择服务账号的 JSON 文件。")
            config["credentials_file"] = str(path)
        with release_lock():
            atomic_write(private_dir() / "chrome-webstore.json", json.dumps(config).encode())
        return {"target": target, "configured": True}
    with nullcontext() if args.command == "status" else release_lock():
        target, credentials = configuration()
        store = Store(target, access_token(credentials))
        if args.command == "status":
            return store.status()
        if args.command == "upload":
            if args.wait_seconds < 0:
                raise StoreError("--wait-seconds must be nonnegative.")
            if args.submit and store.status().get("submittedItemRevisionStatus", {}).get("state") in {"PENDING_REVIEW", "STAGED"}:
                raise StoreError("商店已有待审核或待发布版本，请先核对 status。")
            info, data = package(args.ref)
            result = {"package": info, "upload": store.upload(data, info["version"], args.wait_seconds)}
            if args.submit:
                try:
                    result["submission"] = store.submit(args.submit)
                except StoreError as error:
                    raise StoreError(f"ZIP 已上传。先查 status 核对提审结果，必要时单独运行 submit。{error}",
                                     completed=result) from error
            return result
        if args.command == "submit":
            return store.submit(args.mode)
        if args.command == "publish-staged":
            return store.submit("auto", staged=True, version=args.version)
        return store.call("cancelSubmission", {})


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    build = commands.add_parser("build", help="Build a store ZIP from a Git commit")
    build.add_argument("--ref", default="HEAD")
    build.add_argument("--output-dir", type=Path, default=OUTPUT)
    setup = commands.add_parser("configure", help="Save local publisher and item IDs")
    setup.add_argument("--publisher-id", required=True)
    setup.add_argument("--item-id", required=True)
    setup.add_argument("--credentials-file", type=Path, help="Path to a Google service account JSON key")
    commands.add_parser("status", help="Fetch upload, review and publication status")
    upload = commands.add_parser("upload", help="Build and upload, optionally submit the same release")
    upload.add_argument("--ref", default="HEAD")
    upload.add_argument("--wait-seconds", type=int, default=180)
    upload.add_argument("--submit", choices=MODES, help="staged: review only; auto: publish after approval")
    submit = commands.add_parser("submit", help="Submit the current store draft for review")
    submit.add_argument("--mode", choices=MODES, default="staged")
    release = commands.add_parser("publish-staged", help="Release an approved, staged version")
    release.add_argument("--version", required=True)
    commands.add_parser("cancel", help="Cancel the active submission")
    try:
        print(json.dumps(run(parser.parse_args()), ensure_ascii=False, indent=2))
    except (StoreError, OSError, ValueError) as error:
        report = {"error": str(error)}
        if isinstance(error, StoreError) and error.completed:
            report["completed"] = error.completed
        print(json.dumps(report, ensure_ascii=False), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
