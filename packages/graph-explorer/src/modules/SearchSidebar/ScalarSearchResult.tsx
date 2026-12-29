import {
  IriTooltip,
  SearchResultAttribute,
  SearchResultAttributeName,
  SearchResultAttributeValue,
} from "@/components";
import {
  getDisplayValueForScalar,
  type ResultScalar,
} from "@/connector/entities";
import { iriIfShortened, useValueTransform } from "@/hooks";

/**
 * A scalar to show, with the full IRI behind a name or value shortened before
 * it became a scalar, such as a vertex's ID or attribute name.
 */
export type DisplayScalar = ResultScalar & {
  nameIri?: string;
  valueIri?: string;
};

export function ScalarSearchResult({
  scalar,
  level,
}: {
  scalar: DisplayScalar;
  level: number;
}) {
  const valueTransform = useValueTransform();
  const title = scalar.name;
  const value = getDisplayValueForScalar(scalar.value);
  const subtitle = valueTransform(value);
  const subtitleIri = scalar.valueIri ?? iriIfShortened(value, subtitle);

  return (
    <SearchResultAttribute level={level} className="w-full">
      {title && (
        <SearchResultAttributeName>
          <IriTooltip iri={scalar.nameIri}>
            <span>{title}</span>
          </IriTooltip>
        </SearchResultAttributeName>
      )}
      <SearchResultAttributeValue>
        <IriTooltip iri={subtitleIri}>
          <span>{subtitle}</span>
        </IriTooltip>
      </SearchResultAttributeValue>
    </SearchResultAttribute>
  );
}
