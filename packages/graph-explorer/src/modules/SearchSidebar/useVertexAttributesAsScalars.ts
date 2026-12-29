import type { DisplayAttribute, DisplayVertex } from "@/core";

import { createResultScalar } from "@/connector/entities";
import { useTranslations } from "@/hooks";
import { LABELS } from "@/utils";

import type { DisplayScalar } from "./ScalarSearchResult";

/**
 * Creates scalars for the given vertex's ID, label, and attributes.
 * @param vertex The vertex to create scalars for.
 * @returns The scalars for the given vertex.
 */
export function useVertexAttributesAsScalars(
  vertex: DisplayVertex,
): DisplayScalar[] {
  const t = useTranslations();

  // Create the ID scalar
  const idScalar = {
    ...createResultScalar({
      // Blank node IDs are not standard IDs, so they get a custom label
      name: vertex.isBlankNode ? LABELS.BLANK_NODE_ID : t("node-id"),
      value: vertex.displayId,
    }),
    valueIri: vertex.displayIdIri,
  };

  // Create the label scalar
  const labelScalar =
    vertex.displayTypes !== LABELS.MISSING_TYPE
      ? [
          {
            ...createResultScalar({
              name: t("node-type"),
              value: vertex.displayTypes,
            }),
            valueIri: vertex.displayTypesIri,
          },
        ]
      : [];

  // Create the attributes scalars
  const attributes = vertex.attributes.map((attribute: DisplayAttribute) => ({
    ...createResultScalar({
      name: attribute.displayLabel,
      value: attribute.displayValue,
    }),
    nameIri: attribute.displayLabelIri,
  }));

  return [idScalar, ...labelScalar, ...attributes];
}
