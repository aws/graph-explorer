import type { Edge, EntityPropertyValue, Vertex } from "@/core";

import { getDisplayValueForScalar } from "@/connector/entities";
import { iriIfShortened, type TextTransformer } from "@/hooks";

import { sortAttributeByName } from "./sortAttributeByName";

/** Represents an attribute's display information after all transformations have been applied. */
export type DisplayAttribute = {
  name: string;
  displayLabel: string;
  /** The full attribute name, set only when a namespace prefix shortened `displayLabel`. */
  displayLabelIri?: string;
  displayValue: string;
  /**
   * The full value, set only when a namespace prefix shortened `displayValue`.
   * Attribute values are never shortened, so only a row built from an entity's
   * ID or types, such as in the details panel, sets it.
   */
  displayValueIri?: string;
};

/** Maps a `Vertex` or `Edge` instance's attributes to a list of `DisplayAttribute` instances using the schema and any user styles. */
export function getSortedDisplayAttributes(
  entity: Vertex | Edge,
  textTransform: TextTransformer,
): DisplayAttribute[] {
  return Object.entries(entity.attributes)
    .map(([name, value]) => mapToDisplayAttribute(name, value, textTransform))
    .toSorted(sortAttributeByName);
}

export function mapToDisplayAttribute(
  name: string,
  value: EntityPropertyValue,
  textTransform: TextTransformer,
): DisplayAttribute {
  const displayLabel = textTransform(name);
  return {
    name,
    displayLabel,
    displayLabelIri: iriIfShortened(name, displayLabel),
    displayValue: getDisplayValueForScalar(value),
  };
}
