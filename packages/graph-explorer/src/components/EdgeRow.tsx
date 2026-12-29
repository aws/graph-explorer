import type { ComponentPropsWithoutRef } from "react";

import type { DisplayEdge, DisplayVertex } from "@/core";

import { ASCII, cn } from "@/utils";

import { EdgeSymbol } from "./EdgeSymbol";
import { SearchResultSubtitle, SearchResultTitle } from "./SearchResult";
import { IriTooltip } from "./Tooltip";

/**
 * Visually represents an edge from the graph database.
 *
 * Used in the header of edge details and in search results lists.
 */
export function EdgeRow({
  edge,
  source,
  target,
  name,
  className,
  ...props
}: {
  edge: DisplayEdge;
  source: DisplayVertex;
  target: DisplayVertex;
  name?: string;
} & ComponentPropsWithoutRef<"div">) {
  const resultName = name ? `${name}: ` : "";
  const nameIsSameAsTypes = edge.displayTypes === edge.displayName;

  return (
    <div
      className={cn("flex flex-row items-center gap-3", className)}
      {...props}
    >
      <EdgeSymbol />
      <div>
        <SearchResultTitle>
          {resultName}
          {nameIsSameAsTypes ? null : (
            <>
              <IriTooltip iri={edge.displayTypesIri}>
                <span>{edge.displayTypes}</span>
              </IriTooltip>
              {`${ASCII.NBSP}${ASCII.RSAQUO} `}
            </>
          )}
          <IriTooltip iri={edge.displayNameIri}>
            <span>{edge.displayName}</span>
          </IriTooltip>
        </SearchResultTitle>
        <SearchResultSubtitle>
          <IriTooltip iri={source.displayNameIri}>
            <span>{source.displayName}</span>
          </IriTooltip>
          &nbsp;&rarr;{" "}
          <IriTooltip iri={target.displayNameIri}>
            <span>{target.displayName}</span>
          </IriTooltip>
        </SearchResultSubtitle>
      </div>
    </div>
  );
}
