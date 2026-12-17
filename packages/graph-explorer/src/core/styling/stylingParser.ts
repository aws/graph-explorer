import type { SimplifyDeep } from "type-fest";

import { z } from "zod";

import type { EdgeType, VertexType } from "@/core/entities";

import { createEdgeType, createVertexType } from "@/core/entities";
import { FileEnvelopeError } from "@/core/fileEnvelope";
import { isAllowedIconValue } from "@/core/icons";
import { paletteTokenSchema } from "@/core/palette";
import {
  ARROW_STYLES,
  type EdgeStyleStorage,
  LINE_STYLES,
  SHAPE_STYLES,
  type VertexStyleStorage,
} from "@/core/StateProvider/graphStyles";
import { omitFields } from "@/utils";
import { colorValueSchema } from "@/utils/colorValueSchema";

// --- Format identity ---

/** The envelope `kind` discriminator for styling export files. */
export const STYLING_EXPORT_KIND = "styling-export";

/**
 * Format generation. A single integer that bumps only on a breaking change
 * (renamed or removed fields). Additive changes are made as optional fields and
 * do not bump it. This is both the version written to new files and the newest
 * generation this build can read. Unlike `graph-export`, styling export has no
 * pre-integer installed base, so generation 1 is written as the integer `1`.
 */
export const STYLING_EXPORT_VERSION = 1;

// --- Public types ---

/**
 * A structural problem that stops the file loading: input that is not a
 * styling payload, or a missing or non-object `vertices`/`edges` container.
 */
export type GeneralImportIssue = {
  /** Where in the file, e.g. `"vertices"` or `"(file)"`. */
  location: string;
  /** The rejected value, for display in the import report. */
  value: unknown;
  message: string;
};

/**
 * A vertex or edge field the parser left out because its value is invalid or it
 * goes with an invalid field, or a whole entry left out because it is not an
 * object (`field` is `"(entry)"`).
 */
export type DroppedField = {
  entityType: "vertex" | "edge";
  typeName: string;
  field: string;
  /** The rejected value, for display in the import report. */
  value: unknown;
  message: string;
};

export type StylingParseResult = {
  vertexStyles: Map<VertexType, VertexStyleStorage>;
  edgeStyles: Map<EdgeType, EdgeStyleStorage>;
  /** Each invalid field, or non-object entry, left out of the styles above. */
  droppedFields: DroppedField[];
};

/**
 * Thrown when the payload is not a styling payload at all, so nothing loads. An
 * invalid value inside an entry does not throw; the parser leaves it out and
 * reports it in `droppedFields`.
 */
export class StylingParseError extends Error {
  readonly issues: GeneralImportIssue[];

  constructor(issues: GeneralImportIssue[]) {
    super("The styling file is not a valid styling payload");
    this.name = "StylingParseError";
    this.issues = issues;
  }
}

// --- Per-entry zod schemas ---

const safeIconValue = z.string().refine(isAllowedIconValue, {
  error:
    "value does not match the allowlist (lucide:<name> or data:image/*;base64,)",
});

/**
 * One vertex entry. Unknown fields are stripped (Zod's default), so a file with
 * extra keys imports without error and without storing them — in particular an
 * injected `iconUrl` is dropped, never bypassing the `icon` allowlist. The
 * `icon`→`iconUrl` rename to the storage model happens in `.transform()`, so it
 * stays at this seam.
 */
const vertexEntrySchema = z
  .object({
    icon: safeIconValue.optional(),
    // Loose `string`, matching storage. The upload seam fills this from the
    // browser's `file.type` (any `image/*` the OS reports), so a fixed enum
    // would reject valid uploads on round-trip. It is not a security boundary:
    // the icon data is guarded by `safeIconValue`, and every icon is drawn as
    // an image. An exact match on `"image/svg+xml"` additionally routes the
    // icon through the sanitizing icon registry; any other value is drawn as a
    // raster image from its data url.
    iconImageType: z.string().optional(),
    color: colorValueSchema.optional(),
    // A token this build doesn't know, such as a hue a newer build added, is
    // left out and `color` still loads, so the type draws its saved hex.
    colorToken: paletteTokenSchema.optional(),
    displayLabel: z.string().optional(),
    displayNameAttribute: z.string().optional(),
    longDisplayNameAttribute: z.string().optional(),
    shape: z.enum(SHAPE_STYLES).optional(),
    backgroundOpacity: z.number().optional(),
    borderWidth: z.number().optional(),
    borderColor: colorValueSchema.optional(),
    borderStyle: z.enum(LINE_STYLES).optional(),
  })
  .transform(({ icon, ...rest }): Omit<VertexStyleStorage, "type"> =>
    icon !== undefined ? { ...rest, iconUrl: icon } : rest,
  );

