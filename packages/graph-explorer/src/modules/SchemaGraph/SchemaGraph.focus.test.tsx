// @vitest-environment happy-dom
import type cytoscape from "cytoscape";

import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vite-plus/test";

import { TooltipProvider } from "@/components";
import { GraphProvider } from "@/components/Graph";
import { stubBadgeLayer } from "@/components/Graph/canvas/testing";
import {
  createEdgeConnectionId,
  createEdgeType,
  createVertexType,
  type EdgeConnection,
  getAppStore,
} from "@/core";
import { createQueryClient } from "@/core/queryClient";
import { defaultSchemaViewLayout } from "@/core/StateProvider/schemaViewLayoutDefaults";
import {
  createRandomEdgeTypeConfig,
  createRandomVertexTypeConfig,
  DbState,
  TestProvider,
} from "@/utils/testing";

import SchemaGraph from "./SchemaGraph";

const instances = vi.hoisted((): cytoscape.Core[] => []);

// Cytoscape's renderer needs a 2D canvas context, which happy-dom doesn't have, so each instance runs headless with a stand-in badge layer.
vi.mock("cytoscape", async importOriginal => {
  const actual = await importOriginal<{ default: typeof cytoscape }>();
  const build = (options: cytoscape.CytoscapeOptions | string) => {
    if (typeof options === "string") {
      return;
    }
    const cy = actual.default({
      ...options,
      container: undefined,
      headless: true,
      styleEnabled: true,
    });
    stubBadgeLayer(cy);
    instances.push(cy);
    return cy;
  };
  return { default: Object.assign(build, actual.default) };
});

vi.mock("@/components/Graph/layout/layoutTransport", () => ({
  createWorkerTransport: () => ({ post: () => {}, terminate: () => {} }),
}));

const VERTEX_TYPES = ["A", "B", "C", "D", "E"] as const;
type VertexName = (typeof VERTEX_TYPES)[number];

/** The edge connections A → B → C → D → E, named by their two ends. */
const CONNECTIONS = {
  AB: connection("A", "B"),
  BC: connection("B", "C"),
  CD: connection("C", "D"),
  DE: connection("D", "E"),
};
type ConnectionName = keyof typeof CONNECTIONS;
const CONNECTION_NAMES: ConnectionName[] = ["AB", "BC", "CD", "DE"];

function connection(source: VertexName, target: VertexName): EdgeConnection {
  return {
    sourceVertexType: createVertexType(source),
    edgeType: createEdgeType("next"),
    targetVertexType: createVertexType(target),
  };
}

async function renderSchemaView(configure: (state: DbState) => void) {
  const state = new DbState().withSchemaViewLayout({
    ...defaultSchemaViewLayout,
    activeSidebarItem: "details",
  });
  state.activeSchema = {
    vertices: VERTEX_TYPES.map(type => ({
      ...createRandomVertexTypeConfig(),
      type: createVertexType(type),
      hidden: false,
    })),
    edges: [
      {
        ...createRandomEdgeTypeConfig(),
        type: createEdgeType("next"),
      },
    ],
    edgeConnections: Object.values(CONNECTIONS),
  };
  configure(state);
  const store = getAppStore();
  state.applyTo(store);
  const before = instances.length;

  render(
    <TestProvider client={createQueryClient()} store={store}>
      <TooltipProvider>
        <GraphProvider>
          <SchemaGraph />
        </GraphProvider>
      </TooltipProvider>
    </TestProvider>,
  );
  await vi.waitFor(() => expect(instances.length).toBeGreaterThan(before));
  const cy = instances.at(-1);
  if (!cy) {
    throw new Error("The Schema View did not create a canvas.");
  }

  const connectionName = new Map<string, ConnectionName>(
    CONNECTION_NAMES.map(name => [
      createEdgeConnectionId(CONNECTIONS[name]),
      name,
    ]),
  );

  return {
    /** The vertex types and edge connections the canvas shows faded, by name. */
    faded() {
      return {
        vertexTypes: cy.nodes(".out-of-focus").map(n => n.id()),
        edgeConnections: cy
          .edges(".out-of-focus")
          .map(e => connectionName.get(e.id())),
      };
    },
    /** Selects one element on the canvas, as a click does. */
    async select(id: string) {
      act(() => {
        cy.elements().unselect();
        cy.$id(id).select();
      });
      // The canvas reports a selection on the next task.
      await act(() => new Promise(resolve => setTimeout(resolve, 10)));
    },
    hover(name: VertexName) {
      act(() => {
        cy.$id(name).emit("mouseover");
      });
    },
  };
}

