// @vitest-environment jsdom

// DEV NOTE: happy-dom's DOMParser is not reliable for the svg render path.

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

import { restyleTypes } from "@/components/Graph/canvas/restyleTypes";
import { drawnTypesOn } from "@/components/Graph/hooks/useManageStyles";
import {
  createVertexType,
  getAppStore,
  userVertexStylesAtom,
  type VertexStyleStorage,
  type VertexType,
} from "@/core";
import { iconRegistry } from "@/core/icons";
import { LABELS } from "@/utils";
import {
  createHeadlessGraph,
  createRandomVertexTypeConfig,
  DbState,
  renderHookWithState,
  resolvedStyle,
} from "@/utils/testing";

import useGraphStyles from "./useGraphStyles";

function vertexElement(id: string, type: string): cytoscape.ElementDefinition {
  return { group: "nodes", data: { id, type } };
}

/** Adds the type to the active schema, with the style stored for it. */
function withVertexType(
  dbState: DbState,
  type: VertexType,
  style: Omit<VertexStyleStorage, "type">,
) {
  dbState.activeSchema.vertices.push({
    ...createRandomVertexTypeConfig(),
    type,
  });
  dbState.addVertexStyle(type, style);
}

function backgroundImage(element: cytoscape.SingularElementReturnValue) {
  return resolvedStyle(element, ["background-image"])["background-image"];
}

