import { atom, useAtomValue } from "jotai";
import { atomFamily } from "jotai-family";

import { queryEngineSelector } from "@/connections";
import {
  type DisplayAttribute,
  type Edge,
  type EdgeId,
  edgeStyleAtom,
  edgeStyleByTypeAtom,
  type EdgeStyle,
  edgesAtom,
  edgeSelector,
  edgesSelectedIdsAtom,
  type EdgeType,
  getRawId,
  getSortedDisplayAttributes,
  typeDisplayLabel,
  useEdgeInCanvas,
  type VertexId,
} from "@/core";
import { type TextTransformer, textTransformSelector } from "@/hooks";
import { LABELS, RESERVED_ID_PROPERTY, RESERVED_TYPES_PROPERTY } from "@/utils";

/** Represents an edge's display information after all transformations have been applied. */
export type DisplayEdge = {
  entityType: "edge";
  id: EdgeId;
  type: EdgeType;
  displayId: string;
  displayName: string;
  displayTypes: string;
  sourceId: VertexId;
  targetId: VertexId;
  attributes: DisplayAttribute[];
  hasUniqueId: boolean;
};

export function useDisplayEdgeInCanvas(edgeId: EdgeId) {
  return useDisplayEdgeFromEdge(useEdgeInCanvas(edgeId));
}

/** Maps all `Edge` instances in the graph canvas to `DisplayEdge` instances. */
export function useDisplayEdgesInCanvas() {
  return useAtomValue(displayEdgesInCanvasSelector);
}

const selectedDisplayEdgesSelector = atom(get =>
  Array.from(get(edgesSelectedIdsAtom), id =>
    get(displayEdgeSelector(id)),
  ).filter(edge => edge != null),
);

/** Maps all `Edge` instances which are selected in the graph canvas to `DisplayEdge` instances. */
export function useSelectedDisplayEdges() {
  return useAtomValue(selectedDisplayEdgesSelector);
}

export function useDisplayEdgeFromEdge(edge: Edge) {
  return toDisplayEdge(edge, useAtomValue(displayEdgeContextSelector));
}

/** What an edge needs, besides itself, to become a `DisplayEdge`. */
type DisplayEdgeContext = {
  textTransform: TextTransformer;
  isSparql: boolean;
  styleOf(type: EdgeType): EdgeStyle;
};

function toDisplayEdge(
  edge: Edge,
  { textTransform, isSparql, styleOf }: DisplayEdgeContext,
): DisplayEdge {
  // One type config used for shape, color, icon, etc.
  const style = styleOf(edge.type);

  const displayTypes = typeDisplayLabel(
    edge.type,
    style.displayLabel,
    textTransform,
  );

  // For SPARQL, display the edge type as the ID
  const rawStringId = String(getRawId(edge.id));
  const displayId = isSparql ? displayTypes : rawStringId;

  const sortedAttributes = getSortedDisplayAttributes(edge, textTransform);

  // Get the display name and description for the edge
  function getDisplayAttributeValueByName(name: string | undefined) {
    if (name === RESERVED_ID_PROPERTY) {
      return displayId;
    } else if (name === RESERVED_TYPES_PROPERTY) {
      return displayTypes;
    } else if (name) {
      return (
        sortedAttributes.find(attr => attr.name === name)?.displayValue ??
        LABELS.MISSING_VALUE
      );
    }

    return LABELS.MISSING_VALUE;
  }

  const displayName = getDisplayAttributeValueByName(
    style.displayNameAttribute,
  );

  return {
    entityType: "edge",
    id: edge.id,
    type: edge.type,
    displayId,
    displayName,
    displayTypes,
    sourceId: edge.sourceId,
    targetId: edge.targetId,
    attributes: sortedAttributes,
    // SPARQL does not have unique ID values for predicates, so the UI should hide them
    hasUniqueId: isSparql === false,
  };
}

/** The `DisplayEdge` for a canvas edge, or `null` when the id is not on the canvas. Keyed on the id, so re-deriving an edge does not intern a second entry. */
export const displayEdgeSelector = atomFamily((id: EdgeId) =>
  atom(get => {
    const edge = get(edgeSelector(id));
    if (!edge) {
      return null;
    }
    return toDisplayEdge(edge, {
      textTransform: get(textTransformSelector),
      isSparql: get(queryEngineSelector) === "sparql",
      // Read per type, so an edge recomputes only when its own type's style changes.
      styleOf: type => get(edgeStyleByTypeAtom(type)),
    });
  }),
);

/** The `DisplayEdgeContext` for edges mapped outside the family, read once per store change. */
const displayEdgeContextSelector = atom((get): DisplayEdgeContext => {
  const styles = get(edgeStyleAtom);
  return {
    textTransform: get(textTransformSelector),
    isSparql: get(queryEngineSelector) === "sparql",
    styleOf: type => styles.get(type),
  };
});

const displayEdgesInCanvasSelector = atom(get => {
  const result = new Map<EdgeId, DisplayEdge>();
  for (const id of get(edgesAtom).keys()) {
    const edge = get(displayEdgeSelector(id));
    if (edge) {
      result.set(id, edge);
    }
  }
  return result;
});
