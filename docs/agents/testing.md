# Testing

Vitest. Tests co-locate with source as `*.test.ts` (or `*.test.tsx` for component/hook tests) — no `__tests__/` dirs. Test utilities live in `@/utils/testing` (frontend) and `@shared/utils/testing` (primitives).

## Where tests live

Vitest collects only the projects listed in `test.projects` of the root `vite.config.ts`, currently `packages/*` and `scripts`, the repository's own Node scripts. A test file outside those is never collected, and `vp test` still reports green, so adding a new top-level test directory means giving it a `vite.config.ts` and adding it to that list.

Each project sets up its own environment. `setupTests.ts` below is registered by `packages/graph-explorer` only. `packages/graph-explorer-proxy-server` has its own setup file, and `packages/shared` has no setup file, so any tests added there must reset their own mocks.

## Rules

- Import test APIs (`describe`, `it`, `expect`, `vi`, …) from `vite-plus/test`, never `vitest`. Globals are off, so a missing import is a type error, and lint rejects a `vitest` import
- Use `renderHookWithState` for hooks, not `renderHook`
- Set up state with `DbState`, not manual atom wiring or `renderHookWithJotai`. When `DbState` can't express what a test needs, extend `DbState` — growing it is the intended path, not working around it.
- Mock only external systems (network, etc.); don't mock internal modules
- Constrained non-determinism: randomize everything the assertion doesn't depend on, pin only what it does. A flake on random data is an unpinned dependency — pin the field, don't narrow the factory.
- Assert full expected values with `toStrictEqual([...])`, not length checks plus per-index `toEqual`
- Test behavior, not appearance. Behavior includes the states a user relies on seeing: keyboard focus, invalid, disabled, checked, open, and the like. Assert that a component turns a state's style on, through the class that carries it (such as `focus-visible:focus-ring` or `aria-invalid:border-danger`), since jsdom can't compute Tailwind styles. Don't assert look or layout, such as colors, spacing, sizes, element types, or arrangement, which break on harmless visual changes. A purely presentational component with no states needs no test.
- `setupTests.ts` handles environment (UTC, en-US), mock cleanup, and a real localForage backend on `fake-indexeddb` (fresh per test). Don't re-do this setup; assume it inside `packages/graph-explorer`. After each test it waits for queued persistence writes to finish, so no write lands in the next test's store. It also seeds every persisted atom with its default before each test. A test that seeds localForage calls `loadPersistedState()` (or a `preloadSavedConnection*` helper) to read the stored values. Without `loadPersistedState()` the atom still holds its default, not the stored value.

## Key helpers (`@/utils/testing`)

- `DbState` — set up the persisted app state a test needs, then `renderHookWithState(useThing, state)`. Extend it when it lacks a capability.
- `createTestableVertex()` / `createTestableEdge()` — fluent builders: `.with({...})`, `.withSource()`, `.withTarget()`, `.withRdfValues()`, `.asVertex()`, `.asResult()`
- `createMockExplorer` / `FakeExplorer` — explorer test doubles
- `mockVirtualizedLayout` — give jsdom/happy-dom elements a measurable size so a virtualizer renders rows; see **jsdom/happy-dom layout** under Special cases
- `stubDocumentUrl(href?)`: points the happy-dom document at a URL (default `http://localhost/explorer/`) so code that calls `apiUrl()` resolves the production API root. Call it in `beforeEach` in any test that asserts a request URL.
- `normalizeHeaders(headers)` — lowercases header names before asserting on a captured fetch, because happy-dom's `Headers` keeps caller casing unlike a browser.
- `headersSentTo(mockFetch, url)` — the normalized headers of the call to `url`, failing with a readable message when no call matches.
- `createSvgIconDataUrl(svg)` — an SVG icon as the uploader stores it: UTF-8 markup in a base64 `data:` url. Use it for every SVG icon fixture, because the icon registry decodes the url in place and never fetches it.
- SPARQL: `createUriValue`, `createLiteralValue`, `createQuadBindingsForEntities`, `createQuadSparqlResponse` (`sparqlHelpers.ts`)
- Gremlin/openCypher response builders: `graphsonHelpers.ts`, `ocHelpers.ts`
- `normalizeWithNoSpace` / `normalize` / `normalizeWithNewlines` — normalize query strings before asserting (`normalize.ts`). They differ in whitespace and comment handling; use whichever the file you're editing already uses.
- Persistence: `PersistenceTab`, `readPersistedValue` (`persistence.ts`)
- `preloadSavedConnection(connection)` — seeds the saved connection in IndexedDB and loads it through the real `savedConnectionsAtom` with `loadPersistedState()`, as the app does on load.
- `preloadSavedConnections(...connections)` — the same, seeding several connections at once; returns `{ store, savedConnectionsAtom, activeConnectionIdAtom, persistenceStatusStore }` instead of a single transformed connection.
- `@shared/utils/testing` — primitives: `createRandomName`, `createRandomInteger`, `createRandomColor`, `createRandomUrlString`, …