describe("useGraphStyles icons", () => {
  beforeEach(() => {
    iconRegistry.reset();
  });

  it("draws a highlighted vertex's icon in the highlight color", () => {
    const dbState = new DbState();
    const person = createVertexType("Person");
    withVertexType(dbState, person, {
      color: "#0000ff",
      highlightProperty: "enabled",
      highlightColor: "#ff0000",
    });

    const { result } = renderHookWithState(() => useGraphStyles(), dbState);
    const cy = createHeadlessGraph(result.current.styles, [
      { group: "nodes", data: { id: "plain", type: person } },
      {
        group: "nodes",
        data: { id: "enabled", type: person, isHighlighted: true },
      },
    ]);
    const icon = (id: string) =>
      // The icon is a data url nested in the canvas image, so it is encoded twice.
      decodeURIComponent(
        decodeURIComponent(backgroundImage(cy.getElementById(id))),
      );

    expect(icon("plain")).toContain("#0000ff");
    expect(icon("enabled")).toContain("#ff0000");
    expect(icon("enabled")).not.toContain("#0000ff");
  });

  it("draws a blank node with the default icon", () => {
    const dbState = new DbState();
    dbState.vertexStyles.clear();

    const { result } = renderHookWithState(() => useGraphStyles(), dbState);
    const cy = createHeadlessGraph(result.current.styles, [
      { group: "nodes", data: { id: "blank", type: LABELS.MISSING_TYPE } },
    ]);

    expect(
      backgroundImage(cy.getElementById("blank")).startsWith(
        "data:image/svg+xml;utf8,",
      ),
    ).toBe(true);
  });

  it("draws a blank node with the default icon when the schema has no vertex types", () => {
    const dbState = new DbState();
    dbState.activeSchema.vertices = [];

    const { result } = renderHookWithState(() => useGraphStyles(), dbState);
    const cy = createHeadlessGraph(result.current.styles, [
      { group: "nodes", data: { id: "blank", type: LABELS.MISSING_TYPE } },
    ]);

    expect(
      backgroundImage(cy.getElementById("blank")).startsWith(
        "data:image/svg+xml;utf8,",
      ),
    ).toBe(true);
  });

  it("draws a blank node with the default vertex style", () => {
    const dbState = new DbState();
    dbState.vertexStyles.clear();

    const { result } = renderHookWithState(() => useGraphStyles(), dbState);
    const cy = createHeadlessGraph(result.current.styles, [
      { group: "nodes", data: { id: "blank", type: LABELS.MISSING_TYPE } },
    ]);

    expect(
      resolvedStyle(cy.getElementById("blank"), [
        "background-color",
        "background-opacity",
        "shape",
        "width",
        "height",
      ]),
    ).toStrictEqual({
      "background-color": "rgb(18,142,229)",
      "background-opacity": "0.4",
      shape: "ellipse",
      width: "24px",
      height: "24px",
    });
  });

  it("draws a type missing from the schema with the default icon", () => {
    const dbState = new DbState();
    dbState.vertexStyles.clear();

    const { result } = renderHookWithState(() => useGraphStyles(), dbState);
    const cy = createHeadlessGraph(result.current.styles, [
      vertexElement("unknown", "Unknown"),
    ]);

    expect(
      backgroundImage(cy.getElementById("unknown")).startsWith(
        "data:image/svg+xml;utf8,",
      ),
    ).toBe(true);
  });

  it("shows an icon that resolves after the first draw", async () => {
    const person = createVertexType("Person");
    const dbState = new DbState();
    withVertexType(dbState, person, {});

    const { result } = renderHookWithState(() => useGraphStyles(), dbState);
    act(() => {
      getAppStore().set(userVertexStylesAtom, prev =>
        new Map(prev).set(person, {
          type: person,
          iconUrl: "lucide:user",
          iconImageType: "image/svg+xml",
        }),
      );
    });
    const cy = createHeadlessGraph(result.current.styles, [
      { group: "nodes", data: { id: "v", type: person } },
    ]);
    onTestFinished(
      result.current.subscribeStyles(
        stale => restyleTypes(cy, stale),
        drawnTypesOn(cy),
      ),
    );

    expect(backgroundImage(cy.getElementById("v"))).toBe("none");
    await waitFor(() => {
      expect(
        backgroundImage(cy.getElementById("v")).startsWith(
          "data:image/svg+xml;utf8,",
        ),
      ).toBe(true);
    });
  });

  it("reports the type whose icon resolved", async () => {
    const person = createVertexType("Person");
    const dbState = new DbState();
    withVertexType(dbState, person, {});

    const { result } = renderHookWithState(() => useGraphStyles(), dbState);
    act(() => {
      getAppStore().set(userVertexStylesAtom, prev =>
        new Map(prev).set(person, {
          type: person,
          iconUrl: "lucide:user",
          iconImageType: "image/svg+xml",
        }),
      );
    });
    const cy = createHeadlessGraph(result.current.styles, [
      { group: "nodes", data: { id: "v", type: person } },
    ]);
    backgroundImage(cy.getElementById("v"));
    const onStale = vi.fn();
    onTestFinished(result.current.subscribeStyles(onStale, drawnTypesOn(cy)));

    await waitFor(() => expect(onStale).toHaveBeenCalled());

    expect(onStale.mock.calls).toStrictEqual([
      [{ vertexTypes: new Set([person]), edgeTypes: new Set() }],
    ]);
  });

  it("reports an icon that resolved while unsubscribed", async () => {
    const person = createVertexType("Person");
    const dbState = new DbState();
    withVertexType(dbState, person, {});

    const { result } = renderHookWithState(() => useGraphStyles(), dbState);
    act(() => {
      getAppStore().set(userVertexStylesAtom, prev =>
        new Map(prev).set(person, {
          type: person,
          iconUrl: "lucide:user",
          iconImageType: "image/svg+xml",
        }),
      );
    });
    const cy = createHeadlessGraph(result.current.styles, [
      { group: "nodes", data: { id: "v", type: person } },
    ]);
    backgroundImage(cy.getElementById("v"));
    await waitFor(() => expect(iconRegistry.pendingCount).toBe(0));
    const onStale = vi.fn();

    onTestFinished(result.current.subscribeStyles(onStale, drawnTypesOn(cy)));

    expect(onStale.mock.calls).toStrictEqual([
      [{ vertexTypes: new Set([person]), edgeTypes: new Set() }],
    ]);
  });

  it("never restyles for an icon that resolves just before unsubscribing", async () => {
    const person = createVertexType("Person");
    const dbState = new DbState();
    withVertexType(dbState, person, {
      iconUrl: "lucide:user",
      iconImageType: "image/svg+xml",
    });
    const { result } = renderHookWithState(() => useGraphStyles(), dbState);
    const cy = createHeadlessGraph(result.current.styles, [
      { group: "nodes", data: { id: "v", type: person } },
    ]);
    backgroundImage(cy.getElementById("v"));
    const onStale = vi.fn();
    const unsubscribe = result.current.subscribeStyles(
      onStale,
      drawnTypesOn(cy),
    );
    // Registered after the canvas's listener, so it unsubscribes once the restyle is queued.
    onTestFinished(iconRegistry.subscribe(unsubscribe));

    await waitFor(() => expect(iconRegistry.pendingCount).toBe(0));
    await new Promise(resolve => setTimeout(resolve, 0));

    expect(onStale).not.toHaveBeenCalled();
  });

  it("leaves the canvas alone when an icon fails after the first draw", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const missing = createVertexType("Missing");
    const dbState = new DbState();
    withVertexType(dbState, missing, {
      iconUrl: "lucide:not-a-real-icon-name-xyz",
      iconImageType: "image/svg+xml",
    });
    const { result } = renderHookWithState(() => useGraphStyles(), dbState);
    const cy = createHeadlessGraph(result.current.styles, [
      vertexElement("v", missing),
    ]);
    const firstImage = backgroundImage(cy.getElementById("v"));
    const onStale = vi.fn();
    onTestFinished(result.current.subscribeStyles(onStale, drawnTypesOn(cy)));

    await waitFor(() => expect(iconRegistry.pendingCount).toBe(0));
    await new Promise(resolve => setTimeout(resolve, 0));

    expect({ firstImage, restyles: onStale.mock.calls.length }).toStrictEqual({
      firstImage: "none",
      restyles: 0,
    });
  });

  it("walks the canvas once when an icon resolves for many removed types", async () => {
    const dbState = new DbState();
    const removedTypes = Array.from({ length: 20 }, (_, i) =>
      createVertexType(`Removed${i}`),
    );
    for (const type of removedTypes) {
      withVertexType(dbState, type, {
        iconUrl: "lucide:user",
        iconImageType: "image/svg+xml",
      });
    }
    const { result } = renderHookWithState(() => useGraphStyles(), dbState);
    const cy = createHeadlessGraph(result.current.styles, [
      ...removedTypes.map(type => vertexElement(type, type)),
      ...Array.from({ length: 20 }, (_, i) =>
        vertexElement(`other${i}`, "Other"),
      ),
    ]);
    backgroundImage(cy.getElementById(removedTypes[0]));
    const onStale = vi.fn();
    onTestFinished(result.current.subscribeStyles(onStale, drawnTypesOn(cy)));
    cy.nodes()
      .filter(node => node.data("type") !== "Other")
      .remove();
    const walks = vi.spyOn(cy, "elements");

    await waitFor(() => expect(iconRegistry.pendingCount).toBe(0));
    await new Promise(resolve => setTimeout(resolve, 0));

    expect({
      restyles: onStale.mock.calls.length,
      walks: walks.mock.calls.length,
    }).toStrictEqual({ restyles: 0, walks: 1 });
  });
});
