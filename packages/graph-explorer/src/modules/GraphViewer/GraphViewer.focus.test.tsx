// @vitest-environment happy-dom
import type cytoscape from "cytoscape";

import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vite-plus/test";

import { TooltipProvider } from "@/components";
import { stubBadgeLayer } from "@/components/Graph/canvas/testing";
import { readMinimapGraph } from "@/components/Graph/minimap/minimapGraph";
import {
  type AppStore,
  createRenderedEdgeId,
  createRenderedVertexId,
  type EdgeId,
  edgesSelectedIdsAtom,
  getAppStore,
  nodesSelectedIdsAtom,
  type VertexId,
} from "@/core";
import { createQueryClient } from "@/core/queryClient";
import { nodesOutOfFocusIdsAtom } from "@/core/StateProvider/nodes";
import EntityDetails from "@/modules/EntityDetails";
import {
  createTestableEdge,
  createTestableVertex,
  DbState,
  TestProvider,
} from "@/utils/testing";

import GraphViewer from "./GraphViewer";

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

/** a → b → c → d → e. */
function createChain() {
  const [a, b, c, d, e] = Array.from({ length: 5 }, createTestableVertex);
  const ab = createTestableEdge().withSource(a).withTarget(b);
  const bc = createTestableEdge().withSource(b).withTarget(c);
  const cd = createTestableEdge().withSource(c).withTarget(d);
  const de = createTestableEdge().withSource(d).withTarget(e);
  return { vertices: { a, b, c, d, e }, edges: { ab, bc, cd, de } };
}

const VERTEX_NAMES = ["a", "b", "c", "d", "e"] as const;
const EDGE_NAMES = ["ab", "bc", "cd", "de"] as const;
type VertexName = (typeof VERTEX_NAMES)[number];
type EdgeName = (typeof EDGE_NAMES)[number];

async function renderGraphView(configure: (state: DbState) => void) {
  const chain = createChain();
  const state = new DbState();
  for (const edge of Object.values(chain.edges)) {
    state.addTestableEdgeToGraph(edge);
  }
  configure(state);
  const store: AppStore = getAppStore();
  state.applyTo(store);
  const before = instances.length;

  render(
    <TestProvider client={createQueryClient()} store={store}>
      <TooltipProvider>
        <GraphViewer />
        <EntityDetails />
      </TooltipProvider>
    </TestProvider>,
  );
  await vi.waitFor(() => expect(instances.length).toBeGreaterThan(before));
  const cy = instances.at(-1);
  if (!cy) {
    throw new Error("The Graph View did not create a canvas.");
  }

  const vertexName = new Map<string, VertexName>(
    VERTEX_NAMES.map(name => [
      createRenderedVertexId(chain.vertices[name].id),
      name,
    ]),
  );
  const edgeName = new Map<string, EdgeName>(
    EDGE_NAMES.map(name => [createRenderedEdgeId(chain.edges[name].id), name]),
  );

  return {
    cy,
    /** The vertices and edges the canvas shows faded, by name. */
    faded() {
      return {
        vertices: cy.nodes(".out-of-focus").map(n => vertexName.get(n.id())),
        edges: cy.edges(".out-of-focus").map(e => edgeName.get(e.id())),
      };
    },
    select({
      vertices = [],
      edges = [],
    }: {
      vertices?: VertexName[];
      edges?: EdgeName[];
    }) {
      act(() => {
        store.set(
          nodesSelectedIdsAtom,
          new Set<VertexId>(vertices.map(name => chain.vertices[name].id)),
        );
        store.set(
          edgesSelectedIdsAtom,
          new Set<EdgeId>(edges.map(name => chain.edges[name].id)),
        );
      });
    },
    /** Fades the vertices as a Table View filter does. */
    filterTable(vertices: VertexName[]) {
      act(() => {
        store.set(
          nodesOutOfFocusIdsAtom,
          new Set<VertexId>(vertices.map(name => chain.vertices[name].id)),
        );
      });
    },
    hover(name: VertexName) {
      act(() => {
        cy.$id(createRenderedVertexId(chain.vertices[name].id)).emit(
          "mouseover",
        );
      });
    },
  };
}

const nothingFaded = { vertices: [], edges: [] };

function focusButton() {
  return screen.getByRole("button", { name: "Focus" });
}

