import type React from "react";

import Color from "color";

import type { LabelVisualStyle } from "@/core";

import { cn } from "@/utils";

import { canvasStrokeDash } from "./canvasStrokeDash";

/**
 * Cytoscape model-unit constants for label rendering.
 * Matches defaultNodeStyle.ts and defaultEdgeStyle.ts.
 */
const FONT_SIZE = 7;
const PADDING = 2;
const BORDER_RADIUS = 2;

interface LabelPreviewProps {
  /** The label content to display. */
  children: React.ReactNode;
  /** The label visual style (colors, border, opacity). */
  labelStyle: LabelVisualStyle;
  /**
   * Scale factor: model units → pixels.
   * (e.g., 2 means 1 model unit = 2px, rendering font at 14px)
   */
  scale: number;
  className?: string;
  /** Additional inline styles (e.g., max-width constraints). */
  style?: React.CSSProperties;
}

/**
 * A label badge preview that faithfully matches cytoscape's canvas rendering
 * at any scale. Text color is derived from `labelColor` darkness (white on dark,
 * black on light) — same logic as `useGraphStyles.ts`.
 *
 * Used for both vertex and edge label previews.
 */
export function LabelPreview({
  children,
  labelStyle,
  scale,
  className,
  style: styleProp,
}: LabelPreviewProps) {
  const borderWidth = labelStyle.labelBorderWidth * scale;
  const borderRadius = BORDER_RADIUS * scale;

  return (
    <span
      className={cn("relative block w-fit max-w-full", className)}
      style={styleProp}
    >
      <span
        className="block overflow-hidden text-center leading-none font-medium text-ellipsis whitespace-nowrap"
        style={{
          fontSize: FONT_SIZE * scale,
          padding: PADDING * scale,
          borderRadius,
          color: new Color(labelStyle.labelColor).isDark()
            ? "#ffffff"
            : "#000000",
          backgroundColor: `color-mix(in srgb, ${labelStyle.labelColor} ${labelStyle.labelBackgroundOpacity * 100}%, transparent)`,
        }}
      >
        {children}
      </span>
      {/* Cytoscape strokes a label border centered on the label box, so the box keeps its size and half the border falls outside it. */}
      {borderWidth > 0 && (
        <svg
          aria-hidden
          className="pointer-events-none absolute inset-0 size-full overflow-visible"
        >
          <rect
            width="100%"
            height="100%"
            rx={borderRadius}
            fill="none"
            stroke={labelStyle.labelBorderColor}
            strokeWidth={borderWidth}
            strokeDasharray={canvasStrokeDash(
              labelStyle.labelBorderStyle,
              scale,
            )}
          />
        </svg>
      )}
    </span>
  );
}
