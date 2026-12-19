import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import {
  Navigate,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router";
import { z } from "zod";

import {
  Button,
  CheckIcon,
  Combobox,
  EmptyState,
  EmptyStateContent,
  EmptyStateDescription,
  EmptyStateTitle,
  IriTooltip,
  NavBar,
  NavBarContent,
  NavBarTitle,
  NoNodeTypesEmptyState,
  Panel,
  PanelContent,
  PanelEmptyState,
  PanelError,
  PanelGroup,
  PanelHeader,
  RouteButtonGroup,
  PersistenceStatusIndicator,
  SchemaDiscoveryBoundary,
  SelectField,
  type SelectOption,
  SendIcon,
  Spinner,
  Workspace,
  WorkspaceContent,
} from "@/components";
import {
  type ColumnDefinition,
  makeIriCell,
  nearestPageOption,
  PaginationControl,
  TabularEmptyBodyControls,
  TabularFooterControls,
  type TabularInstance,
} from "@/components/Tabular";
import { ExternalExportControl } from "@/components/Tabular/controls/ExportControl/ExternalExportControl";
import Tabular from "@/components/Tabular/Tabular";
import { useActiveSavedConnection } from "@/connections";
import {
  type KeywordSearchRequest,
  nodeCountByNodeTypeQuery,
  searchQuery,
} from "@/connector";
import {
  createVertexType,
  positiveWholeNumberSchema,
  type DisplayVertex,
  useDisplayVertexTypeConfig,
  useDisplayVertexTypeConfigs,
  useDisplayVerticesFromVertices,
  useUpdateSchemaFromEntities,
  useVertexTypeConfig,
  type Vertex,
  type VertexType,
} from "@/core";
import { useVertexStyling } from "@/core/StateProvider/graphStyles";
import { useAddVertexToGraph, useHasVertexBeenAddedToGraph } from "@/hooks";
import useTranslations from "@/hooks/useTranslations";
import { digitStringSchema } from "@/utils";
import {
  LABELS,
  RESERVED_ID_PROPERTY,
  RESERVED_TYPES_PROPERTY,
  SEARCH_TOKENS,
} from "@/utils/constants";

const DEFAULT_COLUMN = {
  width: 150,
};

const idCell = makeIriCell<DisplayVertex>(row => row.displayIdIri);

export default function DataExplorer() {
  const { vertexType } = useParams();
  const navigate = useNavigate();
  const vtConfigs = useDisplayVertexTypeConfigs();
  const [searchParams] = useSearchParams();
  const pagingSearch = normalizedPagingSearch(searchParams);

  useEffect(() => {
    if (vertexType) {
      return;
    }
    const firstConfig = [...vtConfigs.values()][0];
    if (firstConfig) {
      void navigate(`/data-explorer/${encodeURIComponent(firstConfig.type)}`, {
        replace: true,
      });
    }
  }, [navigate, vertexType, vtConfigs]);

  if (vtConfigs.size === 0 || !vertexType) {
    return (
      <Layout>
        <PanelGroup className="grid">
          <Panel>
            <PanelContent>
              <NoNodeTypesEmptyState />
            </PanelContent>
          </Panel>
        </PanelGroup>
      </Layout>
    );
  }

  return (
    <Layout>
      {pagingSearch !== null ? (
        <Navigate to={{ search: pagingSearch }} replace />
      ) : (
        <PanelGroup className="grid">
          <DataExplorerContent vertexType={createVertexType(vertexType)} />
        </PanelGroup>
      )}
    </Layout>
  );
}

function DataExplorerContent({ vertexType }: { vertexType: VertexType }) {
  const t = useTranslations();
  const navigate = useNavigate();

  // Automatically updates counts if needed
  useQuery(nodeCountByNodeTypeQuery(vertexType));

  const vertexConfig = useVertexTypeConfig(vertexType);
  const displayTypeConfig = useDisplayVertexTypeConfig(vertexType);
  const { pageIndex, pageSize, onPageIndexChange, onPageSizeChange } =
    usePagingOptions();

  const [tableInstance, setTableInstance] =
    useState<TabularInstance<DisplayVertex> | null>(null);
  const columns = useColumnDefinitions(vertexType);

  const query = useDataExplorerQuery(vertexType, pageSize, pageIndex);
  const displayVerticesMap = useDisplayVerticesFromVertices(
    query.data?.vertices ?? [],
  );
  const displayVertices = Array.from(displayVerticesMap.values());

  const vtConfigs = useDisplayVertexTypeConfigs();
  const vertexTypeOptions = [...vtConfigs.values()].map(config => ({
    value: config.type,
    label: config.displayLabel,
    labelIri: config.displayLabelIri,
  }));

  const onVertexTypeChange = (newType: string) => {
    void navigate(`/data-explorer/${encodeURIComponent(newType)}`, {
      replace: true,
    });
  };

  return (
    <Panel>
      <PanelHeader className="justify-between py-3">
        <Combobox
          className="w-64"
          value={vertexType}
          onValueChange={onVertexTypeChange}
          options={vertexTypeOptions}
          label={t("node-type")}
        />
        <div className="flex items-center gap-2">
          <DisplayNameAndDescriptionOptions vertexType={vertexType} />
          {tableInstance ? (
            <ExternalExportControl
              instance={tableInstance}
              hideOptions
              forceOnlyPage
            />
          ) : null}
        </div>
      </PanelHeader>
      <Tabular
        ref={instance => {
          setTableInstance(instance);
        }}
        defaultColumn={DEFAULT_COLUMN}
        data={displayVertices}
        columns={columns}
        fullWidth={true}
        pageIndex={pageIndex}
        pageSize={pageSize}
        disablePagination={true}
        disableFilters={true}
        disableSorting={true}
      >
        <TabularEmptyBodyControls>
          {query.isPending ? (
            <PanelEmptyState title="Loading data…" icon={<Spinner />} />
          ) : null}
          {query.isError ? (
            <PanelError
              error={query.error}
              onRetry={() => void query.refetch()}
            />
          ) : null}
          {query.data?.vertices.length === 0 && (
            <EmptyState>
              <EmptyStateContent>
                <EmptyStateTitle>No Results</EmptyStateTitle>
                <EmptyStateDescription>
                  No nodes found for &quot;
                  <IriTooltip iri={displayTypeConfig.displayLabelIri}>
                    <span>{displayTypeConfig.displayLabel}</span>
                  </IriTooltip>
                  &quot;
                </EmptyStateDescription>
              </EmptyStateContent>
            </EmptyState>
          )}
        </TabularEmptyBodyControls>
        <TabularFooterControls>
          <PaginationControl
            pageIndex={pageIndex}
            onPageIndexChange={onPageIndexChange}
            pageSize={pageSize}
            onPageSizeChange={onPageSizeChange}
            totalRows={vertexConfig?.total ?? pageSize * (pageIndex + 2)}
          />
        </TabularFooterControls>
      </Tabular>
    </Panel>
  );
}

function Layout({ children }: { children: React.ReactNode }) {
  const savedConnection = useActiveSavedConnection();

  return (
    <Workspace>
      <NavBar logoVisible>
        <NavBarContent>
          <NavBarTitle
            title="Data Explorer"
            subtitle={`Connection: ${savedConnection?.displayLabel || savedConnection?.id || "none"}`}
          />
          <PersistenceStatusIndicator />
        </NavBarContent>
        <RouteButtonGroup active="data-explorer" />
      </NavBar>
      <WorkspaceContent>
        <SchemaDiscoveryBoundary>{children}</SchemaDiscoveryBoundary>
      </WorkspaceContent>
    </Workspace>
  );
}

function DisplayNameAndDescriptionOptions({
  vertexType,
}: {
  vertexType: VertexType;
}) {
  const t = useTranslations();
  const { vertexStyle, setVertexStyle } = useVertexStyling(vertexType);
  const displayConfig = useDisplayVertexTypeConfig(vertexType);
  const selectOptions = (() => {
    const options: SelectOption[] = displayConfig.attributes.map(attr => ({
      value: attr.name,
      label: attr.displayLabel,
      labelIri: attr.displayLabelIri,
    }));

    options.unshift({
      label: t("node-type"),
      value: RESERVED_TYPES_PROPERTY,
    });
    options.unshift({
      label: t("node-id"),
      value: RESERVED_ID_PROPERTY,
    });

    return options;
  })();

  const onDisplayNameChange =
    (field: "name" | "longName") => (value: string | string[]) => {
      if (field === "name") {
        setVertexStyle({ displayNameAttribute: value as string });
      }

      if (field === "longName") {
        setVertexStyle({ longDisplayNameAttribute: value as string });
      }
    };

  return (
    <div className="flex flex-wrap gap-2">
      <SelectField
        className="w-[200px]"
        value={vertexStyle.displayNameAttribute}
        onValueChange={onDisplayNameChange("name")}
        options={selectOptions}
        label="Display Name"
        labelPlacement="inner"
      />
      <SelectField
        className="w-[200px]"
        value={vertexStyle.longDisplayNameAttribute}
        onValueChange={onDisplayNameChange("longName")}
        options={selectOptions}
        label="Display Description"
        labelPlacement="inner"
      />
    </div>
  );
}

function AddToExplorerButton({ vertex }: { vertex: Vertex }) {
  const addToGraph = useAddVertexToGraph(vertex);
  const isInExplorer = useHasVertexBeenAddedToGraph(vertex.id);

  return (
    <Button
      disabled={isInExplorer}
      variant="outline"
      size="small"
      onClick={() => void addToGraph()}
      className="text-nowrap"
    >
      {isInExplorer ? <CheckIcon /> : <SendIcon />}
      {isInExplorer ? "Sent to Explorer" : "Send to Explorer"}
    </Button>
  );
}

function useColumnDefinitions(vertexType: VertexType) {
  const t = useTranslations();
  const displayConfig = useDisplayVertexTypeConfig(vertexType);
  const columns: ColumnDefinition<DisplayVertex>[] = (() => {
    const vtColumns: ColumnDefinition<DisplayVertex>[] =
      displayConfig.attributes.map(attr => ({
        id: attr.name,
        label: attr.displayLabel,
        headerComponent: () => (
          <IriTooltip iri={attr.displayLabelIri}>
            <span>{attr.displayLabel}</span>
          </IriTooltip>
        ),
        accessor: row =>
          row.attributes.find(a => a.name === attr.name)?.displayValue ??
          LABELS.MISSING_VALUE,
      }));
    vtColumns.unshift({
      label: t("node-id"),
      id: SEARCH_TOKENS.NODE_ID,
      accessor: row => row.displayId,
      cellComponent: idCell,
      filterable: false,
    });

    vtColumns.push({
      id: "__send_to_explorer",
      label: "",
      filterable: false,
      sortable: false,
      resizable: false,
      width: 180,
      cellComponent: ({ cell }) => (
        <AddToExplorerButton vertex={cell.row.original.original} />
      ),
    });

    return vtColumns;
  })();
  return columns;
}

const DEFAULT_PAGE = 1;
const DEFAULT_PAGE_SIZE = 20;

const pagingSearchParamsSchema = z.object({
  page: digitStringSchema.pipe(positiveWholeNumberSchema).catch(DEFAULT_PAGE),
  pageSize: digitStringSchema
    .refine(size => size >= 1)
    .transform(nearestPageOption)
    .catch(DEFAULT_PAGE_SIZE),
});

/**
 * Reads the page and page size from the URL. A page that is not a whole
 * number of at least 1 reads as the first page. A page size of digits worth
 * at least 1 reads as the nearest size the table offers, however large, and
 * any other reads as the default.
 */
function parsePagingSearchParams(searchParams: URLSearchParams) {
  return pagingSearchParamsSchema.parse({
    page: searchParams.get("page"),
    pageSize: searchParams.get("pageSize"),
  });
}

/**
 * The URL's search string with its page and page size written as they read,
 * or null when the URL already says what it reads as. A paging param the URL
 * leaves out stays out.
 */
function normalizedPagingSearch(searchParams: URLSearchParams): string | null {
  const paging = parsePagingSearchParams(searchParams);
  const normalized = new URLSearchParams(searchParams);
  for (const key of ["page", "pageSize"] as const) {
    if (searchParams.has(key)) {
      normalized.set(key, String(paging[key]));
    }
  }
  const search = normalized.toString();
  return search === searchParams.toString() ? null : search;
}

function usePagingOptions() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { page, pageSize } = parsePagingSearchParams(searchParams);
  const pageIndex = page - 1;
  const onPageIndexChange = (pageIndex: number) => {
    setSearchParams(
      prevState => ({
        page: String(pageIndex + 1),
        pageSize: String(parsePagingSearchParams(prevState).pageSize),
      }),
      { replace: true },
    );
  };

  const onPageSizeChange = (pageSize: number) => {
    setSearchParams(
      prevState => ({
        page: String(parsePagingSearchParams(prevState).page),
        pageSize: String(pageSize),
      }),
      { replace: true },
    );
  };

  return {
    pageIndex,
    pageSize,
    onPageIndexChange,
    onPageSizeChange,
  };
}

function useDataExplorerQuery(
  vertexType: VertexType,
  pageSize: number,
  pageIndex: number,
) {
  const updateSchema = useUpdateSchemaFromEntities();

  const searchRequest: KeywordSearchRequest = {
    vertexTypes: [vertexType],
    limit: pageSize,
    offset: pageIndex * pageSize,
  };

  return useQuery(searchQuery(searchRequest, updateSchema));
}
