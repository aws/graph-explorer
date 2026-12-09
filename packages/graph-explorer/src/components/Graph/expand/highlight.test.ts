// @vitest-environment happy-dom
import cytoscape from "cytoscape";
import {
  beforeEach,
  describe,
  expect,
  onTestFinished,
  test,
  vi,
} from "vite-plus/test";

import { highlight } from "./highlight";

function canvas() {
  const cy = cytoscape({
    headless: true,
    styleEnabled: true,
    elements: ["a", "b", "c"].map(id => ({ data: { id } })),
  });
  onTestFinished(() => cy.destroy());
  return cy;
}

function ringed(cy: cytoscape.Core) {
  return cy
    .nodes()
    .filter(n => Number(n.style("underlay-opacity")) === 0.5)
    .map(n => n.id())
    .toSorted();
}

/** Nodes whose ring is still visible, fading or not. */
function showingRing(cy: cytoscape.Core) {
  return cy
    .nodes()
    .filter(n => Number(n.style("underlay-opacity")) > 0)
    .map(n => n.id())
    .toSorted();
}

describe("highlight", () => {
  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"],
    });
    onTestFinished(() => {
      vi.useRealTimers();
    });
  });

  test("rings each given node", () => {
    const cy = canvas();

    highlight(cy, ["a", "c"]);

    expect(ringed(cy)).toStrictEqual(["a", "c"]);
  });

  test("fades the ring out", () => {
    const cy = canvas();

    highlight(cy, ["a", "b"]);
    vi.advanceTimersByTime(2500);

    expect(showingRing(cy)).toStrictEqual([]);
  });

  test("moves the ring to the latest call's nodes and keeps it for that call's full time", () => {
    const cy = canvas();

    highlight(cy, ["a"]);
    vi.advanceTimersByTime(1300);
    highlight(cy, ["b"]);
    // Past the first ring's end, before the second ring starts to fade.
    vi.advanceTimersByTime(1200);

    expect(ringed(cy)).toStrictEqual(["b"]);
    expect(showingRing(cy)).toStrictEqual(["b"]);
  });

  test("takes the ring down when called with no nodes", () => {
    const cy = canvas();
    highlight(cy, ["a", "b"]);

    highlight(cy, []);

    expect(showingRing(cy)).toStrictEqual([]);
  });
});
