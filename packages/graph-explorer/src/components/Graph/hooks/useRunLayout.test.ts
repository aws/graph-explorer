// @vitest-environment happy-dom
import type cytoscape from "cytoscape";

import { toast } from "sonner";
import { afterEach, describe, expect, test, vi } from "vite-plus/test";

import type { LayoutName } from "@/core/graphLayout";

import { renderHookWithState } from "@/utils/testing";
import {
  createFakeLayoutTransport,
  createLayoutTestCytoscape,
  type FakeLayoutTransport,
  lastCommand,
} from "@/utils/testing/layoutTesting";

import { LayoutError } from "../layout/LayoutError";
import { LayoutRunner } from "../layout/LayoutRunner";
import useUpdateLayout from "./useRunLayout";

const graphs: cytoscape.Core[] = [];

afterEach(() => {
  graphs.splice(0).forEach(cy => cy.destroy());
});

function setup({
  onLayoutError,
  useAnimation = false,
  initialLayout = "DAGRE_TB",
}: {
  onLayoutError?: (error: LayoutError) => void;
  useAnimation?: boolean;
  initialLayout?: LayoutName;
} = {}) {
  const cy = createLayoutTestCytoscape({ lockedEvery: 0, compound: false });
  graphs.push(cy);
  const { createTransport, transports } = createFakeLayoutTransport();
  const runner = new LayoutRunner({
    cy,
    createTransport,
    onPhaseChange: () => {},
  });
  const onLayoutUpdated = vi.fn();
  let version = 1;
  let layout = initialLayout;
  const { rerender } = renderHookWithState(() =>
    useUpdateLayout({
      cy,
      runner,
      layout,
      additionalLayoutsConfig: {},
      useAnimation,
      onLayoutUpdated,
      onLayoutError,
      graphStructureVersion: version,
    }),
  );
  function changeGraph() {
    version += 1;
    rerender();
  }
  function changeLayout(next: LayoutName) {
    layout = next;
    rerender();
  }
  return { cy, runner, transports, onLayoutUpdated, changeGraph, changeLayout };
}

function transport(transports: FakeLayoutTransport[]): FakeLayoutTransport {
  const last = transports.at(-1);
  if (!last) {
    throw new Error("No transport was created.");
  }
  return last;
}

function respond(
  transports: FakeLayoutTransport[],
  event:
    | { type: "done"; positions: Float64Array<ArrayBuffer> }
    | { type: "error"; kind: "failed"; message: string },
) {
  const fake = transport(transports);
  fake.handlers.onEvent({ ...event, runId: lastCommand(fake).runId });
}

function settle() {
  return new Promise(resolve => setTimeout(resolve, 0));
}

