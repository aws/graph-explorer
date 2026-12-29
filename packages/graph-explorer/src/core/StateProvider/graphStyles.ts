import type { Simplify } from "type-fest";

import { atom, useAtomValue, useSetAtom } from "jotai";
import { atomFamily } from "jotai-family";
import { selectAtom } from "jotai/utils";
import { isEqual } from "lodash";
import { useDeferredValue } from "react";

import {
  type PaletteTheme,
  type PaletteToken,
  resolvePaletteColor,
} from "@/core/palette";
import {
  RESERVED_ID_PROPERTY,
  RESERVED_TYPES_PROPERTY,
  typedEntries,
} from "@/utils";
import DEFAULT_ICON_URL from "@/utils/defaultIconUrl";

import type { EdgeType, VertexType } from "../entities";

import { userEdgeStylesAtom, userVertexStylesAtom } from "./storageAtoms";

export const SHAPE_STYLES = [
  "rectangle",
  "roundrectangle",
  "ellipse",
  "triangle",
  "pentagon",
  "hexagon",
  "heptagon",
  "octagon",
  "star",
  "barrel",
  "diamond",
  "vee",
  "rhomboid",
  "tag",
  "round-rectangle",
  "round-triangle",
  "round-diamond",
  "round-pentagon",
  "round-hexagon",
  "round-heptagon",
  "round-octagon",
  "round-tag",
  "cut-rectangle",
  "concave-hexagon",
] as const;
export type ShapeStyle = (typeof SHAPE_STYLES)[number];

export const LINE_STYLES = ["solid", "dashed", "dotted"] as const;
export type LineStyle = (typeof LINE_STYLES)[number];

export const ARROW_STYLES = [
  "triangle",
  "triangle-tee",
  "circle-triangle",
  "triangle-cross",
  "triangle-backcurve",
  "tee",
  "vee",
  "square",
  "circle",
  "diamond",
  "none",
] as const;
export type ArrowStyle = (typeof ARROW_STYLES)[number];

/**
 * The visual appearance of a vertex — the fields that make sense for both a
 * per-type style and a type-less global default. Every field but `colorToken`
 * is required: this is the resolved baseline shape a rendered vertex always
 * has.
 */
export type VertexVisualStyle = {
  /** Color overwrite for vertex */
  color: string;
  /**
   * The palette color for the fill and the border. When set, it draws in place
   * of `color` and `borderColor`, which hold its light-theme hex so older
   * builds draw something close. Read the colors to draw through
   * {@link resolveVertexColors}.
   */
  colorToken?: PaletteToken;
  /** Icon overwrite for vertex */
  iconUrl: string;
  /** Icon overwrite for vertex */
  iconImageType: string;
  shape: ShapeStyle;
  backgroundOpacity: number;
  borderWidth: number;
  borderColor: string;
  borderStyle: LineStyle;
};

/**
 * The type-specific fields of a vertex style — a display label and the
 * attributes used to derive labels. These only make sense per vertex type, so
 * they are excluded from the type-less global default.
 */
export type VertexTypeStyle = {
  /** Label overwrite for vertex */
  displayLabel?: string;
  /** Vertex attribute to be used as label */
  displayNameAttribute: string;
  /** Vertex attribute to be used as description */
  longDisplayNameAttribute: string;
};

/** The visual appearance of a label badge (shared by edge and vertex labels). */
export type LabelVisualStyle = {
  labelColor: string;
  labelBackgroundOpacity: number;
  labelBorderColor: string;
  labelBorderStyle: LineStyle;
  labelBorderWidth: number;
};

/** The visual appearance of an edge, shared by per-type styles and defaults. */
export type EdgeVisualStyle = LabelVisualStyle & {
  lineColor: string;
  lineThickness: number;
  lineStyle: LineStyle;
  sourceArrowStyle: ArrowStyle;
  targetArrowStyle: ArrowStyle;
};

/** The type-specific fields of an edge style. */
export type EdgeTypeStyle = {
  displayLabel?: string;
  displayNameAttribute: string;
};

/** The style for the specified vertex type as stored in local storage. */
export type VertexStyleStorage = Simplify<
  Partial<VertexVisualStyle & VertexTypeStyle> & { type: VertexType }
>;

/** The style for the specified edge type as stored in local storage. */
export type EdgeStyleStorage = Simplify<
  Partial<EdgeVisualStyle & EdgeTypeStyle> & { type: EdgeType }
>;

/** The resolved style for the specified vertex type as an immutable object. */
export type VertexStyle = Simplify<
  Readonly<VertexVisualStyle & VertexTypeStyle & { type: VertexType }>
>;

/** The resolved style for the specified edge type as an immutable object. */
export type EdgeStyle = Simplify<
  Readonly<EdgeVisualStyle & EdgeTypeStyle & { type: EdgeType }>
