import cytoscape from "cytoscape";
import d3Force from "cytoscape-d3-force";
import dagre from "cytoscape-dagre";
import fcose from "cytoscape-fcose";
import klay from "cytoscape-klay";
import { describe, expect, test, vi } from "vite-plus/test";

import { type LayoutName, layoutNames } from "@/core/graphLayout";
import {
  createLayoutTestCytoscape,
  createSeededRandom,
} from "@/utils/testing/layoutTesting";

import { availableLayoutsConfig } from "../helpers/layoutConfig";
import { holdsPlacedNodes } from "./holdsPlacedNodes";

cytoscape.use(klay);
cytoscape.use(dagre);
cytoscape.use(d3Force);
cytoscape.use(fcose);

/**
 * Expands the graph the way the Graph did before the worker: lock the old
 * nodes, run the layout, and unlock them in the same tick. Resolves with how
 * many old nodes moved once the layout stops.
 */
async function countOldNodesMovedOnMainThread(
  layoutName: LayoutName,
  animate: boolean,
): Promise<number> {
  vi.spyOn(Math, "random").mockImplementation(createSeededRandom(7));
  const cy = createLayoutTestCytoscape({ lockedEvery: 0, compound: false });
  const oldNodes = cy.nodes();
  const before = oldNodes.map(node => ({ ...node.position() }));
  cy.add([
    { group: "nodes", data: { id: "new-1", width: 30, height: 20 } },
    { group: "nodes", data: { id: "new-2", width: 30, height: 20 } },
    { group: "nodes", data: { id: "new-3", width: 30, height: 20 } },
    { group: "edges", data: { id: "new-e1", source: "1000", target: "new-1" } },
    { group: "edges", data: { id: "new-e2", source: "1000", target: "new-2" } },
    { group: "edges", data: { id: "new-e3", source: "1005", target: "new-3" } },
  ]);

  const options: Record<string, unknown> = {
    ...availableLayoutsConfig[layoutName],
    animate,
  };
  if (layoutName === "F_COSE") {
    options.fixedNodeConstraint = oldNodes.map(node => ({
      nodeId: node.id(),
      position: node.position(),
    }));
  }
  oldNodes.lock();
  const stopped = new Promise<void>(resolve => {
    const layout = cy.layout(options as unknown as cytoscape.LayoutOptions);
    layout.one("layoutstop", () => resolve());
    layout.run();
  });
  oldNodes.unlock();
  await stopped;

  const moved = oldNodes.filter((node, i) => {
    const { x, y } = node.position();
    return x !== before[i].x || y !== before[i].y;
  }).length;
  cy.destroy();
  return moved;
}

describe("holdsPlacedNodes", () => {
  test.each(
    layoutNames.flatMap(name => [
      [name, false] as const,
      [name, true] as const,
    ]),
  )(
    "%s with animate %s matches the main-thread expand",
    async (layoutName, animate) => {
      const moved = await countOldNodesMovedOnMainThread(layoutName, animate);

      expect(moved).toBe(holdsPlacedNodes(layoutName, animate) ? 0 : 40);
    },
  );
});
