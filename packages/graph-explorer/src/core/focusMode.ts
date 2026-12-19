import { z } from "zod";

/**
 * What makes a vertex or edge the focus target on a canvas: nothing, the
 * selection, the hovered element, or both.
 */
export const focusModeSchema = z.enum([
  "off",
  "select",
  "hover",
  "select-and-hover",
]);

export type FocusMode = z.infer<typeof focusModeSchema>;

export const DEFAULT_FOCUS_MODE: FocusMode = "off";

/** The triggers each focus mode turns on. */
export const FOCUS_TRIGGERS: Record<
  FocusMode,
  { select: boolean; hover: boolean }
> = {
  off: { select: false, hover: false },
  select: { select: true, hover: false },
  hover: { select: false, hover: true },
  "select-and-hover": { select: true, hover: true },
};

/** The focus depths a user can pick, in order. */
export const FOCUS_DEPTHS = [1, 2, 3] as const;

/** How many hops from the focus target stay in focus. */
export const focusDepthSchema = z.literal(FOCUS_DEPTHS);

export type FocusDepth = z.infer<typeof focusDepthSchema>;

export const DEFAULT_FOCUS_DEPTH: FocusDepth = 1;

/** A stored focus mode, or the default when the stored value is missing or is not one. */
export const storedFocusModeSchema = focusModeSchema.catch(DEFAULT_FOCUS_MODE);

/** A stored focus depth, or the default when the stored value is missing or is not one. */
export const storedFocusDepthSchema =
  focusDepthSchema.catch(DEFAULT_FOCUS_DEPTH);
