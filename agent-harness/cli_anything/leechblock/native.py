"""Chrome starts this host. One private Unix socket represents one consenting profile."""

import asyncio
import contextlib
import itertools
import os
import re
import sys

from .core import BridgeError, HEADER, PROFILE, frame, object_from, runtime_dir, size_from


async def read_message(reader):
    length = size_from(await reader.readexactly(HEADER.size))
    return object_from(await reader.readexactly(length))


def to_chrome(value):
    sys.stdout.buffer.write(frame(value))
    sys.stdout.buffer.flush()


async def serve():
    reader = asyncio.StreamReader()
    loop = asyncio.get_running_loop()
    transport, _ = await loop.connect_read_pipe(lambda: asyncio.StreamReaderProtocol(reader), sys.stdin.buffer)
    pending = {}
    serial = itertools.count(1)

    async def handle_client(client, writer):
        ident = next(serial)
        try:
            payload = await asyncio.wait_for(read_message(client), 8)
            future = loop.create_future()
            pending[ident] = future
            to_chrome({"id": ident, "request": payload})
            try:
                response = await asyncio.wait_for(future, 7)
            except asyncio.TimeoutError:
                response = {"ok": False, "error": "扩展未及时确认，请用 list 核对结果。"}
            writer.write(frame(response))
            await writer.drain()
        except (asyncio.IncompleteReadError, asyncio.TimeoutError, OSError, ValueError, BridgeError):
            pass  # Includes discovery connections, which close without sending a command.
        finally:
            pending.pop(ident, None)
            writer.close()
            with contextlib.suppress(OSError):
                await writer.wait_closed()

    endpoint = None
    try:
        hello = await asyncio.wait_for(read_message(reader), 8)
        profile = hello.get("profile")
        if hello.get("protocol") != 1 or not isinstance(profile, str) or not PROFILE.fullmatch(profile):
            raise BridgeError("Invalid extension handshake")
        endpoint = runtime_dir() / f"{profile}.{os.getpid()}.sock"
        server = await asyncio.start_unix_server(handle_client, path=str(endpoint))
        endpoint.chmod(0o600)
        async with server:
            to_chrome({"ready": True})
            while True:
                response = await read_message(reader)
                future = pending.get(response.get("id"))
                if future is not None and not future.done():
                    future.set_result(response)
    finally:
        transport.close()
        for future in pending.values():
            future.cancel()
        if endpoint:
            endpoint.unlink(missing_ok=True)


def main():
    if len(sys.argv) < 2 or not re.fullmatch(r"chrome-extension://[a-p]{32}/", sys.argv[1]):
        raise SystemExit("Chrome must launch this native host.")
    os.umask(0o077)
    try:
        asyncio.run(serve())
    except (asyncio.IncompleteReadError, BrokenPipeError):
        pass
    except (OSError, ValueError, BridgeError, asyncio.TimeoutError) as exc:
        print(exc, file=sys.stderr)
        raise SystemExit(1)
