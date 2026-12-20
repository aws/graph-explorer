import type {
  Badge,
  BadgeRenderer,
} from "@/components/Graph/canvas/canvasBadges";
import type { RenderedVertexId } from "@/core";

import { getTopRightOutlinePoint } from "@/components/VertexSymbol/nodeShapes";
import { ensureContrast } from "@/utils";

const COUNT_CHIP_BACKGROUND = "#ffffff";
/** WCAG 2 AA contrast for normal text, which the count keeps on the chip's white. */
const COUNT_MIN_CONTRAST = 4.5;
// --color-workspace-canvas (brand-50), so the ring reads as a gap between the chip and its node.
const CANVAS_COLOR = "oklch(0.966 0.016 262.77)";
const COUNT_FONT_SIZE = 4.5;
const COUNT_FONT_WEIGHT = 600;
const COUNT_PADDING_X = 1.75;
const COUNT_PADDING_Y = 1.25;
const COUNT_CHIP_HEIGHT = COUNT_FONT_SIZE + 2 * COUNT_PADDING_Y;
const COUNT_BORDER_WIDTH = 0.5;
const COUNT_HALO_WIDTH = 0.75;

const useNodeBadges = () => {
  return (outOfFocusIds: Set<RenderedVertexId>): BadgeRenderer =>
    (nodeData, boundingBox, { zoomLevel, body }) => {
      const outlinePoint = getTopRightOutlinePoint(
        body.shape,
        body.width,
        body.height,
      );
      const countColor = ensureContrast(
        body.color,
        COUNT_CHIP_BACKGROUND,
        COUNT_MIN_CONTRAST,
      );
      return [
        {
          text: nodeData.displayName,
          hidden: outOfFocusIds.has(nodeData.id),
          title: zoomLevel === "large" ? nodeData.displayTypes : undefined,
          maxWidth: zoomLevel === "large" ? 80 : 50,
          anchor: "center",
          fontSize: 7,
          borderRadius: 2,
          backgroundColor: "rgba(29,37,49,0.6)",
          paddingLeft: 2,
          paddingRight: 2,
          paddingBottom: 2,
          paddingTop: 2,
          boundingBox: {
            x: boundingBox.x + boundingBox.width / 2,
            y: boundingBox.y + boundingBox.height - 6,
            width: "auto",
            height: "auto",
          },
        } satisfies Badge,
        {
          hidden: outOfFocusIds.has(nodeData.id) || !nodeData.neighborCount,
          text: String(nodeData.neighborCount),
          anchor: "center",
          fontSize: COUNT_FONT_SIZE,
          fontWeight: COUNT_FONT_WEIGHT,
          color: countColor,
          backgroundColor: COUNT_CHIP_BACKGROUND,
          borderColor: countColor,
          borderWidth: COUNT_BORDER_WIDTH,
          borderRadius: COUNT_CHIP_HEIGHT / 2,
          // A one-digit count draws as a circle.
          minWidth: COUNT_CHIP_HEIGHT,
          haloColor: CANVAS_COLOR,
          haloWidth: COUNT_HALO_WIDTH,
          paddingLeft: COUNT_PADDING_X,
          paddingRight: COUNT_PADDING_X,
          paddingTop: COUNT_PADDING_Y,
          paddingBottom: COUNT_PADDING_Y,
          // Centered on the outline point. The box's y is its top edge.
          boundingBox: {
            x: body.x + outlinePoint.x,
            y: body.y + outlinePoint.y - COUNT_CHIP_HEIGHT / 2,
            width: "auto",
            height: "auto",
          },
        } satisfies Badge,
      ];
    };
};

export default useNodeBadges;
