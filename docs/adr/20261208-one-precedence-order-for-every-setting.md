# ADR: One precedence order for every startup setting

- **Status:** Accepted
- **Date:** 2026-12-08
- **Updated:** 2026-12-10: the image keeps `docker-entrypoint.sh` as a shim that runs the image's command and ignores its arguments, for setups from 3.3 that override the entrypoint to it.
- **Related:** #2504, ADR `refuse-neptune-notebook-https-conflict`, ADR `plain-json-config-with-one-type-per-setting`, ADR `unify-docker-image-remove-sagemaker-variant`. Affects `env.ts`, `startup-settings.ts`, `startup.ts`, `env-file.ts`, `start-server.ts`, `server-args.ts`, and `node-server.ts` in `packages/graph-explorer-proxy-server/src`, the `Dockerfile`, `.github/workflows/test_build_docker.yml`, and the Precedence section of `packages/docs/src/content/docs/references/configuration.mdx`.

## Context

Through 3.3, the image started through `docker-entrypoint.sh` and `process-environment.sh`. They wrote `.env` and `defaultConnection.json` into the configuration folder at every start, appending a block of settings to `.env` each time. A `PROXY_SERVER_HTTPS_CONNECTION` line an operator wrote in `.env` lost to the appended one (#2504). The certificate step and the server read HTTPS from different places, so one start could generate a certificate from one value and serve with another. Runs from source and the image took two paths, and a read-only configuration folder couldn't start.

## Decision

The server reads each setting from the first of these that sets it, one key at a time, through `resolveSettings` in `startup-settings.ts`:

1. The environment.
2. `.env.local`.
3. `config.json`.
4. `.env`.
5. The Neptune Notebook preset, filling only what is still unset: HTTPS off, port 9250, and `LOG_STYLE=cloudwatch`.
6. `--use-image-defaults`, which turns HTTPS on and listens on `::` when they are still unset.
7. The setting's default.

`loadStartup` in `startup.ts` is the one path every run takes, from source or in the image.

- `config.json` keeps its strict schema. Its one new key is `HOST`.
- An empty value in the environment, `.env.local`, or `.env` for a key `config.json` can hold counts as unset, `PROXY_SERVER_HTTPS_CONNECTION` included.
- One merged `PROXY_SERVER_HTTPS_CONNECTION` decides both serving and the certificate step.
- `NEPTUNE_NOTEBOOK` comes only from the environment, as an exact `true`. The preset with an HTTPS `true` from any source stops startup, naming the source.
- `HOST` follows the same order and has no default. One merged `HOST` names the allowed host, the logged URL, and the certificate. Unset, the host check allows only local names and IP addresses, the logged URL says `localhost`, and the certificate step reuses the files in `cert-info`.
- The blocks 3.3 appended to `.env` are ignored, and startup logs their line ranges. A block someone edited is still ignored while its HTTPS values are ones earlier versions could have written for it, even when a Neptune Notebook block lost its port or log style line. A block edited in other ways, such as a line added between its lines, a changed port or log style, a removed `NEPTUNE_NOTEBOOK` or HTTPS line, or a Neptune Notebook HTTPS value earlier versions never wrote, is read as the operator's own lines.
- A `NEPTUNE_NOTEBOOK=true` in `.env` or `.env.local` logs a warning, unless the environment sets it too.
- Nothing writes the configuration folder.
- The image runs `node /graph-explorer/packages/graph-explorer-proxy-server/src/node-server.ts --use-image-defaults`. `process-environment.sh` is deleted, and `docker-entrypoint.sh` stays only as a shim that runs that same command, for setups from 3.3 that override the entrypoint to it.

## Considered options

- **One order, with the preset below `.env` (chosen).** A value the operator wrote beats a preset, and every setting has one answer.
- **The preset above `.env`, as #2748 proposed.** Rejected, because a value the operator wrote should beat a preset.
- **Keep the scripts' steps in a shim.** Rejected, because two code paths drifted apart, which is how #2504 happened. The shim the image keeps runs the image's command and nothing else.
- **`HOST` from the environment only, with a warning for one in `.env`.** Rejected. Under the shell scripts, the certificate read `HOST` from the environment while the server read `.env`, so the two could disagree. With one merged value they can't, and an exception to the order costs more than it protects.
- **`HOST` defaulting to `localhost`.** Rejected, because the certificate step must tell an unset `HOST` from a set one, and `localhost` adds nothing to the host check.
- **Read the appended blocks as written.** Rejected, because they restate values the server now reads directly, and they hid #2504.

## Consequences

- Where `-e` and `config.json` set the same setting to different values, the `-e` value wins.
- A `PROXY_SERVER_HTTPS_CONNECTION=false` in `.env` serves HTTP. Operators who relied on the appended `true` must remove the line to keep HTTPS.
- A `HOST` in `.env` or `.env.local` now also names the certificate, and `config.json` accepts `HOST`. A `HOST` from any of them that differs from the certificate in `cert-info` generates a new one.
- A `PROXY_SERVER_LISTEN_ADDRESS` in `.env` or `.env.local` now applies in the image, where the image's `ENV` line used to outrank it. A start that skips `--use-image-defaults`, such as an `--entrypoint` override other than `docker-entrypoint.sh`, listens on `127.0.0.1` unless it sets the address.
- `-e PROXY_SERVER_HTTPS_CONNECTION=` no longer stops startup. The next source or the default applies.
- `-e NEPTUNE_NOTEBOOK=true` applies the preset with a `config.json` too, and a `config.json` HTTPS `true` then stops startup.
- A deployment or a derived image that runs `./docker-entrypoint.sh` still starts, through a shim the image keeps for older setups. The shim runs the image's command and ignores the arguments passed to it, as the 3.3 script did.
- With the image's default entrypoint, an argument passed to the image, such as a Compose `command:` or Kubernetes `args`, stops startup with a one-line message naming it. Only `--use-image-defaults` is read.
- A read-only configuration folder starts.
- The scenario table in `config-pipeline.test.ts` runs every row through `loadStartup`, without the scripts.
