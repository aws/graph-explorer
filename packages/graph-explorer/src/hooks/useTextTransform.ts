import { atom, useAtomValue } from "jotai";

import { queryEngineSelector } from "@/connections";
import { prefixesAtom } from "@/core";
import { logger } from "@/utils";
import { replacePrefixes } from "@/utils/rdf";

export type TextTransformer = (text: string) => string;

/** A no-op transform: text passes through unchanged. */
export const identityTransform: TextTransformer = text => text;

/**
 * Shortens an IRI to its prefixed name, such as `ex:Person`, for display.
 * Runs for every query engine, since a property graph label or property name
 * can be an IRI too. Text that is not an IRI passes through unchanged.
 */
export const textTransformSelector = atom(get => {
  const prefixes = get(prefixesAtom);

  logger.debug("Creating text transform", prefixes);

  const result: TextTransformer = text => {
    if (!text) {
      return "";
    }

    return replacePrefixes(text, prefixes);
  };
  return result;
});

/**
 * Transforms a query result value for display. A property graph value is
 * data, such as a website URL, so only a SPARQL value shortens.
 */
export const valueTransformSelector = atom(get =>
  get(queryEngineSelector) === "sparql"
    ? get(textTransformSelector)
    : identityTransform,
);

/** The transform for query result values. See `valueTransformSelector`. */
export function useValueTransform() {
  return useAtomValue(valueTransformSelector);
}

function useTextTransform() {
  return useAtomValue(textTransformSelector);
}

export default useTextTransform;
