#!/bin/zsh
# Double-click to start the weather site.
cd "$(dirname "$0")" && exec venv/bin/python server.py
