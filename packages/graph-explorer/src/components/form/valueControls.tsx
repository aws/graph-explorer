import type { ComponentPropsWithRef, ReactNode } from "react";

import type { PaletteToken } from "@/core/palette";

import { ColorPopover } from "../ColorPopover";
import { NumberInput } from "../NumberInput";
import { PaletteColorPicker } from "../PaletteColorPicker";
import { Select, SelectContent, SelectTrigger, SelectValue } from "../Select";
import { Switch } from "../Switch";
import { useFieldParts, useIsFieldInvalid } from "./fieldParts";
import { useFieldContext } from "./formContexts";

/** NumberInput bound to the surrounding field. The value is `undefined` while the input is empty. */
export function BoundNumberInput(
  props: Omit<
    ComponentPropsWithRef<typeof NumberInput>,
    "id" | "name" | "value" | "onValueChange" | "onBlur"
  >,
) {
  const field = useFieldContext<number | undefined>();
  const { controlId, describedBy } = useFieldParts("field.NumberInput");
  const isInvalid = useIsFieldInvalid();
  return (
    <NumberInput
      {...props}
      id={controlId}
      name={field.name}
      value={field.state.value}
      onValueChange={field.handleChange}
      onBlur={field.handleBlur}
      aria-invalid={isInvalid}
      aria-describedby={describedBy}
    />
  );
}

/** Switch bound to the surrounding boolean field. */
export function BoundSwitch(
  props: Omit<
    ComponentPropsWithRef<typeof Switch>,
    "id" | "name" | "checked" | "onCheckedChange" | "onBlur"
  >,
) {
  const field = useFieldContext<boolean>();
  const { controlId, describedBy } = useFieldParts("field.Switch");
  const isInvalid = useIsFieldInvalid();
  return (
    <Switch
      {...props}
      id={controlId}
      name={field.name}
      checked={field.state.value}
      onCheckedChange={field.handleChange}
      onBlur={field.handleBlur}
      aria-invalid={isInvalid}
      aria-describedby={describedBy}
    />
  );
}

/** ColorPopover bound to the surrounding field. */
export function BoundColorPopover() {
  const field = useFieldContext<string>();
  const { controlId, describedBy } = useFieldParts("field.ColorPopover");
  return (
    <ColorPopover
      id={controlId}
      color={field.state.value}
      onColorChange={field.handleChange}
      aria-describedby={describedBy}
    />
  );
}

/** PaletteColorPicker bound to the surrounding palette color field, with its grid named by the field's label. */
export function BoundPaletteColorPicker({
  fallbackColor,
}: {
  /** The color the trigger shows while no palette color is selected. */
  fallbackColor: string;
}) {
  const field = useFieldContext<PaletteToken | undefined>();
  const { controlId, labelId, describedBy } = useFieldParts(
    "field.PaletteColorPicker",
  );
  return (
    <PaletteColorPicker
      id={controlId}
      value={field.state.value}
      fallbackColor={fallbackColor}
      onValueChange={field.handleChange}
      aria-labelledby={labelId}
      aria-describedby={describedBy}
    />
  );
}

/** Select bound to the surrounding field, with its items as children. */
export function BoundSelect({
  placeholder,
  children,
}: {
  placeholder: string;
  children: ReactNode;
}) {
  const field = useFieldContext<string>();
  const { controlId, describedBy } = useFieldParts("field.Select");
  return (
    <Select
      name={field.name}
      value={field.state.value}
      onValueChange={field.handleChange}
    >
      <SelectTrigger id={controlId} aria-describedby={describedBy}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>{children}</SelectContent>
    </Select>
  );
}
