// @vitest-environment happy-dom
import type cytoscape from "cytoscape";

import { act, waitFor } from "@testing-library/react";
import {
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from "vite-plus/test";

import type { GraphProps } from "@/components/Graph";

import { drawnTypesOn } from "@/components/Graph/canvas/canvasStyles";
import { restyleTypes } from "@/components/Graph/canvas/restyleTypes";
import { recordRestyles } from "@/components/Graph/canvas/testing";
import {
  createEdgeType,
  createVertexType,
  type EdgeTypeConfig,
  getAppStore,
  userEdgeStylesAtom,
  userVertexStylesAtom,
  type VertexTypeConfig,
} from "@/core";
import { iconRegistry } from "@/core/icons";
import {
  createHeadlessGraph,
  createRandomEdgeTypeConfig,
  createRandomVertexTypeConfig,
  DbState,
  renderHookWithState,
  resolvedStyle,
} from "@/utils/testing";

import useGraphStyles, { type GraphStyles } from "./useGraphStyles";

// A data: raster resolves synchronously to its url, so this test can exercise
// the real icon pipeline and still pin the expected background image.
const RASTER_ICON = {
  iconUrl: "data:image/png;base64,QUJD",
  iconImageType: "image/png",
} as const;

const SOURCE_ID = "source";
const TARGET_ID = "target";

function vertexElement(id: string, type: string): cytoscape.ElementDefinition {
  return { group: "nodes", data: { id, type } };
}

function edgeElement(
  id: string,
  type: string,
  displayName: string,
): cytoscape.ElementDefinition {
  return {
    group: "edges",
    data: { id, type, displayName, source: SOURCE_ID, target: TARGET_ID },
  };
}

/** Edge elements together with the source and target nodes they need. */
function withEndpoints(
  ...edges: cytoscape.ElementDefinition[]
): cytoscape.ElementDefinition[] {
  return [
    vertexElement(SOURCE_ID, "Endpoint"),
    vertexElement(TARGET_ID, "Endpoint"),
    ...edges,
  ];
}

describe("useGraphStyles", () => {
  let dbState: DbState;

  function getStyles(result: { current: GraphStyles }) {
    return result.current.styles;
  }

  function renderStyles() {
    return renderHookWithState(() => useGraphStyles(), dbState);
  }

  function withEdgeType(type: string, config: Partial<EdgeTypeConfig>) {
    const edgeConfig = {
      ...createRandomEdgeTypeConfig(),
      ...config,
      type: createEdgeType(type),
    };
    dbState.activeSchema.edges.push(edgeConfig);
    dbState.addEdgeStyle(edgeConfig.type, edgeConfig);
  }

  function withVertexType(type: string, config: Partial<VertexTypeConfig>) {
    const vertexConfig = {
      ...createRandomVertexTypeConfig(),
      ...config,
      type: createVertexType(type),
    };
    dbState.activeSchema.vertices.push(vertexConfig);
    dbState.addVertexStyle(vertexConfig.type, vertexConfig);
  }

  function setVertexStyle(type: string, style: { color: string }) {
    const vertexType = createVertexType(type);
    act(() => {
      getAppStore().set(userVertexStylesAtom, prev =>
        new Map(prev).set(vertexType, { type: vertexType, ...style }),
      );
    });
  }

  function styleOfEdge(
    styles: GraphProps["styles"],
    type: string,
    properties: string[],
  ) {
    const cy = createHeadlessGraph(
      styles,
      withEndpoints(edgeElement("e", type, `${type} name`)),
    );
    return resolvedStyle(cy.getElementById("e"), properties);
  }

  function styleOfVertex(
    styles: GraphProps["styles"],
    type: string,
    properties: string[],
  ) {
    const cy = createHeadlessGraph(styles, [vertexElement("v", type)]);
    return resolvedStyle(cy.getElementById("v"), properties);
  }

  beforeEach(() => {
    iconRegistry.reset();
    dbState = new DbState();
    dbState.activeSchema.vertices = [];
    dbState.activeSchema.edges = [];
  });

  it("serves every type through one node rule and one edge rule", () => {
    withVertexType("Person", {});
    withVertexType("Company", {});
    withVertexType("City", {});
    withEdgeType("KNOWS", {});
    withEdgeType("WORKS_AT", {});
    withEdgeType("LIVES_IN", {});

    const { result } = renderStyles();

    expect(Object.keys(getStyles(result))).toStrictEqual([
      "node[type]",
      "edge[type]",
    ]);
  });

  it("styles a vertex by its type", async () => {
    withVertexType("Person", {
      ...RASTER_ICON,
      color: "#128EE5",
      borderColor: "#000000",
      borderWidth: 2,
      borderStyle: "solid",
      shape: "ellipse",
    });

    const { result } = renderStyles();

    await waitFor(() => {
      const style = styleOfVertex(getStyles(result), "Person", [
        "background-image",
        "background-color",
        "background-opacity",
        "border-color",
        "border-width",
        "border-opacity",
        "border-style",
        "shape",
        "width",
        "height",
      ]);
      // The raster is wrapped in a padded square svg so the canvas can fit it
      // without measuring (issue #2108). Decode and check the wrapper nests the
      // icon's real url, since a bare prefix check passes for a lost url too.
      const backgroundImage = style["background-image"];
      expect(backgroundImage.startsWith("data:image/svg+xml;utf8,")).toBe(true);
      expect(decodeURIComponent(backgroundImage)).toContain(
        RASTER_ICON.iconUrl,
      );
      expect(style).toStrictEqual({
        "background-image": backgroundImage,
        "background-color": "rgb(201,222,242)",
        "background-opacity": "1",
        "border-color": "rgb(0,0,0)",
        "border-width": "2px",
        "border-opacity": "1",
        "border-style": "solid",
        shape: "ellipse",
        width: "24px",
        height: "24px",
      });
    });
  });

  it("styles an edge by its type", () => {
    withEdgeType("KNOWS", {
      labelColor: "#17457b",
      lineColor: "#b3b3b3",
      lineStyle: "solid",
      lineThickness: 2,
      sourceArrowStyle: "none",
      targetArrowStyle: "triangle",
      labelBackgroundOpacity: 0.8,
      labelBorderWidth: 1,
      labelBorderColor: "#000000",
      labelBorderStyle: "solid",
    });

    const { result } = renderStyles();

    expect(
      styleOfEdge(getStyles(result), "KNOWS", [
        "label",
        "color",
        "line-color",
        "line-style",
        "source-arrow-shape",
        "source-arrow-color",
        "target-arrow-shape",
        "target-arrow-color",
        "text-background-opacity",
        "text-background-color",
        "text-border-width",
        "text-border-color",
        "text-border-style",
        "width",
        "source-distance-from-node",
        "target-distance-from-node",
      ]),
    ).toStrictEqual({
      label: "KNOWS name",
      color: "rgb(255,255,255)",
      "line-color": "rgb(179,179,179)",
      "line-style": "solid",
      "source-arrow-shape": "none",
      "source-arrow-color": "rgb(179,179,179)",
      "target-arrow-shape": "triangle",
      "target-arrow-color": "rgb(179,179,179)",
      "text-background-opacity": "0.8",
      "text-background-color": "rgb(23,69,123)",
      "text-border-width": "1px",
      "text-border-color": "rgb(0,0,0)",
      "text-border-style": "solid",
      width: "2px",
      "source-distance-from-node": "0px",
      "target-distance-from-node": "0px",
    });
  });

  it("shows the border only when its width is non-zero", () => {
    withVertexType("Bordered", { borderWidth: 3 });
    withVertexType("Borderless", { borderWidth: 0 });

    const { result } = renderStyles();
    const styles = getStyles(result);

    expect(styleOfVertex(styles, "Bordered", ["border-opacity"])).toStrictEqual(
      { "border-opacity": "1" },
    );
    expect(
      styleOfVertex(styles, "Borderless", ["border-opacity"]),
    ).toStrictEqual({ "border-opacity": "0" });
  });

  it("draws dotted lines as short dashes", () => {
    withEdgeType("KNOWS", { lineStyle: "dotted" });

    const { result } = renderStyles();

    expect(
      styleOfEdge(getStyles(result), "KNOWS", [
        "line-style",
        "line-dash-pattern",
      ]),
    ).toStrictEqual({ "line-style": "dashed", "line-dash-pattern": "1 2" });
  });

  it("draws dashed lines with long dashes", () => {
    withEdgeType("KNOWS", { lineStyle: "dashed" });

    const { result } = renderStyles();

    expect(
      styleOfEdge(getStyles(result), "KNOWS", [
        "line-style",
        "line-dash-pattern",
      ]),
    ).toStrictEqual({ "line-style": "dashed", "line-dash-pattern": "5 6" });
  });

  it("draws solid lines", () => {
    withEdgeType("KNOWS", { lineStyle: "solid" });

    const { result } = renderStyles();

    expect(
      styleOfEdge(getStyles(result), "KNOWS", ["line-style"]),
    ).toStrictEqual({ "line-style": "solid" });
  });

  it("picks label text color from the label background", () => {
    withEdgeType("DARK", { labelColor: "#17457b" });
    withEdgeType("LIGHT", { labelColor: "#ffffff" });

    const { result } = renderStyles();
    const styles = getStyles(result);

    expect(styleOfEdge(styles, "DARK", ["color"])).toStrictEqual({
      color: "rgb(255,255,255)",
    });
    expect(styleOfEdge(styles, "LIGHT", ["color"])).toStrictEqual({
      color: "rgb(0,0,0)",
    });
  });

  it("shows no image for a vertex type without an icon", () => {
    withVertexType("Person", { iconUrl: "" });

    const { result } = renderStyles();

    expect(
      styleOfVertex(getStyles(result), "Person", ["background-image"]),
    ).toStrictEqual({ "background-image": "none" });
  });

  it("styles each of several types by its own config", () => {
    withVertexType("Person", { color: "#0000ff" });
    withVertexType("Company", { color: "#ff0000" });
    withEdgeType("KNOWS", { lineColor: "#ffff00" });
    withEdgeType("WORKS_AT", { lineColor: "#00ff00" });

    const { result } = renderStyles();
    const cy = createHeadlessGraph(getStyles(result), [
      vertexElement(SOURCE_ID, "Person"),
      vertexElement(TARGET_ID, "Company"),
      edgeElement("knows", "KNOWS", "knows"),
      edgeElement("works-at", "WORKS_AT", "works at"),
    ]);

    expect(
      [SOURCE_ID, TARGET_ID].map(id =>
        resolvedStyle(cy.getElementById(id), ["background-color"]),
      ),
    ).toStrictEqual([
      { "background-color": "rgb(187,210,255)" },
      { "background-color": "rgb(254,205,197)" },
    ]);
    expect(
      ["knows", "works-at"].map(id =>
        resolvedStyle(cy.getElementById(id), ["line-color"]),
      ),
    ).toStrictEqual([
      { "line-color": "rgb(255,255,0)" },
      { "line-color": "rgb(0,255,0)" },
    ]);
  });

  it("uses the default colors while a color value is incomplete", () => {
    withVertexType("Person", { color: "#FF", borderColor: "#12" });
    withEdgeType("KNOWS", {
      lineColor: "#ff00",
      labelColor: "#1",
      labelBorderColor: "not a color",
    });
    const warn = vi.spyOn(console, "warn");

    const { result } = renderStyles();
    const styles = getStyles(result);

    expect(
      styleOfVertex(styles, "Person", ["background-color", "border-color"]),
    ).toStrictEqual({
      "background-color": "rgb(201,222,242)",
      "border-color": "rgb(18,142,229)",
    });
    expect(
      styleOfEdge(styles, "KNOWS", [
        "line-color",
        "source-arrow-color",
        "target-arrow-color",
        "text-background-color",
        "text-border-color",
        "color",
      ]),
    ).toStrictEqual({
      "line-color": "rgb(179,179,179)",
      "source-arrow-color": "rgb(179,179,179)",
      "target-arrow-color": "rgb(179,179,179)",
      "text-background-color": "rgb(23,69,123)",
      "text-border-color": "rgb(23,69,123)",
      color: "rgb(255,255,255)",
    });
    expect(warn).not.toHaveBeenCalled();
  });

  it("draws named, rgb, and hex colors in any CSS form", () => {
    withVertexType("Person", { color: "red", borderColor: "#abc" });
    withVertexType("Company", { color: "rebeccapurple" });
    withEdgeType("KNOWS", { lineColor: "rgb(0, 128, 0)" });
    withEdgeType("WORKS_AT", { lineColor: "rgb(0 0 255)" });

    const { result } = renderStyles();
    const styles = getStyles(result);

    expect(
      styleOfVertex(styles, "Person", ["background-color", "border-color"]),
    ).toStrictEqual({
      "background-color": "rgb(254,205,197)",
      "border-color": "rgb(170,187,204)",
    });
    expect(
      styleOfVertex(styles, "Company", ["background-color"]),
    ).toStrictEqual({ "background-color": "rgb(213,203,228)" });
    expect(styleOfEdge(styles, "KNOWS", ["line-color"])).toStrictEqual({
      "line-color": "rgb(0,128,0)",
    });
    expect(styleOfEdge(styles, "WORKS_AT", ["line-color"])).toStrictEqual({
      "line-color": "rgb(0,0,255)",
    });
  });

  it("fills a vertex stored with an undefined color with the default", () => {
    withVertexType("Person", { color: undefined });

    const { result } = renderStyles();
    const styles = getStyles(result);

    expect(styleOfVertex(styles, "Person", ["background-color"])).toStrictEqual(
      { "background-color": "rgb(201,222,242)" },
    );
  });

  it("fills a vertex whose color has an alpha with the same opaque color", () => {
    withVertexType("Hex", { color: "#ff000080" });
    withVertexType("Rgba", { color: "rgba(255, 0, 0, 0.5)" });

    const { result } = renderStyles();
    const styles = getStyles(result);

    for (const type of ["Hex", "Rgba"]) {
      expect(
        styleOfVertex(styles, type, ["background-color", "background-opacity"]),
      ).toStrictEqual({
        "background-color": "rgb(254,205,197)",
        "background-opacity": "1",
      });
    }
  });

  it("styles types whose names contain selector characters", () => {
    const vertexType = String.raw`Person "VIP"] \ x`;
    const edgeType = String.raw`KNOWS "well"] \ y`;
    withVertexType(vertexType, { color: "#0000ff" });
    withVertexType("Plain", { color: "#ff0000" });
    withEdgeType(edgeType, { lineColor: "#ffff00" });
    const warn = vi.spyOn(console, "warn");

    const { result } = renderStyles();
    const styles = getStyles(result);

    expect(
      styleOfVertex(styles, vertexType, ["background-color"]),
    ).toStrictEqual({ "background-color": "rgb(187,210,255)" });
    expect(styleOfVertex(styles, "Plain", ["background-color"])).toStrictEqual({
      "background-color": "rgb(254,205,197)",
    });
    expect(styleOfEdge(styles, edgeType, ["line-color"])).toStrictEqual({
      "line-color": "rgb(255,255,0)",
    });
    expect(warn).not.toHaveBeenCalled();
  });

  it("styles a type missing from the schema with the default style", () => {
    const { result } = renderStyles();
    const styles = getStyles(result);

    expect(
      styleOfVertex(styles, "Unknown", [
        "background-color",
        "background-opacity",
        "shape",
      ]),
    ).toStrictEqual({
      "background-color": "rgb(201,222,242)",
      "background-opacity": "1",
      shape: "ellipse",
    });
    expect(
      styleOfEdge(styles, "UNKNOWN", [
        "line-color",
        "width",
        "target-arrow-shape",
        "color",
      ]),
    ).toStrictEqual({
      "line-color": "rgb(179,179,179)",
      width: "2px",
      "target-arrow-shape": "triangle",
      color: "rgb(255,255,255)",
    });
  });

  it("styles a vertex type missing from the schema with its stored style", () => {
    dbState.addVertexStyle(createVertexType("Unknown"), {
      color: "#ff0000",
      shape: "rectangle",
    });
    const { result } = renderStyles();
    const styles = getStyles(result);

    expect(
      styleOfVertex(styles, "Unknown", ["background-color", "shape"]),
    ).toStrictEqual({
      "background-color": "rgb(254,205,197)",
      shape: "rectangle",
    });
  });

  it("styles an edge type missing from the schema with its stored style", () => {
    dbState.addEdgeStyle(createEdgeType("UNKNOWN"), {
      lineColor: "#00ff00",
      lineThickness: 5,
    });
    const { result } = renderStyles();
    const styles = getStyles(result);

    expect(
      styleOfEdge(styles, "UNKNOWN", ["line-color", "width"]),
    ).toStrictEqual({ "line-color": "rgb(0,255,0)", width: "5px" });
  });

  it("restyles elements when a type's config changes", () => {
    withVertexType("Person", { color: "#ff0000" });

    const { result } = renderStyles();
    const cy = createHeadlessGraph(getStyles(result), [
      vertexElement("v", "Person"),
    ]);
    expect(
      resolvedStyle(cy.getElementById("v"), ["background-color"]),
    ).toStrictEqual({ "background-color": "rgb(254,205,197)" });
    onTestFinished(
      result.current.subscribeStyles(
        stale => restyleTypes(cy, stale),
        drawnTypesOn(cy),
      ),
    );

    setVertexStyle("Person", { color: "#00ff00" });

    expect(
      resolvedStyle(cy.getElementById("v"), ["background-color"]),
    ).toStrictEqual({ "background-color": "rgb(211,247,207)" });
  });

  it("restyles only the elements of the type whose style changed", () => {
    withVertexType("Person", { color: "#ff0000" });
    withVertexType("Company", { color: "#0000ff" });
    const { result } = renderStyles();
    const cy = createHeadlessGraph(getStyles(result), [
      vertexElement("p1", "Person"),
      vertexElement("p2", "Person"),
      vertexElement("c", "Company"),
    ]);
    resolvedStyle(cy.getElementById("p1"), ["background-color"]);
    onTestFinished(
      result.current.subscribeStyles(
        stale => restyleTypes(cy, stale),
        drawnTypesOn(cy),
      ),
    );
    const restyled = recordRestyles(cy);

    setVertexStyle("Person", { color: "#00ff00" });

    expect({
      restyled,
      colors: ["p1", "p2", "c"].map(id =>
        resolvedStyle(cy.getElementById(id), ["background-color"]),
      ),
    }).toStrictEqual({
      restyled: ["p1", "p2"],
      colors: [
        { "background-color": "rgb(211,247,207)" },
        { "background-color": "rgb(211,247,207)" },
        { "background-color": "rgb(187,210,255)" },
      ],
    });
  });

  it("reports the drawn vertex type whose style changed", () => {
    withVertexType("Person", { color: "#ff0000" });
    withVertexType("Company", { color: "#0000ff" });
    const { result } = renderStyles();
    const cy = createHeadlessGraph(getStyles(result), [
      vertexElement("person", "Person"),
      vertexElement("company", "Company"),
    ]);
    resolvedStyle(cy.getElementById("person"), ["background-color"]);
    const onStale = vi.fn();
    onTestFinished(result.current.subscribeStyles(onStale, drawnTypesOn(cy)));

    setVertexStyle("Person", { color: "#00ff00" });

    expect(onStale.mock.calls).toStrictEqual([
      [{ vertexTypes: new Set(["Person"]), edgeTypes: new Set() }],
    ]);
  });

  it("reports the drawn edge type whose style changed", () => {
    withEdgeType("ROUTE", { lineColor: "#ff0000" });
    const { result } = renderStyles();
    const cy = createHeadlessGraph(
      getStyles(result),
      withEndpoints(edgeElement("e", "ROUTE", "ROUTE name")),
    );
    resolvedStyle(cy.getElementById("e"), ["line-color"]);
    const onStale = vi.fn();
    onTestFinished(result.current.subscribeStyles(onStale, drawnTypesOn(cy)));

    const route = createEdgeType("ROUTE");
    act(() => {
      getAppStore().set(userEdgeStylesAtom, prev =>
        new Map(prev).set(route, { type: route, lineColor: "#00ff00" }),
      );
    });

    expect(onStale.mock.calls).toStrictEqual([
      [{ vertexTypes: new Set(), edgeTypes: new Set(["ROUTE"]) }],
    ]);
  });

  it("reports the types changed while unsubscribed", () => {
    withVertexType("Person", { color: "#ff0000" });
    const { result } = renderStyles();
    const cy = createHeadlessGraph(getStyles(result), [
      vertexElement("v", "Person"),
    ]);
    resolvedStyle(cy.getElementById("v"), ["background-color"]);
    setVertexStyle("Person", { color: "#00ff00" });
    const onStale = vi.fn();

    onTestFinished(result.current.subscribeStyles(onStale, drawnTypesOn(cy)));

    expect(onStale.mock.calls).toStrictEqual([
      [{ vertexTypes: new Set(["Person"]), edgeTypes: new Set() }],
    ]);
  });

  it("reports the edge types changed while unsubscribed", () => {
    withEdgeType("ROUTE", { lineColor: "#ff0000" });
    const { result } = renderStyles();
    const cy = createHeadlessGraph(
      getStyles(result),
      withEndpoints(edgeElement("e", "ROUTE", "ROUTE name")),
    );
    resolvedStyle(cy.getElementById("e"), ["line-color"]);
    const route = createEdgeType("ROUTE");
    act(() => {
      getAppStore().set(userEdgeStylesAtom, prev =>
        new Map(prev).set(route, { type: route, lineColor: "#00ff00" }),
      );
    });
    const onStale = vi.fn();

    onTestFinished(result.current.subscribeStyles(onStale, drawnTypesOn(cy)));

    expect(onStale.mock.calls).toStrictEqual([
      [{ vertexTypes: new Set(), edgeTypes: new Set(["ROUTE"]) }],
    ]);
  });

  it("restyles an edge when its type's style changes", () => {
    withEdgeType("ROUTE", { lineColor: "#ff0000" });

    const { result } = renderStyles();
    const cy = createHeadlessGraph(
      getStyles(result),
      withEndpoints(edgeElement("e", "ROUTE", "ROUTE name")),
    );
    expect(resolvedStyle(cy.getElementById("e"), ["line-color"])).toStrictEqual(
      { "line-color": "rgb(255,0,0)" },
    );
    onTestFinished(
      result.current.subscribeStyles(
        stale => restyleTypes(cy, stale),
        drawnTypesOn(cy),
      ),
    );

    const route = createEdgeType("ROUTE");
    act(() => {
      getAppStore().set(userEdgeStylesAtom, prev =>
        new Map(prev).set(route, { type: route, lineColor: "#00ff00" }),
      );
    });

    expect(resolvedStyle(cy.getElementById("e"), ["line-color"])).toStrictEqual(
      { "line-color": "rgb(0,255,0)" },
    );
  });

  it("restores the default style when a type's style is reset", () => {
    withVertexType("Person", { color: "#ff0000" });

    const { result } = renderStyles();
    const cy = createHeadlessGraph(getStyles(result), [
      vertexElement("v", "Person"),
    ]);
    expect(
      resolvedStyle(cy.getElementById("v"), ["background-color"]),
    ).toStrictEqual({ "background-color": "rgb(254,205,197)" });
    onTestFinished(
      result.current.subscribeStyles(
        stale => restyleTypes(cy, stale),
        drawnTypesOn(cy),
      ),
    );

    act(() => {
      getAppStore().set(userVertexStylesAtom, prev => {
        const next = new Map(prev);
        next.delete(createVertexType("Person"));
        return next;
      });
    });

    expect(
      resolvedStyle(cy.getElementById("v"), ["background-color"]),
    ).toStrictEqual({ "background-color": "rgb(201,222,242)" });
  });

  it("resolves icons only for the types the canvas draws", () => {
    for (let i = 0; i < 200; i++) {
      withVertexType(`T${i}`, {
        iconUrl: `data:image/png;base64,${btoa(`icon-${i}`)}`,
        iconImageType: "image/png",
      });
    }

    const { result } = renderStyles();
    styleOfVertex(getStyles(result), "T7", ["background-image"]);

    expect(iconRegistry.getSnapshot().size).toBe(1);
  });

  /** Adds one vertex for each of `count` types, each with its own data url icon, to a subscribed canvas. */
  function drawTypesWithDistinctIcons(count: number, onStale: () => void) {
    const types = Array.from({ length: count }, (_, i) => `T${i}`);
    for (const type of types) {
      withVertexType(type, {
        iconUrl: `data:image/png;base64,${btoa(`icon-${type}`)}`,
        iconImageType: "image/png",
      });
    }
    const { result } = renderStyles();
    const cy = createHeadlessGraph(getStyles(result), []);
    onTestFinished(result.current.subscribeStyles(onStale, drawnTypesOn(cy)));
    cy.add(types.map(type => vertexElement(type, type)));
    return types.map(
      type =>
        resolvedStyle(cy.getElementById(type), ["background-image"])[
          "background-image"
        ],
    );
  }

  it("requests the icons of every drawn type at once", () => {
    const request = vi.spyOn(iconRegistry, "request");

    const images = drawTypesWithDistinctIcons(50, () => {});

    expect({
      requests: request.mock.calls.length,
      drawnIcons: images.filter(image => image !== "none").length,
    }).toStrictEqual({ requests: 1, drawnIcons: 50 });
  });

  it("draws icons that resolve during the draw without restyling", async () => {
    const request = vi.spyOn(iconRegistry, "request");
    const onStale = vi.fn();

    drawTypesWithDistinctIcons(50, onStale);
    await new Promise(resolve => setTimeout(resolve, 0));

    expect({
      restyles: onStale.mock.calls.length,
      requests: request.mock.calls.length,
    }).toStrictEqual({ restyles: 0, requests: 1 });
  });

  it("leaves the canvas alone when an undrawn type's style changes", () => {
    withVertexType("Person", { color: "#ff0000" });
    const { result } = renderStyles();
    const cy = createHeadlessGraph(getStyles(result), [
      vertexElement("v", "Person"),
    ]);
    resolvedStyle(cy.getElementById("v"), ["background-color"]);
    const onStale = vi.fn();
    onTestFinished(result.current.subscribeStyles(onStale, drawnTypesOn(cy)));

    setVertexStyle("Company", { color: "#00ff00" });

    expect(onStale).not.toHaveBeenCalled();
  });

  it("leaves the canvas alone when a removed type's style changes", () => {
    withVertexType("Person", { color: "#ff0000" });
    withVertexType("Company", { color: "#0000ff" });
    const { result } = renderStyles();
    const cy = createHeadlessGraph(getStyles(result), [
      vertexElement("person", "Person"),
      vertexElement("company", "Company"),
    ]);
    resolvedStyle(cy.getElementById("person"), ["background-color"]);
    resolvedStyle(cy.getElementById("company"), ["background-color"]);
    const onStale = vi.fn();
    onTestFinished(result.current.subscribeStyles(onStale, drawnTypesOn(cy)));
    cy.getElementById("person").remove();

    setVertexStyle("Person", { color: "#00ff00" });

    expect(onStale).not.toHaveBeenCalled();
  });

  it("walks the canvas once when styles are cleared for many removed types", () => {
    const removedTypes = Array.from({ length: 20 }, (_, i) => `Removed${i}`);
    for (const type of removedTypes) {
      withVertexType(type, { color: "#ff0000" });
    }
    const { result } = renderStyles();
    const cy = createHeadlessGraph(getStyles(result), [
      ...removedTypes.map(type => vertexElement(type, type)),
      vertexElement("other", "Other"),
    ]);
    resolvedStyle(cy.getElementById("other"), ["background-color"]);
    const onStale = vi.fn();
    onTestFinished(result.current.subscribeStyles(onStale, drawnTypesOn(cy)));
    cy.nodes()
      .filter(node => node.data("type") !== "Other")
      .remove();
    const walks = vi.spyOn(cy, "elements");

    act(() => {
      getAppStore().set(userVertexStylesAtom, new Map());
    });

    expect({
      restyles: onStale.mock.calls.length,
      walks: walks.mock.calls.length,
    }).toStrictEqual({ restyles: 0, walks: 1 });
  });

  it("draws a removed type with its new style when it returns", () => {
    withVertexType("Person", { color: "#ff0000" });
    withVertexType("Company", { color: "#0000ff" });
    const { result } = renderStyles();
    const cy = createHeadlessGraph(getStyles(result), [
      vertexElement("person", "Person"),
      vertexElement("company", "Company"),
    ]);
    resolvedStyle(cy.getElementById("person"), ["background-color"]);
    resolvedStyle(cy.getElementById("company"), ["background-color"]);
    onTestFinished(
      result.current.subscribeStyles(
        stale => restyleTypes(cy, stale),
        drawnTypesOn(cy),
      ),
    );
    cy.getElementById("person").remove();
    setVertexStyle("Person", { color: "#00ff00" });

    cy.add(vertexElement("returned", "Person"));

    expect(
      ["returned", "company"].map(id =>
        resolvedStyle(cy.getElementById(id), ["background-color"]),
      ),
    ).toStrictEqual([
      { "background-color": "rgb(211,247,207)" },
      { "background-color": "rgb(187,210,255)" },
    ]);
  });

  it("leaves the canvas alone when an unrelated icon resolves after a broken one", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    withVertexType("Broken", {
      iconUrl: "data:image/svg+xml;base64,not*base64",
      iconImageType: "image/svg+xml",
    });
    const { result } = renderStyles();
    const cy = createHeadlessGraph(getStyles(result), [
      vertexElement("v", "Broken"),
    ]);
    resolvedStyle(cy.getElementById("v"), ["background-image"]);
    const onStale = vi.fn();
    onTestFinished(result.current.subscribeStyles(onStale, drawnTypesOn(cy)));

    iconRegistry.request([{ kind: "raster", url: RASTER_ICON.iconUrl }]);
    await new Promise(resolve => setTimeout(resolve, 0));

    expect(onStale).not.toHaveBeenCalled();
  });

  it("stops restyling once unsubscribed", () => {
    withVertexType("Person", { color: "#ff0000" });
    const { result } = renderStyles();
    const cy = createHeadlessGraph(getStyles(result), [
      vertexElement("v", "Person"),
    ]);
    resolvedStyle(cy.getElementById("v"), ["background-color"]);
    const onStale = vi.fn();
    const unsubscribe = result.current.subscribeStyles(
      onStale,
      drawnTypesOn(cy),
    );
    unsubscribe();

    setVertexStyle("Person", { color: "#00ff00" });

    expect(onStale).not.toHaveBeenCalled();
  });

  it("catches up on style changes made while unsubscribed", () => {
    withVertexType("Person", { color: "#ff0000" });
    const { result } = renderStyles();
    const cy = createHeadlessGraph(getStyles(result), [
      vertexElement("v", "Person"),
    ]);
    expect(
      resolvedStyle(cy.getElementById("v"), ["background-color"]),
    ).toStrictEqual({ "background-color": "rgb(254,205,197)" });

    setVertexStyle("Person", { color: "#00ff00" });
    onTestFinished(
      result.current.subscribeStyles(
        stale => restyleTypes(cy, stale),
        drawnTypesOn(cy),
      ),
    );

    expect(
      resolvedStyle(cy.getElementById("v"), ["background-color"]),
    ).toStrictEqual({ "background-color": "rgb(211,247,207)" });
  });

  it("falls back to defaults for style fields stored as undefined", () => {
    withEdgeType("MINIMAL", {
      labelBackgroundOpacity: undefined,
      labelBorderWidth: undefined,
      labelColor: undefined,
    });
    const warn = vi.spyOn(console, "warn");

    const { result } = renderStyles();

    expect(
      styleOfEdge(getStyles(result), "MINIMAL", [
        "text-background-opacity",
        "text-background-color",
        "text-border-width",
      ]),
    ).toStrictEqual({
      "text-background-opacity": "0.7",
      "text-background-color": "rgb(23,69,123)",
      "text-border-width": "0px",
    });
    expect(warn).not.toHaveBeenCalled();
  });

  describe("backward compatibility: saved background opacity", () => {
    // Older builds stored `backgroundOpacity` per vertex type, a number from 0
    // to 1 that defaulted to 0.4, and drew the background color at that
    // opacity. Stored styles still carry it, so don't delete this without a
    // migration that drops the field.
    it.each([1, 0.1])(
      "draws a style saved with background opacity %s like the default",
      backgroundOpacity => {
        withVertexType("Saved", { color: "#128EE5", backgroundOpacity });
        withVertexType("Default", { color: "#128EE5" });

        const { result } = renderStyles();
        const styles = getStyles(result);
        const properties = ["background-color", "background-opacity"];

        expect({
          saved: styleOfVertex(styles, "Saved", properties),
          default: styleOfVertex(styles, "Default", properties),
        }).toStrictEqual({
          saved: {
            "background-color": "rgb(201,222,242)",
            "background-opacity": "1",
          },
          default: {
            "background-color": "rgb(201,222,242)",
            "background-opacity": "1",
          },
        });
      },
    );
  });
});
