import type { PropsWithChildren } from "react";

import { ArrowRightIcon, DatabaseIcon } from "lucide-react";

import {
  EmptyState,
  EmptyStateActions,
  EmptyStateContent,
  EmptyStateDescription,
  EmptyStateIcon,
  EmptyStateTitle,
  NavButton,
  Panel,
  PanelContent,
  PanelEmptyState,
  PanelError,
  PanelGroup,
  PanelHeader,
  PanelTitle,
  SyncIcon,
} from "@/components";
import { useActiveSavedConnection } from "@/connections";
import { useHasActiveSchema, useMaybeActiveSchema } from "@/core";
import { useTranslations } from "@/hooks";
import { useCancelSchemaSync, useSchemaSync } from "@/hooks/useSchemaSync";

interface SchemaDiscoveryBoundaryProps extends PropsWithChildren {
  /** When true, also waits for edge connections to be discovered. */
  requireEdgeConnections?: boolean;
}

/**
 * Renders loading, error, or no-schema states for schema discovery.
 * Renders children when a schema has been successfully synced.
 * When requireEdgeConnections is true, also gates on edge connection discovery.
 */
export function SchemaDiscoveryBoundary({
  children,
  requireEdgeConnections = false,
}: SchemaDiscoveryBoundaryProps) {
  const savedConnection = useActiveSavedConnection();
  // Must precede useSchemaSync(): its mount fetch can write the schema
  // synchronously, and these readers only observe writes that land after they
  // subscribe, which React does in hook declaration order.
  const hasSchema = useHasActiveSchema();
  const schema = useMaybeActiveSchema();
  const {
    schemaDiscoveryQuery,
    edgeDiscoveryQuery,
    refreshSchema,
    isFetching,
    lastSyncFailed,
  } = useSchemaSync();
  const cancel = useCancelSchemaSync();
  const t = useTranslations();

  // 0. If no connection is configured, show no-connection state
  if (!savedConnection) {
    return (
      <Layout>
        <EmptyState className="p-6">
          <EmptyStateIcon>
            <DatabaseIcon />
          </EmptyStateIcon>
          <EmptyStateContent>
            <EmptyStateTitle>No Connection</EmptyStateTitle>
            <EmptyStateDescription>
              Add a connection to start exploring your graph data.
            </EmptyStateDescription>
            <EmptyStateActions>
              <NavButton to="/connections" variant="primary">
                Go to Connections <ArrowRightIcon />
              </NavButton>
            </EmptyStateActions>
          </EmptyStateContent>
        </EmptyState>
      </Layout>
    );
  }

  // 1. If loading/fetching, show loading state
  if (isFetching) {
    return (
      <Layout>
        <PanelEmptyState
          variant="info"
          icon={<SyncIcon className="animate-spin" />}
          title="Synchronizing…"
          subtitle="The connection is being synchronized."
          className="p-6"
          onAction={() => void cancel()}
          actionLabel="Cancel Sync"
        />
      </Layout>
    );
  }

  // 2. If data exists, render children
  const hasRequiredData = requireEdgeConnections
    ? hasSchema && schema?.edgeConnections != null
    : hasSchema;

  if (hasRequiredData) {
    return children;
  }

  // 3. If the last sync failed, show error state. An edge discovery error
  // carries details the persisted schema failure does not, so it comes first.
  const edgeError = requireEdgeConnections ? edgeDiscoveryQuery.error : null;
  if (schemaDiscoveryQuery.error || (lastSyncFailed && !edgeError)) {
    return (
      <Layout>
        <SyncFailed
          error={schemaDiscoveryQuery.error}
          onRetry={() => void refreshSchema()}
        />
      </Layout>
    );
  }

  if (edgeError) {
    return (
      <Layout>
        <PanelError
          error={edgeError}
          onRetry={() => void edgeDiscoveryQuery.refetch()}
        />
      </Layout>
    );
  }

  // 4. Edge connections not yet discovered
  if (requireEdgeConnections && hasSchema) {
    return (
      <Layout>
        <PanelEmptyState
          variant="info"
          icon={<SyncIcon />}
          title={`No ${t("edge-connections")} Available`}
          subtitle={`Synchronize ${t("edge-connections").toLocaleLowerCase()} to explore the schema.`}
          onAction={() => void refreshSchema()}
          actionLabel="Synchronize"
          className="p-6"
        />
      </Layout>
    );
  }

  // 5. No schema available
  return (
    <Layout>
      <PanelEmptyState
        variant="info"
        icon={<SyncIcon />}
        title="No Schema Available"
        subtitle="Synchronize the connection to explore the data."
        onAction={() => void refreshSchema()}
        actionLabel="Synchronize"
        className="p-6"
      />
    </Layout>
  );
}

/**
 * Shows the sync error, or, after a reload, that the last sync failed. The
 * error itself is not persisted, so only the failure survives a reload.
 */
export function SyncFailed({
  error,
  onRetry,
  className,
}: {
  error: Error | null;
  onRetry: () => void;
  className?: string;
}) {
  if (error) {
    return <PanelError error={error} onRetry={onRetry} className={className} />;
  }
  return (
    <PanelEmptyState
      variant="error"
      icon={<SyncIcon />}
      title="Synchronization Failed"
      subtitle="The last synchronization of the connection failed."
      onAction={onRetry}
      actionLabel="Retry"
      className={className ?? "p-6"}
    />
  );
}

function Layout({ children }: PropsWithChildren) {
  return (
    <PanelGroup>
      <Panel className="flex-1">
        <PanelHeader>
          <PanelTitle>Schema Sync</PanelTitle>
        </PanelHeader>
        <PanelContent>{children}</PanelContent>
      </Panel>
    </PanelGroup>
  );
}