describe("Graph View focus", () => {
  test("fades nothing for a selection with the mode off", async () => {
    const view = await renderGraphView(state => state.withFocusMode("off"));

    view.select({ vertices: ["a"] });

    expect(view.faded()).toStrictEqual(nothingFaded);
  });

  test("fades what lies outside the selection's neighborhood on select", async () => {
    const view = await renderGraphView(state =>
      state.withFocusMode("select").withFocusDepth(2),
    );

    view.select({ vertices: ["a"] });

    expect(view.faded()).toStrictEqual({
      vertices: ["d", "e"],
      edges: ["cd", "de"],
    });
  });

  test("fades around a resting hover on hover", async () => {
    const view = await renderGraphView(state => state.withFocusMode("hover"));

    view.hover("e");

    await vi.waitFor(() =>
      expect(view.faded()).toStrictEqual({
        vertices: ["a", "b", "c"],
        edges: ["ab", "bc", "cd"],
      }),
    );
  });

  test("keeps the selection's focus while the pointer passes over another vertex", async () => {
    const view = await renderGraphView(state =>
      state.withFocusMode("select-and-hover"),
    );
    view.select({ vertices: ["a"] });
    const selected = view.faded();

    view.hover("e");

    expect({ selected, passing: view.faded() }).toStrictEqual({
      selected: { vertices: ["c", "d", "e"], edges: ["bc", "cd", "de"] },
      passing: { vertices: ["c", "d", "e"], edges: ["bc", "cd", "de"] },
    });
  });

  describe("beside a Table View filter", () => {
    test("still fades the vertices the table filter leaves out", async () => {
      const view = await renderGraphView(state => state.withFocusMode("off"));

      view.filterTable(["b"]);

      // The canvas also fades every edge that touches a faded vertex.
      expect(view.faded()).toStrictEqual({
        vertices: ["b"],
        edges: ["ab", "bc"],
      });
    });

    test("fades the union of the filter and the focus, and clearing one leaves the other", async () => {
      const view = await renderGraphView(state =>
        state.withFocusMode("select"),
      );

      view.filterTable(["b"]);
      view.select({ vertices: ["a"] });
      const both = view.faded();
      view.select({});
      const filterOnly = view.faded();
      view.select({ vertices: ["a"] });
      view.filterTable([]);
      const focusOnly = view.faded();

      expect({ both, filterOnly, focusOnly }).toStrictEqual({
        both: {
          vertices: ["b", "c", "d", "e"],
          edges: ["ab", "bc", "cd", "de"],
        },
        filterOnly: { vertices: ["b"], edges: ["ab", "bc"] },
        focusOnly: { vertices: ["c", "d", "e"], edges: ["bc", "cd", "de"] },
      });
    });
  });

  test("draws the vertices a Table View filter leaves out in gray on the minimap", async () => {
    const view = await renderGraphView(state => state.withFocusMode("off"));

    view.filterTable(["a", "b", "c", "d", "e"]);

    expect([...readMinimapGraph(view.cy).nodesByColor.keys()]).toStrictEqual([
      "rgb(160,160,160)",
    ]);
  });

  describe("the Focus button", () => {
    test("holds focus on a vertex with the mode off, and lets go when pressed again", async () => {
      const user = userEvent.setup();
      const view = await renderGraphView(state => state.withFocusMode("off"));
      view.select({ vertices: ["a"] });
      const unpressed = focusButton().getAttribute("aria-pressed");

      await user.click(focusButton());
      const pinned = {
        pressed: focusButton().getAttribute("aria-pressed"),
        faded: view.faded(),
      };
      await user.click(focusButton());

      expect({
        unpressed,
        pinned,
        released: {
          pressed: focusButton().getAttribute("aria-pressed"),
          faded: view.faded(),
        },
      }).toStrictEqual({
        unpressed: "false",
        pinned: {
          pressed: "true",
          faded: { vertices: ["c", "d", "e"], edges: ["bc", "cd", "de"] },
        },
        released: { pressed: "false", faded: nothingFaded },
      });
    });

    test("holds focus on an edge and its two ends", async () => {
      const user = userEvent.setup();
      const view = await renderGraphView(state => state.withFocusMode("off"));
      view.select({ edges: ["bc"] });

      await user.click(focusButton());

      expect(view.faded()).toStrictEqual({
        vertices: ["a", "d", "e"],
        edges: ["ab", "cd", "de"],
      });
    });

    test("lets go when the details show a different vertex", async () => {
      const user = userEvent.setup();
      const view = await renderGraphView(state => state.withFocusMode("off"));
      view.select({ vertices: ["a"] });
      await user.click(focusButton());

      view.select({ vertices: ["e"] });

      expect({
        pressed: focusButton().getAttribute("aria-pressed"),
        faded: view.faded(),
      }).toStrictEqual({ pressed: "false", faded: nothingFaded });
    });

    test("lets go when the details close", async () => {
      const user = userEvent.setup();
      const view = await renderGraphView(state => state.withFocusMode("off"));
      view.select({ vertices: ["a"] });
      await user.click(focusButton());

      view.select({});

      expect({
        button: screen.queryByRole("button", { name: "Focus" }),
        faded: view.faded(),
      }).toStrictEqual({ button: null, faded: nothingFaded });
    });
  });
});
