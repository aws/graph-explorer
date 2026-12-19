import type { ReactElement } from "react";

import { Tooltip, TooltipContent, TooltipTrigger } from "./Tooltip";

/**
 * Shows the full IRI behind a name a namespace prefix shortened, such as
 * `ex:Person`, in a tooltip on its child. With no `iri` it renders the child
 * as is, so a name that was not shortened gets no tooltip.
 *
 * The child becomes the tooltip trigger, so pass one element that takes a ref
 * and props, such as a `span` around the name. A focusable child, such as a
 * link, also opens the tooltip on keyboard focus.
 */
export function IriTooltip({
  iri,
  children,
}: {
  iri: string | undefined;
  children: ReactElement;
}) {
  if (!iri) {
    return children;
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent className="break-all">{iri}</TooltipContent>
    </Tooltip>
  );
}
