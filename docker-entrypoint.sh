#!/bin/sh
# Through 3.3 the image started through this script, and some setups still
# override the entrypoint to it. It runs the image's ENTRYPOINT command and,
# like the 3.3 script, ignores the arguments passed to it.
exec node /graph-explorer/packages/graph-explorer-proxy-server/src/node-server.ts --use-image-defaults