const nothingFaded = { vertexTypes: [], edgeConnections: [] };
const aFocused = {
  vertexTypes: ["C", "D", "E"],
  edgeConnections: ["BC", "CD", "DE"],
};

function focusButton() {
  return screen.getByRole("button", { name: "Focus" });
}

describe("Schema View focus", () => {
  test("fades nothing for a selection with the mode off", async () => {
    const view = await renderSchemaView(state => state.withFocusMode("off"));

    await view.select("A");

    expect(view.faded()).toStrictEqual(nothingFaded);
  });

  test("fades what lies outside the selected vertex type's neighborhood on select", async () => {
    const view = await renderSchemaView(state => state.withFocusMode("select"));

    await view.select("A");

    expect(view.faded()).toStrictEqual(aFocused);
  });

  test("keeps 2 hops at depth 2", async () => {
    const view = await renderSchemaView(state =>
      state.withFocusMode("select").withFocusDepth(2),
    );

    await view.select("A");

    expect(view.faded()).toStrictEqual({
      vertexTypes: ["D", "E"],
      edgeConnections: ["CD", "DE"],
    });
  });

  test("keeps only a selected edge connection and its two ends at depth 1", async () => {
    const view = await renderSchemaView(state => state.withFocusMode("select"));

    await view.select(createEdgeConnectionId(CONNECTIONS.BC));

    expect(view.faded()).toStrictEqual({
      vertexTypes: ["A", "D", "E"],
      edgeConnections: ["AB", "CD", "DE"],
    });
  });

  test("fades around a resting hover on hover", async () => {
    const view = await renderSchemaView(state => state.withFocusMode("hover"));

    view.hover("E");

    await vi.waitFor(() =>
      expect(view.faded()).toStrictEqual({
        vertexTypes: ["A", "B", "C"],
        edgeConnections: ["AB", "BC", "CD"],
      }),
    );
  });

  describe("the Focus button", () => {
    test("holds focus on a vertex type with the mode off, and lets go when pressed again", async () => {
      const user = userEvent.setup();
      const view = await renderSchemaView(state => state.withFocusMode("off"));
      await view.select("A");

      await user.click(focusButton());
      const pinned = {
        pressed: focusButton().getAttribute("aria-pressed"),
        faded: view.faded(),
      };
      await user.click(focusButton());

      expect({
        pinned,
        released: {
          pressed: focusButton().getAttribute("aria-pressed"),
          faded: view.faded(),
        },
      }).toStrictEqual({
        pinned: { pressed: "true", faded: aFocused },
        released: { pressed: "false", faded: nothingFaded },
      });
    });

    test("holds focus on an edge connection and its two ends", async () => {
      const user = userEvent.setup();
      const view = await renderSchemaView(state => state.withFocusMode("off"));
      await view.select(createEdgeConnectionId(CONNECTIONS.BC));

      await user.click(focusButton());

      expect(view.faded()).toStrictEqual({
        vertexTypes: ["A", "D", "E"],
        edgeConnections: ["AB", "CD", "DE"],
      });
    });

    test("lets go when the details show a different item", async () => {
      const user = userEvent.setup();
      const view = await renderSchemaView(state => state.withFocusMode("off"));
      await view.select("A");
      await user.click(focusButton());

      await view.select(createEdgeConnectionId(CONNECTIONS.DE));

      expect({
        pressed: focusButton().getAttribute("aria-pressed"),
        faded: view.faded(),
      }).toStrictEqual({ pressed: "false", faded: nothingFaded });
    });
  });
});
