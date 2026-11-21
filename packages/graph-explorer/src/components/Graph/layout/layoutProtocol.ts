import type { LayoutRequest } from "./layoutRequest";

/** A message the main thread sends the layout worker. */
export type LayoutWorkerCommand = {
  type: "run";
  runId: number;
  request: LayoutRequest;
};

/** A message the layout worker sends the main thread. */
export type LayoutWorkerEvent =
  | { type: "progress"; runId: number; positions: Float64Array<ArrayBuffer> }
  | { type: "done"; runId: number; positions: Float64Array<ArrayBuffer> }
  | {
      type: "error";
      runId: number;
      /**
       * `stackOverflow` when the layout ran out of stack, which the main
       * thread's deeper stack can survive, or `failed` for anything else.
       */
      kind: "stackOverflow" | "failed";
      message: string;
    };