const edgeEntrySchema = z.object({
  displayLabel: z.string().optional(),
  displayNameAttribute: z.string().optional(),
  labelColor: colorValueSchema.optional(),
  labelBackgroundOpacity: z.number().optional(),
  labelBorderColor: colorValueSchema.optional(),
  labelBorderStyle: z.enum(LINE_STYLES).optional(),
  labelBorderWidth: z.number().optional(),
  lineColor: colorValueSchema.optional(),
  lineThickness: z.number().optional(),
  lineStyle: z.enum(LINE_STYLES).optional(),
  sourceArrowStyle: z.enum(ARROW_STYLES).optional(),
  targetArrowStyle: z.enum(ARROW_STYLES).optional(),
});

// --- File-format types ---

/**
 * The on-disk shape of a vertex/edge entry — inferred from the import schema's
 * input so the file format has a single source of truth. The vertex entry uses
 * `icon`; the `icon`→`iconUrl` rename to the storage model happens in the
 * schema's `.transform()`, so {@link z.input} (pre-transform) is the file shape.
 */
export type VertexStyleFileEntry = SimplifyDeep<
  z.input<typeof vertexEntrySchema>
>;
export type EdgeStyleFileEntry = SimplifyDeep<z.input<typeof edgeEntrySchema>>;

export type StylingExportPayload = {
  vertices: Record<string, VertexStyleFileEntry>;
  edges: Record<string, EdgeStyleFileEntry>;
};

export function toVertexFileEntry(
  model: VertexStyleStorage,
): VertexStyleFileEntry {
  const { type: _type, iconUrl, ...rest } = model;
  // The file format uses `icon`; storage uses `iconUrl`. Every other field maps
  // straight across, so this rename is the only transformation on the way out.
  return iconUrl !== undefined ? { ...rest, icon: iconUrl } : rest;
}

export function toEdgeFileEntry(model: EdgeStyleStorage): EdgeStyleFileEntry {
  const { type: _type, ...rest } = model;
  return rest;
}

// --- Top-level structural schema ---

const unknownRecordSchema = z.record(z.string(), z.unknown());

/**
 * The payload's structure. Entries are left as `unknown` here and parsed one at
 * a time, so one invalid value cannot reject the file.
 */
const stylingPayloadSchema = z.object({
  vertices: unknownRecordSchema,
  edges: unknownRecordSchema,
});

/**
 * The fields left out with an invalid field, keyed by that field. Typed by the
 * entry's file fields, so renaming one fails the type check here.
 */
type DroppedWith<Field extends string> = ReadonlyMap<Field, readonly Field[]>;

// An invalid `icon` takes its `iconImageType` with it, as the load transform
// does, so the default icon is never drawn with the file's image type.
const VERTEX_DROPPED_WITH: DroppedWith<keyof VertexStyleFileEntry> = new Map([
  ["icon", ["iconImageType"]],
]);

const EDGE_DROPPED_WITH: DroppedWith<keyof EdgeStyleFileEntry> = new Map();

/**
 * The reason reported for a field the file supplied that was left out only
 * because `field`, which it goes with, is invalid.
 */
function droppedWithMessage(field: string): string {
  return `left out with the ${field}, which isn't valid`;
}

/** The reason reported for an invalid `iconImageType` refilled from the icon. */
const ICON_IMAGE_TYPE_REFILLED_MESSAGE =
  "isn't valid, so it's taken from the icon instead";

/** The media type of a `data:` URI, or `undefined` for any other value. */
function dataUriMediaType(value: string): string | undefined {
  return /^data:([^;,]+)/.exec(value)?.[1];
}

// --- Parser ---

/**
 * Parses a styling payload (the `data` from the envelope). Throws
 * {@link StylingParseError} when the payload lacks object `vertices` and
 * `edges`. Otherwise each entry parses on its own: an invalid field is left out
 * and reported in `droppedFields`, and the rest of the entry and the file still
 * load. Unknown fields are stripped silently, and entries with no recognized
 * fields are dropped.
 */
export function parseStylingPayload(rawData: unknown): StylingParseResult {
  const payload = stylingPayloadSchema.safeParse(rawData, {
    reportInput: true,
  });
  if (!payload.success) {
    throw new StylingParseError(payload.error.issues.map(toGeneralIssue));
  }
  const vertices = parseEntries(
    payload.data.vertices,
    "vertex",
    createVertexType,
    rawEntry =>
      refillIconImageType(
        parseEntry(rawEntry, vertexEntrySchema, VERTEX_DROPPED_WITH),
      ),
  );
  const edges = parseEntries(
    payload.data.edges,
    "edge",
    createEdgeType,
    rawEntry => parseEntry(rawEntry, edgeEntrySchema, EDGE_DROPPED_WITH),
  );
  return {
    vertexStyles: vertices.styles,
    edgeStyles: edges.styles,
    droppedFields: [...vertices.droppedFields, ...edges.droppedFields],
  };
}

