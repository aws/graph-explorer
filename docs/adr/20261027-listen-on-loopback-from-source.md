# ADR: Listen on loopback when run from source

- **Status:** Accepted
- **Date:** 2026-10-27
- **Updated:** 2026-11-02: the Vite dev server listens on `localhost` from source too. 2026-12-09: the image's `::` moved from an `ENV` line to `--use-image-defaults`, so a file in the configuration folder can set the address, as ADR `one-precedence-order-for-every-setting` decides for every setting.
- **Related:** [Document the supported hosting model](./20261022-document-supported-hosting-model.md). Affects `packages/graph-explorer-proxy-server/src/env.ts`, `server-lifecycle.ts`, `packages/graph-explorer/vite.config.ts`, the `Dockerfile`, and `.github/workflows/test_build_docker.yml`.

## Context

The proxy server listened on every network interface wherever it ran. In a container that's required, because a published port reaches the server through the container's own interface. Running from source, the server only needs to accept connections from the machine it runs on, which is what the supported hosting model allows for plain HTTP.

## Decision

`PROXY_SERVER_LISTEN_ADDRESS` chooses the address the proxy server listens on. It takes an IP literal.

- The code default is `127.0.0.1`, so `pnpm start`, `pnpm dev`, and `node src/node-server.ts` accept connections from the local machine only.
- The Vite dev server uses Vite's default host, `localhost`. `pnpm dev --host` listens on every interface, for a contributor who opens the dev server from another device.
- The image starts the server with `--use-image-defaults`, which defaults the address to `::`, so the container keeps listening on every interface.
- `::` and `0.0.0.0` call `listen` with no host. Node then binds IPv6 first and falls back to IPv4 on hosts without IPv6.
- An empty value or a hostname fails the env parse at startup and names the variable.
- The startup log names the address and port the server bound. On loopback it adds that only this machine can connect and how to widen it.
- A permission error and an unavailable address each get a message that names the setting to change.

## Considered options

- **Keep every interface and only add the variable.** Rejected because running from source stays reachable by default.
- **A `NODE_ENV` check.** Rejected because `pnpm start` sets `NODE_ENV=production` just as the entrypoint does, so it would keep `pnpm start` on every interface.
- **Set the value on the entrypoint's start line.** Rejected at first because `--entrypoint` overrides, forked entrypoints, and images built `FROM` ours bypass it. Chosen on 2026-12-09 through `--use-image-defaults`, because an `ENV` line outranks the configuration folder's files, and those starts already skip the image's HTTPS default too.
- **`0.0.0.0` as the image value.** Equivalent, since both listen with no host. `::` is used because it states the dual-stack intent and matches the `[::]` the startup log prints.
- **A literal `listen(port, "::")`.** Rejected because it has no IPv4 fallback on hosts with IPv6 disabled.
- **Accepting hostnames.** Rejected because a name can resolve to several addresses or change, and the log wouldn't show what was bound.
- **`127.0.0.1` for the Vite dev server.** Rejected because the dev server would print `http://127.0.0.1:<port>`, a different browser origin from `http://localhost:<port>`, so saved connections wouldn't appear.

## Consequences

- `pnpm start` listens on `127.0.0.1` and `pnpm dev`'s Vite dev server on `localhost`, so both accept connections from the local machine only. A contributor who opens `pnpm dev` from another device runs `pnpm dev --host`.
- Vite listens on the first address `localhost` resolves to, which can be `::1` alone, so a client that dials `127.0.0.1:<port>` for the dev server can't connect. Use `http://localhost:<port>`.
- On macOS, running from source needs a port of 1024 or higher, because only root can listen below that on `127.0.0.1`.
- A start that skips `--use-image-defaults`, such as an `--entrypoint` override other than `docker-entrypoint.sh` or an image built without our `Dockerfile`, needs `PROXY_SERVER_LISTEN_ADDRESS=::`, or its published port stops answering.
- An empty `-e PROXY_SERVER_LISTEN_ADDRESS=` fails at startup instead of silently listening on loopback.
- CI checks the image listens on every interface, and that a start bypassing the entrypoint listens on `127.0.0.1`.
