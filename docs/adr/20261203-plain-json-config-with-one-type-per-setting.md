# ADR — Plain JSON config.json with one type per setting

- **Status:** Accepted, the text hand-off in its last consequence replaced by [One settings model for every run](./20261207-one-settings-model-for-every-run.md)
- **Date:** 2026-12-03

## Context

Through 3.3, `process-environment.sh` read `config.json` by searching its text for each setting with `grep`, rather than parsing it. So a key inside a comment took effect, a key written with a space before its colon didn't, a key set twice joined both values into one, and a flag took any value as its text, so `null`, `1`, or `"yes"` reached the server as written. Nothing generates `config.json`: operators write it by hand and mount it.

Moving startup into TypeScript means `config.json` is parsed, so it needs a format and a rule for each setting's value.

## Decision

`config.json` is plain JSON read with `JSON.parse`, after skipping a leading byte-order mark. Comments, trailing commas, an empty file, and a top level that isn't an object stop startup with an error that names the file. A key set more than once takes its last value, as `JSON.parse` does.

One Zod strict-object schema, `ConfigJsonSchema` in `packages/graph-explorer-proxy-server/src/config-json.ts`, gives each setting one type:

- Flags take `true` or `false`, or the strings `"true"` and `"false"` in any letter case.
- `GRAPH_EXP_FETCH_REQUEST_TIMEOUT` takes a whole number from 1 to 86400000, 24 hours, the bound `MAX_FETCH_TIMEOUT_MS` in `packages/shared` that the connection form uses too. `GRAPH_EXP_NODE_EXPANSION_LIMIT` takes a whole number greater than 0.
- Text settings take text that isn't empty. URLs must parse, and `SERVICE_TYPE` and `GRAPH_TYPE` take only their listed values.
- A key that isn't a setting stops startup, so a misspelled key isn't silently ignored.

Any bad value stops startup, and the error lists every problem at once, so an operator fixes the file in one pass. Environment variables, `.env`, and `.env.local` keep their text rules and warnings.

## Considered Options

- **A lenient JSONC parse.** Accepting comments and trailing commas keeps more 3.3 files starting, but it needs its own parser, and the file stays something no JSON tool validates.
- **A hand-written comment and duplicate-key scanner.** It could warn about a repeated key with its lines, but it's a second parser to maintain beside `JSON.parse`, for a file operators write once.
- **The `jsonc-parser` dependency.** A maintained JSONC parser, but a new runtime dependency for one small file, and comments would still be a format only some editors check.
- **Plain JSON with one type per setting (chosen).** `JSON.parse` and Zod are already here, the format is the one every editor and tool checks, and a wrong value stops startup with a message saying what each setting takes.

## Consequences

- A `config.json` that 3.3 read may stop startup: comments, trailing commas, an empty file, a flag that is `null` or a number, a quoted number for the fetch timeout, an empty or `null` text setting, an unknown key, or a fetch timeout above 24 hours. The upgrade notes in `packages/docs/src/content/docs/guides/deploy-with-docker.mdx` list them.
- Flags read the same way in `config.json`, `NEPTUNE_NOTEBOOK` included, so a `"True"` that 3.3 ignored now turns on the Neptune Notebook preset, which serves HTTP without a certificate. The environment still applies the preset only for an exact `true`, as ADR `refuse-neptune-notebook-https-conflict` records.
- `config.json` yields typed settings. The startup still writes them into the server's environment as text, until one typed merge of every source replaces that step.