## Patterns — copy from the real test, don't reinvent

These files are the canonical, always-current examples. Open the closest one and follow it:

- Hook + `DbState`: `src/core/StateProvider/displayVertex.test.ts`
- Query-string generation (Gremlin): `src/connector/gremlin/fetchNeighbors/oneHopTemplate.test.ts`; SPARQL: `src/connector/sparql/fetchNeighbors/oneHopNeighborsTemplate.test.ts`
- SPARQL response parsing: `src/connector/sparql/parseAndMapQuads.test.ts`
- Cross-tab persistence, shared localForage atoms: `src/utils/testing/persistence.test.ts` (`PersistenceTab` is typed to `atomWithLocalForage` and cannot open a per-tab atom)
- Cross-tab persistence, per-tab atoms: `src/core/StateProvider/sessionScopedStorage.test.ts` — one `createInMemorySessionStorage()` per simulated tab over the single shared fake-indexeddb
- Legacy stored-shape handling (IndexedDB): `src/connections/legacyConnection.test.ts`; legacy exported-file handling: `src/connections/parseConnectionFile.test.ts`

Canonical hook test shape:

```typescript
import {
  DbState,
  createTestableVertex,
  renderHookWithState,
} from "@/utils/testing";

test("filters vertices by type", () => {
  const state = new DbState();
  state.addTestableVertexToGraph(
    createTestableVertex().with({ types: ["Person"] }),
  );
  state.filterVertexType("Person");

  const { result } = renderHookWithState(() => useFilteredVertices(), state);

  expect(result.current.filteredVertices).toHaveLength(1);
});
```

## When to run which command

Commands are in AGENTS.md.

- Small change: `vp check`, plus `vp test <path>` for the area you touched
- Before a PR, or after touching shared utilities, core providers, or type definitions: `vp test`
- No associated tests (config or type-only change): `vp check`

## Special cases

- **`vi.doMock` + dynamic `import()`**: call `vi.resetModules()` in the test's own `beforeEach` (not global — it's expensive). See any test that swaps a module impl between cases.
- **Production behavior**: tests run `DEV=true`/`PROD=false`; override per-test with `vi.stubEnv("PROD", true)`.
- **jsdom/happy-dom layout**: jsdom and happy-dom never lay out elements, so `offsetHeight`/`offsetWidth` are always `0`. A component that measures its own size (e.g. a virtualizer deciding which rows are visible) will render as empty, and the failure looks like a component bug rather than an environment limitation. Call `mockVirtualizedLayout` in a `beforeEach` — it mocks `offsetHeight`/`offsetWidth` to read the element's own inline style, falling back to a fixed size, so real measurements are distinguishable from unmeasured ones.
- **Fake timers and persisted atoms**: a test that writes a persisted atom, including in its `beforeEach`, fakes only the clock with `vi.useFakeTimers({ toFake: ["Date"] })`. Faking every timer stalls the background storage write, so the `afterEach` wait in `setupTests.ts` never finishes and the hook times out. See "should set lastUpdate to current time" in `src/connector/queries/schemaSyncQuery.test.ts`.
- **Jotai mount effects**: `store.get` reads an atom without mounting it, so `onMount` never runs. When the behavior under test depends on mounting, such as a subscription, cross-tab sync, or a listener, mount the atom first with `store.sub(atom, () => {})`. See the `subscribe` helper in `src/core/StateProvider/sessionScopedStorage.test.ts`.
- **Errors**: assert the full error, not just that one was thrown. `expect(() => fn()).toThrow(new FooError(a, b))` — or `await expect(fn()).rejects.toThrow(new FooError(a, b))` for a rejected promise — deep-compares every property, so a wrong field fails the test. Prefer this over `toThrow(FooError)` (type only) or `toThrow("message")` (message only), which pass even when the code built the error with the wrong data. No need to catch the error and assert fields separately — the instance form already covers them.

## Proxy server: asserting outbound fetches

`packages/graph-explorer-proxy-server` mocks `node-fetch` globally and resets it in `beforeEach`. Assert what the proxy sent by matching the request URL and expecting exactly one call, never by call index:

```ts
const fetchOptions = fetchOptionsFor("sparql"); // filters mock.calls by URL
expect(fetchOptions.headers["User-Agent"]).toBe("graph-explorer/1.2.3");
```

`mock.calls[0]` is wrong here even though the reset makes it look safe. When a client abandons a request the proxy cancels the query from the `res` close handler, and that fetch is dispatched by socket death rather than by the request finishing, so it can be recorded after the test that caused it. It then lands in slot 0 for whichever test runs next. Positive `toHaveBeenCalledWith(url, …)` assertions are already immune. A negative assertion needs scoping to the URL it cares about, because a bare `not.toHaveBeenCalled()` fails on any stray call.

