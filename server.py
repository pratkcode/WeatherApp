"""Runs the weather site on this computer. On Vercel, static/ and api/ are used instead.

Run:  venv/bin/python server.py [--no-open]      (set PORT to change the port)
"""
import mimetypes
import os
import sys
import threading
import webbrowser
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse

from weather.core import ApiError, ApiHandler, load_key

STATIC = Path(__file__).resolve().parent / "static"


class Handler(ApiHandler):
    protocol_version = "HTTP/1.1"

    def do_GET(self):
        path = unquote(urlparse(self.path).path)
        try:
            if path.startswith("/api/"):
                self.answer(path.removeprefix("/api/"))
            else:
                self.static(path)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def static(self, path):
        file = (STATIC / ("index.html" if path == "/" else path.lstrip("/"))).resolve()
        if not file.is_relative_to(STATIC) or not file.is_file():
            return self.reply(404, b"Not found.", "text/plain")
        self.reply(200, file.read_bytes(), mimetypes.guess_type(file.name)[0] or "application/octet-stream")


if __name__ == "__main__":
    try:
        load_key()
    except ApiError as e:
        sys.exit(f"{e.message} For local use, put it in a .env file next to server.py.")
    port = int(os.environ.get("PORT", 8765))
    address = f"http://localhost:{port}"
    try:
        httpd = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    except OSError:
        sys.exit(f"Port {port} is busy. The site may already be open at {address}; otherwise set PORT to another number.")
    httpd.daemon_threads = True
    print(f"Weather is running at {address}  (Ctrl+C to stop)")
    if "--no-open" not in sys.argv:
        threading.Timer(0.4, webbrowser.open, [address]).start()
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")
