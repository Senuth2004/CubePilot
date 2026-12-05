#!/usr/bin/env sh
# Linux/macOS shortcut for: python3 start.py  (see start.py for options)
exec python3 "$(dirname "$0")/start.py" "$@"
