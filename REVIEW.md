# Review instructions

In this repo the costliest mistakes are breaking data that users have already saved or exported, and sending a query their database can't run.

## What Important means here

The cases below are Important.

- **Saved or exported data breaks.** If a change touches a persisted atom, an export file format (connections, styling, graph), the default connection payload, or an environment variable, the new build must still read old values. Files this build writes must stay readable by older releases. Flag a change to the shape or meaning of saved or exported data that lacks the backward-compatibility tests `AGENTS.md` requires. Also flag any edit to a `__fixtures__` golden file or a backward-compatibility test that makes the test pass instead of fixing the code.
- **Queries the database can't run, or runs badly.**
  - Gremlin that needs a TinkerPop version newer than 3.6.2, or that can't run as an HTTP string query.
  - Values that reach a query outside a Query Fragment, or any other break of the rules under "Queries and connectors" in `AGENTS.md`.
  - A limit that doesn't bound the scan.
  - A change to one connector, or to shared query code, that changes behavior in the other query languages without saying why.
- **Runtime APIs newer than the browser floor in `packages/graph-explorer/.browserslistrc`,** such as `Error.isError` or Iterator helpers. The type check and oxlint catch most of these. Check by hand for what they miss: DOM instance members, and built-in features that `lib` allows but the floor doesn't.
- **Production code that imports a `devDependency`.**
- **Work that grows with graph or schema size:** one query or subscription per item, quadratic loops, copying passes over large collections, or allocations per element on a hot path: one that runs per frame, on each drag or zoom update, or on every render, layout, or graph update.
- **Tests that can't fail.** A plausible regression of the behavior the test's name promises leaves the test green. The fix is to tighten it until that regression turns it red. Recommend deletion only when no regression of that behavior could reach the test. Flag these:
  - Assertions on plumbing the test set up itself.
  - Tests that lock in a bug.
  - Tests deleted without a stated reason.
