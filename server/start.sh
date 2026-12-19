#!/bin/sh
set -eu
npm run migrate
node scripts/provision-assistant.js
npm run dev:api &
api_pid=$!
if [ "${EMBEDDINGS_ENABLED:-false}" = true ]; then
  node scripts/backfill-embeddings.mjs --watch &
  embedding_pid=$!
fi
trap 'kill "$api_pid" ${embedding_pid:-} 2>/dev/null || true' EXIT INT TERM
npm run dev
