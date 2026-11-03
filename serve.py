#!/usr/bin/env python3
"""Small zero-dependency server for ANTHOZOA.

Run:
    python serve.py
    python serve.py --port 5173 --no-open
"""

from __future__ import annotations

import argparse
import functools
import os
import threading
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent


class GardenHandler(SimpleHTTPRequestHandler):
    """Serve ES modules and the MediaPipe assets with the right MIME types."""

    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".js": "text/javascript",
        ".mjs": "text/javascript",
        ".wasm": "application/wasm",
        ".task": "application/octet-stream",
        ".json": "application/json",
        ".svg": "image/svg+xml",
    }

    def end_headers(self) -> None:
        # Avoid stale shader/model files while developing.
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, fmt: str, *args) -> None:
        print(f"  {self.address_string()}  {fmt % args}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Serve ANTHOZOA on localhost or the LAN.")
    parser.add_argument("--host", default="127.0.0.1", help="Bind address (default: 127.0.0.1)")
    parser.add_argument("--port", type=int, default=5173, help="Port (default: 5173)")
    parser.add_argument("--no-open", action="store_true", help="Do not open a browser tab")
    args = parser.parse_args()

    os.chdir(ROOT)
    handler = functools.partial(GardenHandler, directory=str(ROOT))

    try:
        server = ThreadingHTTPServer((args.host, args.port), handler)
    except OSError as error:
        print(f"\nCannot start {args.host}:{args.port}: {error}")
        print(f"Try another port: python serve.py --port {args.port + 1}\n")
        raise SystemExit(1)

    is_loopback = args.host in ("127.0.0.1", "localhost", "::1")
    display_host = "127.0.0.1" if args.host in ("0.0.0.0", "::") else args.host
    url = f"http://{display_host}:{args.port}/"
    print("\n  ANTHOZOA - kinetic botany")
    print(f"  ->  {url}")
    if is_loopback:
        print("  Camera access works on localhost. Press Ctrl+C to stop.\n")
    else:
        print("  LAN mode: camera capture needs HTTPS in modern browsers.")
        print("  Use a tunnel (e.g. cloudflared) if visitors need hand gestures.\n")

    if not args.no_open:
        threading.Timer(0.9, lambda: webbrowser.open(url)).start()

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n  Garden closed.\n")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
