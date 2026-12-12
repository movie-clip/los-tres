#!/bin/sh
# Verb dispatcher for the app image.
#   server       refuse LOCAL_COLLECTED_DATA beside a non-loopback SITE_URL (exit 78),
#                then migrate, seed when SEED_DEMO_DATA=true, then serve (default)
#   migrate      apply pending migrations
#   seed         load the demo data (always; `seed --if-enabled` honours the flag)
#   import-feeds import the approved feeds; `--feed <id>` imports one
#   create-admin create an admin, or replace its password; email then password on stdin
#   enrol-admin  give an admin a new authenticator key, printed once; email on stdin
# The CLI is compiled to dist/ and runs with the react-server condition so the
# `server-only` marker resolves to an empty module.
set -eu

verb="${1:-server}"

case "$verb" in
  server)
    # The start check (S12.2) runs first, so a refusal ends the container
    # before it migrates, seeds or serves (set -e).
    node --conditions=react-server dist/cli/start-check.js
    # A failing migration ends the container (set -e): the restart policy
    # retries and the healthcheck never goes green, so a broken schema is loud.
    node --conditions=react-server dist/cli/migrate.js
    node --conditions=react-server dist/cli/seed.js --if-enabled
    exec node server.js
    ;;
  migrate|seed|import-feeds|create-admin|enrol-admin)
    shift
    exec node --conditions=react-server "dist/cli/$verb.js" "$@"
    ;;
  *)
    echo "usage: docker-entrypoint.sh server|migrate|seed|import-feeds|create-admin|enrol-admin" >&2
    echo "unknown command: $verb" >&2
    exit 64
    ;;
esac
