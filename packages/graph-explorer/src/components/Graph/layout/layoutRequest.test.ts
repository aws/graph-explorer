import cytoscape from "cytoscape";
import { describe, expect, test, vi } from "vite-plus/test";

import { LayoutError } from "./LayoutError";
import { createLayoutRequest } from "./layoutRequest";
import { seedViewportSize } from "./seedViewportSize";

const NO_FIXED_NODES = new Set<string>();

function createThreeNodeCytoscape() {
  const cy = cytoscape({
    headless: true,
    styleEnabled: true,
    layout: { name: "preset" },
    style: [
      {
        selector: "node",
        style: { width: 30, height: 20, "border-width": 0, padding: "0px" },
      },
    ],
    elements: [
      {
        group: "nodes",
        data: { id: "a" },
        position: { x: 0, y: 0 },
        locked: true,
      },
      { group: "nodes", data: { id: "b" }, position: { x: 100, y: 0 } },
      { group: "nodes", data: { id: "c" }, position: { x: 0, y: 50 } },
      { group: "edges", data: { id: "ab", source: "a", target: "b" } },
      { group: "edges", data: { id: "ac", source: "a", target: "c" } },
    ],
  });
  seedViewportSize(cy, { width: 800, height: 600 });
  return cy;
}

describe("createLayoutRequest", () => {
  test("encodes nodes, edges, and the viewport as transferable arrays", () => {
    const cy = createThreeNodeCytoscape();

    const { request } = createLayoutRequest(cy, {
      layoutName: "DAGRE_TB",
      overrides: {},
      animate: false,
      fixedNodeIds: NO_FIXED_NODES,
    });

    expect(request).toStrictEqual({
      layoutName: "DAGRE_TB",
      overrides: {},
      streamProgress: false,
      viewport: { width: 800, height: 600 },
      center: null,
      nodeIds: ["a", "b", "c"],
      positions: new Float64Array([0, 0, 100, 0, 0, 50]),
      dimensions: new Float64Array([30, 20, 30, 20, 30, 20]),
      locked: new Uint8Array([1, 0, 0]),
      parents: new Int32Array([-1, -1, -1]),
      compoundStyle: new Float64Array([0, 0, 0, 0, 0, 0]),
      edgeIds: ["ab", "ac"],
      edgeEnds: new Int32Array([0, 1, 0, 2]),
    });
    cy.destroy();
  });

  test("indexes each node by its id, in request order", () => {
    const cy = createThreeNodeCytoscape();

    const { indexById } = createLayoutRequest(cy, {
      layoutName: "DAGRE_TB",
      overrides: {},
      animate: false,
      fixedNodeIds: NO_FIXED_NODES,
    });

    expect(indexById).toStrictEqual(
      new Map([
        ["a", 0],
        ["b", 1],
        ["c", 2],
      ]),
    );
    cy.destroy();
  });

  test.each([
    ["F_COSE", false, NO_FIXED_NODES, { x: 50, y: 25 }, 1],
    ["F_COSE", true, NO_FIXED_NODES, null, 0],
    ["F_COSE", false, new Set(["b"]), null, 0],
    ["DAGRE_TB", false, NO_FIXED_NODES, null, 0],
  ] as const)(
    "measures the label-inclusive center only for F_COSE with no node held (%s, locked %s, fixed %o)",
    (layoutName, locked, fixedNodeIds, center, measurements) => {
      const cy = createThreeNodeCytoscape();
      if (!locked) {
        cy.nodes().unlock();
      }
      const elements = cy.elements();
      const boundingBox = vi.spyOn(elements, "boundingBox");
      vi.spyOn(cy, "elements").mockReturnValue(elements);

      const { request } = createLayoutRequest(cy, {
        layoutName,
        overrides: {},
        animate: false,
        fixedNodeIds,
      });

      expect({
        center: request.center,
        measurements: boundingBox.mock.calls.length,
      }).toStrictEqual({ center, measurements });
      cy.destroy();
    },
  );

  test("holds fixed nodes in place like locked nodes", () => {
    const cy = createThreeNodeCytoscape();

    const { request } = createLayoutRequest(cy, {
      layoutName: "DAGRE_TB",
      overrides: {},
      animate: false,
      fixedNodeIds: new Set(["b"]),
    });

    expect(request.locked).toStrictEqual(new Uint8Array([1, 1, 0]));
    cy.destroy();
  });

  test("encodes compound parents with their padding and border", () => {
    const cy = cytoscape({
      headless: true,
      styleEnabled: true,
      layout: { name: "preset" },
      style: [
        {
          selector: "node",
          style: { width: 30, height: 20, "border-width": 0, padding: "0px" },
        },
        { selector: ":parent", style: { padding: "8px", "border-width": 3 } },
      ],
      elements: [
        { group: "nodes", data: { id: "p" } },
        {
          group: "nodes",
          data: { id: "a", parent: "p" },
          position: { x: 0, y: 0 },
        },
        { group: "nodes", data: { id: "b" }, position: { x: 100, y: 0 } },
      ],
    });

    const { request } = createLayoutRequest(cy, {
      layoutName: "DAGRE_TB",
      overrides: {},
      animate: false,
      fixedNodeIds: NO_FIXED_NODES,
    });

    expect({
      parents: request.parents,
      compoundStyle: request.compoundStyle,
    }).toStrictEqual({
      parents: new Int32Array([-1, 0, -1]),
      compoundStyle: new Float64Array([8, 3, 0, 0, 0, 0]),
    });
    cy.destroy();
  });

  // Headless Cytoscape never measures labels, so each node reports a
  // label-inclusive size of 70×35 when asked for one.
  test.each([
    [
      "includes labels in node dimensions when the layout asks",
      { nodeDimensionsIncludeLabels: true },
      [70, 35],
    ],
    [
      "leaves labels out of node dimensions when the layout doesn't ask",
      {},
      [30, 20],
    ],
  ] as const)("%s", (_name, overrides, [width, height]) => {
    const cy = createThreeNodeCytoscape();
    cy.nodes().forEach(node => {
      const bodyDimensions = node.layoutDimensions.bind(node);
      vi.spyOn(node, "layoutDimensions").mockImplementation(options =>
        options.nodeDimensionsIncludeLabels
          ? { w: 70, h: 35 }
          : bodyDimensions(options),
      );
    });

    const { request } = createLayoutRequest(cy, {
      layoutName: "DAGRE_TB",
      overrides,
      animate: false,
      fixedNodeIds: NO_FIXED_NODES,
    });

    expect(request.dimensions).toStrictEqual(
      new Float64Array([width, height, width, height, width, height]),
    );
    cy.destroy();
  });

  test("rejects a function-valued option", () => {
    const cy = createThreeNodeCytoscape();

    expect(() =>
      createLayoutRequest(cy, {
        layoutName: "DAGRE_TB",
        overrides: { transform: (_node, position) => position },
        animate: false,
        fixedNodeIds: NO_FIXED_NODES,
      }),
    ).toThrow(
      new LayoutError(
        "The transform option for the DAGRE_TB layout is a function. Layouts run in a worker, so additionalLayoutsConfig can hold only data.",
      ),
    );
    cy.destroy();
  });

  test("rejects a function nested in an option", () => {
    const cy = createThreeNodeCytoscape();
    const overrides = { fit: true, klay: { direction: () => "DOWN" } };

    expect(() =>
      createLayoutRequest(cy, {
        layoutName: "KLAY_LR",
        overrides,
        animate: false,
        fixedNodeIds: NO_FIXED_NODES,
      }),
    ).toThrow(
      new LayoutError(
        "The klay.direction option for the KLAY_LR layout is a function. Layouts run in a worker, so additionalLayoutsConfig can hold only data.",
      ),
    );
    cy.destroy();
  });

  test.each([
    ["D3", true, true],
    ["D3", false, false],
    ["F_COSE", true, false],
  ] as const)(
    "streams progress only for an animated D3 run (%s, animate %s)",
    (layoutName, animate, streamProgress) => {
      const cy = createThreeNodeCytoscape();

      const { request } = createLayoutRequest(cy, {
        layoutName,
        overrides: {},
        animate,
        fixedNodeIds: NO_FIXED_NODES,
      });

      expect(request.streamProgress).toBe(streamProgress);
      cy.destroy();
    },
  );
});
