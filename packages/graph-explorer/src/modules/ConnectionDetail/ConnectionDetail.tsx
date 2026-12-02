import { useQueryClient } from "@tanstack/react-query";
import { useSetAtom } from "jotai";
import { RESET, useAtomCallback } from "jotai/utils";
import {
  ClockIcon,
  DatabaseIcon,
  GlobeIcon,
  HammerIcon,
  LinkIcon,
} from "lucide-react";
import { useCallback, useState } from "react";

import type { ConnectionId, SavedConnection } from "@/connections";

import {
  Button,
  Chip,
  EdgeIcon,
  EditIcon,
  GraphIcon,
  NotInProduction,
  Panel,
  PanelContent,
  PanelEmptyState,
  PanelError,
  PanelHeader,
  PanelHeaderActions,
  PanelHeaderDivider,
  PanelTitle,
  Spinner,
  SyncIcon,
  toHumanString,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  TrayArrowIcon,
} from "@/components";
import { LinkButton } from "@/components/Button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/Dialog";
import { normalizeUrl, useDeleteActiveConnection } from "@/connections";
import {
  activeSchemaSelector,
  schemaAtom,
  showDebugActionsAtom,
  useHasActiveSchema,
  useMaybeActiveSchema,
} from "@/core";
import {
  debugForcePersistenceFailure,
  debugResetPersistenceStatus,
} from "@/core/StateProvider/persistence";
import useEntitiesCounts from "@/hooks/useEntitiesCounts";
import { useCancelSchemaSync, useSchemaSync } from "@/hooks/useSchemaSync";
import useTranslations from "@/hooks/useTranslations";
import CreateConnection from "@/modules/CreateConnection";
import { formatDate, formatRelativeDate, LABELS, logger } from "@/utils";

import ConnectionData from "./ConnectionData";
import ConnectionDeleteButton from "./ConnectionDeleteButton";
import { exportConnectionWithFeedback } from "./exportConnection";
import {
  InfoBar,
  InfoItem,
  InfoItemContent,
  InfoItemIcon,
  InfoItemLabel,
  InfoItemValue,
} from "./InfoBar";

export type ConnectionDetailProps = {
  connection: SavedConnection;
};

function ConnectionDetail({ connection }: ConnectionDetailProps) {
  const t = useTranslations();
  const [edit, setEdit] = useState(false);

  const { isFetching } = useSchemaSync();

  const readSchema = useAtomCallback(
    useCallback((get, _set, id: ConnectionId) => get(schemaAtom).get(id), []),
  );
  const onConnectionExport = () =>
    exportConnectionWithFeedback(connection, readSchema(connection.id));

  const deleteActiveConnection = useDeleteActiveConnection();

  const dbUrl =
    normalizeUrl(connection.connection?.graphDbUrl) || LABELS.MISSING_VALUE;

  const connectionName = connection.displayLabel || connection.id;

  return (
    <Panel>
      <PanelHeader>
        <PanelTitle>
          <DatabaseIcon className="size-5" />
          {connectionName}
        </PanelTitle>
        <PanelHeaderActions>
          <Button
            tooltip="Export Connection"
            variant="ghost"
            size="icon"
            disabled={isFetching}
            onClick={onConnectionExport}
          >
            <TrayArrowIcon />
          </Button>
          <PanelHeaderDivider />
          <Button
            tooltip="Edit connection"
            variant="ghost"
            size="icon"
            disabled={isFetching}
            onClick={() => setEdit(true)}
          >
            <EditIcon />
          </Button>
          <ConnectionDeleteButton
            connectionName={connectionName}
            isSync={isFetching}
            deleteActiveConnection={deleteActiveConnection}
            saveCopy={onConnectionExport}
          />
        </PanelHeaderActions>
      </PanelHeader>
      <PanelContent className="@container">
        <InfoBar className="hidden @sm:flex">
          <InfoItem className="shrink-0">
            <InfoItemIcon>
              <GlobeIcon />
            </InfoItemIcon>
            <InfoItemContent>
              <InfoItemLabel>Query Language</InfoItemLabel>
              <InfoItemValue>{t("query-language")}</InfoItemValue>
            </InfoItemContent>
          </InfoItem>
          <InfoItem className="min-w-0">
            <InfoItemIcon>
              <LinkIcon />
            </InfoItemIcon>

            <InfoItemContent className="min-w-0">
              <InfoItemLabel>Database URL</InfoItemLabel>
              <InfoItemValue className="line-clamp-2 break-all" title={dbUrl}>
                {dbUrl}
              </InfoItemValue>
            </InfoItemContent>
          </InfoItem>
        </InfoBar>
        <InfoBar className="hidden @sm:flex">
          <VertexCounts />
          <EdgeCounts />
          <InfoItem>
            <InfoItemIcon>
              <Spinner loading={isFetching}>
                <ClockIcon />
              </Spinner>
            </InfoItemIcon>
            <InfoItemContent>
              <InfoItemLabel>Last Synchronization</InfoItemLabel>
              <LastSyncInfo />
            </InfoItemContent>
          </InfoItem>
        </InfoBar>
        <NotInProduction featureFlag={showDebugActionsAtom}>
          <DebugActions />
        </NotInProduction>
        <MainContentLayout connection={connection} />
        <Dialog open={edit} onOpenChange={setEdit}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Update connection</DialogTitle>
              <DialogDescription>
                Update the connection details for {connectionName}.
              </DialogDescription>
            </DialogHeader>
            <CreateConnection
              onClose={() => setEdit(false)}
              existingConnection={connection}
            />
          </DialogContent>
        </Dialog>
      </PanelContent>
    </Panel>
  );
}

