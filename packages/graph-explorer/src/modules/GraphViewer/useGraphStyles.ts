import type cytoscape from "cytoscape";

import Color from "color";
import { useStore } from "jotai";
import { useMemo } from "react";

import type {
  StyleSelector,
  StyleSubscriber,
  StyleValue,
} from "@/components/Graph/hooks/useManageStyles";

import {
  type AppStore,
  appDefaultEdgeStyle,
  appDefaultVertexStyle,
  type ArrowStyle,
  type EdgeStyle,
  edgeStyleByTypeAtom,
  type EdgeType,
  type EdgeVisualStyle,
  type LineStyle,
  type ShapeStyle,
  userEdgeStylesAtom,
  userVertexStylesAtom,
  type VertexStyle,
  vertexStyleByTypeAtom,
  type VertexType,
  type VertexVisualStyle,
} from "@/core";
import { iconRegistry } from "@/core/icons";

import {
  canvasBackgroundImage,
  requestCanvasIcons,
} from "./canvasBackgroundImage";

const LINE_DASH_PATTERN: Record<LineStyle, number[]> = {
  // Cytoscape's default; only read when another rule makes the line dashed.
  solid: [6, 3],
  dashed: [5, 6],
  dotted: [1, 2],
};

type VertexTypeValues = {
  "background-image": string;
  "background-color": string;
  "background-opacity": number;
  "border-color": string;
  "border-width": number;
  "border-opacity": number;
  "border-style": LineStyle;
  shape: ShapeStyle;
};

/** A vertex type's values for a vertex that does not match its highlight, and for one that does. */
type VertexTypeVariants = {
  normal: VertexTypeValues;
  highlighted: VertexTypeValues;
};

type EdgeTypeValues = {
  color: string;
  "line-color": string;
  "line-style": "solid" | "dashed";
  "line-dash-pattern": number[];
  "source-arrow-shape": ArrowStyle;
  "source-arrow-color": string;
  "target-arrow-shape": ArrowStyle;
  "target-arrow-color": string;
  "text-background-opacity": number;
  "text-background-color": string;
  "text-border-width": number;
  "text-border-color": string;
  "text-border-style": LineStyle;
  width: number;
};

const DEFAULT_VERTEX_VALUES = toVertexTypeValues(appDefaultVertexStyle, "none");
const DEFAULT_EDGE_VALUES = toEdgeTypeValues(appDefaultEdgeStyle);
const NO_TYPES: ReadonlySet<never> = new Set();

/** Cytoscape styles for a graph, plus the signal that restyles it in place. */
export type GraphStyles = {
  styles: { [selector: string]: StyleSelector };
  subscribeStyles: StyleSubscriber;
};

/** Cytoscape styles that resolve each vertex and edge type the first time the canvas draws it, so only drawn types cost anything. */
export default function useGraphStyles(): GraphStyles {
  const store = useStore();
  // Identity is load-bearing: a new styles object makes Graph rebuild its whole stylesheet.
  return useMemo(() => createGraphStyles(createTypeStyleCache(store)), [store]);
}

type TypeStyleCache = {
  vertexValues(vertex: cytoscape.SingularElementReturnValue): VertexTypeValues;
  edgeValues(edge: cytoscape.SingularElementReturnValue): EdgeTypeValues;
  subscribe: StyleSubscriber;
};

/**
 * Each type's Cytoscape values, computed the first time Cytoscape asks for the
 * type. An entry is dropped when its type's resolved style changes identity,
 * and replaced when the icon it was waiting on resolves.
 */
