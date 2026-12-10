#!/bin/sh
# prova anchor   run the mock anchor (the default)
# prova keys     print a fresh PROVA_SIGNING_SECRET and PROVA_JWT_SECRET, for an --env-file
set -e
TSX=/app/packages/anchor/node_modules/tsx/dist/cli.mjs
case "${1:-anchor}" in
  anchor) exec node "$TSX" /app/packages/anchor/src/server.ts ;;
  keys) exec node "$TSX" /app/packages/anchor/src/scripts/keys.ts ;;
  *) exec "$@" ;;
esac
