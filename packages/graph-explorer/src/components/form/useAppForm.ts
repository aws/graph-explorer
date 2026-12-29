import { createFormHook } from "@tanstack/react-form";

import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupText,
} from "../InputGroup";
import {
  BoundField,
  BoundFieldDescription,
  BoundFieldError,
  BoundFieldLabel,
} from "./fieldParts";
import { fieldContext, formContext } from "./formContexts";
import { SubmitButton } from "./SubmitButton";
import {
  BoundInput,
  BoundInputGroupTextarea,
  BoundTextArea,
} from "./textControls";
import {
  BoundColorPopover,
  BoundNumberInput,
  BoundPaletteColorPicker,
  BoundSelect,
  BoundSwitch,
} from "./valueControls";

export const { useAppForm, withForm } = createFormHook({
  fieldContext,
  formContext,
  fieldComponents: {
    Wrapper: BoundField,
    Label: BoundFieldLabel,
    Description: BoundFieldDescription,
    Error: BoundFieldError,
    Input: BoundInput,
    TextArea: BoundTextArea,
    InputGroupTextarea: BoundInputGroupTextarea,
    InputGroup,
    InputGroupAddon,
    InputGroupButton,
    InputGroupText,
    NumberInput: BoundNumberInput,
    ColorPopover: BoundColorPopover,
    PaletteColorPicker: BoundPaletteColorPicker,
    Select: BoundSelect,
    Switch: BoundSwitch,
  },
  formComponents: { SubmitButton },
});
