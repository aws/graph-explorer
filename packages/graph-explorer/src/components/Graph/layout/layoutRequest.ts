import type cytoscape from "cytoscape";

import { z } from "zod";

import type { LayoutName } from "@/core/graphLayout";

import { availableLayoutsConfig } from "../helpers/layoutConfig";
import { LayoutError } from "./LayoutError";

/** Layout options a caller layers over a layout's defaults. Data only. */
export type LayoutOverrides = Partial<cytoscape.LayoutOptions>;

/** Layout options by layout name, merged over the built-in options for that layout. */
export type LayoutsConfig = { [layoutName: string]: LayoutOverrides };

/** A point in model coordinates. */
const layoutPointSchema = z.object({ x: z.number(), y: z.number() });

export type LayoutPoint = z.infer<typeof layoutPointSchema>;

/**
 * Everything a worker needs to compute a layout, in transferable form. The
 * schema checks each typed array by class, not element by element.
 */
export const layoutRequestSchema = z.object({
  /** The layout to run. */
  layoutName: z.custom<LayoutName>(
    name =>
      typeof name === "string" && Object.hasOwn(availableLayoutsConfig, name),
  ),
  /** Options layered over the layout's defaults. */
  overrides: z.custom<LayoutOverrides>(
    value => typeof value === "object" && value !== null,
  ),
  /** Whether the worker posts positions while it runs. */
  streamProgress: z.boolean(),
  /** The size of the area the layout fills. */
  viewport: z.object({ width: z.number(), height: z.number() }),
  /**
   * Center of the label-inclusive bounding box of every element, which F_COSE
   * recenters on. Null for any other layout, or when a node is held in place,
   * since then F_COSE doesn't recenter.
   */
  center: layoutPointSchema.nullable(),
  /** Node ids, in the order of every per-node array. */
  nodeIds: z.array(z.string()),
  /** x and y per node, in `nodeIds` order. */
  positions: z.instanceof(Float64Array),
  /** Layout width and height per node. */
  dimensions: z.instanceof(Float64Array),
  /** 1 for a node the layout must not move. */
  locked: z.instanceof(Uint8Array),
  /** Index of each node's parent, or -1. */
  parents: z.instanceof(Int32Array),
  /** Padding and border width per node, which size a parent around its children. */
  compoundStyle: z.instanceof(Float64Array),
  /** Edge ids, in `edgeEnds` order. */
  edgeIds: z.array(z.string()),
  /** Source and target node index per edge. */
  edgeEnds: z.instanceof(Int32Array),
});

export type LayoutRequest = z.infer<typeof layoutRequestSchema>;

/** A layout request, its nodes in request order, and the index of each, by id. */
type LayoutSnapshot = {
  request: LayoutRequest;
  nodes: cytoscape.NodeCollection;
  indexById: ReadonlyMap<string, number>;
};

/** What a caller asks of a layout run. */
export type LayoutRequestOptions = {
  layoutName: LayoutName;
  overrides: LayoutOverrides;
  animate: boolean;
  /** Nodes the layout holds in place, like locked nodes. */
  fixedNodeIds: ReadonlySet<string>;
};

/** The options the main thread applies a layout result with. */
export type ResolvedLayoutOptions = {
  fit: boolean;
  padding: number | undefined;
  animationDuration: number | undefined;
  animationEasing: cytoscape.Css.TransitionTimingFunction | undefined;
  nodeDimensionsIncludeLabels: boolean;
};

type LayoutConfigFields = {
  fit?: boolean;
  padding?: number;
  animationDuration?: number;
  animationEasing?: cytoscape.Css.TransitionTimingFunction;
  nodeDimensionsIncludeLabels?: boolean;
};

/** Merges a layout's defaults with the caller's overrides. */
export function resolveLayoutOptions(
  layoutName: LayoutName,
  overrides: LayoutOverrides,
): ResolvedLayoutOptions {
  const merged: LayoutConfigFields = {
    ...availableLayoutsConfig[layoutName],
    ...overrides,
  };
  return {
    fit: merged.fit ?? true,
    padding: merged.padding,
    animationDuration: merged.animationDuration,
    animationEasing: merged.animationEasing,
    nodeDimensionsIncludeLabels: merged.nodeDimensionsIncludeLabels === true,
  };
}

