#!/usr/bin/env sh
cd "$(dirname "$0")" || exit 1
command -v node >/dev/null 2>&1 || { echo "Node.js 20 or later is required."; exit 1; }
echo "Open http://localhost:3000 in your browser."
exec node server.cjs
