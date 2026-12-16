// @vitest-environment happy-dom
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import cytoscape from "cytoscape";
import { describe, expect, onTestFinished, test, vi } from "vite-plus/test";

import {
  createRecordingCanvasContext,
  type RecordedCanvasCall,
  type RecordingCanvasContext,
} from "@/utils/testing";

import { GraphMinimap } from "./GraphMinimap";

/**
 * Three 40-unit nodes spanning 0..1840 by 0..640 in model coordinates, which
 * the 200 by 140 minimap fits at scale 0.1 with offset (8, 38). The 800 by 600
 * view starts at the origin, so its rectangle covers minimap x 8..88, y 38..98.
 */
function createGraph() {
  const cy = cytoscape({
    headless: true,
    styleEnabled: true,
    layout: { name: "preset", fit: false },
    style: [{ selector: "node", style: { width: 40, height: 40 } }],
    elements: [
      { group: "nodes", data: { id: "a" }, position: { x: 20, y: 20 } },
      { group: "nodes", data: { id: "b" }, position: { x: 1820, y: 20 } },
      { group: "nodes", data: { id: "c" }, position: { x: 920, y: 620 } },
    ],
  });
  onTestFinished(() => cy.destroy());
  vi.spyOn(cy, "width").mockReturnValue(800);
  vi.spyOn(cy, "height").mockReturnValue(600);
  cy.viewport({ zoom: 1, pan: { x: 0, y: 0 } });
  return cy;
}

/** Waits for the frame the minimap scheduled when it mounted. */
async function nextFrame() {
  await act(
    () => new Promise<void>(resolve => requestAnimationFrame(() => resolve())),
  );
}

async function renderMinimap(cy: cytoscape.Core) {
  const view = render(<GraphMinimap cy={cy} />);
  await nextFrame();
  return {
    ...view,
    minimap: screen.getByRole("application", { name: "Minimap" }),
  };
}

/** A pan to compare with `cy.pan()`, which picks up floating-point error. */
function panOf(x: number, y: number) {
  return { x: expect.closeTo(x), y: expect.closeTo(y) };
}

/** A primary-button press at a minimap pixel; the minimap sits at the page origin in tests. */
function pointerAt(clientX: number, clientY: number) {
  return { pointerId: 1, isPrimary: true, button: 0, clientX, clientY };
}

describe("GraphMinimap pointer input", () => {
  test("a click outside the view rectangle centers the view there", async () => {
    const cy = createGraph();
    const { minimap } = await renderMinimap(cy);

    fireEvent.pointerDown(minimap, pointerAt(100, 70));

    // Minimap (100, 70) is model (920, 320), centered in the 800 by 600 view.
    expect(cy.pan()).toStrictEqual(panOf(400 - 920, 300 - 320));
  });

  test("dragging the view rectangle moves it with the pointer, without a jump", async () => {
    const cy = createGraph();
    const { minimap } = await renderMinimap(cy);

    fireEvent.pointerDown(minimap, pointerAt(30, 50));
    expect(cy.pan()).toStrictEqual(panOf(0, 0));

    fireEvent.pointerMove(minimap, pointerAt(40, 60));
    // 10 minimap pixels are 100 model units at scale 0.1.
    expect(cy.pan()).toStrictEqual(panOf(-100, -100));
  });

  test("releasing the pointer ends the drag", async () => {
    const cy = createGraph();
    const { minimap } = await renderMinimap(cy);

    fireEvent.pointerDown(minimap, pointerAt(100, 70));
    fireEvent.pointerUp(minimap, pointerAt(100, 70));
    fireEvent.pointerMove(minimap, pointerAt(150, 70));

    expect(cy.pan()).toStrictEqual(panOf(400 - 920, 300 - 320));
  });

  test("a secondary button press leaves the view alone", async () => {
    const cy = createGraph();
    const { minimap } = await renderMinimap(cy);

    fireEvent.pointerDown(minimap, { ...pointerAt(100, 70), button: 2 });

    expect(cy.pan()).toStrictEqual(panOf(0, 0));
  });
});

describe("GraphMinimap keyboard input", () => {
  test("is reachable with Tab and tells screen readers how to use it", async () => {
    const user = userEvent.setup();
    const { minimap } = await renderMinimap(createGraph());

    await user.tab();

    expect(minimap).toHaveFocus();
    expect(minimap).toHaveAccessibleDescription(
      "Use the arrow keys to move the view.",
    );
  });

  test("the arrow keys move the view by a tenth of the viewport", async () => {
    const user = userEvent.setup();
    const cy = createGraph();
    await renderMinimap(cy);
    await user.tab();

    await user.keyboard("{ArrowRight}");
    expect(cy.pan()).toStrictEqual(panOf(-80, 0));

    await user.keyboard("{ArrowDown}");
    expect(cy.pan()).toStrictEqual(panOf(-80, -60));

    await user.keyboard("{ArrowLeft}{ArrowUp}");
    expect(cy.pan()).toStrictEqual(panOf(0, 0));
  });

  test("Tab moves focus on past the minimap", async () => {
    const user = userEvent.setup();
    render(
      <>
        <GraphMinimap cy={createGraph()} />
        <button>After</button>
      </>,
    );

    await user.tab();
    await user.tab();

    expect(screen.getByRole("button", { name: "After" })).toHaveFocus();
  });
});