/** Snapshots the graph into a request a layout worker can compute. */
export function createLayoutRequest(
  cy: cytoscape.Core,
  options: LayoutRequestOptions,
): LayoutSnapshot {
  const { layoutName, overrides, fixedNodeIds } = options;
  assertDataOnly(layoutName, overrides);

  const nodes = cy.nodes();
  const { nodeDimensionsIncludeLabels } = resolveLayoutOptions(
    layoutName,
    overrides,
  );

  const nodeIds: string[] = [];
  const indexById = new Map<string, number>();
  for (let i = 0; i < nodes.length; i++) {
    const id = nodes[i].id();
    nodeIds.push(id);
    indexById.set(id, i);
  }

  const positions = new Float64Array(2 * nodes.length);
  const dimensions = new Float64Array(2 * nodes.length);
  const locked = new Uint8Array(nodes.length);
  const parents = new Int32Array(nodes.length);
  const compoundStyle = new Float64Array(2 * nodes.length);
  let anyLocked = false;
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    const position = node.position();
    positions[2 * i] = position.x;
    positions[2 * i + 1] = position.y;
    const { w, h } = node.layoutDimensions({ nodeDimensionsIncludeLabels });
    dimensions[2 * i] = w;
    dimensions[2 * i + 1] = h;
    const isLocked = node.locked() || fixedNodeIds.has(node.id());
    locked[i] = isLocked ? 1 : 0;
    anyLocked ||= isLocked;
    parents[i] = node.isChild()
      ? indexOf(indexById, node.parent().first().id())
      : -1;
    compoundStyle[2 * i] = node.numericStyle("padding");
    compoundStyle[2 * i + 1] = node.numericStyle("border-width");
  }

  const edges = cy.edges();
  const edgeIds: string[] = [];
  const edgeEnds = new Int32Array(2 * edges.length);
  for (let j = 0; j < edges.length; j++) {
    const edge = edges[j];
    edgeIds.push(edge.id());
    edgeEnds[2 * j] = indexOf(indexById, edge.source().id());
    edgeEnds[2 * j + 1] = indexOf(indexById, edge.target().id());
  }

  const request: LayoutRequest = {
    layoutName,
    overrides,
    streamProgress: streamsProgress(options),
    viewport: { width: cy.width(), height: cy.height() },
    // Measuring labels is main-thread work, so only the run that uses it pays.
    center:
      layoutName === "F_COSE" && !anyLocked
        ? centerOf(cy.elements().boundingBox())
        : null,
    nodeIds,
    positions,
    dimensions,
    locked,
    parents,
    compoundStyle,
    edgeIds,
    edgeEnds,
  };
  return { request, nodes, indexById };
}

/** Whether a run posts positions while it computes, which only animated D3 does. */
export function streamsProgress({
  layoutName,
  animate,
}: LayoutRequestOptions): boolean {
  return animate && layoutName === "D3";
}

/** The center of a bounding box. */
export function centerOf(
  bounds: cytoscape.BoundingBox12 & cytoscape.BoundingBoxWH,
): LayoutPoint {
  return { x: bounds.x1 + bounds.w / 2, y: bounds.y1 + bounds.h / 2 };
}

/** The buffers to transfer with a request instead of copying them. */
export function layoutRequestTransfer(request: LayoutRequest): ArrayBuffer[] {
  return [
    request.positions.buffer,
    request.dimensions.buffer,
    request.locked.buffer,
    request.parents.buffer,
    request.compoundStyle.buffer,
    request.edgeEnds.buffer,
  ];
}

/**
 * Throws a `LayoutError` when `value` holds a function, which can't reach a
 * worker.
 */
export function assertDataOnly(
  layoutName: LayoutName,
  value: unknown,
  path = "",
): void {
  if (typeof value === "function") {
    throw new LayoutError(
      `The ${path} option for the ${layoutName} layout is a function. Layouts run in a worker, so additionalLayoutsConfig can hold only data.`,
    );
  }
  if (Array.isArray(value)) {
    value.forEach((item, i) =>
      assertDataOnly(layoutName, item, `${path}[${i}]`),
    );
    return;
  }
  if (
    typeof value === "object" &&
    value !== null &&
    Object.getPrototypeOf(value) === Object.prototype
  ) {
    for (const [key, item] of Object.entries(value)) {
      assertDataOnly(layoutName, item, path ? `${path}.${key}` : key);
    }
  }
}

function indexOf(index: Map<string, number>, id: string): number {
  const i = index.get(id);
  if (i === undefined) {
    throw new LayoutError(
      `Element ${id} refers to a node that isn't in the graph.`,
    );
  }
  return i;
}
