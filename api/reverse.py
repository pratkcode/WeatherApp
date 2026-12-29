import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from weather.core import ApiHandler


class handler(ApiHandler):
    route = "reverse"
