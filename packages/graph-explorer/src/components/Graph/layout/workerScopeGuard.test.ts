import { createRequire } from "node:module";
import path from "node:path";
import { describe, expect, test, vi } from "vite-plus/test";

import type { LayoutWorkerCommand, LayoutWorkerEvent } from "./layoutProtocol";

import { guardWorkerScope } from "./workerScopeGuard";

class FakeScope {
  readonly #target = new EventTarget();
  sent: unknown[][] = [];
  registrations: string[] = [];

  postMessage(message: unknown, options?: StructuredSerializeOptions) {
    this.sent.push(options === undefined ? [message] : [message, options]);
  }

  addEventListener(type: "message", listener: (event: MessageEvent) => void) {
    this.registrations.push(type);
    this.#target.addEventListener(type, event => {
      if (event instanceof MessageEvent) {
        listener(event);
      }
    });
  }

  dispatchEvent(event: MessageEvent) {
    this.#target.dispatchEvent(event);
  }
}

const command: LayoutWorkerCommand = {
  type: "run",
  runId: 1,
  request: {
    layoutName: "DAGRE_TB",
    overrides: {},
    streamProgress: false,
    viewport: { width: 800, height: 600 },
    center: null,
    nodeIds: ["a"],
    positions: new Float64Array([0, 0]),
    dimensions: new Float64Array([10, 10]),
    locked: new Uint8Array([0]),
    parents: new Int32Array([-1]),
    compoundStyle: new Float64Array([0, 0]),
    edgeIds: [],
    edgeEnds: new Int32Array([]),
  },
};

describe("guardWorkerScope", () => {
  test("hands each command to the handler and hides it from later listeners", () => {
    const scope = new FakeScope();
    const onCommand = vi.fn();
    const laterListener = vi.fn();
    guardWorkerScope(scope, onCommand);
    scope.addEventListener("message", laterListener);

    scope.dispatchEvent(new MessageEvent("message", { data: command }));

    expect({
      commands: onCommand.mock.calls,
      laterCalls: laterListener.mock.calls.length,
    }).toStrictEqual({ commands: [[command]], laterCalls: 0 });
  });

  test("drops a message that isn't a command", () => {
    const scope = new FakeScope();
    const onCommand = vi.fn();
    guardWorkerScope(scope, onCommand);

    scope.dispatchEvent(
      new MessageEvent("message", {
        data: {
          ...command,
          request: { ...command.request, positions: [0, 0] },
        },
      }),
    );

    expect(onCommand.mock.calls).toStrictEqual([]);
  });

  test("silences the scope's own postMessage", () => {
    const scope = new FakeScope();
    guardWorkerScope(scope, vi.fn());

    scope.postMessage({});

    expect(scope.sent).toStrictEqual([]);
  });

  test("posts events with their transfer list", () => {
    const scope = new FakeScope();
    const post = guardWorkerScope(scope, vi.fn());
    const positions = new Float64Array([1, 2]);
    const event: LayoutWorkerEvent = { type: "done", runId: 1, positions };

    post(event, [positions.buffer]);

    expect(scope.sent).toStrictEqual([
      [event, { transfer: [positions.buffer] }],
    ]);
  });

  test("keeps klayjs from seeing commands", () => {
    const scope = new FakeScope();
    vi.stubGlobal("self", scope);
    const onCommand = vi.fn();
    guardWorkerScope(scope, onCommand);
    // klayjs posts each result through self.postMessage, so a command it saw
    // would reach this mock rather than the guard's no-op.
    const klayPost = vi.fn();
    scope.postMessage = klayPost;

    const require = createRequire(import.meta.url);
    const klayPath = require.resolve("klayjs", {
      paths: [path.dirname(require.resolve("cytoscape-klay"))],
    });
    delete require.cache[klayPath];
    require(klayPath);

    const klayInput = {
      graph: {
        id: "root",
        children: [{ id: "a", width: 10, height: 10 }],
        edges: [],
      },
      options: {},
      success: () => {},
    };
    scope.dispatchEvent(new MessageEvent("message", { data: klayInput }));

    expect({
      registrations: scope.registrations,
      commands: onCommand.mock.calls,
      klayPosts: klayPost.mock.calls,
    }).toStrictEqual({
      registrations: ["message", "message"],
      commands: [],
      klayPosts: [],
    });
  });
});
