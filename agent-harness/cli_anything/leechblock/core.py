"""Local transport, native message framing and Chrome's per-user host registration."""

import fcntl
import io
import json
import os
import re
import shlex
import socket
import stat
import struct
import sys
import tempfile
import zipfile
from pathlib import Path

HOST = "cn.leechblock.agent"
HEADER = struct.Struct("=I")
MAX_BYTES = 256 * 1024
PROFILE = re.compile(r"[0-9a-f]{16}")
ENDPOINT = re.compile(r"([0-9a-f]{16})\.(\d+)\.sock")


class BridgeError(Exception):
    pass


def runtime_dir():
    # A short path fits the macOS sockaddr_un limit even with a long home directory.
    directory = Path(os.environ.get("LEECHBLOCK_RUNTIME_DIR", f"/tmp/leechblock-cli-{os.getuid()}"))
    directory.mkdir(mode=0o700, exist_ok=True)
    info = directory.lstat()
    if not stat.S_ISDIR(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o077:
        raise BridgeError("本机连接目录必须由当前用户拥有，权限须为 0700。")
    return directory


def frame(value):
    data = json.dumps(value, ensure_ascii=False, allow_nan=False).encode("utf-8")
    if len(data) > MAX_BYTES:
        raise BridgeError("消息太大。")
    return HEADER.pack(len(data)) + data


def size_from(header):
    length, = HEADER.unpack(header)
    if not 0 < length <= MAX_BYTES:
        raise BridgeError("无效的消息长度。")
    return length


def object_from(data):
    value = json.loads(data)
    if not isinstance(value, dict):
        raise BridgeError("消息必须是 JSON 对象。")
    return value


def receive(stream):
    header = stream.read(HEADER.size)
    if len(header) != HEADER.size:
        raise EOFError
    size = size_from(header)
    data = stream.read(size)
    if len(data) != size:
        raise EOFError
    return object_from(data)


def open_connections(profile=None):
    connected = {}
    try:
        for path in sorted(runtime_dir().glob("*.sock")):
            name = ENDPOINT.fullmatch(path.name)
            if not name or (profile and profile not in (name[1], path.stem)):
                continue
            sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
            try:
                sock.settimeout(8)
                sock.connect(str(path))
            except (FileNotFoundError, ConnectionRefusedError):
                sock.close()
                continue  # Chrome may have exited before its host could unlink the socket.
            except BaseException:
                sock.close()
                raise
            connected[path.stem] = sock
        return connected
    except BaseException:
        for sock in connected.values():
            sock.close()
        raise


def profiles():
    connections = open_connections()
    try:
        return sorted(connections)
    finally:
        for sock in connections.values():
            sock.close()


def request(payload, profile=None):
    connections = open_connections(profile)
    try:
        if not connections:
            raise BridgeError("扩展未连接。请打开 Chrome，在本扩展的「通用设置」启用本机 CLI，并确认已安装本机程序。")
        if len(connections) != 1:
            raise BridgeError("已连接多个 Chrome 配置，请用 --profile 选择。可选标识 " + ", ".join(connections))
        sock = next(iter(connections.values()))
        sock.sendall(frame(payload))
        try:
            with sock.makefile("rb") as stream:
                response = receive(stream)
        except (EOFError, OSError) as exc:
            raise BridgeError("连接中断，结果尚未确认。恢复连接后请用 list 核对。") from exc
        if response.get("ok") is not True:
            raise BridgeError(response.get("error") or "扩展未确认操作。")
        return response["result"]
    finally:
        for sock in connections.values():
            sock.close()


def chrome_dir():
    if sys.platform == "darwin":
        return Path.home() / "Library/Application Support/Google/Chrome"
    if sys.platform.startswith("linux"):
        return Path(os.environ.get("XDG_CONFIG_HOME", Path.home() / ".config")) / "google-chrome"
    raise BridgeError("本机 CLI 支持 macOS 和 Linux 桌面版 Chrome。")


def native_bundle():
    """Chrome's child process may not have access to a checkout in macOS Documents."""
    interpreter = shlex.quote(str(Path(sys._base_executable).resolve()))
    stream = io.BytesIO()
    stream.write(('#!/bin/sh\nexec ' + interpreter + ' -IS "$0" "$@"\n').encode())
    sources = Path(__file__).parent
    with zipfile.ZipFile(stream, "a") as bundle:
        bundle.writestr(zipfile.ZipInfo("__main__.py"), "from bridge.native import main\nmain()\n")
        bundle.writestr(zipfile.ZipInfo("bridge/__init__.py"), "")
        for name in ("core.py", "native.py"):
            bundle.writestr(zipfile.ZipInfo("bridge/" + name), (sources / name).read_bytes())
    return stream.getvalue()


def atomic_write(path, data, mode):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as temp:
        try:
            os.fchmod(temp.fileno(), mode)
            temp.write(data)
            temp.flush()
            os.fsync(temp.fileno())
            os.replace(temp.name, path)
        finally:
            Path(temp.name).unlink(missing_ok=True)


def install_host(extension_id, user_data_dir):
    if not re.fullmatch(r"[a-p]{32}", extension_id):
        raise BridgeError("扩展 ID 应为 32 个 a 到 p 的小写字母，可在扩展详情中查看。")
    destination = user_data_dir.absolute() / "NativeMessagingHosts" / (HOST + ".json")
    executable = destination.with_suffix(".pyz")
    manifest = {
        "name": HOST, "description": "LeechBlock local all-day domain list",
        "path": str(executable.absolute()), "type": "stdio",
        "allowed_origins": [f"chrome-extension://{extension_id}/"],
    }
    destination.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    directory_fd = os.open(destination.parent, os.O_RDONLY)
    try:
        fcntl.flock(directory_fd, fcntl.LOCK_EX)
        if destination.exists() and json.loads(destination.read_text()) != manifest:
            raise BridgeError(f"已有不同的本机程序注册，请先核对 {destination}")
        bundle = native_bundle()
        if not executable.exists() or executable.read_bytes() != bundle:
            atomic_write(executable, bundle, 0o700)
        if not destination.exists():
            atomic_write(destination, json.dumps(manifest, indent=2).encode(), 0o600)
    finally:
        os.close(directory_fd)
    return destination
