import type { ConnectionId, SavedConnection } from "@/connections";

// Deep import: the `@/connections` barrel re-exports modules that import
// this file, so importing the transform through it forms a cycle in which
// `transformSavedConnections` is still undefined when the `configuration`
// atom below is defined.
// oxlint-disable-next-line no-restricted-imports -- importing through the barrel forms the cycle the comment above describes
import { transformSavedConnections } from "@/connections/legacyConnection";

import type { EdgeType, VertexType } from "../entities";
import type { GraphSessionStorageModel } from "./graphSession/storage";
import type { EdgeStyleStorage, VertexStyleStorage } from "./graphStyles";
import type { SchemaStorageModel } from "./schema";

import {
  DEFAULT_FOCUS_DEPTH,
  DEFAULT_FOCUS_MODE,
  type FocusDepth,
  type FocusMode,
  storedFocusDepthSchema,
  storedFocusModeSchema,
} from "../focusMode";
import { storedPositiveWholeNumberSchema } from "../positiveWholeNumber";
import { createActiveConnectionIdAtom } from "./activeConnectionStorage";
import { atomWithLocalForage, reconcileMapByKey } from "./atomWithLocalForage";
import { transformEdgeStyles } from "./edgeStylesTransform";
import {
  defaultGraphViewLayout,
  graphViewLayoutCodec,
} from "./graphViewLayoutDefaults";
import { runUserLayoutMigration } from "./migrateUserLayout";
import { runUserStylingMigration } from "./migrateUserStyling";
import { loadPersistedAtoms } from "./persistedAtomRegistry";
import { PersistedStateLoadError } from "./PersistedStateLoadError";
import {
  defaultSchemaViewLayout,
  schemaViewLayoutCodec,
} from "./schemaViewLayoutDefaults";
import { createSessionScopedAtom } from "./sessionScopedStorage";
import { transformVertexStyles } from "./vertexStylesTransform";

/**
 * The persisted atoms: Jotai atoms whose values live in IndexedDB (via
 * localForage) or, for per-tab state, in sessionStorage.
 *
 * Each atom is defined synchronously and holds no value until
 * `loadPersistedState()` loads it. The app awaits that once before its first
 * render, so reads and writes stay synchronous and no component ever sees a
 * default before the stored value. Every persisted atom is defined here so
 * one call loads them all, in parallel. See ADR
 * `explicit-persisted-state-bootstrap`.
 */

/**
 * Loads every persisted atom from storage. The app awaits this once, before it
 * renders, so no component ever sees a default before the stored value.
 *
 * Migrations run first so the atoms read the migrated data. Each migration
 * owns its own failure reporting (surfacing through the persistence-status
 * store), so they never throw. A storage failure rejects with
 * `PersistedStateLoadError`.
 */
export async function loadPersistedState(): Promise<void> {
  await Promise.all([runUserStylingMigration(), runUserLayoutMigration()]);
  try {
    await loadPersistedAtoms();
  } catch (error) {
    throw new PersistedStateLoadError(error);
  }
}

export const activeConnectionIdAtom = createActiveConnectionIdAtom();

export const savedConnectionsAtom = atomWithLocalForage<
  Map<ConnectionId, SavedConnection>
>("configuration", new Map(), {
  reconcile: reconcileMapByKey,
  transform: transformSavedConnections,
});

/** All the stored schemas */
export const schemaAtom = atomWithLocalForage(
  "schema",
  new Map<string, SchemaStorageModel>(),
  { reconcile: reconcileMapByKey },
);

/** User-defined vertex style overrides, keyed by type. */
export const userVertexStylesAtom = atomWithLocalForage(
  "user-vertex-styles",
  new Map<VertexType, VertexStyleStorage>(),
  { reconcile: reconcileMapByKey, transform: transformVertexStyles },
);

/** User-defined edge style overrides, keyed by type. */
export const userEdgeStylesAtom = atomWithLocalForage(
  "user-edge-styles",
  new Map<EdgeType, EdgeStyleStorage>(),
  { reconcile: reconcileMapByKey, transform: transformEdgeStyles },
);

// View Layout is per-tab: each tab keeps its own sidebar/toggle state in
// sessionStorage, with a shared localForage breadcrumb seeding a fresh tab.
export const graphViewLayoutAtom = createSessionScopedAtom({
  key: "graph-view-layout",
  defaultValue: defaultGraphViewLayout,
  codec: graphViewLayoutCodec,
});

export const schemaViewLayoutAtom = createSessionScopedAtom({
  key: "schema-view-layout",
  defaultValue: defaultSchemaViewLayout,
  codec: schemaViewLayoutCodec,
});

/** Stores the graph session data for each connection. */
export const allGraphSessionsAtom = atomWithLocalForage<
  Map<ConnectionId, GraphSessionStorageModel>
>("graph-sessions", new Map(), { reconcile: reconcileMapByKey });

/*
 * General App Settings
 */

/** Shows debug actions in various places around the app. */
export const showDebugActionsAtom = atomWithLocalForage<boolean>(
  "showDebugActions",
  false,
);

/** Enables logging of generated database queries on the proxy server. */
export const allowLoggingDbQueryAtom = atomWithLocalForage<boolean>(
  "allowLoggingDbQuery",
  false,
);

/** Setting that enables/disables the default limit for neighbor expansion. */
export const defaultNeighborExpansionLimitEnabledAtom =
  atomWithLocalForage<boolean>("defaultNeighborExpansionLimitEnabled", true);

const DEFAULT_NEIGHBOR_EXPANSION_LIMIT = 10;

/**
 * Setting that defines the default limit for neighbor expansion. A stored
 * value that is not a whole number greater than 0 reads as the default.
 */
export const defaultNeighborExpansionLimitAtom = atomWithLocalForage<number>(
  "defaultNeighborExpansionLimit",
  DEFAULT_NEIGHBOR_EXPANSION_LIMIT,
  {
    transform: limit =>
      storedPositiveWholeNumberSchema.parse(limit) ??
      DEFAULT_NEIGHBOR_EXPANSION_LIMIT,
  },
);

/**
 * What makes a vertex or edge the focus target in the Graph View and the
 * Schema View. A stored value that is not a focus mode reads as `"off"`.
 */
export const focusModeAtom = atomWithLocalForage<FocusMode>(
  "focusMode",
  DEFAULT_FOCUS_MODE,
  { transform: mode => storedFocusModeSchema.parse(mode) },
);

/**
 * How many hops from the focus target stay in focus. A stored value that is
 * not 1, 2, or 3 reads as 1.
 */
export const focusDepthAtom = atomWithLocalForage<FocusDepth>(
  "focusDepth",
  DEFAULT_FOCUS_DEPTH,
  { transform: depth => storedFocusDepthSchema.parse(depth) },
);

/** Enables verbose diagnostic logging to the browser console. */
export const diagnosticLoggingAtom = atomWithLocalForage<boolean>(
  "diagnosticLogging",
  false,
);
