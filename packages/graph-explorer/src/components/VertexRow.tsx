import type { ComponentPropsWithoutRef } from "react";

import { type DisplayVertex, useVertexStyle } from "@/core";
import { ASCII, cn, LABELS } from "@/utils";

import {
  IriTooltip,
  SearchResultSubtitle,
  SearchResultTitle,
  VertexSymbol,
} from ".";

export function VertexRow({
  name,
  vertex,
  className,
  ...props
}: {
  vertex: DisplayVertex;
  name?: string;
} & ComponentPropsWithoutRef<"div">) {
  const vertexStyle = useVertexStyle(vertex.primaryType);
  const resultName = name ? `${name}: ` : "";
  const nameIsSameAsTypes = vertex.displayTypes === vertex.displayName;
  const isDefaultType = vertex.displayTypes === LABELS.MISSING_TYPE;
  const showTypes = !nameIsSameAsTypes && !isDefaultType;

  return (
    <div
      className={cn("flex flex-row items-center gap-3", className)}
      {...props}
    >
      <VertexSymbol vertexStyle={vertexStyle} />
      <div>
        <SearchResultTitle>
          {resultName}
          {showTypes ? (
            <>
              <IriTooltip iri={vertex.displayTypesIri}>
                <span>{vertex.displayTypes}</span>
              </IriTooltip>
              {`${ASCII.NBSP}${ASCII.RSAQUO} `}
            </>
          ) : null}
          <IriTooltip iri={vertex.displayNameIri}>
            <span>{vertex.displayName}</span>
          </IriTooltip>
        </SearchResultTitle>
        <SearchResultSubtitle>
          <IriTooltip iri={vertex.displayDescriptionIri}>
            <span>{vertex.displayDescription}</span>
          </IriTooltip>
        </SearchResultSubtitle>
      </div>
    </div>
  );
}
