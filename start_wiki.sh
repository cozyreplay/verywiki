#!/bin/sh
# Starts VeryWiki on macOS or Linux: sh start_wiki.sh
cd "$(dirname "$0")" || exit 1

if ! command -v node >/dev/null 2>&1; then
  echo "VeryWiki needs Node.js 18 or newer. Install it from https://nodejs.org"
  exit 1
fi

if [ ! -d node_modules/express ]; then
  echo "Installing what VeryWiki needs. This happens only once and needs the internet."
  npm install --omit=dev || exit 1
fi

echo "Starting VeryWiki. Open http://localhost:3000 in your browser."
echo "Press Ctrl+C to stop the wiki."
exec node server.js
