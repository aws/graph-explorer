// @vitest-environment happy-dom
import { beforeEach, describe, expect, test, vi } from "vite-plus/test";

import type { LayoutWorkerCommand, LayoutWorkerEvent } from "./layoutProtocol";

import { LayoutError } from "./LayoutError";
import { createWorkerTransport } from "./layoutTransport";

class FakeWorker extends EventTarget {
  static last: FakeWorker | null = null;
  readonly options: WorkerOptions | undefined;
  posted: [unknown, Transferable[]][] = [];
  terminated = false;

  constructor(_url: URL, options?: WorkerOptions) {
    super();
    this.options = options;
    FakeWorker.last = this;
  }

  postMessage(message: unknown, transfer: Transferable[]) {
    this.posted.push([message, transfer]);
  }

  terminate() {
    this.terminated = true;
  }
}

function lastWorker(): FakeWorker {
  if (!FakeWorker.last) {
    throw new Error("No worker was created.");
  }
  return FakeWorker.last;
}

function createHandlers() {
  return { onEvent: vi.fn(), onFailure: vi.fn() };
}

beforeEach(() => {
  FakeWorker.last = null;
  vi.stubGlobal("Worker", FakeWorker);
});

describe("createWorkerTransport", () => {
  test("starts a module worker", () => {
    createWorkerTransport(createHandlers());

    expect(lastWorker().options).toStrictEqual({
      type: "module",
      name: "layout",
    });
  });

  test("forwards worker messages", () => {
    const handlers = createHandlers();
    createWorkerTransport(handlers);
    const event: LayoutWorkerEvent = {
      type: "error",
      runId: 3,
      kind: "failed",
      message: "x",
    };

    lastWorker().dispatchEvent(new MessageEvent("message", { data: event }));

    expect(handlers.onEvent.mock.calls).toStrictEqual([[event]]);
  });

  test("forwards a result's positions", () => {
    const handlers = createHandlers();
    createWorkerTransport(handlers);
    const positions = new Float64Array([1, 2]);

    lastWorker().dispatchEvent(
      new MessageEvent("message", {
        data: { type: "done", runId: 3, positions },
      }),
    );

    expect(handlers.onEvent.mock.calls).toStrictEqual([
      [{ type: "done", runId: 3, positions }],
    ]);
  });

  test("reports a message that isn't a layout event", () => {
    const handlers = createHandlers();
    createWorkerTransport(handlers);

    lastWorker().dispatchEvent(
      new MessageEvent("message", {
        data: { type: "done", runId: 3, positions: [1, 2] },
      }),
    );

    expect({
      events: handlers.onEvent.mock.calls,
      failures: handlers.onFailure.mock.calls,
    }).toStrictEqual({
      events: [],
      failures: [
        [
          new LayoutError(
            "The layout worker sent a message that could not be read.",
          ),
        ],
      ],
    });
  });

  test("reports a worker error", () => {
    const handlers = createHandlers();
    createWorkerTransport(handlers);

    lastWorker().dispatchEvent(new ErrorEvent("error", { message: "boom" }));

    expect(handlers.onFailure.mock.calls).toStrictEqual([
      [new LayoutError("The layout worker failed: boom")],
    ]);
  });

  test("reports a worker that could not load", () => {
    const handlers = createHandlers();
    createWorkerTransport(handlers);

    lastWorker().dispatchEvent(new Event("error"));

    expect(handlers.onFailure.mock.calls).toStrictEqual([
      [new LayoutError("The layout worker could not load.")],
    ]);
  });

  test("reports an unreadable message", () => {
    const handlers = createHandlers();
    createWorkerTransport(handlers);

    lastWorker().dispatchEvent(new MessageEvent("messageerror"));

    expect(handlers.onFailure.mock.calls).toStrictEqual([
      [
        new LayoutError(
          "The layout worker sent a message that could not be read.",
        ),
      ],
    ]);
  });

  test("posts commands with their transfer list and terminates", () => {
    const transport = createWorkerTransport(createHandlers());
    const command = { type: "run", runId: 1 } as unknown as LayoutWorkerCommand;
    const buffer = new ArrayBuffer(8);

    transport.post(command, [buffer]);
    transport.terminate();

    expect({
      posted: lastWorker().posted,
      terminated: lastWorker().terminated,
    }).toStrictEqual({ posted: [[command, [buffer]]], terminated: true });
  });
});
