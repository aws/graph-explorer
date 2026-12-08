# ADR: One settings model for every run

- **Status:** Accepted
- **Date:** 2026-12-07
- **Related:** #1670, #2504, [Refuse the Neptune Notebook preset when HTTPS is requested](./20260925-refuse-neptune-notebook-https-conflict.md), [Unify Docker image by removing SageMaker variant](./20260616-unify-docker-image-remove-sagemaker-variant.md), [Plain JSON config.json with one type per setting](./20261203-plain-json-config-with-one-type-per-setting.md). Affects `packages/graph-explorer-proxy-server/src/env.ts`, `packages/graph-explorer-proxy-server/src/startup-config.ts`, `packages/graph-explorer-proxy-server/src/env-file.ts`, and the Precedence section of `packages/docs/src/content/docs/references/configuration.mdx`.

## Context

The image reads its startup settings from five places: the environment (`-e` flags), `.env.local`, `config.json`, `.env`, and each setting's default. Earlier versions had no single order between them. The startup scripts copied `config.json` into `.env`, and when the file existed they took every key it can hold from it, even the keys it left out, so `config.json` beat `-e` for the Default Connection settings and `NEPTUNE_NOTEBOOK`. The server then read `.env` with dotenv, which never overrides a variable already set, so `-e` beat `config.json` for `PROXY_SERVER_HTTPS_CONNECTION`. The certificate step read `.env` with its own `grep`, so one deployment could generate a certificate from one value and serve from another.

The scripts also appended a block of settings to `.env` at every start, so a `PROXY_SERVER_HTTPS_CONNECTION` line an operator wrote there never took effect (#2504). The TypeScript startup reproduced all of this in memory for the image, and runs from source took a different path that read neither `config.json` nor the certificate.

The docs had said "If you provide both a JSON configuration and environmental variables, the JSON will be prioritized" since 2023. That held for the Default Connection settings and the certificate step, and not for how the server listened.

## Decision

Every run reads each setting from the first of these that sets it, one setting at a time:

1. The environment, such as `-e` flags.
2. `.env.local`.
3. `config.json`.
4. The Neptune Notebook preset's port, log style, and HTTPS off, when `NEPTUNE_NOTEBOOK` is true.
5. `.env`.
6. The image defaults, added only by `--image-defaults`: HTTPS on.
7. The setting's default.

The environment beats `config.json` one key at a time, and a key `config.json` leaves out falls back to the environment.

- This reverses "the JSON will be prioritized" for the Default Connection settings and `NEPTUNE_NOTEBOOK`.
- Each setting has one type in `env.ts`. The environment, `.env.local`, and `.env` are decoded at their boundary by the text rules they always had, `config.json` by `ConfigJsonSchema`, and the typed values are merged once.
- The environment, `.env.local`, and `.env` are checked only for the value that takes effect. `config.json` is checked as a whole, so a bad value in it stops startup even when the environment overrides it.
- An empty environment value for a key `config.json` can hold, such as `-e GRAPH_CONNECTION_URL=`, counts as unset, so it doesn't hide the `config.json` value.
- `NEPTUNE_NOTEBOOK` comes only from the environment or `config.json`, never from `.env` or `.env.local`, as before.
- The Default Connection settings don't come from `.env` or `.env.local`, as before.
- `HOST`, which names the host the self-signed certificate is generated for, comes from the environment only, so a `HOST` in `.env` never replaces certificate files kept in a volume.
- With `-e NEPTUNE_NOTEBOOK=true`, the preset applies even when `config.json` exists. When `PROXY_SERVER_HTTPS_CONNECTION` is also `true`, startup stops with the conflict the earlier ADR describes.
- `.env` lines that 3.3 and earlier appended are ignored, and their line numbers are logged.
- Every run takes the same path. Runs from source read the repository root's `config.json`, serve the Default Connection, apply the preset, and manage the certificate. Runs from source keep HTTPS off and `127.0.0.1` by default.
- The startup log names each setting's source, and warns when the environment overrides a different `config.json` value.

## Considered options

- **One order, with `config.json` between `.env.local` and `.env` (chosen).** It matches how tools such as Docker Compose, Viper, and Spring Boot let the command line or environment beat a config file. It changes outcomes only where `-e` and `config.json` disagree, or where `-e` sets a key `config.json` leaves out, both setups that already behaved inconsistently.
- **Keep `config.json` first.** Rejected because the environment, `.env.local`, and `.env` belong side by side, the notebook preset itself comes from an environment variable, and the server's HTTPS already let `-e` beat `config.json`.
- **Drop `config.json`.** Rejected for this change, because deployments mount it and the docs tell them to.
- **Refuse to start when `config.json` and `.env` disagree on HTTPS.** Rejected because the order gives every setting a single answer.
- **Decode each text source whole, and stop on any bad value in it.** Rejected for the environment, `.env.local`, and `.env`, because a value the environment overrides would stop startup, which it never did.

## Consequences

- A deployment where an `-e` flag and `config.json` set the same setting to different values now gets the `-e` value. Startup logs a warning that names each such setting, and the upgrade notes say to remove the flag to keep the `config.json` value.
- A deployment that sets `-e NEPTUNE_NOTEBOOK=true` and mounts a `config.json` now runs under the preset, on HTTP and port 9250.
- An `-e` flag and `config.json` can no longer give the server's HTTPS and the certificate step different values.
- The image's startup no longer reproduces 3.3's shell scripts in memory.
