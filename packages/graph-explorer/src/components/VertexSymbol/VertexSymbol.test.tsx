// @vitest-environment jsdom

import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vite-plus/test";

import {
  appDefaultVertexStyle,
  createVertexType,
  type VertexStyle,
} from "@/core";
import { createSvgIconDataUrl } from "@/utils/testing";

import { VertexSymbol } from "./VertexSymbol";

/** Carries a `<circle>` so a test can detect it becoming a live element. */
const UNTRUSTED_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="#000000"/></svg>`;

function renderSymbol(overrides: Partial<VertexStyle>) {
  const vertexStyle: VertexStyle = {
    ...appDefaultVertexStyle,
    type: createVertexType("Person"),
    ...overrides,
  };
  render(<VertexSymbol vertexStyle={vertexStyle} />);
  return screen.getByRole("img");
}

function iconElement(root: HTMLElement): Element {
  const icon = root.querySelector("svg, image");
  if (!icon) {
    throw new Error("no icon rendered");
  }
  return icon;
}

describe("VertexSymbol", () => {
  it("renders a lucide icon inline so it inherits the vertex color", async () => {
    const root = renderSymbol({
      iconUrl: "lucide:plane",
      iconImageType: "image/svg+xml",
      color: "#FF0000",
    });

    await waitFor(() => expect(root.querySelector("svg")).toBeTruthy());
    const icon = iconElement(root);

    expect(icon.tagName.toLowerCase()).toBe("svg");
    // Inline markup plus an inherited `color` is what makes recoloring free.
    expect(icon.getAttribute("stroke")).toBe("currentColor");
    expect((icon as SVGElement).style.color).toBe("rgb(255, 0, 0)");
  });

  it("renders an untrusted svg through an image element, keeping it out of the live DOM", async () => {
    const root = renderSymbol({
      iconUrl: createSvgIconDataUrl(UNTRUSTED_SVG),
      iconImageType: "image/svg+xml",
    });

    await waitFor(() => expect(root.querySelector("image")).toBeTruthy());

    // The markup reaches the browser only as an image source, which renders it
    // as a separate script-disabled document.
    const href = root.querySelector("image")!.getAttribute("href")!;
    expect(decodeURIComponent(href)).toContain("<circle");
    // Nothing from it became a live element: no inlined svg, no circle.
    expect(root.querySelector("svg")).toBeNull();
    expect(root.querySelector("circle")).toBeNull();
  });

  // The style almost every vertex actually uses.
  it("renders the default icon", async () => {
    const root = renderSymbol({});

    await waitFor(() => expect(root.querySelector("image")).toBeTruthy());

    expect(root.querySelector("image")!.getAttribute("href")).toContain(
      "data:image/svg+xml;utf8,",
    );
  });

  it("renders nothing when the vertex style has no icon", () => {
    const root = renderSymbol({ iconUrl: "" });

    expect(root.querySelector("image")).toBeNull();
    expect(root.querySelector("svg")).toBeNull();
  });

  // Chrome renders NOTHING when clip-path sits on a nested <svg>, so the clip
  // has to be on an ancestor <g>. The failure mode is a silently invisible
  // icon, which no assertion available in jsdom would otherwise catch.
  it("clips via an ancestor group rather than the icon element", async () => {
    const root = renderSymbol({
      iconUrl: "lucide:plane",
      iconImageType: "image/svg+xml",
    });

    await waitFor(() => expect(root.querySelector("svg")).toBeTruthy());
    const icon = iconElement(root);

    expect(icon.getAttribute("clip-path")).toBeNull();
    const clippingGroup = root.querySelector("g[clip-path]");
    expect(clippingGroup).toBeTruthy();
    expect(clippingGroup!.contains(icon)).toBe(true);
  });
});

describe("border", () => {
  it("draws no border group and keeps the 96 unit view box without a border", () => {
    const root = renderSymbol({ borderWidth: 0 });

    expect(root).toHaveAttribute("viewBox", "0 0 96 96");
    expect(root.querySelector("g[stroke]")).toBeNull();
  });

  it("keeps the node at full size and centers the border on its outline, as the canvas does", () => {
    const root = renderSymbol({ borderWidth: 6, shape: "ellipse" });

    expect(root).toHaveAttribute("viewBox", "-12 -12 120 120");
    const ellipses = [...root.querySelectorAll("ellipse")];
    expect(ellipses.length).toBeGreaterThan(0);
    for (const ellipse of ellipses) {
      expect(ellipse).toHaveAttribute("rx", "48");
      expect(ellipse).not.toHaveAttribute("transform");
    }
    const border = root.querySelector("g[stroke]");
    expect(border).toHaveAttribute("stroke-width", "24");
    expect(border).toHaveAttribute("fill", "none");
  });

  it("draws the border over the icon", async () => {
    const root = renderSymbol({
      iconUrl: "lucide:plane",
      iconImageType: "image/svg+xml",
      borderWidth: 2,
    });

    await waitFor(() => expect(root.querySelector("svg")).toBeTruthy());

    const border = root.querySelector("g[stroke]");
    const iconGroup = root.querySelector("g[clip-path]")!;
    expect(root.lastElementChild).toBe(border);
    expect(
      iconGroup.compareDocumentPosition(border!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("draws a dashed border with the canvas dash pattern", () => {
    const root = renderSymbol({ borderWidth: 2, borderStyle: "dashed" });

    expect(root.querySelector("g[stroke]")).toHaveAttribute(
      "stroke-dasharray",
      "16 8",
    );
  });

  it("draws a dotted border with the canvas dot pattern", () => {
    const root = renderSymbol({ borderWidth: 2, borderStyle: "dotted" });

    expect(root.querySelector("g[stroke]")).toHaveAttribute(
      "stroke-dasharray",
      "4 4",
    );
  });

  it("draws a solid border with no dash pattern", () => {
    const root = renderSymbol({ borderWidth: 2, borderStyle: "solid" });

    expect(root.querySelector("g[stroke]")).not.toHaveAttribute(
      "stroke-dasharray",
    );
  });
});

/** The group that fills the node's shape behind its icon. */
function backgroundGroup(root: HTMLElement): Element {
  const group = root.querySelector(':scope > g[fill]:not([fill="none"])');
  if (!group) {
    throw new Error("no background rendered");
  }
  return group;
}

describe("background", () => {
  it("fills the shape with a solid, lighter version of the vertex color", async () => {
    const root = renderSymbol({
      iconUrl: "lucide:plane",
      iconImageType: "image/svg+xml",
      color: "#128EE5",
    });

    await waitFor(() => expect(root.querySelector("svg")).toBeTruthy());
    const background = backgroundGroup(root);

    expect(background).toHaveAttribute("fill", "rgb(201, 222, 242)");
    expect(background).not.toHaveAttribute("fill-opacity");
    // The icon keeps the color as picked.
    expect((iconElement(root) as SVGElement).style.color).toBe(
      "rgb(18, 142, 229)",
    );
  });
});

describe("background of a color with an alpha", () => {
  it.each(["#ff000080", "rgba(255, 0, 0, 0.5)"])(
    "fills %s with the same opaque color as the canvas",
    color => {
      const root = renderSymbol({ color });

      expect(backgroundGroup(root)).toHaveAttribute(
        "fill",
        "rgb(254, 205, 197)",
      );
    },
  );
});

describe("backward compatibility: saved background opacity", () => {
  // Older builds stored `backgroundOpacity` per vertex type, a number from 0
  // to 1 that defaulted to 0.4, and drew the background color at that
  // opacity. Stored styles still carry it, so don't delete this without a
  // migration that drops the field.
  it.each([1, 0.1])(
    "fills a style saved with background opacity %s like the default",
    backgroundOpacity => {
      const root = renderSymbol({ color: "#128EE5", backgroundOpacity });
      const background = backgroundGroup(root);

      expect(background).toHaveAttribute("fill", "rgb(201, 222, 242)");
      expect(background).not.toHaveAttribute("fill-opacity");
    },
  );
});
