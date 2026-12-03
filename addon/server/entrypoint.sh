#!/bin/sh
set -e

# Persistência do banco SQLite na pasta de dados do add-on
export DATA_DIR="${DATA_DIR:-/data}"
export PORT="${PORT:-3000}"

# Opção "allow_demo" gravada pelo Home Assistant em /data/options.json
if [ -f /data/options.json ] && grep -q '"allow_demo"[[:space:]]*:[[:space:]]*true' /data/options.json; then
  export ALLOW_DEMO=1
else
  export ALLOW_DEMO="${ALLOW_DEMO:-0}"
fi

exec node /app/server/src/index.js