>;

/** The default values to use when no user provided value is given. */
export const appDefaultVertexStyle = {
  displayNameAttribute: RESERVED_ID_PROPERTY,
  longDisplayNameAttribute: RESERVED_TYPES_PROPERTY,
  iconUrl: DEFAULT_ICON_URL,
  iconImageType: "image/svg+xml",
  color: "#128EE5",
  shape: "ellipse",
  backgroundOpacity: 0.4,
  borderWidth: 0,
  borderColor: "#128EE5",
  borderStyle: "solid",
} as const satisfies Omit<VertexStyle, "type">;

/**
 * The default appearance of a node's label badge. Nodes have no per-type label
 * styling (see {@link VertexVisualStyle}), so this is the single source for how
 * a node label looks. Values mirror the node label config in
 * `components/Graph/styles/defaultNodeStyle.ts` (`text.background` →
 * `labelColor`, `text.opacity` → `labelBackgroundOpacity`) — keep in sync if
 * that canvas style changes.
 */
export const appDefaultNodeLabelStyle = {
  labelColor: "#1d2531",
  labelBackgroundOpacity: 0.7,
  labelBorderColor: "#1d2531",
  labelBorderStyle: "solid",
  labelBorderWidth: 0,
} as const satisfies LabelVisualStyle;

/** The default values to use when no user provided value is given. */
export const appDefaultEdgeStyle = {
  displayNameAttribute: RESERVED_TYPES_PROPERTY,
  labelColor: "#17457b",
  labelBackgroundOpacity: 0.7,
  labelBorderColor: "#17457b",
  labelBorderStyle: "solid",
  labelBorderWidth: 0,
  lineColor: "#b3b3b3",
  lineThickness: 2,
  lineStyle: "solid",
  sourceArrowStyle: "none",
  targetArrowStyle: "triangle",
} as const satisfies Omit<EdgeStyle, "type">;

/**
 * @deprecated Legacy IndexedDB shape stored under the `"user-styling"` key.
 * Superseded by `userVertexStylesAtom` and `userEdgeStylesAtom`. Only referenced by
 * the startup migration in `migrateUserStyling.ts`. Do not use this type in
 * new code.
 */
export type LegacyUserStylingStorage = {
  vertices?: Array<VertexStyleStorage>;
  edges?: Array<EdgeStyleStorage>;
};

/**
 * The single place vertex/edge appearance is assembled: a type's stored user
 * style overrides the app defaults per field, falling back to the defaults for
 * anything unset. User styles come from the style dialogs and from loading a
 * file (`core/styling`); the `icon`↔`iconUrl` rename happens at the file-format
 * seam in that parser, not here.
 */

/** Vertex styles indexed by type for O(1) lookup, resolved against defaults. */
export const vertexStyleAtom = atom(get => {
  const userStyles = get(userVertexStylesAtom);
  return {
    get(type: VertexType) {
      return resolveVertexStyle(type, userStyles.get(type));
    },
  };
});

/** Edge styles indexed by type for O(1) lookup, resolved against defaults. */
export const edgeStyleAtom = atom(get => {
  const userStyles = get(userEdgeStylesAtom);
  return {
    get(type: EdgeType) {
      return resolveEdgeStyle(type, userStyles.get(type));
    },
  };
});

/** The user's vertex style overlaid on the app defaults. */
export function resolveVertexStyle(
  type: VertexType,
  user?: VertexStyleStorage,
): VertexStyle {
  return {
    type,
    ...appDefaultVertexStyle,
    ...user,
  } as const;
}

/**
 * The fill and border colors a vertex draws in the theme: its palette color for
 * both when it has one, otherwise its stored colors.
 */
export function resolveVertexColors(
  style: Pick<VertexVisualStyle, "color" | "borderColor" | "colorToken">,
  theme: PaletteTheme,
): { color: string; borderColor: string } {
  if (style.colorToken === undefined) {
    return { color: style.color, borderColor: style.borderColor };
  }
  const color = resolvePaletteColor(style.colorToken, theme);
  return { color, borderColor: color };
}

/** The user's edge style overlaid on the app defaults. */
export function resolveEdgeStyle(
  type: EdgeType,
  user?: EdgeStyleStorage,
): EdgeStyle {
  return {
    type,
    ...appDefaultEdgeStyle,
    ...user,
  } as const;
}

/** Returns the resolved style for the specified vertex type. */
export function useVertexStyle(type: VertexType): VertexStyle {
  return useDeferredValue(useAtomValue(vertexStyleByTypeAtom(type)));
}

/** Returns the resolved style for the specified edge type. */
export function useEdgeStyle(type: EdgeType): EdgeStyle {
  return useDeferredValue(useAtomValue(edgeStyleByTypeAtom(type)));
}

