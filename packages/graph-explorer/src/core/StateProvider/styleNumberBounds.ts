import { z } from "zod";

import type { EdgeVisualStyle, VertexVisualStyle } from "./graphStyles";

/** The widest node border, in canvas units. */
const MAX_VERTEX_BORDER_WIDTH = 6;

/** Keys of T whose value is a number. */
type NumberField<T> = {
  [K in keyof T]-?: NonNullable<T[K]> extends number ? K : never;
}[keyof T];

/** A number field of a node or edge style. */
export type StyleNumberField = NumberField<VertexVisualStyle & EdgeVisualStyle>;

type StyleNumberBounds = { min: number; max: number; error: string };

const OPACITY_BOUNDS: StyleNumberBounds = {
  min: 0,
  max: 1,
  error: "Enter an opacity from 0 to 1",
};

/**
 * The range of each style number. The style dialogs reject a value
 * outside it, and loading clamps one into it, since older versions stored
 * and exported any number.
 */
const STYLE_NUMBER_BOUNDS = {
  backgroundOpacity: OPACITY_BOUNDS,
  borderWidth: {
    min: 0,
    max: MAX_VERTEX_BORDER_WIDTH,
    error: `Enter a width from 0 to ${MAX_VERTEX_BORDER_WIDTH}`,
  },
  labelBackgroundOpacity: OPACITY_BOUNDS,
  labelBorderWidth: {
    min: 0,
    max: Number.POSITIVE_INFINITY,
    error: "Enter a width of 0 or more",
  },
  lineThickness: {
    min: 1,
    max: Number.POSITIVE_INFINITY,
    error: "Enter a thickness of 1 or more",
  },
} satisfies Record<StyleNumberField, StyleNumberBounds>;

/** The style dialog schema for `field`: a number in its range, with the message its input shows otherwise. */
export function styleNumberSchema(field: StyleNumberField): z.ZodNumber {
  const { min, max, error } = STYLE_NUMBER_BOUNDS[field];
  return z.number({ error }).min(min, error).max(max, error);
}

/** The `min` and `max` limits of the style dialog input for `field`, without a `max` when it has none. */
export function styleNumberInputBounds(field: StyleNumberField): {
  min: number;
  max?: number;
} {
  const { min, max } = STYLE_NUMBER_BOUNDS[field];
  return Number.isFinite(max) ? { min, max } : { min };
}

/**
 * `unknown` when `Field` covers every number field of `Entry`, so a newly
 * added number field fails to compile until the caller lists it.
 */
type ListsEveryNumberField<Entry, Field> = [
  Exclude<NumberField<Entry>, Field>,
] extends [never]
  ? unknown
  : { missingNumberFields: Exclude<NumberField<Entry>, Field> };

/**
 * A copy of `entry` with its number fields clamped into their ranges, or
 * `entry` itself when every one is in range.
 */
export function clampStyleNumbers<
  Field extends StyleNumberField,
  Entry extends Partial<Record<Field, number>>,
>(
  entry: Entry,
  fields: readonly Field[] & ListsEveryNumberField<Entry, NoInfer<Field>>,
): Entry {
  let clamped = entry;

  for (const field of fields) {
    const value = entry[field];
    if (value === undefined) {
      continue;
    }
    const { min, max } = STYLE_NUMBER_BOUNDS[field];
    const inRange = Math.min(Math.max(value, min), max);
    if (inRange !== value) {
      clamped = { ...clamped, [field]: inRange };
    }
  }

  return clamped;
}