/**
 * Selects the payload parser for a styling file's format generation. Today only
 * generation 1 exists; a future breaking change adds its `case` here alongside
 * the old one. Routing through an explicit switch means a generation with no
 * parser fails loudly instead of being mis-parsed by the current schema (which
 * would silently strip renamed or retyped fields). The envelope's version guard
 * already rejects a generation newer than this build supports, so the `default`
 * is reached only when a supported generation is left unhandled here — a
 * programming error, surfaced rather than swallowed.
 */
export function parseStylingPayloadForVersion(
  version: number,
  rawData: unknown,
): StylingParseResult {
  switch (version) {
    case 1:
      return parseStylingPayload(rawData);
    default:
      throw new FileEnvelopeError(
        `No styling parser for format generation ${version}`,
      );
  }
}

/**
 * Parses each entry, brands it with its `type`, and drops entries with no
 * recognized fields (an object of only unknown or invalid keys parses to `{}`).
 */
function parseEntries<Type extends string, Fields extends object>(
  entries: Record<string, unknown>,
  entityType: DroppedField["entityType"],
  toType: (typeName: string) => Type,
  parse: (rawEntry: unknown) => ParsedEntry<Fields>,
): {
  styles: Map<Type, Fields & { type: Type }>;
  droppedFields: DroppedField[];
} {
  const styles = new Map<Type, Fields & { type: Type }>();
  const droppedFields: DroppedField[] = [];
  for (const [typeName, rawEntry] of Object.entries(entries)) {
    const { fields, dropped } = parse(rawEntry);
    for (const field of dropped) {
      droppedFields.push({ entityType, typeName, ...field });
    }
    if (fields === undefined || Object.keys(fields).length === 0) {
      continue;
    }
    const type = toType(typeName);
    styles.set(type, { type, ...fields });
  }
  return { styles, droppedFields };
}

/** A field left out of one entry, before it is tied to its type. */
type DroppedFromEntry = Pick<DroppedField, "field" | "value" | "message">;

/** One entry's fields, `undefined` when it is not an object, and what it left out. */
type ParsedEntry<Fields> = {
  fields: Fields | undefined;
  dropped: DroppedFromEntry[];
};

/**
 * Parses one entry, leaving out each invalid field and the fields that go with
 * it. An entry that is not an object yields no fields.
 */
function parseEntry<Fields>(
  rawEntry: unknown,
  entrySchema: z.ZodType<Fields>,
  droppedWith: DroppedWith<string>,
): ParsedEntry<Fields> {
  const result = entrySchema.safeParse(rawEntry, { reportInput: true });
  if (result.success) {
    return { fields: result.data, dropped: [] };
  }
  const entry = unknownRecordSchema.safeParse(rawEntry);
  if (!entry.success) {
    return {
      fields: undefined,
      dropped: result.error.issues.map(toDroppedField),
    };
  }
  const invalid = result.error.issues.map(toDroppedField);
  const invalidFields = new Set(invalid.map(({ field }) => field));
  const dropped = invalid.flatMap(issue => [
    issue,
    ...(droppedWith.get(issue.field) ?? [])
      .filter(field => Object.hasOwn(entry.data, field))
      .filter(field => !invalidFields.has(field))
      .map(field => ({
        field,
        value: entry.data[field],
        message: droppedWithMessage(issue.field),
      })),
  ]);
  const kept = omitFields(
    entry.data,
    dropped.map(({ field }) => field),
  );
  return { fields: entrySchema.parse(kept), dropped };
}

/**
 * A data URI names its own image type, so when the file's `iconImageType` is
 * invalid and a `data:` icon is kept, the icon's media type takes its place and
 * the report says so.
 */
function refillIconImageType(
  parsed: ParsedEntry<z.output<typeof vertexEntrySchema>>,
): ParsedEntry<z.output<typeof vertexEntrySchema>> {
  const { fields, dropped } = parsed;
  if (
    fields?.iconUrl === undefined ||
    !dropped.some(({ field }) => field === "iconImageType")
  ) {
    return parsed;
  }
  const mediaType = dataUriMediaType(fields.iconUrl);
  if (mediaType === undefined) {
    return parsed;
  }
  return {
    fields: { ...fields, iconImageType: mediaType },
    dropped: dropped.map(entry =>
      entry.field === "iconImageType"
        ? { ...entry, message: ICON_IMAGE_TYPE_REFILLED_MESSAGE }
        : entry,
    ),
  };
}

/** Maps a structural Zod issue to where it sits in the file. */
function toGeneralIssue(issue: z.core.$ZodIssue): GeneralImportIssue {
  const [section] = issue.path;
  return {
    location: section === undefined ? "(file)" : String(section),
    value: issue.input,
    message: issue.message,
  };
}

/**
 * Maps an entry's Zod issue to the field it drops. An issue at the entry's root
 * means the entry is not an object, reported as `"(entry)"`.
 */
function toDroppedField(issue: z.core.$ZodIssue): DroppedFromEntry {
  return {
    field: issue.path.length > 0 ? issue.path.join(".") : "(entry)",
    value: issue.input,
    message: issue.message,
  };
}
