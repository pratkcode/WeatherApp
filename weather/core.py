"""Weather API logic shared by the local server (server.py) and the Vercel functions (api/)."""
import json
import os
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import requests

ROOT = Path(__file__).resolve().parent.parent
API = "https://api.openweathermap.org"
TILE_LAYERS = {"precipitation_new", "clouds_new", "temp_new", "wind_new", "pressure_new"}

pool = ThreadPoolExecutor(max_workers=16)
cache = {}
cache_lock = threading.Lock()


class ApiError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status, self.message = status, message


def load_key():
    """From the environment (Vercel) or the .env file (local)."""
    if os.environ.get("OPENWEATHER_API_KEY"):
        return os.environ["OPENWEATHER_API_KEY"].strip()
    env = ROOT / ".env"
    if env.exists():
        for line in env.read_text().splitlines():
            name, _, value = line.partition("=")
            if name.strip() == "OPENWEATHER_API_KEY" and value.strip():
                return value.strip().strip("\"'")
    raise ApiError(500, "The site has no API key. Set OPENWEATHER_API_KEY, then redeploy or restart.")


def fetch(url, params=None, ttl=300, binary=False):
    """GET with a small time-based cache. Errors never include the URL, which holds the key."""
    cache_key = (url, tuple(sorted((params or {}).items())))
    now = time.time()
    with cache_lock:
        hit = cache.get(cache_key)
        if hit and hit[0] > now:
            return hit[1]
    try:
        r = requests.get(url, params={**(params or {}), "appid": load_key()}, timeout=12)
    except requests.RequestException:
        raise ApiError(502, "Can't reach the weather service. Check your internet connection.") from None
    if r.status_code == 401:
        raise ApiError(502, "OpenWeather rejected the API key. Check OPENWEATHER_API_KEY.")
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
    names = list(dict.fromkeys(reversed(names)))[:6] or ["New York", "London", "Tokyo", "Sydney", "Cairo", "Paris"]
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


def tile(q):
    try:
        z, x, y = (int(q[k]) for k in "zxy")
    except (KeyError, ValueError):
        raise ApiError(400, "Invalid map tile.") from None
    if q.get("layer") not in TILE_LAYERS or not (0 <= z <= 12 and 0 <= x < 2**z and 0 <= y < 2**z):
        raise ApiError(404, "Unknown map tile.")
    return fetch(f"https://tile.openweathermap.org/map/{q['layer']}/{z}/{x}/{y}.png", ttl=900, binary=True)


# name: (function, seconds a shared cache such as Vercel's may keep the reply)
ROUTES = {"bundle": (bundle, 300), "current": (current, 300), "search": (search, 86400),
          "reverse": (reverse, 86400), "seeds": (seeds, 300), "tile": (tile, 900)}


class ApiHandler(BaseHTTPRequestHandler):
    """Answers one API route. Vercel functions set `route`; the local server picks it from the path."""
    route = None

    def do_GET(self):
        self.answer(self.route)

    def answer(self, route):
        try:
            if route not in ROUTES:
                raise ApiError(404, "Unknown endpoint.")
            run, keep = ROUTES[route]
            result = run({k: v[0] for k, v in parse_qs(urlparse(self.path).query).items()})
            caching = f"public, max-age={keep if route == 'tile' else 0}, s-maxage={keep}"
            if isinstance(result, bytes):
                self.reply(200, result, "image/png", caching)
            else:
                self.reply(200, json.dumps(result).encode(), "application/json", caching)
        except ApiError as e:
            self.reply(e.status, json.dumps({"error": e.message}).encode(), "application/json", "no-store")

    def reply(self, status, body, kind, caching="no-cache"):
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", caching)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *_args):
        pass
