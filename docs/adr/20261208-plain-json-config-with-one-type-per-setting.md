# ADR — Plain JSON config.json with one type per setting

- **Status:** Accepted
- **Date:** 2026-12-08
- **Updated:** 2026-12-08: the `NEPTUNE_NOTEBOOK` error no longer says the preset applies only without a `config.json`, the server reads `PROXY_SERVER_HTTPS_CONNECTION` from `config.json` too, and `config.json` accepts `HOST` as a text setting, all under ADR `one-precedence-order-for-every-setting`.
- **Updated:** 2026-12-09: with `CONFIGURATION_FOLDER_PATH` set, the server reads `config.json` from that folder when it has one, falls back to the repository root otherwise, and stops at startup when both hold different files.

## Context

Through 3.3, `process-environment.sh` read `config.json` by searching its text for each setting with `grep`, rather than parsing it. So a key inside a comment took effect, a key written with a space before its colon didn't, a key set twice joined both values into one, and a flag took any value as its text, so `null`, `1`, or `"yes"` reached the server as written. Nothing generates `config.json`: operators write it by hand and mount it.

The server now reads `config.json` itself, in every run, to build the Default Connection, so the file needs a format and a rule for each setting's value.

## Decision

`config.json` is plain JSON read with `JSON.parse`, after skipping a leading byte-order mark. Comments, trailing commas, an empty file, and a top level that isn't an object stop startup with an error that names the file. A key set more than once takes its last value, as `JSON.parse` does.

One Zod strict-object schema, `ConfigJsonSchema` in `packages/graph-explorer-proxy-server/src/config-json.ts`, gives each setting one type:

- Flags take `true` or `false`, or the strings `"true"` and `"false"` in any letter case.
- `GRAPH_EXP_FETCH_REQUEST_TIMEOUT` takes a whole number from 1 to 86400000, 24 hours, the bound `MAX_FETCH_TIMEOUT_MS` in `packages/shared` that the connection form uses too. `GRAPH_EXP_NODE_EXPANSION_LIMIT` takes a whole number greater than 0.
- Text settings take text that isn't empty. URLs must parse, and `SERVICE_TYPE` and `GRAPH_TYPE` take only their listed values.
- A key that isn't a setting stops startup, so a misspelled key isn't silently ignored.
- `NEPTUNE_NOTEBOOK` isn't a `config.json` setting. A key for it, whatever its value, stops startup with an error that says to pass `-e NEPTUNE_NOTEBOOK=true` instead, so the Neptune Notebook preset comes only from the environment, and the server applies it. When this was decided, the error also said that in the Docker image the preset applied only without a `config.json`, because `process-environment.sh` took `NEPTUNE_NOTEBOOK` from any mounted `config.json`.

Any bad value stops startup, and the error lists every problem at once, so an operator fixes the file in one pass. Environment variables, `.env`, and `.env.local` keep their text rules.

## Considered Options

- **A lenient JSONC parse.** Accepting comments and trailing commas keeps more 3.3 files starting, but it needs its own parser, and the file stays something no JSON tool validates.
- **A hand-written comment and duplicate-key scanner.** It could warn about a repeated key with its lines, but it's a second parser to maintain beside `JSON.parse`, for a file operators write once.
- **The `jsonc-parser` dependency.** A maintained JSONC parser, but a new runtime dependency for one small file, and comments would still be a format only some editors check.
- **Plain JSON with one type per setting (chosen).** `JSON.parse` and Zod are already here, the format is the one every editor and tool checks, and a wrong value stops startup with a message saying what each setting takes.

## Consequences

- A `config.json` that 3.3 read may stop startup: comments, trailing commas, an empty file, a flag that is `null` or a number, a quoted number for the fetch timeout, an empty or `null` text setting, an unknown key, a `NEPTUNE_NOTEBOOK` key, or a fetch timeout above 24 hours.
- A `HOST` key, which 3.3 ignored in `config.json`, now takes effect.
- The server reads the file from the repository root, `/graph-explorer/config.json` in the image, so runs from source read it too. When this was decided, the server read only the repository root's file.
- The server uses the Default Connection settings and `PROXY_SERVER_HTTPS_CONNECTION` from it, and nothing reads it by searching its text. When this was decided, the server used only the Default Connection settings, and `process-environment.sh` read `PROXY_SERVER_HTTPS_CONNECTION` from it by searching its text.
