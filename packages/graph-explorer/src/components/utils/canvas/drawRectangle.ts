import type { BoundingBox } from "./types";

import applyStyle, { type ApplyStyleOptions } from "./applyStyle";

export type DrawRectangleOptions = ApplyStyleOptions & {
  borderRadius?: number;
  /** Color of a ring around the box, outside its border, that sets it apart from what it covers. Drawn only with `haloWidth`. */
  haloColor?: string;
  /** Width of the ring past the border's outer edge. */
  haloWidth?: number;
};

const drawRectangle = (
  context: CanvasRenderingContext2D,
  boundingBox: BoundingBox,
  options: DrawRectangleOptions = {},
) => {
  context.save();
  const { x, y, width: w, height: h } = boundingBox;
  const { borderRadius = 0, haloColor, haloWidth, ...style } = options;

  let actualRadius = borderRadius;
  if (w < 2 * borderRadius) {
    actualRadius = w / 2;
  }
  if (h < 2 * borderRadius) {
    actualRadius = h / 2;
  }

  context.beginPath();
  context.moveTo(x + actualRadius, y);
  context.arcTo(x + w, y, x + w, y + h, actualRadius);
  context.arcTo(x + w, y + h, x, y + h, actualRadius);
  context.arcTo(x, y + h, x, y, actualRadius);
  context.arcTo(x, y, x + w, y, actualRadius);
  context.closePath();

  if (haloColor && haloWidth) {
    // Centered on the outline, so the fill and border drawn over it leave only the ring outside the border.
    context.strokeStyle = haloColor;
    context.lineWidth = 2 * haloWidth + (style.borderWidth ?? 0);
    context.stroke();
  }

  applyStyle(context, style);

  context.restore();
};

export default drawRectangle;
