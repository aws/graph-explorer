import { atom, useAtomValue } from "jotai";
import { atomFamily } from "jotai-family";

import { queryEngineSelector } from "@/connections";
import {
  type DisplayAttribute,
  getRawId,
  getSortedDisplayAttributes,
  nodesAtom,
  nodeSelector,
  nodesSelectedIdsAtom,
  useVertex,
  type Vertex,
  type VertexId,
  vertexStyleAtom,
  type VertexType,
  type VertexTypeStyle,
  vertexTypeStyleByTypeAtom,
  typeDisplayLabel,
} from "@/core";
import {
  iriIfShortened,
  type TextTransformer,
  textTransformSelector,
} from "@/hooks";
import { LABELS, RESERVED_ID_PROPERTY, RESERVED_TYPES_PROPERTY } from "@/utils";

/** Represents a vertex's display information after all transformations have been applied. */
export type DisplayVertex = {
  entityType: "vertex";
  id: VertexId;
  primaryType: VertexType;
  types: VertexType[];
  displayId: string;
  /** The full ID, set only when a namespace prefix shortened `displayId`. */
  displayIdIri?: string;
  displayTypes: string;
  /** Every type as written, set only when a namespace prefix shortened a type in `displayTypes`. */
  displayTypesIri?: string;
  displayName: string;
  /** The full text behind `displayName`, set only when a namespace prefix shortened it. */
  displayNameIri?: string;
  displayDescription: string;
  /** The full text behind `displayDescription`, set only when a namespace prefix shortened it. */
  displayDescriptionIri?: string;
  attributes: DisplayAttribute[];
  isBlankNode: boolean;
  original: Vertex;
};

/** Finds the `DisplayVertex` instance for a give `VertexId`. */
export function useDisplayVertex(id: VertexId) {
  const vertex = useVertex(id);
  return useDisplayVertexFromVertex(vertex);
}

/** Maps all `Vertex` instances in the graph canvas to `DisplayVertex` instances. */
export function useDisplayVerticesInCanvas() {
  return useAtomValue(displayVerticesInCanvasSelector);
}

/** Maps a `Vertex` instance to a `DisplayVertex` instance using the schema and any user styles. */
export function useDisplayVertexFromVertex(vertex: Vertex) {
  return toDisplayVertex(vertex, useAtomValue(displayVertexContextSelector));
}

/** Maps the `Vertex` instances to a `DisplayVertex` instances using the schema and any user styles. */
export function useDisplayVerticesFromVertices(vertices: Vertex[]) {
  const context = useAtomValue(displayVertexContextSelector);
  return new Map(
    vertices.map(vertex => [vertex.id, toDisplayVertex(vertex, context)]),
  );
}

const selectedDisplayVerticesSelector = atom(get =>
  Array.from(get(nodesSelectedIdsAtom), id =>
    get(displayVertexSelector(id)),
  ).filter(vertex => vertex != null),
);

/** Maps all `Vertex` instances which are selected in the graph canvas to `DisplayVertex` instances. */
export function useSelectedDisplayVertices() {
  return useAtomValue(selectedDisplayVerticesSelector);
}

/** What a vertex needs, besides itself, to become a `DisplayVertex`. */
type DisplayVertexContext = {
  textTransform: TextTransformer;
  isSparql: boolean;
  styleOf(type: VertexType): VertexTypeStyle;
};

function toDisplayVertex(
  vertex: Vertex,
  { textTransform, isSparql, styleOf }: DisplayVertexContext,
): DisplayVertex {
  const rawStringId = String(getRawId(vertex.id));
  const displayId = isSparql ? textTransform(rawStringId) : rawStringId;
  const displayIdIri = iriIfShortened(rawStringId, displayId);

  // List all vertex types for displaying
  const vertexTypes =
    vertex.types && vertex.types.length > 0 ? vertex.types : [vertex.type];
  const typeLabels = vertexTypes.map(type =>
    typeDisplayLabel(type, styleOf(type).displayLabel, textTransform),
  );
  const displayTypes = typeLabels.map(label => label.displayLabel).join(", ");
  const displayTypesIri = typeLabels.some(label => label.displayLabelIri)
    ? vertexTypes.join(", ")
    : undefined;

  // Map all the attributes for displaying
  const sortedAttributes = getSortedDisplayAttributes(vertex, textTransform);

  // Get the display name and description for the vertex
  function getDisplayAttributeValueByName(name: string | undefined): {
    value: string;
    iri: string | undefined;
  } {
    if (name === RESERVED_ID_PROPERTY) {
      return { value: displayId, iri: displayIdIri };
    } else if (name === RESERVED_TYPES_PROPERTY) {
      return { value: displayTypes, iri: displayTypesIri };
    } else if (name) {
      // Attribute values are not shortened, so they carry no IRI
      return {
        value:
          sortedAttributes.find(attr => attr.name === name)?.displayValue ??
          LABELS.MISSING_VALUE,
        iri: undefined,
      };
    }

    return { value: LABELS.MISSING_VALUE, iri: undefined };
  }

  const vertexStyle = styleOf(vertex.type);
  const displayName = getDisplayAttributeValueByName(
    vertexStyle.displayNameAttribute,
  );
  const displayDescription = getDisplayAttributeValueByName(
    vertexStyle.longDisplayNameAttribute,
  );

  return {
    entityType: "vertex",
    id: vertex.id,
    primaryType: vertex.type,
    types: vertexTypes,
    displayId,
    displayIdIri,
    displayTypes,
    displayTypesIri,
    displayName: displayName.value,
    displayNameIri: displayName.iri,
    displayDescription: displayDescription.value,
    displayDescriptionIri: displayDescription.iri,
    attributes: sortedAttributes,
    isBlankNode: vertex.isBlankNode ?? false,
    original: vertex,
  };
}

/** The `DisplayVertex` for a canvas vertex, or `null` when the id is not on the canvas. Keyed on the id, so re-deriving a vertex does not intern a second entry. */
export const displayVertexSelector = atomFamily((id: VertexId) =>
  atom(get => {
    const vertex = get(nodeSelector(id));
    if (!vertex) {
      return null;
    }
    return toDisplayVertex(vertex, {
      textTransform: get(textTransformSelector),
      isSparql: get(queryEngineSelector) === "sparql",
      // Read only the display fields, so a visual-only style edit re-derives no vertex.
      styleOf: type => get(vertexTypeStyleByTypeAtom(type)),
    });
  }),
);

/** The `DisplayVertexContext` for vertices mapped outside the family, read once per store change. */
const displayVertexContextSelector = atom((get): DisplayVertexContext => {
  const styles = get(vertexStyleAtom);
  return {
    textTransform: get(textTransformSelector),
    isSparql: get(queryEngineSelector) === "sparql",
    styleOf: type => styles.get(type),
  };
});

const displayVerticesInCanvasSelector = atom(get => {
  const result = new Map<VertexId, DisplayVertex>();
  for (const id of get(nodesAtom).keys()) {
    const vertex = get(displayVertexSelector(id));
    if (vertex) {
      result.set(id, vertex);
    }
  }
  return result;
});
