# ADR — Resolve vertex icons in a registry, not TanStack Query

- **Status:** Accepted
- **Date:** 2026-08-13
- **Updated:** 2026-10-02 — the canvas wraps every icon in a padded square `data:` SVG for aspect fit (issue #2108, PR #2142). See Canvas sizing below. The icon allowlist is owned by ADR `styling-file-format`.
- **Updated:** 2026-10-05 — SVG icons decode from their `data:` url in place, and a failed resolution is final rather than retried (issue #2354). See Decision 1.
- **Updated:** 2026-10-14 — `VertexIcon` draws user SVG through the registry as an image, so no surface inlines untrusted markup, and image urls are cached per resolved icon and color (issue #2408). See Decision 2.
- **Updated:** 2026-11-30 — the canvas no longer reads icons through a hook. `useBackgroundImageMap` and `useResolvedIcons` were removed; the canvas style cache in `modules/GraphViewer/useGraphStyles.ts` holds one `iconRegistry.subscribe` and builds each type's image with `canvasBackgroundImage` when Cytoscape first draws it. Decision 1 is unchanged.
- **Related:** PR #2102; issues #2091, #2103, #2105, #2107. Supersedes the icon-resolution decisions in PR #1777. Affects `core/icons/`, `modules/GraphViewer/useGraphStyles.ts`, `components/VertexSymbol/`.

## Context

Every vertex type carries an icon, drawn on two surfaces: the cytoscape canvas needs a self-contained `background-image` string, and React components draw the same icon in the DOM. An icon is a bundled Lucide reference (`lucide:<name>`), a user-supplied SVG, or a raster url.

Resolution used TanStack Query because it was the project's async-state tool. That failed hard at scale: `useBackgroundImageMap` called `useQuery` once per vertex type, so ~10k types created ~10k observers, notification cost O(n²), and the schema view locked up for ~19s — all of it inside `@tanstack/react-query`, none in cytoscape.

The cache was a poor fit rather than mis-tuned:

- Every icon query set `staleTime: Infinity`. Icons are immutable, identity-addressable, bounded (dozens of unique icons even at 10k types), and never invalidate. Nothing in the requirement refetches, mutates, paginates, or refreshes.
- Only one of the three kinds needs work beyond what the browser or module cache already does. A raster url goes straight to the browser, and a Lucide reference is an `import()` that the ES module map already caches and in-flight dedupes. Only user SVG needs work: decoding its `data:` url to text for sanitizing, dedup, and caching.

So the machinery went unused while its per-hook subscription model — the one part that did apply — scaled with vertex types and broke.

Separately, the DOM surface paid for a workaround it did not need. `VertexSymbol` drew the icon as `<image href="data:image/svg+xml,…">`, a **separate document** that CSS cannot reach, so the vertex color had to be baked into the markup asynchronously. `VertexIcon` already rendered Lucide with `style={{ color }}` and got inheritance for free.

## Decision

**1. An icon registry replaces TanStack Query for icon resolution.**

`core/icons/iconRegistry.ts` is a module-level store keyed by `IconSourceId` — an icon's identity, independent of the color any vertex type draws it in. React reads it through `useSyncExternalStore`, so `useResolvedIcons` holds one subscription regardless of how many vertex types it covers: the fan-out is unrepresentable rather than merely tuned down. (`useResolvedIcon`, for a single icon, is one subscription per rendered icon — bounded by the screen, not by schema size.)

`request()` is idempotent, which is where in-flight dedup comes from. A raster or SVG resolves before it returns, because its `data:` url already holds the bytes; only Lucide, an `import()`, resolves later. Color is never part of the key; applying it is a pure transform (`toIconImageUrl`) that consumers run per render, deduped by `(icon, color)`.

**A failed resolution is final.** Every icon value is a `lucide:` name or a `data:` url (ADR `styling-file-format`), so no remote fetch remains to fail transiently. A payload that does not decode or sanitize, or an unknown Lucide name, fails the same way every time, and the canvas requests on every render, so retrying would only repeat the work and the warning. PR #1777's finding R6, a hand-rolled `iconCache` that permanently retained transient network errors, therefore no longer applies. The one transient case left is a Lucide chunk that fails to load, which then stays blank on the canvas until the page reloads.

**2. Icons render per kind, on the surface's own terms.**

| kind | canvas | DOM |
| --- | --- | --- |
| Lucide | baked data uri, wrapped for aspect fit | `<DynamicIcon>`, live DOM, color inherited |
| user SVG | baked data uri, wrapped for aspect fit | `<image href="data:…">` or `<img src>`, color baked |
| raster | data uri, wrapped for aspect fit | `<image href>` or `<img src>` |

Lucide markup is trusted bundled geometry with no ids, defs, or script, so inlining it costs nothing and recoloring becomes synchronous.

Untrusted SVG is deliberately **not** inlined on these surfaces. `<image href="data:…">` renders it as a script-disabled image document (W3C SVG Integration §3.4/§3.6 — an image context disables both script execution and external references not embedded in the `data:` uri itself). Inlining would trade that browser-enforced boundary for DOMPurify alone, and add id collisions with the `useId()`-generated `clipPath` ids and unsanitized `<style>` blocks. DOMPurify stays; the sandbox stays with it. The cost is that hardcoded fills in custom SVG still do not follow the vertex color (#2105, pre-existing).

No surface inlines user SVG. `components/VertexIcon.tsx` used to, through `react-inlinesvg`, which kept `<style>` rules and external references in the live page and decoded `data:` urls without reading them as UTF-8. It now resolves through the registry and draws an `<img>`, so an SVG keeps its own styles and filters but only inside the icon.

Baking the color in means a recolor builds a new url per icon, and a list can show thousands. `toIconImageUrl` and `toCanvasBackgroundImage` therefore cache by resolved icon, then color: an entry leaves with its icon, and at most 256 colors are kept per icon so a color picker drag cannot grow the cache without limit. The bound sits above any realistic number of types sharing one icon, because a render pass cycles through every one of those colors and a smaller LRU would miss on every lookup.

**Canvas sizing (issue #2108, PR #2142).** Cytoscape cannot both preserve an icon's aspect ratio and inset it to 60% of the node: `background-fit: contain` keeps the ratio but fills the whole node, and the node is an ellipse, so a square-ish icon's corners spill past the shape. `toCanvasBackgroundImage` wraps the icon's `data:` uri in a padded square SVG and lets a nested `<image preserveAspectRatio>` do the fitting — the same mechanism `VertexSymbolIcon` already uses directly, sharing `ICON_BOX`/`ICON_INSET` so the two cannot desync. The wrapper is itself a `data:` uri, so it stays within the image-document sandbox above, and nesting one `data:` image inside another issues no external request.

**Considered and rejected: cytoscape's own `padding` + `background-width-relative-to: inner`.** That fits an unwrapped icon into the node's inner box natively, deleting the wrapper. A prototype measured it as pixel-identical for ellipses, borderless nodes, and Lucide icons, but cytoscape 3.34.3 derives a polygon's border corners from the inner width rather than the padded size, so a bordered polygon shrinks: a diamond with a 3px border moves its label and badge by ~2px, and at 10px its corners are visibly cut flat. Border width is unbounded in the style dialog, so that is a real regression, and the wrapper keeps node geometry untouched.

**3. `clip-path` goes on an ancestor `<g>`, never on the nested `<svg>`.**

Chrome renders **nothing** when `clip-path` sits directly on a nested `<svg>`, and nothing about layout or color reveals the fault — the path still reports a correct bounding box and inherited stroke. Since only real pixels expose it, `VertexSymbol.test.tsx` guards the structure instead. The failure mode is a silently invisible icon.

## Considered Options

- **Icon registry + `useSyncExternalStore` (chosen).** One subscription per component, no cache keys to design, cross-surface sharing as the only possible behavior, and tests need no provider. Costs: no devtools, and a documented deviation from the project's TanStack Query convention.
- **`useQueries` keyed per unique icon.** Restores sharing and keeps observers to dozens, but is strictly more machinery than a Map for a problem with no server-state semantics. Note PR #1777's base already used `useQueries` — keyed per vertex type, which is how the lockup shipped.
- **One batched query over the whole icon set.** Fixes the observer count only. A set-shaped key re-resolves every icon when one type changes, and splits the cache namespace from the DOM surface.
- **Inline untrusted SVG for CSS inheritance.** Loses the image-document sandbox and needs id namespacing, and `dangerouslySetInnerHTML` invites scanner findings, for a cosmetic gain.

## Consequences

- **Icons are the documented exception to "async state goes in TanStack Query."** New icon work belongs in the registry; anything with server-state semantics still belongs in TanStack Query. This is not a precedent for replacing it elsewhere.
- Resolution no longer scales with vertex-type count. Both surfaces share one resolution per unique **user** icon; Lucide relies on the ES module cache instead, because the DOM path renders through `DynamicIcon` and never asks the registry.
- The registry is a **module singleton on purpose**: an icon cache is process-global, and two components resolving the same icon sharing one resolution is the property this change exists to restore. Scoping it per render tree or per Jotai store would serve only test isolation, while making it possible for the app to hold two caches. Isolation instead comes from a central `reset()` in `setupTests.ts`, so no individual test carries that responsibility.
- `react-dom/server` is still in the client bundle, because `getLucideSvgString` uses `renderToStaticMarkup` for the canvas string. Removing it reverses PR #1777's finding R7 and needs its own review — tracked in #2107.
