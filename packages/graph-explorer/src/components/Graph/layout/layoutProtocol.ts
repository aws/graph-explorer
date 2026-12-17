import { z } from "zod";

import { layoutRequestSchema } from "./layoutRequest";

/** A message the main thread sends the layout worker. */
export const layoutWorkerCommandSchema = z.object({
  type: z.literal("run"),
  runId: z.number(),
  request: layoutRequestSchema,
});

export type LayoutWorkerCommand = z.infer<typeof layoutWorkerCommandSchema>;

/** A message the layout worker sends the main thread. */
export const layoutWorkerEventSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("progress"),
    runId: z.number(),
    positions: z.instanceof(Float64Array),
  }),
  z.object({
    type: z.literal("done"),
    runId: z.number(),
    positions: z.instanceof(Float64Array),
  }),
  z.object({
    type: z.literal("error"),
    runId: z.number(),
    /**
     * `stackOverflow` when the layout ran out of stack, which the main
     * thread's deeper stack can survive, `unavailable` when the worker
     * couldn't load the layouts, or `failed` for anything else.
     */
    kind: z.enum(["stackOverflow", "unavailable", "failed"]),
    message: z.string(),
  }),
]);

export type LayoutWorkerEvent = z.infer<typeof layoutWorkerEventSchema>;
