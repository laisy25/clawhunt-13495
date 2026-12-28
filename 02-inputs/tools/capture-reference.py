#!/usr/bin/env python3
"""Capture the original 1920x1080 visual reference for the DragLine task.

The screenshot is taken from the reference implementation at case C07 with
the replay cursor at t = 0.9 s.  It therefore documents the same layout,
tokens and trajectory palette that the reference app uses.

Requires Python 3.10+, Playwright and Chromium.  Run from anywhere:

    python 02-inputs/tools/capture-reference.py

The script starts its own static server on 127.0.0.1 and makes no external
network requests.  The output overwrites 02-inputs/reference-1920x1080.png.
"""

from __future__ import annotations

import sys
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

try:
    from playwright.sync_api import sync_playwright
except Exception as exc:  # pragma: no cover - optional dependency
    print("Playwright is required. Install with:")
    print("  python -m pip install playwright && python -m playwright install chromium")
    print(f"import error: {exc}")
    raise SystemExit(2)

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "02-inputs" / "reference-1920x1080.png"


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def main() -> int:
    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietHandler, directory=str(ROOT)))
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    base = f"http://127.0.0.1:{server.server_address[1]}"
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(args=["--no-sandbox"])
            page = browser.new_page(viewport={"width": 1920, "height": 1080}, device_scale_factor=1)
            page.goto(f"{base}/03-reference/?case=C07&t=0.9", wait_until="networkidle")
            page.wait_for_function("() => window.DragLineDebug && window.DragLineDebug.ready === true")
            page.wait_for_timeout(500)
            OUT.parent.mkdir(parents=True, exist_ok=True)
            page.screenshot(path=str(OUT), full_page=False)
            browser.close()
    finally:
        server.shutdown()
        server.server_close()
    print(f"wrote {OUT}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
