import cytoscape from "cytoscape";
import d3Force from "cytoscape-d3-force";
import dagre from "cytoscape-dagre";
import fcose from "cytoscape-fcose";
import klay from "cytoscape-klay";

import type { LayoutPoint, LayoutRequest } from "./layoutRequest";

import { availableLayoutsConfig } from "../helpers/layoutConfig";
import { centerOf } from "./layoutRequest";
import { seedViewportSize } from "./seedViewportSize";

cytoscape.use(klay);
cytoscape.use(dagre);
cytoscape.use(d3Force);
cytoscape.use(fcose);

/**
 * Runs a layout on a fresh headless Cytoscape built from the request, and
 * resolves with each node's x and y in `request.nodeIds` order. Aborting the
 * signal while the layout runs stops it and rejects with the signal's reason.
 */
export function computeLayout(
  request: LayoutRequest,
  onProgress: (positions: Float64Array<ArrayBuffer>) => void,
  signal?: AbortSignal,
): Promise<Float64Array<ArrayBuffer>> {
  const cy = cytoscape({
    headless: true,
    styleEnabled: true,
    // Without the preset layout every node starts at (0, 0).
    layout: { name: "preset" },
    elements: toElements(request),
    style: [
      {
        selector: "node",
        style: {
          width: "data(width)",
          height: "data(height)",
          shape: "rectangle",
          "border-width": 0,
          padding: "0px",
        },
      },
      {
        // Leaf dimensions already include padding and border, but a parent's
        // size comes from its children plus these.
        selector: ":parent",
        style: {
          padding: "data(padding)",
          "border-width": "data(borderWidth)",
        },
      },
    ],
  });
  seedViewportSize(cy, request.viewport);

  const nodes = cy.nodes();
  const lockedNodes = cy.nodes(":locked");
  const isFcose = request.layoutName === "F_COSE";

  const options = {
    ...availableLayoutsConfig[request.layoutName],
    ...request.overrides,
    fit: false,
    animate: request.streamProgress,
    nodeDimensionsIncludeLabels: false,
    ...(request.streamProgress
      ? {
          // d3-force calls tick before it refreshes positions, so each frame
          // trails the simulation by one tick.
          tick: () => onProgress(readPositions(nodes)),
        }
      : {}),
    ...(isFcose
      ? {
          fixedNodeConstraint: lockedNodes.map(node => ({
            nodeId: node.id(),
            position: node.position(),
          })),
        }
      : {}),
  };

  // fcose recenters on a bounding box that includes labels, which only the
  // main thread can measure. The request carries its center only when fcose
  // recenters.
  const shift = request.center
    ? offsetTo(request.center, cy.elements().boundingBox())
    : null;

  return new Promise((resolve, reject) => {
    // Extension options aren't in cytoscape's types.
    const layout = cy.layout(options as cytoscape.LayoutOptions);
    function stop(this: AbortSignal) {
      layout.stop();
      cy.destroy();
      // oxlint-disable-next-line typescript/prefer-promise-reject-errors -- an abort rejects with the signal's reason, as fetch does
      reject(this.reason);
    }
    signal?.addEventListener("abort", stop, { once: true });
    layout.one("layoutstop", () => {
      signal?.removeEventListener("abort", stop);
      const positions = readPositions(nodes);
      if (shift) {
        for (let i = 0; i < positions.length; i += 2) {
          positions[i] += shift.x;
          positions[i + 1] += shift.y;
        }
      }
      cy.destroy();
      resolve(positions);
    });
    try {
      layout.run();
    } catch (error) {
      signal?.removeEventListener("abort", stop);
      cy.destroy();
      // A throw in the executor rejects the promise with it.
      throw error;
    }
  });
}

function toElements(request: LayoutRequest): cytoscape.ElementDefinition[] {
  const { nodeIds, positions, dimensions, locked, parents, compoundStyle } =
    request;
  const elements: cytoscape.ElementDefinition[] = [];
  for (let i = 0; i < nodeIds.length; i++) {
    const parentIndex = parents[i];
    elements.push({
      group: "nodes",
      data: {
        id: nodeIds[i],
        width: dimensions[2 * i],
        height: dimensions[2 * i + 1],
        padding: compoundStyle[2 * i],
        borderWidth: compoundStyle[2 * i + 1],
        ...(parentIndex >= 0 ? { parent: nodeIds[parentIndex] } : {}),
      },
      position: { x: positions[2 * i], y: positions[2 * i + 1] },
      locked: locked[i] === 1,
    });
  }
  const { edgeIds, edgeEnds } = request;
  for (let j = 0; j < edgeIds.length; j++) {
    elements.push({
      group: "edges",
      data: {
        id: edgeIds[j],
        source: nodeIds[edgeEnds[2 * j]],
        target: nodeIds[edgeEnds[2 * j + 1]],
      },
    });
  }
  return elements;
}

function offsetTo(
  center: LayoutPoint,
  bounds: cytoscape.BoundingBox12 & cytoscape.BoundingBoxWH,
): LayoutPoint {
  const from = centerOf(bounds);
  return { x: center.x - from.x, y: center.y - from.y };
}

function readPositions(
  nodes: cytoscape.NodeCollection,
): Float64Array<ArrayBuffer> {
  const positions = new Float64Array(2 * nodes.length);
  for (let i = 0; i < nodes.length; i++) {
    const { x, y } = nodes[i].position();
    positions[2 * i] = x;
    positions[2 * i + 1] = y;
  }
  return positions;
}
