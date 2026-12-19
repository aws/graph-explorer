// @vitest-environment happy-dom

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vite-plus/test";

import { appDefaultNodeLabelStyle, type LabelVisualStyle } from "@/core";

import { LabelPreview } from "./LabelPreview";

function labelStyle(overrides?: Partial<LabelVisualStyle>): LabelVisualStyle {
  return { ...appDefaultNodeLabelStyle, ...overrides };
}

function renderLabel(style: LabelVisualStyle, scale = 2) {
  render(
    <LabelPreview labelStyle={style} scale={scale}>
      label
    </LabelPreview>,
  );
  return screen.getByText("label");
}

describe("LabelPreview", () => {
  describe("text color follows label darkness for contrast", () => {
    it("uses white text on a dark label color", () => {
      const el = renderLabel(labelStyle({ labelColor: "#1d2531" }));
      expect(el.style.color).toBe("#ffffff");
    });

    it("uses black text on a light label color", () => {
      const el = renderLabel(labelStyle({ labelColor: "#f0f0f0" }));
      expect(el.style.color).toBe("#000000");
    });
  });

  describe("border is drawn like the canvas draws it", () => {
    function renderBorder(overrides: Partial<LabelVisualStyle>) {
      const { container } = render(
        <LabelPreview labelStyle={labelStyle(overrides)} scale={2}>
          label
        </LabelPreview>,
      );
      return container.querySelector("rect");
    }

    it("draws no border at width 0", () => {
      expect(renderBorder({ labelBorderWidth: 0 })).toBeNull();
    });

    it("strokes the border on the label box outline, scaled", () => {
      const rect = renderBorder({
        labelBorderWidth: 1,
        labelBorderColor: "#ff0000",
      });

      expect(rect).toHaveAttribute("stroke", "#ff0000");
      expect(rect).toHaveAttribute("stroke-width", "2");
      expect(rect).toHaveAttribute("rx", "4");
      expect(rect).toHaveAttribute("fill", "none");
      expect(rect).not.toHaveAttribute("stroke-dasharray");
    });

    it.each([
      ["dashed", "8 4"],
      ["dotted", "2 2"],
    ] as const)("uses the canvas %s pattern", (labelBorderStyle, dash) => {
      const rect = renderBorder({ labelBorderWidth: 1, labelBorderStyle });

      expect(rect).toHaveAttribute("stroke-dasharray", dash);
    });

    it("adds no CSS border, which would grow the label box", () => {
      const el = renderLabel(labelStyle({ labelBorderWidth: 3 }));

      expect(el.style.borderWidth).toBe("");
    });
  });

  it("scales font size, padding, and radius by the render scale", () => {
    const el = renderLabel(labelStyle(), 2);
    // constants are 7 / 2 / 2 model units, multiplied by the scale
    expect(el.style.fontSize).toBe("14px");
    expect(el.style.padding).toBe("4px");
    expect(el.style.borderRadius).toBe("4px");
  });
});