/*
 * DEV NOTE:
 * Props required to prevent React Compiler memoization issues with query subscriptions.
 */

/** Shows the vertex list, loading, or error state. */
function MainContentLayout(_props: { connection: SavedConnection }) {
  const { isFetching, schemaDiscoveryQuery, refreshSchema } = useSchemaSync();
  const hasSchema = useHasActiveSchema();
  const cancel = useCancelSchemaSync();

  if (isFetching) {
    return (
      <PanelEmptyState
        variant="info"
        icon={<SyncIcon className="animate-spin" />}
        title="Synchronizing..."
        subtitle="The connection is being synchronized."
        className="p-6"
        onAction={() => void cancel()}
        actionLabel="Cancel Sync"
      />
    );
  }

  // Only show error for main schema discovery here, edge connections are secondary
  if (schemaDiscoveryQuery.error) {
    return (
      <PanelError
        error={schemaDiscoveryQuery.error}
        onRetry={() => void refreshSchema()}
        className="p-6"
      />
    );
  }

  if (!hasSchema) {
    return (
      <PanelEmptyState
        variant="info"
        icon={<SyncIcon />}
        title="No Schema Available"
        subtitle="Synchronize the connection to explore the data."
        onAction={() => void refreshSchema()}
        actionLabel="Synchronize"
        className="p-6"
      />
    );
  }

  return <ConnectionData />;
}

function LastSyncInfo() {
  const t = useTranslations();
  const {
    schemaDiscoveryQuery,
    edgeDiscoveryQuery,
    refreshSchema,
    isFetching,
  } = useSchemaSync();
  const schema = useMaybeActiveSchema();

  if (isFetching) {
    return <InfoItemValue>Synchronizing...</InfoItemValue>;
  }

  if (schemaDiscoveryQuery.error || schema?.lastSyncFail) {
    return (
      <InfoItemValue className="inline">
        <span>Synchronization Failed </span>
        <LinkButton onClick={() => void refreshSchema()}>Retry</LinkButton>
      </InfoItemValue>
    );
  }

  if (edgeDiscoveryQuery.error || schema?.lastEdgeConnectionSyncFail) {
    return (
      <InfoItemValue className="inline">
        <span>{t("edge-connection")} Discovery Failed </span>
        <LinkButton onClick={() => void refreshSchema()}>Retry</LinkButton>
      </InfoItemValue>
    );
  }

  const lastSyncUpdate = schema?.lastUpdate;
  if (!lastSyncUpdate) {
    return (
      <InfoItemValue className="inline">
        <Chip variant="warning">Not Synchronized</Chip>{" "}
        <LinkButton onClick={() => void refreshSchema()}>
          Synchronize
        </LinkButton>
      </InfoItemValue>
    );
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <InfoItemValue className="inline">
          <span>{formatRelativeDate(lastSyncUpdate)} </span>
          <LinkButton onClick={() => void refreshSchema()}>Refresh</LinkButton>
        </InfoItemValue>
      </TooltipTrigger>
      <TooltipContent>{formatDate(lastSyncUpdate)}</TooltipContent>
    </Tooltip>
  );
}

function VertexCounts() {
  const { totalNodes } = useEntitiesCounts();
  const t = useTranslations();

  const humanReadable =
    totalNodes == null ? LABELS.MISSING_VALUE : toHumanString(totalNodes);

  return (
    <InfoItem>
      <InfoItemIcon>
        <GraphIcon />
      </InfoItemIcon>
      <InfoItemContent>
        <InfoItemLabel>{t("nodes")}</InfoItemLabel>
        <InfoItemValue>{humanReadable}</InfoItemValue>
      </InfoItemContent>
    </InfoItem>
  );
}

