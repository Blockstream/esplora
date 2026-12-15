#!/bin/sh
set -eu

compose() {
  docker compose -f contrib/docker-compose.yml "$@"
}

fetch_height() {
  if command -v curl >/dev/null 2>&1; then
    curl --fail --silent --max-time 10 "$1"
  else
    wget -q -T 10 -O - "$1"
  fi
}

cleanup() {
  status=$?
  if [ "$status" -ne 0 ]; then
    compose logs --tail 200 || true
  fi
  compose down || true
}

trap cleanup EXIT
compose up --no-build --pull never -d
for attempt in $(seq 1 60); do
  height=$(fetch_height "http://${1:-localhost}/regtest/api/blocks/tip/height" || true)
  if [ "$height" = 100 ]; then
    echo "Regtest reached block 100."
    exit 0
  fi
  sleep 5
done
echo "Regtest failed to reach block 100." >&2
exit 1
