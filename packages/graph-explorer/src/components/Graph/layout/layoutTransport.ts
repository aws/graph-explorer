import type { LayoutWorkerCommand, LayoutWorkerEvent } from "./layoutProtocol";

import { LayoutError } from "./LayoutError";

/** A channel to one layout worker. */
export type LayoutTransport = {
  post(command: LayoutWorkerCommand, transfer: Transferable[]): void;
  terminate(): void;
};

/** What a transport reports back. */
export type LayoutTransportHandlers = {
  onEvent(event: LayoutWorkerEvent): void;
  onFailure(error: LayoutError): void;
};

/** Starts a layout worker and returns the channel to it. */
export type CreateLayoutTransport = (
  handlers: LayoutTransportHandlers,
) => LayoutTransport;

/** Starts a module worker that runs layouts off the main thread. */
export function createWorkerTransport(
  handlers: LayoutTransportHandlers,
): LayoutTransport {
  const worker = new Worker(new URL("./layout.worker.ts", import.meta.url), {
    type: "module",
    name: "layout",
  });
  worker.addEventListener(
    "message",
    (event: MessageEvent<LayoutWorkerEvent>) => {
      handlers.onEvent(event.data);
    },
  );
  worker.addEventListener("error", event => {
    event.preventDefault();
    handlers.onFailure(
      new LayoutError(
        event.message
          ? `The layout worker failed: ${event.message}`
          : "The layout worker could not load.",
      ),
    );
  });
  worker.addEventListener("messageerror", () => {
    handlers.onFailure(
      new LayoutError(
        "The layout worker sent a message that could not be read.",
      ),
    );
  });
  return {
    post(command, transfer) {
      worker.postMessage(command, transfer);
    },
    terminate() {
      worker.terminate();
    },
  };
}
