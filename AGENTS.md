# Agent Rules

## Rules

- Don't hard-wrap Markdown prose. Let it soft-wrap.
- Before changing the toolchain or the pinned pnpm or Node version, read `docs/development.md`.
- TypeScript: parse boundaries with Zod. A script a workflow runs before any install, such as `scripts/releaseImage.ts` or `scripts/docsRelease.ts`, has no dependencies and checks its JSON by hand. Use a named type, such as `AppStore`, over `ReturnType<typeof ...>`, `any`, `unknown`, casts, or `Record<string, unknown>`.

## Hard constraints

- Gremlin must run on TinkerPop 3.6.2 and as an HTTP string query, using `gremlin-lang`.
- Runtime APIs must work on the browser floor in `packages/graph-explorer/.browserslistrc`. Types and lint miss DOM instance members, such as `inert`, and built-in instance methods that `lib` allows, so check those by hand.
- Saved and exported data (persisted atoms, connection, styling, and graph export files, legacy environment variables and config files) stays readable by both older and newer builds.
- All user data, including connections, styles, and the discovered schema, lives in the browser in IndexedDB through localForage, and per-tab state, such as the active connection, in sessionStorage. The proxy server stores nothing.
- Use the terms in `GLOSSARY.md`. Before changing an area, read the ADRs in `docs/adr/` that touch it, and say so when a change contradicts one.

## Queries and connectors

- Write all query text with the `query` tag from `@/utils`, and join fragments with `joinFragments(fragments, separator)`, whose separator is a string literal. A query the user typed is sent as written.
- A value reaches a query only through that language's `fragments.ts`: `fragment.string(...)`, `fragment.id(...)`, `fragment.iri(...)`, `fragment.number(...)`, and the rest. Keep the `fragment.` qualifier, add no quotes or other delimiters around a fragment, since it supplies its own, and never call `toQueryFragment` to clear a type error.
- Gremlin literals are single-quoted, so an escaping test should include a single quote.
- SPARQL: prefer `CONTAINS(LCASE(STR(?var)), LCASE(...))` over `regex(...)` for substring matches, and one `FILTER EXISTS` block per item condition. Avoid `hint:` triples.
- Send every database request through `fetchDatabaseRequest` with only the endpoint path; never build a database URL or set proxy headers at a call site. A Direct Connection request stays a CORS simple request.
- Detect a timeout with `instanceof FetchTimeoutError` or `DatabaseTimeoutError`. Never classify a database error by HTTP status alone.

## React

- Styling follows `DESIGN.md`. The React Compiler is on, so skip `useMemo`, `useCallback`, and `React.memo` unless profiling shows a need. Pass `ref` as a prop, never `forwardRef`.
- Build primitives on the unified `radix-ui` package, copying shadcn/ui patterns into `packages/graph-explorer/src/components/` without depending on it. Use `Select` for small option lists and `Combobox`, built on Base UI and TanStack Virtual, for schema-sized ones; don't add a third picker.
- Shared client state goes in Jotai, server state in TanStack Query. Key an `atomFamily` on a branded id, never a fresh array or object. Vertex icons resolve through the `packages/graph-explorer/src/core/icons/` registry, not TanStack Query.
- All user input goes through `useAppForm` from `@/components/form` with a Zod schema. Parse `value` with the schema again in `onSubmit`, and read form state in render through `form.Subscribe` or `useSelector`. Copy `packages/graph-explorer/src/modules/SearchSidebar/QuerySearchTabContent.tsx` for a submit form and `packages/graph-explorer/src/routes/Settings/SettingsGeneral.tsx` for an auto-save form.
- Dispatch an awaiting `useActionState` action inside `startTransition`. `useTranslations()` swaps labels by query language, not by locale.

## Testing

- Tests sit beside their source as `*.test.ts` or `*.test.tsx`. Vitest collects only the projects in the root `vite.config.ts`: `packages/*` and `scripts`.
- While you work, run only the tests your change reaches: `vp test <path>`, or `vp test --changed` for every test that imports a changed file. Run the full `vp test` once, before you commit. A full run takes every core, so parallel agents' full runs slow each other down.
- Set up state with `DbState` and `renderHookWithState` from `@/utils/testing`, and extend `DbState` when it falls short. Mock only external systems. Assert full values with `toStrictEqual` and full errors with `toThrow(new FooError(...))`.
- In `packages/graph-explorer`, the test setup already sets UTC and en-US, cleans up mocks, and gives each test a fresh fake-indexeddb. A test that seeds localForage calls `loadPersistedState()`. A test that writes a persisted atom fakes only the clock: `vi.useFakeTimers({ toFake: ["Date"] })`.
- In the proxy server, assert an outbound fetch by its URL, never by `mock.calls[0]`.
- When saved or exported data changes shape or meaning, add a `describe("backward compatibility: ...")` that loads the old shape beside the new, with a comment stating the old shape and not to delete it without a migration, as `packages/graph-explorer/src/connections/legacyConnection.test.ts` does. Never edit a `__fixtures__` golden file to make a test pass; add a new fixture.

## Docs

