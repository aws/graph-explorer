import { revalidateLogic } from "@tanstack/react-form";
import { atom, useAtom, useSetAtom } from "jotai";
import { isEqual } from "lodash";
import { ImageUpIcon, SearchIcon } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";

import {
  Button,
  DiscardChangesDialog,
  Field,
  FieldGroup,
  FieldLabel,
  FieldSet,
  FileButton,
  IconPicker,
  PreviewSurface,
  SelectItem,
  VertexPreview,
} from "@/components";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/Dialog";
import { useAppForm } from "@/components/form";
import { useDisplayVertexTypeConfig, type VertexType } from "@/core";
import { isAllowedIconValue } from "@/core/icons";
import {
  LINE_STYLES,
  resolveVertexStyle,
  SHAPE_STYLES,
  useVertexStyling,
  type VertexStyle,
} from "@/core/StateProvider/graphStyles";
import {
  styleNumberInputBounds,
  styleNumberSchema,
} from "@/core/StateProvider/styleNumberBounds";
import { useTextTransform } from "@/hooks";
import useTranslations from "@/hooks/useTranslations";
import { colorValueSchema } from "@/utils/colorValueSchema";
import {
  RESERVED_ID_PROPERTY,
  RESERVED_TYPES_PROPERTY,
} from "@/utils/constants";
import { createDisplayError } from "@/utils/createDisplayError";

import { LINE_STYLE_OPTIONS } from "./lineStyling";
import { NODE_SHAPE } from "./nodeShape";

const customizeNodeTypeAtom = atom<VertexType | undefined>(undefined);

/**
 * Open the dialog to customize the node style
 * @returns callback to open the dialog
 */
export function useOpenNodeStyleDialog() {
  const setCustomizeNodeType = useSetAtom(customizeNodeTypeAtom);

  return (vertexType: VertexType) => {
    setCustomizeNodeType(vertexType);
  };
}

const file2Base64 = (file: File): Promise<string> => {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = () =>
      typeof reader.result === "string" ? resolve(reader.result) : resolve("");
    reader.onerror = reject;
  });
};

export function NodeStyleDialog() {
  const [customizeNodeType, setCustomizeNodeType] = useAtom(
    customizeNodeTypeAtom,
  );

  if (!customizeNodeType) {
    return null;
  }

  return (
    <Content
      key={customizeNodeType}
      vertexType={customizeNodeType}
      onClose={() => setCustomizeNodeType(undefined)}
    />
  );
}

/** The select value for no highlight, since a select item cannot hold an empty value. */
const NO_HIGHLIGHT = "~none";

const vertexStyleDraftSchema = z.object({
  displayNameAttribute: z.string(),
  longDisplayNameAttribute: z.string(),
  highlightProperty: z
    .string()
    .transform(name => (name === NO_HIGHLIGHT ? undefined : name)),
  highlightValue: z.string(),
  highlightColor: colorValueSchema,
  shape: z.enum(SHAPE_STYLES),
  iconUrl: z.string(),
  iconImageType: z.string(),
  color: colorValueSchema,
  backgroundOpacity: styleNumberSchema("backgroundOpacity"),
  borderWidth: styleNumberSchema("borderWidth"),
  borderColor: colorValueSchema,
  borderStyle: z.enum(LINE_STYLES),
}) satisfies z.ZodType<Omit<VertexStyle, "type" | "displayLabel">>;

type VertexStyleDraft = z.input<typeof vertexStyleDraftSchema>;

/** The fields the dialog edits. Numbers are `undefined` while their input is empty. */
type VertexStyleDraftValues = Omit<
  VertexStyleDraft,
  "backgroundOpacity" | "borderWidth"
> & {
  backgroundOpacity: number | undefined;
  borderWidth: number | undefined;
};

function toDraft(style: VertexStyle): VertexStyleDraftValues {
  const { type: _type, displayLabel: _displayLabel, ...draft } = style;
  return {
    ...draft,
    highlightProperty: draft.highlightProperty ?? NO_HIGHLIGHT,
  };
}

