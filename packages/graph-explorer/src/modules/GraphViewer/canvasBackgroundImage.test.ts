// @vitest-environment jsdom

// DEV NOTE: happy-dom's DOMParser is not reliable for the svg render path.

import { waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vite-plus/test";

import type { VertexStyle } from "@/core";

import { createVertexType } from "@/core/entities/vertex";
import { iconRegistry } from "@/core/icons";
import { createRandomVertexStyle, createSvgIconDataUrl } from "@/utils/testing";

import {
  canvasBackgroundImage,
  requestCanvasIcons,
} from "./canvasBackgroundImage";

const SVG_A = createSvgIconDataUrl(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="currentColor" d="M4 4h16v16H4z"/></svg>`,
);
const SVG_B = createSvgIconDataUrl(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/></svg>`,
);

function makeConfig(icon: Partial<VertexStyle>): VertexStyle {
  const base = createRandomVertexStyle();
  return { ...base, ...icon };
}

/** The config's background image once its icon has resolved. */
async function resolvedBackgroundImage(config: VertexStyle): Promise<string> {
  requestCanvasIcons([config]);
  return await waitFor(() => {
    const image = canvasBackgroundImage(config);
    expect(image).not.toBeNull();
    return image!;
  });
}

/**
 * The wrapper nests the icon as its own data uri, so the icon's markup is
 * encoded twice. Safe for these fixtures: base64 and our test svgs contain no
 * literal `%`.
 */
function decodeIcon(url: string): string {
  return decodeURIComponent(decodeURIComponent(url));
}

describe("canvasBackgroundImage", () => {
  beforeEach(() => {
    iconRegistry.reset();
  });

  // Issue #2108, the case the wrapper alone does not solve: without a viewBox
  // the nested image has no intrinsic ratio for `preserveAspectRatio` to fit,
  // so it fills the padded box and comes out square — the original bug. A
  // synthesized viewBox is what keeps a plain `<svg width height>` export,
  // which is exactly what many icon exporters produce, from being squashed.
  it("carries a synthesized viewBox for an svg that declares only width and height", async () => {
    const config = makeConfig({
      type: createVertexType("NoViewBox"),
      iconUrl: createSvgIconDataUrl(
        `<svg width="400" height="100" xmlns="http://www.w3.org/2000/svg"><rect width="400" height="100"/></svg>`,
      ),
      iconImageType: "image/svg+xml",
    });

    expect(decodeIcon(await resolvedBackgroundImage(config))).toContain(
      'viewBox="0 0 400 100"',
    );
  });

  // Same fix, the other axis: a tall icon must synthesize a viewBox that
  // keeps height as the dominant dimension, not just width.
  it("carries a synthesized viewBox for a tall svg that declares only width and height", async () => {
    const config = makeConfig({
      type: createVertexType("TallNoViewBox"),
      iconUrl: createSvgIconDataUrl(
        `<svg width="100" height="400" xmlns="http://www.w3.org/2000/svg"><rect width="100" height="400"/></svg>`,
      ),
      iconImageType: "image/svg+xml",
    });

    expect(decodeIcon(await resolvedBackgroundImage(config))).toContain(
      'viewBox="0 0 100 400"',
    );
  });

  it("styles an svg into a data uri", async () => {
    const config = makeConfig({
      type: createVertexType("Svg"),
      iconUrl: SVG_A,
      iconImageType: "image/svg+xml",
      color: "#FF0000",
    });

    const url = await resolvedBackgroundImage(config);
    expect(url.startsWith("data:image/svg+xml;utf8,")).toBe(true);
    expect(decodeIcon(url)).toContain("color:#FF0000");
  });

  it("styles a lucide icon into a data uri carrying the node color", async () => {
    const config = makeConfig({
      type: createVertexType("Lucide"),
      iconUrl: "lucide:user",
      iconImageType: "image/svg+xml",
      color: "#00FF00",
    });

    const url = await resolvedBackgroundImage(config);
    expect(url.startsWith("data:image/svg+xml;utf8,")).toBe(true);
    expect(decodeIcon(url)).toContain("color:#00FF00");
  });

  it("styles an icon in the node's palette color when it has one", async () => {
    const config = makeConfig({
      type: createVertexType("Palette"),
      iconUrl: "lucide:user",
      iconImageType: "image/svg+xml",
      colorToken: "blue-strong",
      color: "#00FF00",
    });

    const url = await resolvedBackgroundImage(config);
    expect(decodeIcon(url)).toContain("color:#1d5fa1");
    expect(decodeIcon(url)).not.toContain("color:#00FF00");
  });

  it("returns none for a style without an icon", () => {
    const none = makeConfig({ type: createVertexType("None"), iconUrl: "" });

    expect(canvasBackgroundImage(none)).toBe("none");
  });

  it("returns none for an icon that cannot resolve", async () => {
    const unknownLucide = makeConfig({
      type: createVertexType("Unknown"),
      iconUrl: "lucide:not-a-real-icon-name-xyz",
      iconImageType: "image/svg+xml",
    });

    requestCanvasIcons([unknownLucide]);
    await waitFor(() => expect(iconRegistry.pendingCount).toBe(0));

    expect(canvasBackgroundImage(unknownLucide)).toBe("none");
  });

  it("renders one icon in two colors for two vertex types", async () => {
    const red = makeConfig({
      type: createVertexType("Red"),
      iconUrl: SVG_A,
      iconImageType: "image/svg+xml",
      color: "#FF0000",
    });
    const blue = makeConfig({
      type: createVertexType("Blue"),
      iconUrl: SVG_A,
      iconImageType: "image/svg+xml",
      color: "#0000FF",
    });

    expect(decodeIcon(await resolvedBackgroundImage(red))).toContain(
      "color:#FF0000",
    );
    expect(decodeIcon(await resolvedBackgroundImage(blue))).toContain(
      "color:#0000FF",
    );
    // One icon identity, so one entry — color is applied by a pure transform.
    expect(iconRegistry.getSnapshot().size).toBe(1);
  });

  // Fan-out regression guard: many vertex types sharing a small icon pool must
  // do the work once per UNIQUE ICON, not once per vertex type. A prior
  // implementation created one query (and one observer) per vertex type, which
  // locked up the schema view at ~10k types.
  it("resolves the whole vertex set with one entry per unique icon", async () => {
    const iconPool: Array<Partial<VertexStyle>> = [
      { iconUrl: "lucide:plane", iconImageType: "image/svg+xml" },
      { iconUrl: "lucide:user", iconImageType: "image/svg+xml" },
      { iconUrl: SVG_A, iconImageType: "image/svg+xml" },
      { iconUrl: SVG_B, iconImageType: "image/svg+xml" },
      { iconUrl: "data:image/png;base64,QUJD", iconImageType: "image/png" },
      { iconUrl: "", iconImageType: "image/svg+xml" },
    ];
    const colorPool = ["#128EE5", "#FF0000", "#00FF00"];

    const configs: VertexStyle[] = [];
    for (let i = 0; i < 500; i++) {
      configs.push(
        makeConfig({
          type: createVertexType(`Type_${i}`),
          color: colorPool[i % colorPool.length],
          ...iconPool[i % iconPool.length],
        }),
      );
    }
    const resolvable = configs.filter(c => c.iconUrl);

    requestCanvasIcons(configs);
    await waitFor(() => {
      const images = configs.map(canvasBackgroundImage);
      expect(
        images.filter(image => image !== null && image !== "none"),
      ).toHaveLength(resolvable.length);
    });

    expect(iconRegistry.getSnapshot().size).toBe(5);
  });
});
