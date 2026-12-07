import type { LayoutWorkerCommand, LayoutWorkerEvent } from "./layoutProtocol";

/** The parts of a worker's global scope the guard uses. */
export type WorkerScope = {
  postMessage(message: unknown, options?: StructuredSerializeOptions): void;
  addEventListener(
    type: "message",
    listener: (event: MessageEvent) => void,
  ): void;
};

/**
 * Takes over a worker scope's messages before klayjs loads, and returns the
 * only way left to post to the main thread.
 *
 * With no `document`, klayjs adds its own `message` listener that feeds every
 * message into `klay.layout`, and posts each raw result through
 * `self.postMessage`. The guard registers first and silences the global.
 * klayjs's `klaycallback` hook doesn't survive minification.
 */
export function guardWorkerScope(
  scope: WorkerScope,
  onCommand: (command: LayoutWorkerCommand) => void,
): (event: LayoutWorkerEvent, transfer: Transferable[]) => void {
  const post = scope.postMessage.bind(scope);
  scope.postMessage = () => {};
  scope.addEventListener(
    "message",
    (event: MessageEvent<LayoutWorkerCommand>) => {
      event.stopImmediatePropagation();
      onCommand(event.data);
    },
  );
  return (event, transfer) => post(event, { transfer });
}