A test that deliberately abandons a request should await the cancellation before it ends, rather than leaving it in flight for the next test.

## Proxy server: running the Docker entrypoint

`createEntrypointWorkDir()` and `runEntrypoint()` in `packages/graph-explorer-proxy-server/src/testing.ts` run the real `docker-entrypoint.sh` in a temp directory. They replace the node start line with a node process that writes its environment to a file. `readServerEnvironment()` returns that environment, including the variables the entrypoint sets on the start line. `readServerParentPid()` returns that process's parent id, which equals the test's own `process.pid` when the entrypoint execs the server. `process-environment.sh` is a no-op stub unless the test copies the real script in.

`docker-entrypoint.test.ts` covers the entrypoint on its own.

### The deployment scenario table

The table lives in `packages/graph-explorer-proxy-server/src/testing/deployment-scenarios.ts`. Each row is a way to run the image: `-e` flags, a `config.json`, a mounted `.env`, `.env.local`, or `defaultConnection.json`, certificates already in `cert-info`, a read-only mount, and an optional second start (`restart` or `new-container`). Its `expected` is what the start does, and every outcome says what the start left behind: the variables `.env` holds afterwards (the last line of a repeated name wins) and whether it generated certificates. The outcome is one of three:

- `started`: a server that started, with every defined field of the parsed environment, the listener's protocol and port, what `GET /defaultConnection` returned, the warnings it logged, and the line it logged when it skipped certificate generation.
- `refused`: the entrypoint exits with 1 before it starts the server, and prints exactly this text to stderr.
- `serverFailed`: the entrypoint starts the server, which stops on this logged parse failure, certificate error, server configuration error, or startup error such as a `config.json` it can't use.

A row with a second start expects a pair.

- A row's `name` describes its inputs only, never its outcome, so it stays true when the outcome changes.
- A comment directly above `expected` says why the outcome is what it is.
- A row without a `.env` models an empty mounted configuration folder. The image's default configuration folder ships `packages/graph-explorer/.env`, which sets a feedback URL, so a row that models the default folder has to say so with `existingEnvFile`.
- A row's inputs never change once it is added. Its `expected` changes only in the change that changes that behavior, which rewrites the comment to name what changed. So the table's diff shows exactly what a change moved.

`config-pipeline.test.ts` runs every row through the real `docker-entrypoint.sh` and `process-environment.sh`, then through the server's own `config.json` read and Default Connection merge (`loadDefaultConnection`), dotenv precedence, the Zod schema, the server's certificate step `setUpCertificates()` with `HOST` from the server's environment and the certificate folder at `./cert-info`, `resolveServerConfig`, and `createApp`, which serves the merged connection. A fake `openssl` records its calls and copies in the files of a certificate generated once with real openssl for `localhost`, so a later start can reuse what an earlier one generated. A row's `existingCertificates` copies that certificate into `cert-info` before the first start. A read-only row that refuses to write leaves the folder as mounted, so its `.env` is the one it mounted.

## Backward compatibility for persisted data

Anything persisted to IndexedDB via localForage/Jotai may be reloaded in an older shape after a type change, silently breaking logic that assumes the new shape. So: **when you change the shape of a persisted type, add tests that exercise the old shape alongside the new** — old shape loads without error, consuming logic produces correct results for both, and old/new can coexist in a collection.

Group them in a dedicated `describe("backward compatibility: ...")` with a comment block stating the old shape, why the tests exist, and a "do not delete without confirming migration" warning. See `src/connections/legacyConnection.test.ts` or `src/core/StateProvider/graphViewLayout.test.ts` for worked examples of stored shapes, and `src/connections/parseConnectionFile.test.ts` for exported files.

Applies to any object type persisted via `atomWithLocalForage` or `createSessionScopedAtom`. Triggers: removing/renaming a property, changing a property's type, adding a required property, or changing a property's semantics. For a per-tab atom the old shape arrives on the shared localForage breadcrumb, which its codec's `parseStored` must accept.

The same pinning applies outside IndexedDB: legacy environment variables that older deployments still set, and legacy on-disk configuration files that older exports or lifecycle scripts still produce, deserve the same dedicated `describe("backward compatibility: ...")` treatment. See `packages/graph-explorer-proxy-server/src/process-environment.test.ts` for the environment-variable case.

Golden files in `__fixtures__` pin the on-disk and stored shapes that older builds wrote or must still read. Never edit one to make a test pass: fix the reader or writer instead, and add a new fixture for a new shape. See `src/connections/connectionFileGoldenFiles.test.ts`, `src/core/StateProvider/storedConnectionShapes.test.ts`, and `src/core/fileEnvelope/goldenFiles.test.ts`.