function createTypeStyleCache(store: AppStore): TypeStyleCache {
  const vertexEntries = new Map<
    VertexType,
    TypeStyleEntry<VertexStyle, VertexTypeVariants>
  >();
  const edgeEntries = new Map<
    EdgeType,
    TypeStyleEntry<EdgeStyle, EdgeTypeValues>
  >();
  /** Each cached type whose icon is still resolving, with the style it belongs to. */
  const typesAwaitingIcon = new Map<VertexType, VertexStyle>();

  /** The type's resolved style. */
  function vertexStyleOf(type: VertexType): VertexStyle {
    return store.get(vertexStyleByTypeAtom(type));
  }

  /** The type's resolved style. */
  function edgeStyleOf(type: EdgeType): EdgeStyle {
    return store.get(edgeStyleByTypeAtom(type));
  }

  function createEdgeEntry(
    style: EdgeStyle,
  ): TypeStyleEntry<EdgeStyle, EdgeTypeValues> {
    return { style, values: toEdgeTypeValues(style) };
  }

  /** Drops every vertex entry the stored styles made stale. Returns the dropped types the canvas draws. */
  function dropRestyledVertexEntries(isDrawn: DrawnCheck): Set<VertexType> {
    const stale = new Set<VertexType>();
    for (const type of dropRestyledTypes(vertexEntries, vertexStyleOf)) {
      typesAwaitingIcon.delete(type);
      if (isDrawn(type)) stale.add(type);
    }
    return stale;
  }

  /** Drops every edge entry the stored styles made stale. Returns the dropped types the canvas draws. */
  function dropRestyledEdgeEntries(isDrawn: DrawnCheck): Set<EdgeType> {
    const stale = new Set<EdgeType>();
    for (const type of dropRestyledTypes(edgeEntries, edgeStyleOf)) {
      if (isDrawn(type)) stale.add(type);
    }
    return stale;
  }

  /** Gives each type awaiting an icon the icon once it settles. Returns the changed types the canvas draws. */
  function applyResolvedIcons(isDrawn: DrawnCheck): Set<VertexType> {
    const stale = new Set<VertexType>();
    for (const [type, style] of typesAwaitingIcon) {
      const backgroundImage = canvasBackgroundImage(style);
      if (backgroundImage === null) {
        continue;
      }
      typesAwaitingIcon.delete(type);
      // A failed icon draws as "none", which the entry already holds.
      if (backgroundImage !== "none") {
        vertexEntries.set(type, createVertexEntry(type, style));
        if (isDrawn(type)) stale.add(type);
      }
    }
    return stale;
  }

  function createVertexEntry(
    type: VertexType,
    style: VertexStyle,
  ): TypeStyleEntry<VertexStyle, VertexTypeVariants> {
    const backgroundImage = canvasBackgroundImage(style);
    if (backgroundImage === null) {
      typesAwaitingIcon.set(type, style);
    }
    const normal = toVertexTypeValues(style, backgroundImage ?? "none");
    if (!style.highlightProperty) {
      return { style, values: { normal, highlighted: normal } };
    }
    const highlightedStyle = { ...style, color: style.highlightColor };
    return {
      style,
      values: {
        normal,
        // Both variants draw the same icon, so it resolves for both at once.
        highlighted: toVertexTypeValues(
          highlightedStyle,
          canvasBackgroundImage(highlightedStyle) ?? "none",
        ),
      },
    };
  }

  /**
   * Resolves `type` together with every other type on the canvas the cache
   * lacks, so a pass that draws many new types makes one icon request. Data url
   * icons resolve within that request, so the first paint already shows them.
   */
  function resolveNewVertexTypes(
    cy: cytoscape.Core,
    type: VertexType,
  ): TypeStyleEntry<VertexStyle, VertexTypeVariants> {
    const typeStyle = vertexStyleOf(type);
    const otherStyles = new Map<VertexType, VertexStyle>();
    cy.nodes("[type]").forEach(node => {
      const other: VertexType = node.data("type");
      if (
        other !== type &&
        !vertexEntries.has(other) &&
        !otherStyles.has(other)
      ) {
        otherStyles.set(other, vertexStyleOf(other));
      }
    });
    requestCanvasIcons([typeStyle, ...otherStyles.values()]);
    for (const [other, style] of otherStyles) {
      vertexEntries.set(other, createVertexEntry(other, style));
    }
    const entry = createVertexEntry(type, typeStyle);
    vertexEntries.set(type, entry);
    return entry;
  }

  return {
    vertexValues(vertex) {
      const type: VertexType = vertex.data("type");
      const { normal, highlighted } = (
        vertexEntries.get(type) ?? resolveNewVertexTypes(vertex.cy(), type)
      ).values;
      return vertex.data("isHighlighted") ? highlighted : normal;
    },
    edgeValues(edge) {
      const type: EdgeType = edge.data("type");
      let entry = edgeEntries.get(type);
      if (!entry) {
        entry = createEdgeEntry(edgeStyleOf(type));
        edgeEntries.set(type, entry);
      }
      return entry.values;
    },
    subscribe(onStale, drawnTypes) {
      let active = true;
      let iconCheckQueued = false;
      function notify(
        vertexTypes: ReadonlySet<VertexType>,
        edgeTypes: ReadonlySet<EdgeType>,
      ) {
        if (vertexTypes.size > 0 || edgeTypes.size > 0) {
          onStale({ vertexTypes, edgeTypes });
        }
      }
      // Catches up on changes made while nothing was subscribed, such as while the view was hidden.
      const catchUpCheck = drawnCheck(drawnTypes);
      const vertexTypes = dropRestyledVertexEntries(catchUpCheck);
      const edgeTypes = dropRestyledEdgeEntries(catchUpCheck);
      for (const type of applyResolvedIcons(catchUpCheck)) {
        vertexTypes.add(type);
      }
      notify(vertexTypes, edgeTypes);
      const unsubscribers = [
        store.sub(userVertexStylesAtom, () => {
          notify(dropRestyledVertexEntries(drawnCheck(drawnTypes)), NO_TYPES);
        }),
        store.sub(userEdgeStylesAtom, () => {
          notify(NO_TYPES, dropRestyledEdgeEntries(drawnCheck(drawnTypes)));
        }),
        iconRegistry.subscribe(() => {
          if (iconCheckQueued) {
            return;
          }
          iconCheckQueued = true;
          // Waits for Cytoscape to finish a pass whose own request notified, and checks a burst of resolutions once.
          queueMicrotask(() => {
            iconCheckQueued = false;
            if (active) {
              notify(applyResolvedIcons(drawnCheck(drawnTypes)), NO_TYPES);
            }
          });
        }),
      ];
      return () => {
        active = false;
        for (const unsubscribe of unsubscribers) {
          unsubscribe();
        }
      };
    },
  };
}

