import cytoscape from "cytoscape";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  test,
  vi,
} from "vite-plus/test";

import { createLayoutTestCytoscape } from "@/utils/testing/layoutTesting";

import type { LayoutWorkerCommand, LayoutWorkerEvent } from "./layoutProtocol";

import { createLayoutRequest } from "./layoutRequest";

/** The worker's global scope, recording what the worker posts. */
class FakeWorkerScope extends EventTarget {
  posted: LayoutWorkerEvent[] = [];

  postMessage(event: LayoutWorkerEvent) {
    this.posted.push(event);
  }
}

/** An error named as Gecko names its stack overflow. */
function geckoTooMuchRecursion(): Error {
  const error = new Error("too much recursion");
  error.name = "InternalError";
  return error;
}

beforeEach(() => {
  vi.resetModules();
});

afterEach(() => {
  vi.doUnmock("./computeLayout");
});

describe("layout worker", () => {
  test("posts D3 progress for the run before its result", async () => {
    const scope = new FakeWorkerScope();
    vi.stubGlobal("self", scope);
    await import("./layout.worker");
    const cy = createLayoutTestCytoscape({ lockedEvery: 0, compound: false });
    const { request } = createLayoutRequest(cy, {
      layoutName: "D3",
      overrides: {},
      animate: true,
      fixedNodeIds: new Set(),
    });
    const command: LayoutWorkerCommand = { type: "run", runId: 7, request };

    scope.dispatchEvent(new MessageEvent("message", { data: command }));
    await vi.waitFor(() => expect(scope.posted.at(-1)?.type).toBe("done"), {
      timeout: 10_000,
    });

    expect({
      types: [...new Set(scope.posted.map(event => event.type))],
      runIds: [...new Set(scope.posted.map(event => event.runId))],
    }).toStrictEqual({ types: ["progress", "done"], runIds: [7] });
    cy.destroy();
  });

  test.each([
    {
      name: "a call stack overflow",
      error: new RangeError("Maximum call stack size exceeded."),
      kind: "stackOverflow",
    },
    {
      name: "Gecko's too much recursion",
      error: geckoTooMuchRecursion(),
      kind: "stackOverflow",
    },
    {
      name: "another range error",
      error: new RangeError("Invalid array length"),
      kind: "failed",
    },
    { name: "any other error", error: new Error("boom"), kind: "failed" },
  ])("reports $name as $kind", async ({ error, kind }) => {
    vi.doMock("./computeLayout", () => ({
      computeLayout: () => Promise.reject(error),
    }));
    const scope = new FakeWorkerScope();
    vi.stubGlobal("self", scope);
    await import("./layout.worker");
    const cy = cytoscape({ headless: true, styleEnabled: true });
    const { request } = createLayoutRequest(cy, {
      layoutName: "DAGRE_TB",
      overrides: {},
      animate: false,
      fixedNodeIds: new Set(),
    });
    const command: LayoutWorkerCommand = { type: "run", runId: 7, request };

    scope.dispatchEvent(new MessageEvent("message", { data: command }));
    await vi.waitFor(() => expect(scope.posted).toHaveLength(1));

    expect(scope.posted).toStrictEqual([
      { type: "error", runId: 7, kind, message: error.message },
    ]);
    cy.destroy();
  });

  test("reports layouts that can't load as unavailable", async () => {
    vi.doMock("./computeLayout", () => {
      throw new Error("The layout chunk failed to load.");
    });
    const scope = new FakeWorkerScope();
    vi.stubGlobal("self", scope);
    await import("./layout.worker");
    const cy = cytoscape({ headless: true, styleEnabled: true });
    const { request } = createLayoutRequest(cy, {
      layoutName: "DAGRE_TB",
      overrides: {},
      animate: false,
      fixedNodeIds: new Set(),
    });
    const command: LayoutWorkerCommand = { type: "run", runId: 7, request };

    scope.dispatchEvent(new MessageEvent("message", { data: command }));
    await vi.waitFor(() => expect(scope.posted).toHaveLength(1));

    expect(scope.posted).toStrictEqual([
      {
        type: "error",
        runId: 7,
        kind: "unavailable",
        message: expect.any(String),
      },
    ]);
    cy.destroy();
  });
});