test("GraphMinimap leaves the view alone while user panning is off, as during a layout", async () => {
  const user = userEvent.setup();
  const cy = createGraph();
  const { minimap } = await renderMinimap(cy);
  cy.userPanningEnabled(false);

  fireEvent.pointerDown(minimap, pointerAt(100, 70));
  await user.tab();
  await user.keyboard("{ArrowRight}");

  expect(cy.pan()).toStrictEqual(panOf(0, 0));
});

describe("GraphMinimap drawing", () => {
  /** Gives each canvas a recording context, since the test DOM cannot draw. */
  function recordCanvases() {
    const recordings = new Map<HTMLCanvasElement, RecordingCanvasContext>();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
      function (this: HTMLCanvasElement) {
        const recording =
          recordings.get(this) ?? createRecordingCanvasContext();
        recordings.set(this, recording);
        return recording.context;
      },
    );
    return recordings;
  }

  /** The recording of the layer that drew `op` in the first frame. */
  function layerThatDrew(
    recordings: Map<HTMLCanvasElement, RecordingCanvasContext>,
    op: RecordedCanvasCall["op"],
  ) {
    const layer = [...recordings.values()].find(recording =>
      recording.calls.some(call => call.op === op),
    );
    if (!layer) {
      throw new Error(`No layer drew ${op}`);
    }
    return layer;
  }

  function drawnNodes(layer: RecordingCanvasContext) {
    return layer.calls.filter(call => call.op === "arc");
  }

  function fakeFrames() {
    vi.useFakeTimers({
      toFake: [
        "requestAnimationFrame",
        "cancelAnimationFrame",
        "setTimeout",
        "clearTimeout",
        "performance",
      ],
    });
    onTestFinished(() => {
      vi.useRealTimers();
    });
  }

  function mountWithLayers() {
    fakeFrames();
    const recordings = recordCanvases();
    const cy = createGraph();
    const view = render(<GraphMinimap cy={cy} />);
    vi.advanceTimersToNextFrame();
    const graphLayer = layerThatDrew(recordings, "arc");
    const viewportLayer = layerThatDrew(recordings, "strokeRect");
    graphLayer.calls.length = 0;
    viewportLayer.calls.length = 0;
    return { cy, view, graphLayer, viewportLayer };
  }

  test("zooming redraws the view rectangle and not the graph", () => {
    const { cy, graphLayer, viewportLayer } = mountWithLayers();

    cy.zoom(2);
    // Past the graph layer's throttle, so a redraw it scheduled would show.
    vi.advanceTimersByTime(500);

    expect(graphLayer.calls).toStrictEqual([]);
    expect(viewportLayer.calls).toContainEqual(
      expect.objectContaining({
        op: "strokeRect",
        x: expect.closeTo(8),
        y: expect.closeTo(38),
        width: expect.closeTo(40),
        height: expect.closeTo(30),
      }),
    );
  });

  test("redraws the graph at most four times a second while positions stream in", () => {
    const { cy, graphLayer } = mountWithLayers();
    let redraws = 0;

    for (let frame = 0; frame < 60; frame++) {
      cy.$id("a").position({ x: 20, y: 20 + frame });
      vi.advanceTimersToNextFrame();
      if (drawnNodes(graphLayer).length > 0) {
        redraws++;
        graphLayer.calls.length = 0;
      }
    }

    expect(redraws).toBeGreaterThan(0);
    expect(redraws).toBeLessThanOrEqual(4);
  });

  test("draws the last streamed positions once the stream stops", () => {
    const { cy, graphLayer } = mountWithLayers();

    cy.$id("a").position({ x: 20, y: 20 });
    vi.advanceTimersToNextFrame();
    cy.$id("a").position({ x: 20, y: 320 });
    graphLayer.calls.length = 0;
    vi.advanceTimersByTime(500);

    // Model (20, 320) is minimap (10, 70).
    expect(drawnNodes(graphLayer)).toContainEqual(
      expect.objectContaining({ x: expect.closeTo(10), y: expect.closeTo(70) }),
    );
  });

  test("stops drawing once unmounted", () => {
    const { cy, view, graphLayer, viewportLayer } = mountWithLayers();

    view.unmount();
    cy.emit("viewport");
    cy.zoom(3);
    cy.add({ group: "nodes", data: { id: "d" }, position: { x: 0, y: 0 } });
    vi.advanceTimersByTime(1000);

    expect(graphLayer.calls).toStrictEqual([]);
    expect(viewportLayer.calls).toStrictEqual([]);
  });
});
