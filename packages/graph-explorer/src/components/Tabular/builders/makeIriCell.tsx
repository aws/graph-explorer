import { IriTooltip } from "@/components/Tooltip";

import type { CellComponentProps } from "../useTabular";

/**
 * Makes a cell that shows its value as usual, with the full IRI that `getIri`
 * reads from the row in a tooltip when a namespace prefix shortened the value.
 */
export default function makeIriCell<T extends object>(
  getIri: (row: T) => string | undefined,
) {
  return ({ cell }: CellComponentProps<T>) => (
    <IriTooltip iri={getIri(cell.row.original)}>
      <span>{cell.value}</span>
    </IriTooltip>
  );
}