function Content({
  vertexType,
  onClose,
}: {
  vertexType: VertexType;
  onClose: () => void;
}) {
  const t = useTranslations();
  const textTransform = useTextTransform();

  const { vertexStyle, saveVertexStyle } = useVertexStyling(vertexType);
  const displayConfig = useDisplayVertexTypeConfig(vertexType);

  const [openedDraft] = useState(() => toDraft(vertexStyle));
  const form = useAppForm({
    defaultValues: openedDraft,
    validationLogic: revalidateLogic(),
    validators: { onDynamic: vertexStyleDraftSchema },
    onSubmit: ({ value }) => {
      saveVertexStyle(vertexStyleDraftSchema.parse(value));
      onClose();
    },
  });
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);

  function requestClose() {
    if (isEqual(form.state.values, openedDraft)) {
      onClose();
    } else {
      setConfirmingDiscard(true);
    }
  }

  const propertyOptions = displayConfig.attributes.map(attr => ({
    label: attr.displayLabel,
    value: attr.name,
  }));

  const highlightOptions = (() => {
    const { highlightProperty } = vertexStyle;
    const options = [
      { label: "None", value: NO_HIGHLIGHT },
      ...propertyOptions,
    ];
    // A loaded style can name a property the schema has not discovered.
    if (
      highlightProperty &&
      !options.some(option => option.value === highlightProperty)
    ) {
      options.push({ label: highlightProperty, value: highlightProperty });
    }
    return options;
  })();

  const selectOptions = (() => {
    const options = [...propertyOptions];

    options.unshift({
      label: t("node-type"),
      value: RESERVED_TYPES_PROPERTY,
    });
    options.unshift({
      label: t("node-id"),
      value: RESERVED_ID_PROPERTY,
    });

    return options;
  })();

  const convertImageToBase64AndSetNewIcon = async (file: File) => {
    if (file.size > 50 * 1024) {
      toast.error("Invalid file", {
        description: "File size too large. Maximum 50Kb",
      });
      return;
    }
    try {
      const result = await file2Base64(file);
      if (!isAllowedIconValue(result)) {
        toast.error("Invalid file", {
          description: "Choose an image file (the icon must be an image).",
        });
        return;
      }
      form.setFieldValue("iconUrl", result);
      form.setFieldValue("iconImageType", file.type);
    } catch (error) {
      console.error("Unable to convert uploaded image to base64: ", error);
      toast.error("Invalid file", {
        description: createDisplayError(error).message,
      });
    }
  };

  function resetToDefault() {
    form.reset(toDraft(resolveVertexStyle(vertexType)), {
      keepDefaultValues: true,
    });
  }

  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open) {
          requestClose();
        }
      }}
    >
      <DialogContent className="max-w-2xl" ref={contentRef}>
        <form.AppForm>
          <form
            className="flex min-h-0 flex-col"
            noValidate
            onSubmit={e => {
              e.preventDefault();
              e.stopPropagation();
              void form.handleSubmit();
            }}
          >
            <DialogHeader>
              <DialogTitle>Customize Your {t("node")} Style</DialogTitle>
              <DialogDescription>
                Changes here replace the default style for this {t("node-type")}
                .
              </DialogDescription>
            </DialogHeader>

            <DialogBody>
              <FieldSet>
                <FieldGroup>
                  <form.AppField name="displayNameAttribute">
                    {field => (
                      <field.Wrapper>
                        <field.Label>Display Name {t("property")}</field.Label>
                        <field.Select placeholder="Choose display name attribute">
                          {selectOptions.map(option => (
                            <SelectItem key={option.value} value={option.value}>
                              {option.label}
                            </SelectItem>
                          ))}
                        </field.Select>
                      </field.Wrapper>
                    )}
                  </form.AppField>
                  <form.AppField name="longDisplayNameAttribute">
                    {field => (
                      <field.Wrapper>
                        <field.Label>
                          Display Description {t("property")}
                        </field.Label>
                        <field.Select placeholder="Choose display name attribute">
                          {selectOptions.map(option => (
                            <SelectItem key={option.value} value={option.value}>
                              {option.label}
                            </SelectItem>
                          ))}
                        </field.Select>
                      </field.Wrapper>
                    )}
                  </form.AppField>
                </FieldGroup>
                <FieldGroup className="grid grid-cols-2 gap-4">
                  <form.AppField name="shape">
                    {field => (
                      <field.Wrapper className="col-start-1 row-start-1">
                        <field.Label>Shape</field.Label>
                        <field.Select placeholder="Choose shape">
                          {NODE_SHAPE.map(option => (
                            <SelectItem key={option.value} value={option.value}>
                              {option.label}
                            </SelectItem>
                          ))}
                        </field.Select>
                      </field.Wrapper>
                    )}
                  </form.AppField>
                  <Field className="col-start-1 row-start-2">
                    <FieldLabel>Icon</FieldLabel>
                    <div className="grid grid-cols-2 items-center gap-2">
                      <form.Subscribe selector={state => state.values.iconUrl}>
                        {iconUrl => (
                          <IconPicker
                            currentIconUrl={iconUrl}
                            onSelect={(iconUrl, iconImageType) => {
                              form.setFieldValue("iconUrl", iconUrl);
                              form.setFieldValue(
                                "iconImageType",
                                iconImageType,
                              );
                            }}
                          >
                            <Button variant="outline">
                              <SearchIcon className="size-4" />
                              Browse
                            </Button>
                          </IconPicker>
                        )}
                      </form.Subscribe>
                      <FileButton
                        accept="image/*"
                        onChange={file => {
                          if (file) {
                            void convertImageToBase64AndSetNewIcon(file);
                          }
                        }}
                        variant="outline"
                      >
                        <ImageUpIcon />
                        Upload
                      </FileButton>
                    </div>
                  </Field>

                  <Field className="col-start-2 row-span-2">
                    <FieldLabel>Preview</FieldLabel>
                    <PreviewSurface className="flex-1">
                      <form.Subscribe selector={state => state.values}>
                        {draft => (
                          <VertexPreview
                            vertexStyle={previewStyle(vertexStyle, draft)}
                            transform={textTransform}
                            className="zoom-50"
                          />
                        )}
                      </form.Subscribe>
                    </PreviewSurface>
                  </Field>
                </FieldGroup>
                <FieldGroup>
                  <div className="grid grid-cols-2 gap-4">
                    <form.AppField name="color">
                      {field => (
                        <field.Wrapper>
                          <field.Label>{t("node")} Color</field.Label>
                          <field.ColorPopover />
                        </field.Wrapper>
                      )}
                    </form.AppField>
                    <form.AppField name="backgroundOpacity">
                      {field => (
                        <field.Wrapper>
                          <field.Label>Background Opacity</field.Label>
                          <field.NumberInput
                            {...styleNumberInputBounds("backgroundOpacity")}
                            step={0.1}
                          />
                          <field.Error />
                        </field.Wrapper>
                      )}
                    </form.AppField>
                  </div>
                  <div className="grid grid-cols-3 gap-4">
                    <form.AppField name="borderColor">
                      {field => (
                        <field.Wrapper>
                          <field.Label>Border Color</field.Label>
                          <field.ColorPopover />
                        </field.Wrapper>
                      )}
                    </form.AppField>
                    <form.AppField name="borderWidth">
                      {field => (
                        <field.Wrapper>
                          <field.Label>Border Width</field.Label>
                          <field.NumberInput
                            {...styleNumberInputBounds("borderWidth")}
                            step={0.5}
                          />
                          <field.Error />
                        </field.Wrapper>
                      )}
                    </form.AppField>
                    <form.AppField name="borderStyle">
                      {field => (
                        <field.Wrapper>
                          <field.Label>Border Style</field.Label>
                          <field.Select placeholder="Choose border style">
                            {LINE_STYLE_OPTIONS.map(option => (
                              <SelectItem
                                key={option.value}
                                value={option.value}
                              >
                                {option.label}
                              </SelectItem>
                            ))}
                          </field.Select>
                        </field.Wrapper>
                      )}
                    </form.AppField>
                  </div>
                </FieldGroup>
                <FieldGroup>
                  <div className="grid grid-cols-3 gap-4">
                    <form.AppField name="highlightProperty">
                      {field => (
                        <field.Wrapper>
                          <field.Label>Highlight {t("property")}</field.Label>
                          <field.Select placeholder="Choose property">
                            {highlightOptions.map(option => (
                              <SelectItem
                                key={option.value}
                                value={option.value}
                              >
                                {option.label}
                              </SelectItem>
                            ))}
                          </field.Select>
                        </field.Wrapper>
                      )}
                    </form.AppField>
                    <form.Subscribe
                      selector={state =>
                        state.values.highlightProperty !== NO_HIGHLIGHT
                      }
                    >
                      {hasHighlight =>
                        hasHighlight && (
                          <>
                            <form.AppField name="highlightValue">
                              {field => (
                                <field.Wrapper>
                                  <field.Label>Highlight Value</field.Label>
                                  <field.Input />
                                </field.Wrapper>
                              )}
                            </form.AppField>
                            <form.AppField name="highlightColor">
                              {field => (
                                <field.Wrapper>
                                  <field.Label>Highlight Color</field.Label>
                                  <field.ColorPopover />
                                </field.Wrapper>
                              )}
                            </form.AppField>
                          </>
                        )
                      }
                    </form.Subscribe>
                  </div>
                </FieldGroup>
              </FieldSet>
            </DialogBody>
            <DialogFooter className="sm:justify-between">
              <Button
                type="button"
                variant="outline-danger"
                onClick={resetToDefault}
              >
                Reset to Default
              </Button>
              <div className="flex gap-2">
                <Button type="button" variant="outline" onClick={onClose}>
                  Cancel
                </Button>
                <form.SubmitButton variant="primary">
                  Save Style
                </form.SubmitButton>
              </div>
            </DialogFooter>
          </form>
        </form.AppForm>
        <DiscardChangesDialog
          open={confirmingDiscard}
          onOpenChange={setConfirmingDiscard}
          onDiscard={onClose}
          fallbackFocusRef={contentRef}
        />
      </DialogContent>
    </Dialog>
  );
}

/** The draft as the preview draws it: an empty number input keeps the saved value. */
function previewStyle(
  saved: VertexStyle,
  draft: VertexStyleDraftValues,
): VertexStyle {
  return {
    ...saved,
    ...draft,
    backgroundOpacity: draft.backgroundOpacity ?? saved.backgroundOpacity,
    borderWidth: draft.borderWidth ?? saved.borderWidth,
  };
}
