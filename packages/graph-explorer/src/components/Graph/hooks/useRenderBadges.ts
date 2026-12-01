import { useEffect, useRef } from "react";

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

/** Not called at small zoom, where badges are too small to read. */
export type BadgeRenderer = (
  nodeData: RenderedVertex["data"],
  boundingBox: BoundingBox,
  options: {
    context: CanvasRenderingContext2D;
    zoomLevel: "medium" | "large";
  },
) => Array<Badge | undefined>;

export interface UseRenderBadgesProps {
  cy?: CytoscapeType;
  badgesEnabled: boolean;
  mounted: boolean;
  getNodeBadges?: BadgeRenderer;
  getGroupBadges?: BadgeRenderer;
  primaryNodeId?: string;
}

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
    const badges = getNodeBadges(nodeData, nodeBoundingBox, {
      context,
      zoomLevel,
    });
    badges.forEach(badge => {
      if (!badge) {
        return;
      }

      renderSingleBadge(context, badge);
    });
  });
}

const useRenderBadges = ({
  cy,
  badgesEnabled,
  mounted,
  getNodeBadges,
  getGroupBadges,
}: UseRenderBadgesProps) => {
  const layerRef = useRef<CytoscapeCanvas | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (cy && cy.cyCanvas) {
      try {
        // oxlint-disable-next-line @typescript-eslint/ban-ts-comment
        // @ts-ignore - zIndex is allowed
        layerRef.current = cy.cyCanvas({ zIndex: 20 });
        canvasRef.current = layerRef.current.getCanvas() ?? null;
      } catch (e) {
        if (env.DEV)
          console.error(
            "If you want to render badges you need to install the " +
              "cytoscape-canvas plugin first, see the documentation " +
              "for more information",
            e,
          );
        return;
      }
    } else {
      layerRef.current = canvasRef.current = null;
    }
  }, [cy]);

  useEffect(() => {
    if (!cy) {
      return;
    }

    const container = cy.container();
    if (!container || !mounted || !getNodeBadges) {
      return;
    }
    if (layerRef.current && canvasRef.current) {
      const canvas = canvasRef.current;
      const layer = layerRef.current;
      const context = canvas.getContext("2d");
      const onCanvasResize = () => {
        if (!context) {
          return;
        }
        layer.resetTransform(context);
        layer.clear(context);
        layer.setTransform(context);

        drawNodeBadges(cy, context, getNodeBadges);
      };

      // Run once to render the initial badges and when the dependencies change
      onCanvasResize();

      // Wire up the resize event to re-render the badges
      cy.on("render", onCanvasResize);

      return () => {
        cy.off("render", onCanvasResize);
      };
    }
  }, [cy, badgesEnabled, mounted, getNodeBadges, getGroupBadges]);
};

export default useRenderBadges;