- Docs site pages in `packages/docs/src/content/docs/` need `title` and `description` frontmatter and start body headings at `##`. Link a page relatively, ending in a slash with no extension. Run `vp run docs:build` after editing. The site's theme follows `packages/docs/DESIGN.md`.
- Notices use GitHub alerts, never Starlight asides: the marker on its own line, then an empty `>` line, then the message. Tag every code fence with a language, `bash` only for commands a reader runs, and write alt text that says what the image shows.
- User docs document `PROXY_SERVER_HTTPS_CONNECTION`, `PROXY_SERVER_PORT`, and `LOG_STYLE`, never `NEPTUNE_NOTEBOOK`.
- A change to the proxy server's routes, headers, or limits updates `packages/docs/src/content/docs/references/security.mdx#reference-for-access-control-layers`. A change to a `CertificateError` message updates `packages/docs/src/content/docs/guides/troubleshooting.mdx`, which quotes each one word for word.
- A new deployment guide carries the access control `[!IMPORTANT]` alert, worded as in the existing guides, and adds a row to the deployment table in `packages/docs/src/content/docs/references/security.mdx#access-control`.
- The docs site deploys from the branch of the highest release, such as `3.4.x` for `v3.4.0`, not `main`. A docs fix for shipped behavior also gets a cherry-pick pull request to that branch, by "Publish the documentation site" in `docs/development.md`.
- After a UI change that shows in the docs landing page screenshots, retake all three with `packages/docs/screenshots/capture.ts`.

## Reviews

Every code review, including `/code-review`, uses `REVIEW.md` for severity, what not to report, and the verification bar, and this file and the docs it points to, such as `DESIGN.md`, for the rules. `REVIEW.md` wins where they conflict. Pass `REVIEW.md` by path to every reviewer sub-agent; sub-agents don't always load this file.

<!-- `vp config` rewrites the Vite+ block below from node_modules/vite-plus on install, so edits inside it are lost. The ignore markers stop the formatter from reflowing it, which would fight that rewrite. -->
<!-- prettier-ignore-start -->
<!--VITE PLUS START-->

# Using Vite+, the Unified Toolchain for the Web

This project is using Vite+, a unified toolchain built on top of Vite, Rolldown, Vitest, tsdown, Oxlint, Oxfmt, and Vite Task. Vite+ wraps runtime management, package management, and frontend tooling in a single global CLI called `vp`. Vite+ is distinct from Vite, and it invokes Vite through `vp dev` and `vp build`. Run `vp help` to print a list of commands and `vp <command> --help` for information about a specific command.

Docs are local at `node_modules/vite-plus/docs` or online at https://viteplus.dev/guide/.

## Built-in Commands vs Scripts

`vp <name>` runs a built-in command. `vp run <name>` runs a `package.json` script or a `vite.config.ts` task. Scripts cannot overwrite built-ins, so `vp dev` and `vp run dev` may do different things. Check `package.json` and `vite.config.ts` first, and run `vp run <name>` when the project defines a script or task with that name.

## Imports

Import `defineConfig` from `vite-plus` in `vite.config.ts`. Import test APIs from `vite-plus/test`, for example `import { describe, expect, it } from 'vite-plus/test'`, not from `vitest`. A single `vite-plus` install provides them.

## Running Scripts

Run TypeScript and JavaScript files with `vpx <file>`, for example `vpx ./scripts/seed.ts --dry-run`. It handles enums, decorators, JSX, and tsconfig `paths`, so do not add `tsx` or `ts-node` to run scripts. `vpx --watch <file>` reruns the file when a file it uses changes, in place of `tsx watch`. `vp node <file>` runs plain Node.js.

## Tool Versions

Run `vp toolchain` to show versions and relationships in the active Vite+
release. Add a tool name to select part of the graph. For example, run
`vp toolchain vite`. Use `--global` to ignore the local `vite-plus` package. Use
`vp why <package>` to show the package-manager dependency graph.

## Review Checklist

- [ ] Run `vp install` after pulling remote changes and before getting started.
- [ ] Run `vp check` and `vp test` to format, lint, type check and test changes.
- [ ] Check if there are `vite.config.ts` tasks or `package.json` scripts necessary for validation, run via `vp run <script>`.
- [ ] If setup, runtime, or package-manager behavior looks wrong, run `vp env doctor` and include its output when asking for help.

<!--VITE PLUS END-->
<!-- prettier-ignore-end -->

## Commands

Run from the project root. Bare `tsc`, `tsgo`, `vitest`, `oxlint`, and `oxfmt` use the wrong version and miss project context, so always go through `vp`, never through those tools directly or via `pnpx`. Without the global `vp` CLI, prefix each command with `pnpm exec`. The `pnpm` scripts in `package.json` are aliases for humans.

- `vp check` — format, lint, and type checks; default validation for small changes
- `vp check --fix` — the same, fixing what it can
- `vp test` — run all tests once
- `vp test <path>` — test files matching a path substring (file, dir, or partial)
- `vp test -t "suite > name"` — test by name, with segments joined by a spaced `>` exactly as the reporter prints them; a single segment such as `-t "renders empty state"` also works
- `vp run docs:dev` — serve the docs site locally
- `vp run docs:build` — build the docs site, then fail on a link to a missing page, file, or anchor, or on an alert that did not render
- `pnpm dedupe --check` — after a dependency change, confirms the lockfile has no drift; CI runs it

## Agent skills

- Issues and pull requests: GitHub on aws/graph-explorer, with external PRs as a triage surface. Before you create, edit, or triage one, read `docs/agents/issue-tracker.md`, and `docs/agents/issue-audience.md` for audience labels.
- Triage labels: `docs/agents/triage-labels.md`.
