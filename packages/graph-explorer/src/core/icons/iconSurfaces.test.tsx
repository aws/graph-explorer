// @vitest-environment jsdom

import { render, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vite-plus/test";

import { VertexSymbol } from "@/components/VertexSymbol/VertexSymbol";
import {
  appDefaultVertexStyle,
  createVertexType,
  type VertexStyle,
} from "@/core";
import {
  canvasBackgroundImage,
  requestCanvasIcons,
} from "@/modules/GraphViewer/canvasBackgroundImage";
import { createSvgIconDataUrl } from "@/utils/testing";

import { iconRegistry } from "./iconRegistry";

const SHARED_ICON = createSvgIconDataUrl(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="currentColor" d="M4 4h16v16H4z"/></svg>`,
);
const OTHER_ICON = createSvgIconDataUrl(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/></svg>`,
);

function style(overrides: Partial<VertexStyle>): VertexStyle {
  return {
    ...appDefaultVertexStyle,
    type: createVertexType("Person"),
    iconUrl: SHARED_ICON,
    iconImageType: "image/svg+xml",
    ...overrides,
  };
}

/** The style's canvas background image once its icon has resolved. */
async function resolvedBackgroundImage(vertexStyle: VertexStyle) {
  requestCanvasIcons([vertexStyle]);
  return await waitFor(() => {
    const image = canvasBackgroundImage(vertexStyle);
    expect(image).not.toBeNull();
    return image!;
  });
}

describe("icon resolution across surfaces", () => {
  // The DOM surface and the canvas are keyed by icon identity in one registry,
  // so the same icon is resolved once no matter how many surfaces want it.
  it("resolves a shared icon once for both the canvas and a vertex symbol", async () => {
    await resolvedBackgroundImage(style({ type: createVertexType("A") }));
    const resolved = iconRegistry.getSnapshot();

    render(<VertexSymbol vertexStyle={style({})} />);

    expect(iconRegistry.getSnapshot()).toBe(resolved);
  });

  // A set-shaped cache key made adding one vertex type re-resolve every icon.
  it("does not re-resolve existing icons when the vertex set grows", async () => {
    await resolvedBackgroundImage(style({ type: createVertexType("A") }));
    const [sharedEntry] = iconRegistry.getSnapshot().values();

    await resolvedBackgroundImage(
      style({ type: createVertexType("B"), iconUrl: OTHER_ICON }),
    );

    // The new icon is added alongside the existing entry, not in place of it.
    expect([...iconRegistry.getSnapshot().values()]).toContain(sharedEntry);
  });

  // Issue #2108: a non-square custom icon (a wide logo, say) must keep its
  // aspect ratio on the canvas rather than being squashed into a square.
  // The uploaded SVG has width/height but no viewBox — exactly what a plain
  // `<svg width height>` export produces — and without a viewBox the wrapper's
  // `preserveAspectRatio` has no ratio to fit and the icon fills the padded box
  // square. So this covers viewBox synthesis end to end.
  it("carries a synthesized viewBox through to the canvas image for a wide custom icon", async () => {
    const url = await resolvedBackgroundImage(
      style({
        type: createVertexType("Wide"),
        iconUrl: createSvgIconDataUrl(
          `<svg width="400" height="100" xmlns="http://www.w3.org/2000/svg"><rect width="400" height="100"/></svg>`,
        ),
      }),
    );
    // The wrapper nests the icon as its own data uri, hence the double decode.
    expect(decodeURIComponent(decodeURIComponent(url))).toContain(
      'viewBox="0 0 400 100"',
    );
    expect(decodeURIComponent(url)).toContain(
      'preserveAspectRatio="xMidYMid meet"',
    );
  });
});
