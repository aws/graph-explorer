/**
 * Draws a node's border as cytoscape 3.35.0's canvas renderer does
 * (`src/extensions/renderer/canvas/drawing-nodes.mjs`, `drawNode`).
 */
import { useId } from "react";

import {
  resolveVertexColors,
  useVertexStyle,
  type VertexStyle,
  type VertexType,
} from "@/core";
import { ICON_BOX, ICON_INSET } from "@/core/icons";
import { GRAPH_PALETTE_THEME } from "@/core/palette";
import { cn } from "@/utils";

import { canvasStrokeDash } from "../canvasStrokeDash";
import { resolveShapeGeometry } from "./nodeShapes";
import { VertexSymbolIcon } from "./VertexSymbolIcon";

const CANVAS_NODE_SIZE = 24;
/**
 * How much larger the preview draws things than the graph canvas: the ratio of
 * the SVG viewBox ({@link ICON_BOX}) to a canvas node's size in cytoscape units
 * (24). Applied to any canvas-unit length (border width, label font/padding)
 * to render it at preview size.
 */
export const PREVIEW_SCALE = ICON_BOX / CANVAS_NODE_SIZE;

interface Props {
  vertexStyle: VertexStyle;
  className?: string;
}

export function VertexSymbol({ vertexStyle, className }: Props) {
  // SVG url(#...) references reject the colons in React's raw useId format.
  const clipId = `vs-${useId().replace(/:/g, "")}`;
  const strokeWidth = vertexStyle.borderWidth * PREVIEW_SCALE;
  const outerBorder = strokeWidth / 2;
  const geometry = resolveShapeGeometry(vertexStyle.shape, ICON_BOX);
  const { color, borderColor } = resolveVertexColors(
    vertexStyle,
    GRAPH_PALETTE_THEME,
  );

  const { size: iconSize, offset: iconOffset } = ICON_INSET;

  // The shape is rendered more than once: filled, as the icon's clipPath, and
  // stroked. clipPath children must be shape elements directly — a wrapping
  // <g> is ignored by the spec and yields an empty clip.
  const shapeEl = renderShape(geometry, ICON_BOX);

  return (
    <svg
      viewBox={`${-outerBorder} ${-outerBorder} ${ICON_BOX + strokeWidth} ${ICON_BOX + strokeWidth}`}
      className={cn("size-9 shrink-0", className)}
      // An inline SVG is required for the clipPath and nested icon.
      // eslint-disable-next-line jsx-a11y/prefer-tag-over-role
      role="img"
      aria-label={`${vertexStyle.displayLabel ?? vertexStyle.type} symbol`}
    >
      <defs>
        <clipPath id={clipId}>{shapeEl}</clipPath>
      </defs>
      <g fill={color} fillOpacity={vertexStyle.backgroundOpacity}>
        {shapeEl}
      </g>
      <g clipPath={`url(#${clipId})`}>
        <VertexSymbolIcon
          vertexStyle={vertexStyle}
          x={iconOffset}
          y={iconOffset}
          size={iconSize}
        />
      </g>
      {/* Cytoscape centers a node's border on its outline and draws it over the icon. */}
      {strokeWidth > 0 && (
        <g
          fill="none"
          stroke={borderColor}
          strokeWidth={strokeWidth}
          strokeDasharray={canvasStrokeDash(
            vertexStyle.borderStyle,
            PREVIEW_SCALE,
          )}
        >
          {shapeEl}
        </g>
      )}
    </svg>
  );
}

export function VertexSymbolByType({
  vertexType,
  className,
}: {
  vertexType: VertexType;
  className?: string;
}) {
  const vertexStyle = useVertexStyle(vertexType);
  return <VertexSymbol vertexStyle={vertexStyle} className={className} />;
}

function renderShape(
  geometry: ReturnType<typeof resolveShapeGeometry>,
  size: number,
) {
  switch (geometry.type) {
    case "polygon":
      return <polygon points={geometry.points} />;
    case "round-polygon":
    case "round-rectangle":
    case "cut-rectangle":
    case "barrel":
      return <path d={geometry.path} />;
    case "ellipse":
      return (
        <ellipse cx={size / 2} cy={size / 2} rx={size / 2} ry={size / 2} />
      );
    default: {
      const _exhaustive: never = geometry;
      return _exhaustive;
    }
  }
}
