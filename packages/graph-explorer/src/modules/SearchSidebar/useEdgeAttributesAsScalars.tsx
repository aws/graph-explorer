import type { DisplayAttribute, DisplayEdge } from "@/core";

import { createResultScalar } from "@/connector/entities";
import { useTranslations } from "@/hooks";

import type { DisplayScalar } from "./ScalarSearchResult";

/**
 * Create scalars for the given edge's ID, label, and attributes.
 * @param edge The edge to create the scalars for
 * @returns A list of scalars for the edge's ID, label, and attributes
 */
export function useEdgeAttributesAsScalars(edge: DisplayEdge): DisplayScalar[] {
  const t = useTranslations();

  const idScalar = edge.hasUniqueId
    ? {
        ...createResultScalar({ name: "ID", value: edge.displayId }),
        valueIri: edge.displayIdIri,
      }
    : null;

  const labelScalar = {
    ...createResultScalar({
      name: t("edge-type"),
      value: edge.displayTypes,
    }),
    valueIri: edge.displayTypesIri,
  };

  const attributes = edge.attributes.map((attribute: DisplayAttribute) => ({
    ...createResultScalar({
      name: attribute.displayLabel,
      value: attribute.displayValue,
    }),
    nameIri: attribute.displayLabelIri,
  }));

  const allAttributes: DisplayScalar[] = [
    ...(idScalar != null ? [idScalar] : []),
    labelScalar,
    ...attributes,
  ];

  return allAttributes;
}
