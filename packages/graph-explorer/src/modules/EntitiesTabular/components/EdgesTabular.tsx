import { useAtom, useAtomValue, useSetAtom } from "jotai";
import difference from "lodash/difference";
import { EyeIcon, EyeOff } from "lucide-react";

import type { ColumnDefinition, TabularInstance } from "@/components/Tabular";

import {
  EmptyState,
  EmptyStateContent,
  EmptyStateDescription,
  EmptyStateTitle,
} from "@/components";
import { makeIconToggleCell, makeIriCell } from "@/components/Tabular/builders";
import { TabularEmptyBodyControls } from "@/components/Tabular/controls";
import Tabular from "@/components/Tabular/Tabular";
import {
  type DisplayEdge,
  type DisplayVertex,
  useDisplayEdgesInCanvas,
  useDisplayVerticesInCanvas,
} from "@/core";
import {
  edgesFilteredIdsAtom,
  edgesOutOfFocusIdsAtom,
  edgesTableFiltersAtom,
  edgesTableSortsAtom,
  useToggleFilteredEdge,
} from "@/core/StateProvider/edges";
import { useDeepMemo } from "@/hooks";
import useTranslations from "@/hooks/useTranslations";
import { useGraphSelection } from "@/modules/GraphViewer/useGraphSelection";
import { LABELS } from "@/utils";

/** Creates the model for the table data */
function createEdgeForTable(
  edge: DisplayEdge,
  source: DisplayVertex | undefined,
  target: DisplayVertex | undefined,
) {
  return {
    id: edge.id,
    displayTypes: edge.displayTypes,
    displayTypesIri: edge.displayTypesIri,
    displayName: edge.displayName,
    sourceDisplayId: source?.displayId ?? LABELS.MISSING_VALUE,
    sourceDisplayIdIri: source?.displayIdIri,
    sourceDisplayTypes: source?.displayTypes ?? LABELS.MISSING_TYPE,
    sourceDisplayTypesIri: source?.displayTypesIri,
    targetDisplayId: target?.displayId ?? LABELS.MISSING_VALUE,
    targetDisplayIdIri: target?.displayIdIri,
    targetDisplayTypes: target?.displayTypes ?? LABELS.MISSING_TYPE,
    targetDisplayTypesIri: target?.displayTypesIri,
  };
}

/** Table data type with visibility flag */
type ToggleEdge = ReturnType<typeof createEdgeForTable> & {
  __is_visible: boolean;
};

const typesCell = makeIriCell<ToggleEdge>(row => row.displayTypesIri);
const sourceIdCell = makeIriCell<ToggleEdge>(row => row.sourceDisplayIdIri);
const sourceTypesCell = makeIriCell<ToggleEdge>(
  row => row.sourceDisplayTypesIri,
);
const targetIdCell = makeIriCell<ToggleEdge>(row => row.targetDisplayIdIri);
const targetTypesCell = makeIriCell<ToggleEdge>(
  row => row.targetDisplayTypesIri,
);

interface EdgesTabularProps {
  ref?: React.Ref<TabularInstance<ToggleEdge>>;
}

function EdgesTabular({ ref }: EdgesTabularProps) {
  const t = useTranslations();
  const nodes = useDisplayVerticesInCanvas();
  const edges = useDisplayEdgesInCanvas();
  const setEdgesOut = useSetAtom(edgesOutOfFocusIdsAtom);
  const filteredEdges = useAtomValue(edgesFilteredIdsAtom);
  const toggleFilteredEdge = useToggleFilteredEdge();
  const { graphSelection, replaceGraphSelection } = useGraphSelection();
  const [tableFilters, setTableFilters] = useAtom(edgesTableFiltersAtom);
  const [tableSorts, setTableSorts] = useAtom(edgesTableSortsAtom);

  // NOTE: Only use string accessors so that the export process continues to work
  const columns: ColumnDefinition<ToggleEdge>[] = [
    {
      unhideable: true,
      resizable: false,
      filterable: false,
      label: "Visibility",
      accessor: "__is_visible",
      cellComponent: makeIconToggleCell<ToggleEdge>({
        title: "Toggle Visibility",
        on: <EyeIcon />,
        off: <EyeOff />,
        getValue: ({ cell }) => !!cell.value,
        onPress: ({ cell }) => toggleFilteredEdge(cell.row.original.id),
      }),
    },
    {
      id: "edge-type",
      accessor: "displayTypes",
      cellComponent: typesCell,
      label: t("edge-type"),
      overflow: "ellipsis",
      width: 160,
    },
    {
      id: "source-id",
      accessor: "sourceDisplayId",
      cellComponent: sourceIdCell,
      label: t("source-id"),
      overflow: "ellipsis",
    },
    {
      id: "source-type",
      accessor: "sourceDisplayTypes",
      cellComponent: sourceTypesCell,
      label: t("source-type"),
      overflow: "ellipsis",
      width: 130,
    },
    {
      id: "target-id",
      accessor: "targetDisplayId",
      cellComponent: targetIdCell,
      label: t("target-id"),
      overflow: "ellipsis",
    },
    {
      id: "target-type",
      accessor: "targetDisplayTypes",
      cellComponent: targetTypesCell,
      label: t("target-type"),
      overflow: "ellipsis",
      width: 130,
    },
  ];

  const data: ToggleEdge[] = useDeepMemo(() => {
    return Array.from(edges.values()).map(edge => ({
      ...createEdgeForTable(
        edge,
        nodes.get(edge.sourceId),
        nodes.get(edge.targetId),
      ),
      __is_visible: !filteredEdges.has(edge.id),
    }));
  }, [edges, filteredEdges]);

  const onSelectRows = (rowIndex: string) => {
    const entityId = data[Number(rowIndex)].id;
    replaceGraphSelection({ edges: [entityId] });
  };

  const selectedRowsIds: Record<string, boolean> = useDeepMemo(() => {
    const selectedRows: Record<string, boolean> = {};
    graphSelection.edges.forEach(selectedEdgeId => {
      const rowIndex = data.findIndex(edge => edge.id === selectedEdgeId);
      if (rowIndex !== -1) {
        selectedRows[rowIndex] = true;
      }
    });
    return selectedRows;
  }, [data, graphSelection]);

  return (
    <Tabular
      ref={ref}
      fullWidth
      rowSelectionMode="row"
      selectedRowIds={selectedRowsIds}
      toggleRowSelected={onSelectRows}
      data={data}
      columns={columns}
      initialFilters={tableFilters}
      onDataFilteredChange={(rows, filters) => {
        const edgesIds = Array.from(edges.keys());
        const ids = rows.map(row => row.original.id);
        setEdgesOut(new Set(difference(edgesIds, ids)));
        setTableFilters(filters);
      }}
      initialSorting={tableSorts}
      onColumnSortedChange={setTableSorts}
    >
      <TabularEmptyBodyControls>
        {data.length === 0 && (
          <EmptyState>
            <EmptyStateContent>
              <EmptyStateTitle>Empty Graph</EmptyStateTitle>
              <EmptyStateDescription>
                {t("entities-tabular.edges-placeholder")}
              </EmptyStateDescription>
            </EmptyStateContent>
          </EmptyState>
        )}
      </TabularEmptyBodyControls>
    </Tabular>
  );
}

export default EdgesTabular;
