# ADR: Refuse the Neptune Notebook preset when HTTPS is requested

- **Status:** Accepted
- **Date:** 2026-09-25
- **Updated:** 2026-12-08: a `NEPTUNE_NOTEBOOK` key in `config.json` stops startup, so the preset comes only from the environment. See ADR `plain-json-config-with-one-type-per-setting`.
- **Updated:** 2026-12-08: the server applies the preset itself after merging every source, refuses an HTTPS true from any of them, and the shell scripts' steps are gone, with `docker-entrypoint.sh` kept only as a shim that starts the server. See ADR `one-precedence-order-for-every-setting`.
- **Related:** #2252. Affects `loadServerSettings` in `packages/graph-explorer-proxy-server/src/env.ts`.

## Context

`NEPTUNE_NOTEBOOK=true` is a preset for SageMaker notebooks. It serves plain HTTP on port 9250, because the notebook proxy in front of it terminates TLS. `PROXY_SERVER_HTTPS_CONNECTION=true` asks the server to serve TLS itself. The two can't both hold.

Before this decision the conflict resolved differently depending on where the HTTPS request came from:

- **`-e PROXY_SERVER_HTTPS_CONNECTION=true`.** The shell forced the value to `false` in `.env` and skipped certificate generation. dotenv never overrides a variable that's already set, so the server still saw `true`, looked for certificates, and exited with "certificate files are missing". Operators went looking for certificates the preset never generates.
- **`config.json` with HTTPS true.** The shell overwrote the value it had just read with `false`, and the server served HTTP. The operator asked for TLS and got HTTP with nothing in the logs saying so.

## Decision

The server **refuses to start** when `NEPTUNE_NOTEBOOK` and `PROXY_SERVER_HTTPS_CONNECTION` are both true. `loadServerSettings` raises the refusal after it merges every source and before the certificate step, so the conflict is the first error the operator sees. The message names both variables, says where the `true` is set, and gives both ways out.

- The preset fills HTTPS off only when no source sets `PROXY_SERVER_HTTPS_CONNECTION`, so only a value the operator set can conflict with it.
- `NEPTUNE_NOTEBOOK` is read only from the environment, with an exact match on `"true"`, and never fails startup. Before the unified image, the standard image set it to `""`. `TRUE` or `1` mean "not the preset".

## Considered options

- **Refuse in the server's settings (chosen).** One rule, next to every other settings rule, and it covers every way the server starts.
- **Let the preset win and force HTTP.** This is what the `config.json` route already did. Rejected because it drops an explicit TLS request without telling anyone. An operator who asked for TLS should never end up on HTTP by default.
- **Let HTTPS win and turn the preset off.** Rejected because the notebook proxy expects HTTP on 9250. A notebook container that switches to TLS on 443 fails in a way that's harder to diagnose than a clear refusal.

## Consequences

- This is a deliberate break on upgrade. A `config.json` with both values true used to serve HTTP and now refuses to start. So does the notebook preset with `-e PROXY_SERVER_HTTPS_CONNECTION=true` and certificates the operator mounted, which probably served TLS before. Both are setups where the operator's two settings contradict each other.
- The refusal reaches the logs through `console.error`, not through the pino logger, because the logger is configured from the settings being read. An alarm that matches pino's `FATAL` level won't fire on it. The exit code is 1, as before.
- Every read of `PROXY_SERVER_HTTPS_CONNECTION` uses the one merged value, so serving and the certificate step agree.
- ADR `one-precedence-order-for-every-setting` sets the precedence between sources, and the scenario table in `config-pipeline.test.ts` pins it.
