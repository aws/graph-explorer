import type { DrawBoxWithAdornmentOptions } from "@/components/utils";
import type {
  AutoBoundingBox,
  BoundingBox,
} from "@/components/utils/canvas/types";
import type { RenderedVertex } from "@/core";

import drawBoxWithAdornment from "@/components/utils/canvas/drawBoxWithAdornment";
import { env } from "@/utils";

import type { CytoscapeCanvas, CytoscapeType } from "../Graph.model";

import getNodeBoundingBox from "../helpers/getNodeBoundingBox";
import getZoomLevel from "../helpers/getZoomLevel";

export type Badge = DrawBoxWithAdornmentOptions & {
  boundingBox: AutoBoundingBox;
  hidden?: boolean;
};

/** The shape Cytoscape draws for a node, in model units: its center, size, shape name, and fill color. */
export type NodeBody = {
  x: number;
  y: number;
  width: number;
  height: number;
  shape: string;
  color: string;
};

/** Not called at small zoom, where badges are too small to read. */
export type BadgeRenderer = (
  nodeData: RenderedVertex["data"],
  boundingBox: BoundingBox,
  options: {
    context: CanvasRenderingContext2D;
    zoomLevel: "medium" | "large";
    body: NodeBody;
  },
) => Array<Badge | undefined>;

// Model units past the viewport edge that still draw badges: culling tests node centers, and a badge reaches about 45 units from its node's center.
const VIEWPORT_MARGIN = 60;

const DEFAULT_BADGE_STYLES: Omit<Badge, "boundingBox"> = {
  backgroundColor: "#4b8fe2",
  borderColor: "#ffffff",
  color: "#ffffff",
  borderWidth: 0,
  borderRadius: 2,
  paddingTop: 2,
  paddingRight: 2,
  paddingBottom: 2,
  paddingLeft: 2,
};

const renderSingleBadge = (context: CanvasRenderingContext2D, badge: Badge) => {
  if (badge.hidden) {
    return;
  }

  return drawBoxWithAdornment(context, badge.boundingBox, {
    ...DEFAULT_BADGE_STYLES,
    ...badge,
  });
};

/** Draws the badges of every visible node onto the overlay canvas. */
export function drawNodeBadges(
  cy: CytoscapeType,
  context: CanvasRenderingContext2D,
  getNodeBadges: BadgeRenderer,
) {
  const zoomLevel = getZoomLevel(cy);
  if (zoomLevel === "small") {
    return;
  }
  const extent = cy.extent();
  const left = extent.x1 - VIEWPORT_MARGIN;
  const right = extent.x2 + VIEWPORT_MARGIN;
  const top = extent.y1 - VIEWPORT_MARGIN;
  const bottom = extent.y2 + VIEWPORT_MARGIN;

  cy.nodes().forEach(node => {
    const { x, y } = node.position();
    if (x < left || x > right || y < top || y > bottom) {
      return;
    }

    const nodeData = node.data() as RenderedVertex["data"];

    if (node.style("display") === "none" || node.effectiveOpacity() === 0) {
      return;
    }

    const nodeBoundingBox = getNodeBoundingBox(node);
    const body: NodeBody = {
      x,
      y,
      width: node.width(),
      height: node.height(),
      shape: node.style("shape"),
      color: node.style("background-color"),
    };
    const badges = getNodeBadges(nodeData, nodeBoundingBox, {
      context,
      zoomLevel,
      body,
    });
    badges.forEach(badge => {
      if (!badge) {
        return;
      }

      renderSingleBadge(context, badge);
    });
  });
}

/** Creates the overlay canvas that badges draw on, or returns null for a headless instance or when the `cytoscape-canvas` plugin is missing. */
export function createBadgeLayer(cy: CytoscapeType): CytoscapeCanvas | null {
  if (!cy.cyCanvas || !cy.container()) {
    return null;
  }
  try {
    // oxlint-disable-next-line @typescript-eslint/ban-ts-comment -- the CytoscapeCanvas type declares cyCanvas with no parameters, but the extension takes an options object with zIndex
    // @ts-ignore - zIndex is allowed
    return cy.cyCanvas({ zIndex: 20 });
  } catch (e) {
    if (env.DEV)
      console.error(
        "If you want to render badges you need to install the " +
          "cytoscape-canvas plugin first, see the documentation " +
          "for more information",
        e,
      );
    return null;
  }
}

/** Draws the node badges on `layer` now and after each Cytoscape render, until the returned function is called. */
export function drawBadgesOnRender(
  cy: CytoscapeType,
  layer: CytoscapeCanvas,
  getNodeBadges: BadgeRenderer,
): () => void {
  const context = layer.getCanvas().getContext("2d");
  const draw = () => {
    if (!context) {
      return;
    }
    layer.resetTransform(context);
    layer.clear(context);
    layer.setTransform(context);

    drawNodeBadges(cy, context, getNodeBadges);
  };

  draw();
  cy.on("render", draw);
  return () => {
    cy.off("render", draw);
  };
}
