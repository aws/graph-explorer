// @vitest-environment happy-dom

import { waitFor } from "@testing-library/react";
import { useAtomValue } from "jotai";
import { act } from "react";
import { expect, test } from "vite-plus/test";

import { activeConnectionIdStorageAtom } from "@/core/StateProvider/activeConnectionStorage";
import { nodesAtom, toNodeMap } from "@/core/StateProvider/nodes";
import {
  activeConnectionIdAtom,
  allGraphSessionsAtom,
  savedConnectionsAtom,
  schemaAtom,
} from "@/core/StateProvider/storageAtoms";
import {
  createRandomSavedConnection,
  createRandomSchema,
  createRandomVertex,
  DbState,
  renderHookWithJotai,
} from "@/utils/testing";

import {
  useDeleteActiveConnection,
  useDeleteConnection,
} from "./useDeleteConnection";

test("should delete the active configuration", async () => {
  const connection1 = createRandomSavedConnection();

  const { result } = renderHookWithJotai(
    () => {
      const callback = useDeleteActiveConnection();
      const allConnections = useAtomValue(savedConnectionsAtom);
      const activeConnectionId = useAtomValue(activeConnectionIdAtom);

      return { callback, allConnections, activeConnectionId };
    },
    store => {
      store.set(activeConnectionIdStorageAtom, connection1.id);
      store.set(savedConnectionsAtom, new Map([[connection1.id, connection1]]));
    },
  );

  act(() => result.current.callback());

  await waitFor(() => {
    expect(result.current.activeConnectionId).toBeNull();
    expect(result.current.allConnections.size).toBe(0);
  });
});

test("should delete the active schema", async () => {
  const connection1 = createRandomSavedConnection();
  const schema1 = createRandomSchema();

  const { result } = renderHookWithJotai(
    () => {
      const callback = useDeleteActiveConnection();
      const allSchemas = useAtomValue(schemaAtom);

      return { callback, allSchemas };
    },
    store => {
      store.set(activeConnectionIdStorageAtom, connection1.id);
      store.set(savedConnectionsAtom, new Map([[connection1.id, connection1]]));
      store.set(schemaAtom, new Map([[connection1.id, schema1]]));
    },
  );

  act(() => result.current.callback());

  await waitFor(() => {
    expect(result.current.allSchemas.size).toBe(0);
  });
});

test("should delete the graph session for the active connection", async () => {
  const dbState = new DbState();
  dbState.addVertexToGraph(createRandomVertex());

  const { result } = renderHookWithJotai(
    () => {
      const callback = useDeleteActiveConnection();
      const allGraphs = useAtomValue(allGraphSessionsAtom);

      return { callback, allGraphs };
    },
    store => {
      dbState.applyTo(store);
    },
  );

  act(() => result.current.callback());

  await waitFor(() => {
    expect(result.current.allGraphs.size).toBe(0);
  });
});

test("should clear the canvas when deleting the active connection", async () => {
  const dbState = new DbState();
  dbState.addVertexToGraph(createRandomVertex());

  const { result } = renderHookWithJotai(
    () => {
      const callback = useDeleteActiveConnection();
      const nodes = useAtomValue(nodesAtom);

      return { callback, nodes };
    },
    store => {
      dbState.applyTo(store);
    },
  );

  act(() => result.current.callback());

  await waitFor(() => {
    expect(result.current.nodes).toStrictEqual(new Map());
  });
});

test("should keep the canvas when deleting an inactive connection", () => {
  const dbState = new DbState();
  const vertex = createRandomVertex();
  dbState.addVertexToGraph(vertex);
  const inactiveConnection = createRandomSavedConnection();
  dbState.addInactiveConnection(inactiveConnection);

  const { result } = renderHookWithJotai(
    () => {
      const callback = useDeleteConnection();
      const nodes = useAtomValue(nodesAtom);
      const activeConnectionId = useAtomValue(activeConnectionIdAtom);

      return { callback, nodes, activeConnectionId };
    },
    store => {
      dbState.applyTo(store);
    },
  );

  act(() => result.current.callback(inactiveConnection.id));

  expect(result.current.activeConnectionId).toBe(dbState.activeConnection.id);
  expect(result.current.nodes).toStrictEqual(toNodeMap([vertex]));
});