function EdgeCounts() {
  const { totalEdges } = useEntitiesCounts();
  const t = useTranslations();

  const humanReadable =
    totalEdges == null ? LABELS.MISSING_VALUE : toHumanString(totalEdges);

  return (
    <InfoItem>
      <InfoItemIcon>
        <EdgeIcon />
      </InfoItemIcon>
      <InfoItemContent>
        <InfoItemLabel>{t("edges")}</InfoItemLabel>
        <InfoItemValue>{humanReadable}</InfoItemValue>
      </InfoItemContent>
    </InfoItem>
  );
}

function DebugActions() {
  const setActiveSchema = useSetAtom(activeSchemaSelector);
  const queryClient = useQueryClient();

  const deleteSchema = () => {
    logger.log("Deleting schema");
    setActiveSchema(RESET);
    queryClient.removeQueries({
      queryKey: ["schema"],
    });
  };
  const resetSchemaLastUpdated = () => {
    logger.log("Resetting schema last updated");
    setActiveSchema(prevSchema => {
      if (!prevSchema) {
        return prevSchema;
      }
      return {
        ...prevSchema,
        lastUpdate: undefined,
      };
    });
  };
  const setSchemaSyncFailed = () => {
    logger.log("Setting last schema sync failed");
    setActiveSchema(prevSchema => {
      if (!prevSchema) {
        return prevSchema;
      }
      return {
        ...prevSchema,
        lastSyncFail: true,
      };
    });
  };
  const resetEdgeConnections = () => {
    logger.log("Resetting edge connections");
    setActiveSchema(prev => {
      if (!prev) {
        return prev;
      }

      return {
        ...prev,
        edgeConnections: undefined,
      };
    });
  };
  const setEdgeConnectionFail = () => {
    logger.log("Setting edge connections failure");
    setActiveSchema(prev => {
      if (!prev) {
        return prev;
      }

      return {
        ...prev,
        lastEdgeConnectionSyncFail: true,
      };
    });
  };
  const resetVertexTotals = () => {
    logger.log("Setting vertex totals to undefined");
    setActiveSchema(prevSchema => {
      if (!prevSchema) {
        return prevSchema;
      }

      return {
        ...prevSchema,
        vertices: prevSchema.vertices.map(vertex => ({
          ...vertex,
          total: undefined,
        })),
      };
    });
  };
  const resetAllTotals = () => {
    logger.log("Setting vertex totals to undefined");
    setActiveSchema(prev => {
      if (!prev) {
        return prev;
      }

      return {
        ...prev,
        vertices: prev.vertices.map(vertex => ({
          ...vertex,
          total: undefined,
        })),
        edges: prev.edges.map(edge => ({
          ...edge,
          total: undefined,
        })),
        totalEdges: undefined,
        totalVertices: undefined,
      };
    });
  };

  return (
    <InfoBar>
      <InfoItem>
        <InfoItemIcon>
          <HammerIcon />
        </InfoItemIcon>
        <InfoItemContent>
          <InfoItemLabel>Debug Actions</InfoItemLabel>
          <InfoItemValue className="flex flex-wrap gap-2">
            <Button onClick={() => deleteSchema()}>Delete Schema</Button>
            <Button onClick={() => resetSchemaLastUpdated()}>
              Reset Last Updated
            </Button>
            <Button onClick={() => setSchemaSyncFailed()}>
              Last Sync Failed
            </Button>
            <Button onClick={() => resetEdgeConnections()}>
              Reset Edge Connections
            </Button>
            <Button onClick={() => setEdgeConnectionFail()}>
              Edge Connections Failed
            </Button>
            <Button onClick={() => resetVertexTotals()}>
              Reset Vertex Totals
            </Button>
            <Button onClick={() => resetAllTotals()}>Reset All Totals</Button>
            <Button onClick={() => debugForcePersistenceFailure("quota")}>
              Force Save Failure (Out of Storage)
            </Button>
            <Button onClick={() => debugForcePersistenceFailure("access")}>
              Force Save Failure (Storage Blocked)
            </Button>
            <Button onClick={() => debugResetPersistenceStatus()}>
              Reset Save Status
            </Button>
          </InfoItemValue>
        </InfoItemContent>
      </InfoItem>
    </InfoBar>
  );
}

export default ConnectionDetail;
