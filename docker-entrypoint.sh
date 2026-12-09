#!/bin/sh
set -e

./process-environment.sh

CONFIGURATION_FOLDER_PATH=${CONFIGURATION_FOLDER_PATH:-"./packages/graph-explorer/"}

if [ ! -f "$CONFIGURATION_FOLDER_PATH/.env" ]; then
    echo "Expected .env file not found at $CONFIGURATION_FOLDER_PATH/.env" >&2
    exit 1
fi

# process-environment.sh appends to .env on every start, so a restarted
# container has one line per start. Take the last, as dotenv does.
NEPTUNE_NOTEBOOK_VALUE=$(grep -e '^NEPTUNE_NOTEBOOK=' "$CONFIGURATION_FOLDER_PATH/.env" | tail -n 1 | cut -d "=" -f 2- || true)

echo "Starting graph explorer..."
# The container's NEPTUNE_NOTEBOOK can differ from the one written to .env,
# which config.json replaces, and dotenv never overrides a variable that is
# already set. Passing the .env value means the server checks for the conflict
# exactly when the preset was applied.
# exec makes the server PID 1, so it gets the SIGTERM from docker stop.
# Stubbed in tests by createEntrypointWorkDir in testing.ts. Keep the
# assignments before node, which the stub passes through.
cd /graph-explorer/packages/graph-explorer-proxy-server && NEPTUNE_NOTEBOOK="$NEPTUNE_NOTEBOOK_VALUE" NODE_ENV=production exec node src/node-server.ts
