import type { ComponentPropsWithoutRef } from "react";

import type { DisplayAttribute } from "@/core";

import { IriTooltip } from "@/components";
import { cn } from "@/utils";

export type EntityAttributeProps = {
  attribute: DisplayAttribute;
} & ComponentPropsWithoutRef<"li">;

export default function EntityAttribute({
  attribute,
  className,
  ...props
}: EntityAttributeProps) {
  return (
    <li
      key={attribute.name}
      className={cn("space-y-0.5", className)}
      {...props}
    >
      <div className="text-muted-foreground text-sm text-balance break-words">
        <IriTooltip iri={attribute.displayLabelIri}>
          <span>{attribute.displayLabel}</span>
        </IriTooltip>
      </div>
      <div className="text-foreground font-medium text-balance break-words">
        <IriTooltip iri={attribute.displayValueIri}>
          <span>{attribute.displayValue}</span>
        </IriTooltip>
      </div>
    </li>
  );
}
