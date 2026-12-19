import { BracketsIcon } from "lucide-react";

import {
  CollapsibleContent,
  IriTooltip,
  SearchResultCollapsible,
  SearchResultCollapsibleTrigger,
  SearchResultSubtitle,
  SearchResultSymbol,
  SearchResultTitle,
} from "@/components";
import {
  getDisplayValueForBundle,
  type PatchedResultBundle,
} from "@/connector/entities";
import { iriIfShortened, useTextTransform, useValueTransform } from "@/hooks";

import { createEntityKey, EntitySearchResult } from "./EntitySearchResult";

export function BundleSearchResult({
  bundle,
  level = 0,
}: {
  bundle: PatchedResultBundle;
  level?: number;
}) {
  const textTransformer = useTextTransform();
  const valueTransform = useValueTransform();
  const name = bundle.name ?? "";
  const title = textTransformer(name);
  const titleIri = iriIfShortened(name, title);
  const subtitle = getDisplayValueForBundle(
    bundle,
    textTransformer,
    valueTransform,
  );
  // Without transforms, every name and value in the bundle shows as written
  const subtitleIri = iriIfShortened(
    getDisplayValueForBundle(bundle),
    subtitle,
  );

  return (
    <SearchResultCollapsible level={level}>
      <SearchResultCollapsibleTrigger>
        <SearchResultSymbol className="bg-primary/20 text-primary rounded-lg">
          <BracketsIcon className="size-5" />
        </SearchResultSymbol>
        <div>
          {title && (
            <SearchResultTitle>
              <IriTooltip iri={titleIri}>
                <span>{title}</span>
              </IriTooltip>
            </SearchResultTitle>
          )}
          <SearchResultSubtitle>
            <IriTooltip iri={subtitleIri}>
              <span>{subtitle}</span>
            </IriTooltip>
          </SearchResultSubtitle>
        </div>
      </SearchResultCollapsibleTrigger>
      <CollapsibleContent>
        <ul className="space-y-3 p-3">
          {bundle.values.map(entity => (
            <li key={createEntityKey(entity, level + 1)}>
              <EntitySearchResult entity={entity} level={level + 1} />
            </li>
          ))}
        </ul>
      </CollapsibleContent>
    </SearchResultCollapsible>
  );
}
