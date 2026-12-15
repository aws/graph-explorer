import { z } from "zod";

import { isAllowedColorValue } from "./isAllowedColorValue";

/**
 * A style color: trimmed, since the renderers cannot read a padded color. A
 * blank color is accepted because older style files carry one and the load
 * transform drops it, letting the app default apply.
 */
export const colorValueSchema = z
  .string()
  .trim()
  .refine(value => !value || isAllowedColorValue(value), {
    error: "value is not a color (hex, rgb(), hsl(), hwb(), or a color name)",
  });