describe("useUpdateLayout", () => {
  test("runs the layout when the graph changes", () => {
    const { transports } = setup();

    const fake = transport(transports);
    expect({
      commands: fake.commands.length,
      locked: lastCommand(fake).request.locked,
    }).toStrictEqual({ commands: 1, locked: new Uint8Array(40) });
  });

  test("holds the previous nodes in place when nodes are added", async () => {
    const { cy, transports, changeGraph } = setup();
    respond(transports, {
      type: "done",
      positions: new Float64Array(2 * cy.nodes().length),
    });
    await settle();

    cy.add([
      { group: "nodes", data: { id: "new-1" } },
      { group: "nodes", data: { id: "new-2" } },
    ]);
    changeGraph();

    expect(lastCommand(transport(transports)).request.locked).toStrictEqual(
      new Uint8Array([...Array.from({ length: 40 }, () => 1), 0, 0]),
    );
  });

  test("re-arranges every node when nodes are added under an animated DAGRE_TB", async () => {
    const { cy, transports, onLayoutUpdated, changeGraph } = setup({
      useAnimation: true,
    });
    respond(transports, {
      type: "done",
      positions: new Float64Array(2 * cy.nodes().length),
    });
    await vi.waitFor(() => expect(onLayoutUpdated).toHaveBeenCalled());

    cy.add({ group: "nodes", data: { id: "new-1" } });
    changeGraph();

    expect(lastCommand(transport(transports)).request.locked).toStrictEqual(
      new Uint8Array(41),
    );
  });

  test("holds the previous nodes when nodes are added under an animated F_COSE", async () => {
    const { cy, transports, onLayoutUpdated, changeGraph } = setup({
      useAnimation: true,
      initialLayout: "F_COSE",
    });
    respond(transports, {
      type: "done",
      positions: new Float64Array(2 * cy.nodes().length),
    });
    await vi.waitFor(() => expect(onLayoutUpdated).toHaveBeenCalled());

    cy.add({ group: "nodes", data: { id: "new-1" } });
    changeGraph();

    expect(lastCommand(transport(transports)).request.locked).toStrictEqual(
      new Uint8Array([...Array.from({ length: 40 }, () => 1), 0]),
    );
  });

  test("holds only placed nodes when a run is superseded", async () => {
    const { cy, transports, changeGraph } = setup();
    respond(transports, {
      type: "done",
      positions: new Float64Array(2 * cy.nodes().length),
    });
    await settle();

    cy.add({ group: "nodes", data: { id: "new-1" } });
    changeGraph();
    cy.add({ group: "nodes", data: { id: "new-2" } });
    changeGraph();

    expect(lastCommand(transport(transports)).request.locked).toStrictEqual(
      new Uint8Array([...Array.from({ length: 40 }, () => 1), 0, 0]),
    );
  });

  test("holds no nodes when the graph changes before a new layout applies", async () => {
    const { cy, transports, changeGraph, changeLayout } = setup();
    respond(transports, {
      type: "done",
      positions: new Float64Array(2 * cy.nodes().length),
    });
    await settle();

    changeLayout("KLAY_LR");
    cy.add({ group: "nodes", data: { id: "new-1" } });
    changeGraph();

    const { layoutName, locked } = lastCommand(transport(transports)).request;
    expect({ layoutName, locked }).toStrictEqual({
      layoutName: "KLAY_LR",
      locked: new Uint8Array(41),
    });
  });

  test("holds no nodes when the graph changes after another layout moved them", async () => {
    const { cy, transports, onLayoutUpdated, changeGraph, changeLayout } =
      setup({ useAnimation: true, initialLayout: "F_COSE" });
    const count = cy.nodes().length;
    const klay = new Float64Array(2 * count);
    for (let i = 0; i < count; i++) {
      klay[2 * i] = i * 100;
      klay[2 * i + 1] = i * 50;
    }
    respond(transports, {
      type: "done",
      positions: new Float64Array(2 * count),
    });
    await vi.waitFor(() => expect(onLayoutUpdated).toHaveBeenCalled());

    changeLayout("KLAY_LR");
    respond(transports, { type: "done", positions: klay });
    await vi.waitFor(() => {
      const { x } = cy.nodes()[1].position();
      expect(x).toBeGreaterThan(0);
      expect(x).toBeLessThan(100);
    });
    changeLayout("F_COSE");
    cy.add({ group: "nodes", data: { id: "new-1" } });
    changeGraph();

    const { layoutName, locked } = lastCommand(transport(transports)).request;
    expect({ layoutName, locked }).toStrictEqual({
      layoutName: "F_COSE",
      locked: new Uint8Array(41),
    });
  });

  test("holds the nodes a direct run placed when the graph changes", async () => {
    const { cy, runner, transports, changeGraph } = setup();
    const rerun = runner.run({
      layoutName: "DAGRE_TB",
      overrides: {},
      animate: false,
      fixedNodeIds: new Set(),
    });
    respond(transports, {
      type: "done",
      positions: new Float64Array(2 * cy.nodes().length),
    });
    await rerun;

    cy.add({ group: "nodes", data: { id: "new-1" } });
    changeGraph();

    expect(lastCommand(transport(transports)).request.locked).toStrictEqual(
      new Uint8Array([...Array.from({ length: 40 }, () => 1), 0]),
    );
  });

  test("reports an update only after the result applies", async () => {
    const onLayoutError = vi.fn();
    const { cy, transports, onLayoutUpdated, changeGraph } = setup({
      onLayoutError,
    });

    changeGraph();
    await settle();
    const callsBeforeResult = onLayoutUpdated.mock.calls.length;
    respond(transports, {
      type: "done",
      positions: new Float64Array(2 * cy.nodes().length),
    });
    await settle();

    expect({
      callsBeforeResult,
      calls: onLayoutUpdated.mock.calls,
      errors: onLayoutError.mock.calls,
    }).toStrictEqual({
      callsBeforeResult: 0,
      calls: [[cy, "DAGRE_TB"]],
      errors: [],
    });
  });

  test("sends failures to onLayoutError", async () => {
    const onLayoutError = vi.fn();
    const { transports } = setup({ onLayoutError });

    respond(transports, { type: "error", kind: "failed", message: "boom" });
    await settle();

    expect(onLayoutError.mock.calls).toStrictEqual([[new LayoutError("boom")]]);
  });

  test("shows a toast when no error handler is given", async () => {
    const { transports } = setup();

    respond(transports, { type: "error", kind: "failed", message: "boom" });
    await settle();

    expect(vi.mocked(toast.error).mock.calls).toStrictEqual([
      [
        "Layout failed",
        {
          id: "layout-failed",
          description:
            "Graph Explorer couldn't arrange the graph. Reload the page and try again.",
        },
      ],
    ]);
  });

  test("doesn't report a stopped run", async () => {
    const onLayoutError = vi.fn();
    const { runner, onLayoutUpdated } = setup({ onLayoutError });

    runner.cancel();
    await settle();

    expect({
      updates: onLayoutUpdated.mock.calls,
      errors: onLayoutError.mock.calls,
      toasts: vi.mocked(toast.error).mock.calls,
    }).toStrictEqual({ updates: [], errors: [], toasts: [] });
  });

  test("holds only placed nodes after a stopped run", async () => {
    const { cy, runner, transports, changeGraph } = setup();
    respond(transports, {
      type: "done",
      positions: new Float64Array(2 * cy.nodes().length),
    });
    await settle();

    cy.add({ group: "nodes", data: { id: "new-1" } });
    changeGraph();
    runner.cancel();
    await settle();
    cy.add({ group: "nodes", data: { id: "new-2" } });
    changeGraph();

    expect(lastCommand(transport(transports)).request.locked).toStrictEqual(
      new Uint8Array([...Array.from({ length: 40 }, () => 1), 0, 0]),
    );
  });

  test("holds the nodes a direct run placed after a stopped run", async () => {
    const { cy, runner, transports, changeGraph } = setup();
    runner.cancel();
    const rerun = runner.run({
      layoutName: "DAGRE_TB",
      overrides: {},
      animate: false,
      fixedNodeIds: new Set(),
    });
    respond(transports, {
      type: "done",
      positions: new Float64Array(2 * cy.nodes().length),
    });
    await rerun;

    cy.add({ group: "nodes", data: { id: "new-1" } });
    changeGraph();

    expect(lastCommand(transport(transports)).request.locked).toStrictEqual(
      new Uint8Array([...Array.from({ length: 40 }, () => 1), 0]),
    );
  });
});
