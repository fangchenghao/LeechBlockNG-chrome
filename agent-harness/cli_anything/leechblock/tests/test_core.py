import io
import json
import socket
import tempfile
from contextlib import ExitStack
from pathlib import Path

import pytest

from cli_anything.leechblock import core


def test_frame_round_trip():
    data = {"text": "晨间专注"}
    assert core.receive(io.BytesIO(core.frame(data))) == data


def test_rejects_partial_and_oversized_frames():
    for cut in (0, 1, 4, 6):
        with pytest.raises(EOFError):
            core.receive(io.BytesIO(core.frame({"x": 1})[:cut]))
    with pytest.raises(core.BridgeError):
        core.size_from(core.HEADER.pack(core.MAX_BYTES + 1))
    with pytest.raises(core.BridgeError):
        core.object_from(b"[]")


def test_manifest_is_private_and_exact(tmp_path):
    extension_id = "a" * 32
    manifest = core.install_host(extension_id, tmp_path)
    assert json.loads(manifest.read_text())["allowed_origins"] == [f"chrome-extension://{extension_id}/"]
    assert manifest.stat().st_mode & 0o077 == 0
    assert core.install_host(extension_id, tmp_path) == manifest
    with pytest.raises(core.BridgeError):
        core.install_host("b" * 32, tmp_path)
    with pytest.raises(core.BridgeError):
        core.install_host("*", tmp_path)


def test_refuses_public_socket_directory(tmp_path, monkeypatch):
    directory = tmp_path / "shared"
    directory.mkdir()
    directory.chmod(0o755)
    monkeypatch.setenv("LEECHBLOCK_RUNTIME_DIR", str(directory))
    with pytest.raises(core.BridgeError):
        core.open_connections()


def test_multiple_profiles_require_selection(monkeypatch):
    with tempfile.TemporaryDirectory(dir="/tmp") as directory, ExitStack() as stack:
        monkeypatch.setenv("LEECHBLOCK_RUNTIME_DIR", directory)
        profiles = ["a" * 16, "b" * 16]
        for profile in profiles:
            server = stack.enter_context(socket.socket(socket.AF_UNIX))
            server.bind(str(Path(directory) / (profile + ".123.sock")))
            server.listen()
        assert core.profiles() == [p + ".123" for p in profiles]
        with pytest.raises(core.BridgeError, match="--profile"):
            core.request({"op": "block", "domains": ["example.test"]})
        chosen = core.open_connections(profiles[0])
        assert len(chosen) == 1
        next(iter(chosen.values())).close()