/** Whether the canvas draws the type. */
type DrawnCheck = (type: string) => boolean;

/** A check that walks the canvas on its first call only, so a pass over many types walks it once. */
function drawnCheck(drawnTypes: () => ReadonlySet<string>): DrawnCheck {
  let drawn: ReadonlySet<string> | undefined;
  return type => (drawn ??= drawnTypes()).has(type);
}

/** A type's resolved style and the Cytoscape values computed from it. */
type TypeStyleEntry<S, V> = { style: S; values: V };

/** Drops each entry whose type's resolved style is no longer the one its values came from, including an undrawn type's, so it resolves afresh if drawn again. Returns the dropped types. */
function dropRestyledTypes<K, S, V>(
  entries: Map<K, TypeStyleEntry<S, V>>,
  currentStyle: (type: K) => S,
): K[] {
  const dropped: K[] = [];
  for (const [type, entry] of entries) {
    if (currentStyle(type) !== entry.style) {
      entries.delete(type);
      dropped.push(type);
    }
  }
  return dropped;
}

function createGraphStyles(cache: TypeStyleCache): GraphStyles {
  return {
    // One rule per element kind, not per type: Cytoscape scans every rule for every element (issue #2104).
    styles: {
      "node[type]": {
        ...mappersByType(cache.vertexValues, DEFAULT_VERTEX_VALUES),
        width: 24,
        height: 24,
      },
      "edge[type]": {
        ...mappersByType(cache.edgeValues, DEFAULT_EDGE_VALUES),
        label: "data(displayName)",
        "source-distance-from-node": 0,
        "target-distance-from-node": 0,
      },
    },
    subscribeStyles: cache.subscribe,
  };
}

function toVertexTypeValues(
  style: VertexVisualStyle,
  backgroundImage: string,
): VertexTypeValues {
  return {
    "background-image": backgroundImage,
    "background-color": canvasColor(style.color, appDefaultVertexStyle.color),
    "background-opacity": style.backgroundOpacity,
    "border-color": canvasColor(
      style.borderColor,
      appDefaultVertexStyle.borderColor,
    ),
    "border-width": style.borderWidth,
    "border-opacity": style.borderWidth > 0 ? 1 : 0,
    "border-style": style.borderStyle,
    shape: style.shape,
  };
}

function toEdgeTypeValues(style: EdgeVisualStyle): EdgeTypeValues {
  const lineColor = canvasColor(style.lineColor, appDefaultEdgeStyle.lineColor);
  const labelColor = canvasColor(
    style.labelColor,
    appDefaultEdgeStyle.labelColor,
  );
  return {
    color: new Color(labelColor).isDark() ? "#FFFFFF" : "#000000",
    "line-color": lineColor,
    "line-style": style.lineStyle === "dotted" ? "dashed" : style.lineStyle,
    "line-dash-pattern": LINE_DASH_PATTERN[style.lineStyle],
    "source-arrow-shape": style.sourceArrowStyle,
    "source-arrow-color": lineColor,
    "target-arrow-shape": style.targetArrowStyle,
    "target-arrow-color": lineColor,
    "text-background-opacity": style.labelBackgroundOpacity,
    "text-background-color": labelColor,
    "text-border-width": style.labelBorderWidth,
    "text-border-color": canvasColor(
      style.labelBorderColor,
      appDefaultEdgeStyle.labelBorderColor,
    ),
    "text-border-style": style.labelBorderStyle,
    width: style.lineThickness,
  };
}

/**
 * The color in a form Cytoscape can draw, otherwise the default. Stored colors
 * are unchecked, and a half-typed one such as `#FF00` would otherwise render
 * Cytoscape's own grey instead of the default.
 */
function canvasColor(color: string, fallback: string): string {
  if (!color) {
    return fallback;
  }
  // Cytoscape reads only 3- and 6-digit hex, while `color` also takes 4 and 8.
  if (color.startsWith("#")) {
    return /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(color) ? color : fallback;
  }
  try {
    // Cytoscape reads a narrower rgb() grammar and fewer names than `color`.
    return new Color(color).rgb().string();
  } catch {
    // `color` has no non-throwing parse; an unparseable value is expected input here.
    return fallback;
  }
}

/** One Cytoscape function mapper per property, reading the element's type values from `valuesOf`. */
function mappersByType<V extends Record<string, StyleValue>>(
  valuesOf: (element: cytoscape.SingularElementReturnValue) => V,
  fallback: V,
) {
  return Object.fromEntries(
    Object.keys(fallback).map(property => [
      property,
      (element: cytoscape.SingularElementReturnValue) =>
        // A mapper must never return undefined, or Cytoscape keeps the element's stale value; stored styles can hold explicit undefined fields.
        valuesOf(element)[property] ?? fallback[property],
    ]),
  );
}