/** A type's stored style entry, so its resolved style recomputes only when this entry changes. */
const storedVertexStyleByTypeAtom = atomFamily((type: VertexType) =>
  atom(get => get(userVertexStylesAtom).get(type)),
);

/** A type's stored style entry, so its resolved style recomputes only when this entry changes. */
const storedEdgeStyleByTypeAtom = atomFamily((type: EdgeType) =>
  atom(get => get(userEdgeStylesAtom).get(type)),
);

/** Returns the resolved style for the specified vertex type. Keeps its identity while the type's stored entry is unchanged. */
export const vertexStyleByTypeAtom = atomFamily((type: VertexType) =>
  atom(get => resolveVertexStyle(type, get(storedVertexStyleByTypeAtom(type)))),
);

/** A type's display fields, keeping identity across edits to visual fields only. */
export const vertexTypeStyleByTypeAtom = atomFamily((type: VertexType) =>
  selectAtom(
    vertexStyleByTypeAtom(type),
    ({ displayLabel, displayNameAttribute, longDisplayNameAttribute }) => ({
      displayLabel,
      displayNameAttribute,
      longDisplayNameAttribute,
    }),
    isEqual,
  ),
);

/** Returns the resolved style for the specified edge type. Keeps its identity while the type's stored entry is unchanged. */
export const edgeStyleByTypeAtom = atomFamily((type: EdgeType) =>
  atom(get => resolveEdgeStyle(type, get(storedEdgeStyleByTypeAtom(type)))),
);

/** A type's display fields, keeping identity across edits to visual fields only. */
export const edgeTypeStyleByTypeAtom = atomFamily((type: EdgeType) =>
  selectAtom(
    edgeStyleByTypeAtom(type),
    ({ displayLabel, displayNameAttribute }) => ({
      displayLabel,
      displayNameAttribute,
    }),
    isEqual,
  ),
);

/**
 * `styles` after a dialog saves `draft` for `type`. The type's entry stores
 * each draft field that differs from the app default and keeps the fields the
 * dialog does not edit. The entry is removed when it stores no field.
 */
function withStyleDraft<TType extends string, TFields extends object>(
  styles: ReadonlyMap<TType, Partial<TFields> & { type: TType }>,
  type: TType,
  draft: Partial<TFields>,
  defaults: Partial<TFields>,
): Map<TType, Partial<TFields> & { type: TType }> {
  const { type: _type, ...stored } = styles.get(type) ?? { type };
  const fields: Partial<TFields> = stored;
  for (const [key, value] of typedEntries(draft)) {
    if (value === undefined || value === defaults[key]) {
      delete fields[key];
    } else {
      fields[key] = value;
    }
  }

  const next = new Map(styles);
  if (Object.keys(fields).length) {
    next.set(type, { ...fields, type });
  } else {
    next.delete(type);
  }
  return next;
}

type UpdatedVertexStyle = Partial<Omit<VertexStyle, "type">>;

/**
 * Provides the necessary functions for managing vertex styles.
 *
 * @param type The vertex type
 * @returns The vertex style if it exists, an update function, and
 *   `saveVertexStyle`, which stores a dialog draft in one write
 */
export function useVertexStyling(type: VertexType) {
  const setVertexStyles = useSetAtom(userVertexStylesAtom);
  const vertexStyle = useVertexStyle(type);

  const setVertexStyle = (updatedStyle: UpdatedVertexStyle) =>
    setVertexStyles(prev =>
      new Map(prev).set(type, { ...prev.get(type), ...updatedStyle, type }),
    );

  const saveVertexStyle = (draft: UpdatedVertexStyle) =>
    setVertexStyles(prev =>
      withStyleDraft(prev, type, draft, appDefaultVertexStyle),
    );

  return {
    vertexStyle,
    setVertexStyle,
    saveVertexStyle,
  };
}

type UpdatedEdgeStyle = Partial<Omit<EdgeStyle, "type">>;

/**
 * Provides the necessary functions for managing edge styles.
 *
 * @param type The edge type
 * @returns The edge style if it exists, an update function, and
 *   `saveEdgeStyle`, which stores a dialog draft in one write
 */
export function useEdgeStyling(type: EdgeType) {
  const setEdgeStyles = useSetAtom(userEdgeStylesAtom);
  const edgeStyle = useEdgeStyle(type);

  const setEdgeStyle = (updatedStyle: UpdatedEdgeStyle) =>
    setEdgeStyles(prev =>
      new Map(prev).set(type, { ...prev.get(type), ...updatedStyle, type }),
    );

  const saveEdgeStyle = (draft: UpdatedEdgeStyle) =>
    setEdgeStyles(prev =>
      withStyleDraft(prev, type, draft, appDefaultEdgeStyle),
    );

  return {
    edgeStyle,
    setEdgeStyle,
    saveEdgeStyle,
  };
}
