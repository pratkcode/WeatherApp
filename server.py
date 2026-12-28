"""Local web server for the weather site.

Serves ./static and proxies OpenWeather, so the API key never reaches the browser.
Run:  venv/bin/python server.py [--no-open]      (set PORT to change the port)
"""
import json
import mimetypes
import os
import re
import sys
import threading
import time
import webbrowser
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

import requests

ROOT = Path(__file__).resolve().parent
STATIC = ROOT / "static"
API = "https://api.openweathermap.org"
TILE_LAYERS = {"precipitation_new", "clouds_new", "temp_new", "wind_new", "pressure_new"}
TILE_PATH = re.compile(r"/api/tile/(\w+)/(\d{1,2})/(\d{1,7})/(\d{1,7})\.png")


def load_key():
    if os.environ.get("OPENWEATHER_API_KEY"):
        return os.environ["OPENWEATHER_API_KEY"]
    env = ROOT / ".env"
    if env.exists():
        for line in env.read_text().splitlines():
            name, _, value = line.partition("=")
            if name.strip() == "OPENWEATHER_API_KEY":
                return value.strip().strip("\"'")
    sys.exit("No API key found. Put OPENWEATHER_API_KEY=... in a .env file next to server.py.")


KEY = load_key()
pool = ThreadPoolExecutor(max_workers=16)
cache = {}
cache_lock = threading.Lock()


class ApiError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status, self.message = status, message


def fetch(url, params=None, ttl=300, binary=False):
    """GET with a small time-based cache. Errors never include the URL, which holds the key."""
    cache_key = (url, tuple(sorted((params or {}).items())))
    now = time.time()
    with cache_lock:
        hit = cache.get(cache_key)
        if hit and hit[0] > now:
            return hit[1]
    try:
        r = requests.get(url, params={**(params or {}), "appid": KEY}, timeout=12)
    except requests.RequestException:
        raise ApiError(502, "Can't reach the weather service. Check your internet connection.") from None
    if r.status_code == 401:
        raise ApiError(502, "OpenWeather rejected the API key. Check the .env file.")
    if r.status_code == 404:
        raise ApiError(404, "No weather found for that place.")
    if r.status_code == 429:
        raise ApiError(429, "The API key hit its request limit. Try again in a minute.")
    if not r.ok:
        raise ApiError(502, "The weather service had a problem. Try again shortly.")
    try:
        value = r.content if binary else r.json()
    except ValueError:
        raise ApiError(502, "The weather service sent an unreadable reply.") from None
    with cache_lock:
        if len(cache) > 1500:
            for old in sorted(cache, key=lambda k: cache[k][0])[:500]:
                del cache[old]
        cache[cache_key] = (now + ttl, value)
    return value


def coords(q):
    try:
        lat, lon = float(q["lat"]), float(q["lon"])
    except (KeyError, ValueError):
        raise ApiError(400, "Missing or invalid coordinates.") from None
    if not (-90 <= lat <= 90 and -180 <= lon <= 180):
        raise ApiError(400, "Coordinates are out of range.")
    return {"lat": round(lat, 4), "lon": round(lon, 4)}


def bundle(q):
    """Everything one place needs. Air quality and UV are optional extras."""
    at = coords(q)
    metric = {**at, "units": "metric"}
    jobs = {
        "current": pool.submit(fetch, f"{API}/data/2.5/weather", metric),
        "forecast": pool.submit(fetch, f"{API}/data/2.5/forecast", metric, 600),
        "air": pool.submit(fetch, f"{API}/data/2.5/air_pollution/forecast", at, 1800),
        "uv": pool.submit(fetch, f"{API}/data/2.5/uvi", at, 3600),
    }
    out = {}
    for name, job in jobs.items():
        try:
            out[name] = job.result()
        except ApiError:
            if name in ("current", "forecast"):
                raise
            out[name] = None
    return out


def current(q):
    return fetch(f"{API}/data/2.5/weather", {**coords(q), "units": "metric"})


def slim(p):
    return {k: p.get(k) for k in ("name", "state", "country", "lat", "lon")}


def search(q):
    text = q.get("q", "").strip()[:80]
    if len(text) < 2:
        return []
    seen, out = set(), []
    for p in fetch(f"{API}/geo/1.0/direct", {"q": text, "limit": 5}, 86400):
        ident = (p["name"], p.get("state"), p.get("country"))
        if ident not in seen:
            seen.add(ident)
            out.append(slim(p))
    return out


def reverse(q):
    found = fetch(f"{API}/geo/1.0/reverse", {**coords(q), "limit": 1}, 86400)
    return slim(found[0]) if found else None


def seeds(_q):
    """Most recent cities from the desktop app's recent.txt, newest first."""
    try:
        names = [n.strip() for n in (ROOT / "recent.txt").read_text().splitlines() if n.strip()]
    except OSError:
        names = []
    names = list(dict.fromkeys(reversed(names)))[:6] or ["New York", "London", "Tokyo"]
    jobs = [(n, pool.submit(fetch, f"{API}/data/2.5/weather", {"q": n, "units": "metric"})) for n in names]
    out = []
    for name, job in jobs:
        try:
            d = job.result()
        except ApiError:
            continue
        out.append({"name": name, "state": None, "country": d["sys"].get("country"),
                    "lat": d["coord"]["lat"], "lon": d["coord"]["lon"]})
    return out


ROUTES = {"/api/bundle": bundle, "/api/current": current, "/api/search": search,
          "/api/reverse": reverse, "/api/seeds": seeds}


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def do_GET(self):
        url = urlparse(self.path)
        path = unquote(url.path)
        try:
            if path in ROUTES:
                q = {k: v[0] for k, v in parse_qs(url.query).items()}
                self.reply(200, json.dumps(ROUTES[path](q)).encode(), "application/json")
            elif path.startswith("/api/tile/"):
                self.tile(path)
            elif path.startswith("/api/"):
                raise ApiError(404, "Unknown endpoint.")
            else:
                self.static(path)
        except ApiError as e:
            self.reply(e.status, json.dumps({"error": e.message}).encode(), "application/json")
        except (BrokenPipeError, ConnectionResetError):
            pass

    def tile(self, path):
        m = TILE_PATH.fullmatch(path)
        if not m or m[1] not in TILE_LAYERS:
            raise ApiError(404, "Unknown map tile.")
        png = fetch(f"https://tile.openweathermap.org/map/{m[1]}/{m[2]}/{m[3]}/{m[4]}.png", ttl=900, binary=True)
        self.reply(200, png, "image/png", "max-age=900")

    def static(self, path):
        file = (STATIC / ("index.html" if path == "/" else path.lstrip("/"))).resolve()
        if not file.is_relative_to(STATIC) or not file.is_file():
            raise ApiError(404, "Not found.")
        kind = mimetypes.guess_type(file.name)[0] or "application/octet-stream"
        self.reply(200, file.read_bytes(), kind)

    def reply(self, status, body, kind, cache_control="no-cache"):
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", cache_control)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *_args):
        pass


if __name__ == "__main__":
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