- **Untested behavior.** The diff adds or changes a behavior, and a plausible regression of it leaves every test green. Missing tests for components that only render UI stay under [Do not report](#do-not-report).
- **Input parsed by hand or not at all.** Untrusted input read without a Zod parse, a Zod `.catch()` that quietly turns bad input into a different valid value, or hand-written parsing or validation of structured input where a Zod schema or a platform API such as `JSON.parse`, `URL`, or `Intl` would do.
- **Code that duplicates what the repo already provides.** A new schema, helper, constant, or user-facing message that an existing one already covers.
- **State or types that can drift.** State that allows a combination the code treats as impossible, such as two booleans where one union would do, or a hand-written union, list, or map that mirrors another type with nothing tying them, where a derived type or `satisfies` would.
- **Dead code.** Code the diff adds or leaves unreachable, such as an unused export, prop, or parameter, or a branch no caller reaches.
- **A break of a written rule.** A rule in `AGENTS.md`, or in a doc it points to such as `DESIGN.md` or `docs/agents/issue-tracker.md`, counts when you can point to the break. A preference no written rule backs is Nit. On a contributor's PR, one whose `authorAssociation` is `CONTRIBUTOR`, `FIRST_TIME_CONTRIBUTOR`, or `NONE`, skip the PR title rules: a maintainer can fix the title when merging.
- **Docs that contradict the code or each other, or that mislead,** after this change. Agent docs, such as `AGENTS.md` and `DESIGN.md`, and upgrade notes in the PR body count. A documented route, header, environment variable default, or limit that no longer matches the source is Important. So is a step, or a missing step, that makes a reader who follows the doc as written fail.
- **What users see breaks.** A broken image, asset, or link on a shipped surface such as the app or a published doc, a raw error or stack trace where a designed message exists, or a WCAG 2.2 AA failure.
- **Hosting examples outside the supported model.** The model is defined in `packages/docs/src/content/docs/references/security.mdx#supported-hosting`. Flag a doc, sample, or script that serves plain HTTP other machines can reach, such as `PROXY_SERVER_HTTPS_CONNECTION=false` with the port published on every interface and no reverse proxy that terminates TLS in front of it. Also flag an example that other machines can reach and that says nothing about the access control limiting who reaches it.
- **Public text that discloses.** The PR adds reproduction steps for a security-relevant issue, advisory IDs, or customer data to code, docs, or the PR description.
- **Security changes that widen a documented risk or break a guarantee.** The [Security model](#security-model) section defines both.

## Security model

`packages/docs/src/content/docs/references/security.mdx` defines the threat model: supported deployments, what the deployer owns, and what the proxy server guarantees. Test and judge security findings against it.

- Only what the doc explicitly assigns to the deployer is by design: who can reach the deployment, what authenticates in front of it, and what the database's own permissions allow. Don't report those. Anything else the proxy server does is Graph Explorer's to get right, including the settings Graph Explorer's images and sample scripts choose for a managed platform.
- Each "never", "does not", or "refuses" statement in the doc is a guarantee. A change that breaks one, or widens a documented risk, is Important.
- A default the doc marks as an accepted risk is not a guarantee. Raise one as a Nit, naming the control the doc offers, when the change touches or relies on that default. A change that widens it is Important.
- Graph Explorer owns untrusted input: database data, imported files, and connection links.

## Merge risk

Merge-risk scoring reads this section to find where a wrong change costs the most. A change in one of these areas gets a close read, and the score names the area.

- **Saved and exported data:** persisted atoms and their migrations in `packages/graph-explorer/src/core/StateProvider/`, connection files and the default connection in `packages/graph-explorer/src/connections/`, and the file formats in `packages/graph-explorer/src/core/fileEnvelope/`, `packages/graph-explorer/src/core/styling/`, and `packages/graph-explorer/src/core/connectionLink/`. A change to what these write is a one-way door when an older release can't read the new shape.
- **Queries:** `packages/graph-explorer/src/connector/`, above all `queryFragment.ts` and the shared code in `connector/queries/`. A change here can send a query the user's database can't run, and a change to shared code reaches every query language.
- **The proxy server:** `packages/graph-explorer-proxy-server/src/`. It holds the guarantees in the security model, so any change here is a security surface.
- **Configuration and startup:** environment variables, `Dockerfile`, and `docker-entrypoint.sh`. A rename or a new default changes running deployments on upgrade.

## Verification bar

- Every Important finding names its evidence. Without it, post the finding as a Nit or drop it.
  - By default: the file:line, the input that triggers it, and a real caller that reaches it.
  - A test that can't fail, or an untested behavior: the regression, injected as a mutation, and the test or suite run that stayed green. For an untested behavior you may instead name the tests that would have to catch it and show by reading that none does, marked read, not run.
  - A test that locks in a bug: the assertion, and the behavior it should expect, in place of the mutation.
  - A deleted test: the test by name, and that the PR gives no reason for removing it, in place of the mutation.
  - A broken guarantee: the doc statement it breaks, in place of the input.
  - A duplicate or hand-written parsing: the existing schema, helper, constant, or message by file:line, or the platform API by name, and the behavior it already covers, in place of the input and caller. Name any validation the call site still needs.
  - State or types that can drift: the impossible combination, or the type the copy mirrors, in place of the input and caller.
  - Dead code: the code, and the proof it's unused, in place of the input and caller: a reference search that finds no caller for an export or branch, or a read of the function or component body that never uses a parameter or prop.
  - A break of a written rule: the rule and the break, in place of the input and caller. For a PR title rule, the PR title stands in for the file:line.
  - A doc that misleads: the statement or step, and what the reader gets wrong or what fails when they follow it.
  - A break users see: the page or screen where it shows.
- Say when a claim comes from reading the code rather than from a test or a run.
- Treat claims about third-party tools, package versions, or browser behavior as unverified unless you checked their source or docs. Say which it is.
- Before flagging a design choice, check `docs/adr/`. Don't flag a choice an ADR already made.

## Do not report

- Anything CI enforces: `vp lint` (oxlint, including the React Compiler rules), `vp fmt` (oxfmt), the type check in `vp check`, lockfile checks, Trivy and dependency advisories.
- Pre-existing issues, unless this PR makes them newly reachable.
- `Changelog.md`. It's updated at release time.
- Memoization or re-render advice. The React Compiler handles this unless it bails out on that component.
- Security behavior the [Security model](#security-model) section assigns to the deployer.
- A breaking change or missing upgrade note when the query and summary routes (`/sparql`, `/gremlin`, `/openCypher`, `/summary`, `/pg/statistics/summary`, `/rdf/statistics/summary`) change what they accept, such as rejecting a request shape the UI never sends. Graph Explorer's own UI is their only supported client. The paths, methods, headers, and response passthrough in `packages/docs/src/content/docs/references/security.mdx#reference-for-access-control-layers` stay a contract.
- Missing ADRs, missing glossary entries, or missing tests for components that only render UI.
- `THIRD_PARTY_LICENSES.txt`.
- In `pnpm-lock.yaml`, report only churn that's unrelated to the PR.

## Writing comments

These rules govern the comments you write. They are not a standard for the prose you are reviewing.

This repo is public. Describe a security-relevant issue by its fix, never by how to trigger it. Don't include CVE or advisory IDs, customer details, or employer-internal links, tool names, or ticket IDs.

- Keep each comment to one or two sentences, with no pleasantries.
- Use a suggestion block when the fix is a few lines.
- Post at most five Nits. Group repeats of one pattern into a single comment that lists the locations, and give the rest as a count in the summary.
- After the first review, post only Important findings, and don't re-raise resolved threads.
- Open the summary with a tally, like `1 Important, 3 Nit`, or with `No blocking issues.`
