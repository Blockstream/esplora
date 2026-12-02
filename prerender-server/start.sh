#!/bin/bash

if [[ ! -d node_modules ]]; then
  echo "Missing prerender dependencies. Run npm ci at the repository root." >&2
  exit 1
fi

if [ "$1" == "--cluster" ]; then
  file=cluster
  shift
else
  file=server
fi

for flavor in "$@"; do source ../flavors/$flavor/config.env; done

if [ -d dist ] && [ "$NODE_ENV" != "development" ]; then
  node dist/$file.js "$@"
else
  babel-node --root-mode upward --only src,../client/src src/$file.js "$@"
fi
