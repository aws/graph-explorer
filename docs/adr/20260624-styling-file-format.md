# ADR — Styling file format and import contract

- **Status:** Accepted
- **Date:** 2026-06-24
- **Updated:** 2026-07-06 — the Preferences → Styles rename (#1866) has since shipped. The decision below is unchanged; read `VertexPreferencesStorageModel`→`VertexStyleStorage` and `EdgePreferencesStorageModel`→`EdgeStyleStorage`.
- **Updated:** 2026-07-20 — the styles cascade collapsed to a single user layer (#1974). Import and export now target the user styles (`userVertexStylesAtom` / `userEdgeStylesAtom`) directly; the never-shipped shared layer was removed with no data migration. The file format itself is unchanged.
- **Updated:** 2026-07-21 — import is now selective (#1972). The whole-file confirm dialog and `getStylingConflicts` are gone; see the rewritten Import semantics below. The file format and atomic-parser contract are unchanged.
- **Updated:** 2026-10-02 — the icon allowlist is now an app-wide invariant, not an import rule (#2142). See Icon security below.
- **Updated:** 2026-10-19 — color fields are validated too, so the icon allowlist is no longer the whole boundary. See Color security below.
- **Updated:** 2026-12-02 — a style number outside its style dialog range (`backgroundOpacity`, `borderWidth`, `labelBackgroundOpacity`, `labelBorderWidth`, `lineThickness`) is not a parse error, because older versions exported any number. The import plan and the load clamp it into range through `transformVertexStyles` and `transformEdgeStyles`, which read the ranges from `styleNumberBounds.ts` (ADR `read-time-transform-for-persisted-values`).
- **Updated:** 2026-12-10 — import now leaves out each invalid field instead of rejecting the whole file, and lists what it left out in one warning. Files saved by 3.3 can carry a color value this build doesn't accept, and one bad value cost the user every style in the file. See Field-level import contract below, which keeps the earlier whole-file contract as the alternative it replaced.
- **Updated:** 2026-12-20 — no renderer reads `backgroundOpacity` now, and the style dialog has no input for it, since vertices draw a solid, lighter version of their color. The field stays in the format and is still clamped on read and import, so stored values stay valid for older builds. The import plan skips a vertex style whose only change is `backgroundOpacity`.
- **Related:** ADR `shared-file-envelope` (the outer envelope this payload lives inside). ADR `type-keyed-map-atoms-for-user-preferences` (the Map storage shape the user styles mirror). Issue #1866 (Preferences → Styles rename).

## Context

Users want to share styling configurations across machines and team members. The feature needs a file format that is stable enough to share, resilient enough to survive forward-incompatible additions, and secure enough that importing a file from an untrusted source does not introduce XSS vectors through icon URLs or SVG content.

## Decision

### File format

The styling export file uses the shared file envelope (ADR `shared-file-envelope`) with `kind: "styling-export"`, `version: 1`. The payload is `{ vertices, edges }`, each a `Record` keyed by type name whose entries mirror the stored style minus the `type` field. `stylingParser.ts` is the single source of truth for the entry shapes; all entry fields are optional (a partial entry overrides only the fields it names), and the vertex entry renames `iconUrl` → `icon` at this seam (see Icon security). Do not transcribe the field list here — read the schemas.

### Icon security

The icon field (named `icon` in the file format, mapped to `iconUrl` at the storage-model seam) is validated against an allowlist regex:

- `lucide:<name>` — built-in Lucide icon references (alphanumeric + hyphens only after prefix)
- `data:image/<subtype>;base64,` — inline base64 data URIs with any `image/*` subtype

Any other value (bare names, `javascript:`, relative paths, non-image data URIs like `data:text/html`, **and `http(s)://` URLs**) fails validation, so import leaves out the `icon` field, with its `iconImageType`, and lists it in the import warning. Remote URLs are intentionally rejected: importing a file should never cause the app to issue outbound requests to a host chosen by the file's author. Only `icon` is accepted as an input field — `iconUrl` (the storage-model name) is not a known field, so a file supplying it has that key stripped silently and it never reaches storage.

The allowlist is enforced at every seam, not just import: `isAllowedIconValue` (`core/icons/iconSource.ts`) gates the upload, this parser, and the load of persisted styles, where `transformVertexStyles` drops a disallowed `iconUrl` with its `iconImageType` and logs a warning so the app default applies (ADR `read-time-transform-for-persisted-values`). It also rejects a lone surrogate, which would throw from `encodeURIComponent` during style computation and take down the route.

So remote icon URLs are unsupported everywhere, not only on import. No app path has ever written one — uploads have been read as `data:` URLs since the first release, the picker stores `lucide:<name>`, and import has been allowlisted since #1879 — so this closes a gap that only hand-edited storage could reach. The guarantee is about the icon _value_: markup _inside_ an SVG is a separate concern, left to `sanitizeSvg`, which does not strip external references.

**Considered and rejected: fetching remote icons and inlining them as `data:` URLs** (built and reverted within #2142). The canvas nests each icon inside a `data:` SVG, whose image sandbox fetches nothing external, so a remote URL renders blank there. Inlining would have fixed that, at the cost of giving icon configuration a network side effect, plus a timeout, a size cap, a CORS failure path, and a plain-URL fallback — machinery to support a value nothing in the app produces.

The image **subtype** is deliberately left open (any RFC-6838-shaped subtype: `svg+xml`, `png`, `bmp`, `x-icon`, …) rather than a fixed list. The uploader stores whatever `image/*` the browser reports (`<input accept="image/*">`), so a closed list would reject the app's own exports on re-import for any less-common type. This is not a weakening: the subtype is not a security boundary — every icon is drawn as an image, which runs no script and loads nothing external, and an icon stored as `image/svg+xml` is also sanitized. The one gate is `data:image/*;base64,` vs. a fetchable/executable scheme. **Do not narrow this to a "known-safe types" list** — it buys no security and silently breaks round-trip. The same allowlist is enforced at the upload seam (`isAllowedIconValue`), so what a user can upload and what import accepts come from one source and cannot drift.

`iconImageType` is **not** a security boundary and is stored as a loose `string`. An exact match on `"image/svg+xml"` routes the icon through the sanitizing icon registry before it is drawn as an image; any other value is drawn as a raster image from its data url. It is left unconstrained so an icon uploaded with any browser-reported MIME type round-trips through export and re-import instead of being left out.

### Color security

A color is a value, never a reference. `isAllowedColorValue` (`utils/isAllowedColorValue.ts`) is the one gate for every color field (vertex `color` and `borderColor`; edge `lineColor`, `labelColor` and `labelBorderColor`). It accepts only color values (hex, `rgb()`, `hsl()`, `hwb()`, named colors) and rejects the rest, so references such as `url()` are rejected. Import trims a color before testing it and stores the trimmed value. Load trims stored colors the same way before testing them, since older versions stored imported colors as written and the renderers cannot read padding.

- **Import:** the parser leaves the field out and lists it in the import warning, like the icon allowlist. A blank color still imports, because older files carry one.
- **Load:** `transformVertexStyles` and `transformEdgeStyles` drop an unusable color with a warning so the app default applies (ADR `read-time-transform-for-persisted-values`). A blank is dropped silently. This covers persisted styles and backup restore.
- **Import preview:** the plan runs incoming entries through the same transforms, so the preview and the write see the cleaned styles.

### Field-level import contract

`parseStylingPayload` validates the payload in two steps. The structure comes first: `vertices` and `edges` must each be an object. When either is not, the parser throws `StylingParseError` carrying each structural issue, and nothing loads. Each entry then parses on its own. An invalid field is left out and reported, and the rest of the entry and of the file still load; the result carries every left-out field in `droppedFields`. An entry that is not an object is left out whole and reported with `field: "(entry)"`. An invalid `icon` takes its `iconImageType` with it, as the load transform does. When `iconImageType` is invalid and the kept icon is a `data:` URI, the parser takes the image type from the URI's media type and still reports the field, with a message saying it was taken from the icon. The load preview lists the left-out fields in one warning above the cards, and the No Styles dialog does the same when nothing else is left to load.

Field-level, because a file saved by 3.3 can carry a color value this build doesn't accept. Under the whole-file contract that file loaded nothing, and the user lost every style in it over one field. Leaving the field out matches what the load transform already does with the same value in stored styles (ADR `read-time-transform-for-persisted-values`): the app default applies in its place.

Still rejected: a file that is not JSON, has the wrong envelope or kind, or comes from a newer generation (`parseFileEnvelope`), and a payload without object `vertices` and `edges`. None of those is a styling file this app wrote, so there is nothing to keep.

**Considered and replaced: the whole-file (atomic) contract** (2026-06-24 to 2026-12-10). One `safeParse` over the whole payload rejected the file on any invalid value, on the view that a bad value signals a corrupted or hand-edited file the user should fix. It had one failure path and no per-entry loop, but it turned one bad field from an older build into the loss of the whole file.

Two supporting choices, unchanged:

- **Unknown fields are stripped, not preserved (`looseObject` is rejected).** Stripping is the forward-compatibility mechanism (a newer build's extra fields are ignored), and it closes a hole: a `looseObject` would let a file smuggle `iconUrl` (a remote URL) past the `icon` allowlist as a passthrough field.
- **The envelope and payload are separate parse steps.** `parseFileEnvelope` gates `kind`/`version`/JSON validity as a one-message precondition; only a compatible envelope reaches payload validation. Merging them would validate the payload against the wrong file type and emit noisy field issues for what is really a "wrong file" error.

### Export and import semantics

Export writes each type's stored **user style** verbatim (`userVertexStylesAtom` / `userEdgeStylesAtom`); re-importing on a fresh machine reproduces the full appearance.

Import is **selective** (`modules/StyleImport/`). A plan resolves each incoming style against the current one, drops types that resolve identically as no-ops (the skipped count shows in the modal footer), and classifies the rest `new` or `conflict` for before→after cards, all selected by default. Loading writes the checked items to the user styles as **wholesale full-type replacement** — the incoming entry replaces the type's entry outright, not a per-field merge. Unchecked and absent types are untouched. The per-card selection is the confirmation; there is no separate confirm-before-overwrite step.

## Consequences

- **Parse is field-level; load is selective.** A bad value costs only its field, and the warning names it with its type, so the user sees what the file leaves out before choosing what to load. A file whose structure is wrong still loads nothing.
- **Additive changes never bump the version.** A newer exporter adding an optional field (e.g. `glow`) produces a file older importers consume cleanly by stripping the unknown field (see the shared-envelope ADR).
- **The `icon` allowlist and color validation are the whole boundary.** Only a validated `icon` becomes a stored `iconUrl`; a directly-supplied `iconUrl` is stripped, and SVG is DOMPurify-sanitized at the render sink. Only a validated color is stored. No other field constrains security.
