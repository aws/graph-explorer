import {
  SearchResultAttribute,
  SearchResultAttributeName,
  SearchResultAttributeValue,
} from "@/components";
import {
  getDisplayValueForScalar,
  type ResultScalar,
} from "@/connector/entities";
import { useValueTransform } from "@/hooks";

export function ScalarSearchResult({
  scalar,
  level,
}: {
  scalar: ResultScalar;
  level: number;
}) {
  const valueTransform = useValueTransform();
  const title = scalar.name;
  const subtitle = valueTransform(getDisplayValueForScalar(scalar.value));

  return (
    <SearchResultAttribute level={level} className="w-full">
      {title && <SearchResultAttributeName>{title}</SearchResultAttributeName>}
      <SearchResultAttributeValue>{subtitle}</SearchResultAttributeValue>
    </SearchResultAttribute>
  );
}
