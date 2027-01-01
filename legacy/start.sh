#!/bin/sh
# Serves this folder to this computer only, and opens the app in the browser.
# Usage: ./start.sh [port]
cd "$(dirname "$0")" || exit 1
port="${1:-8000}"
(sleep 1; xdg-open "http://localhost:$port" 2>/dev/null || open "http://localhost:$port" 2>/dev/null) &
echo "Retrace: http://localhost:$port   (press Ctrl+C to stop)"
exec python3 -m http.server "$port" --bind 127.0.0.1
