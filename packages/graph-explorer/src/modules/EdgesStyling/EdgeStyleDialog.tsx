import { revalidateLogic } from "@tanstack/react-form";
import { atom, useAtom, useSetAtom } from "jotai";
import { isEqual } from "lodash";
import { useRef, useState } from "react";
import { z } from "zod";

import {
  Button,
  DiscardChangesDialog,
  EdgePreview,
  Field,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
  PreviewSurface,
  SelectItem,
  IriTooltip,
  type SelectOption,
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
import { useQueryEngine } from "@/connections";
import { type EdgeType, useDisplayEdgeTypeConfig } from "@/core";
import {
  ARROW_STYLES,
  type EdgeStyle,
  LINE_STYLES,
  resolveEdgeStyle,
  useEdgeStyling,
} from "@/core/StateProvider/graphStyles";
import {
  styleNumberInputBounds,
  styleNumberSchema,
} from "@/core/StateProvider/styleNumberBounds";
import { useTextTransform } from "@/hooks";
import useTranslations from "@/hooks/useTranslations";
import { RESERVED_TYPES_PROPERTY } from "@/utils";
import { colorValueSchema } from "@/utils/colorValueSchema";

import { ARROW_STYLE_OPTIONS } from "./arrowsStyling";
import { LINE_STYLE_OPTIONS } from "./lineStyling";

const customizeEdgeTypeAtom = atom<EdgeType | undefined>(undefined);

/**
 * Open the dialog to customize the edge style
 * @returns callback to open the dialog
 */
export function useOpenEdgeStyleDialog() {
  const setCustomizeEdgeType = useSetAtom(customizeEdgeTypeAtom);

  return (edgeType: EdgeType) => {
    setCustomizeEdgeType(edgeType);
  };
}

export function EdgeStyleDialog() {
  const [customizeEdgeType, setCustomizeEdgeType] = useAtom(
    customizeEdgeTypeAtom,
  );

  if (!customizeEdgeType) {
    return null;
  }

  return (
    <Content
      key={customizeEdgeType}
      edgeType={customizeEdgeType}
      onClose={() => setCustomizeEdgeType(undefined)}
    />
  );
}

const edgeStyleDraftSchema = z.object({
  displayNameAttribute: z.string(),
  labelColor: colorValueSchema,
  labelBackgroundOpacity: styleNumberSchema("labelBackgroundOpacity"),
  labelBorderColor: colorValueSchema,
  labelBorderStyle: z.enum(LINE_STYLES),
  labelBorderWidth: styleNumberSchema("labelBorderWidth"),
  lineColor: colorValueSchema,
  lineThickness: styleNumberSchema("lineThickness"),
  lineStyle: z.enum(LINE_STYLES),
  sourceArrowStyle: z.enum(ARROW_STYLES),
  targetArrowStyle: z.enum(ARROW_STYLES),
}) satisfies z.ZodType<Omit<EdgeStyle, "type" | "displayLabel">>;

type EdgeStyleDraft = z.infer<typeof edgeStyleDraftSchema>;

/** The fields the dialog edits. Numbers are `undefined` while their input is empty. */
type EdgeStyleDraftValues = Omit<
  EdgeStyleDraft,
  "labelBackgroundOpacity" | "labelBorderWidth" | "lineThickness"
> & {
  labelBackgroundOpacity: number | undefined;
  labelBorderWidth: number | undefined;
  lineThickness: number | undefined;
};

function toDraft(style: EdgeStyle): EdgeStyleDraftValues {
  const { type: _type, displayLabel: _displayLabel, ...draft } = style;
  return draft;
}

function Content({
  edgeType,
  onClose,
}: {
  edgeType: EdgeType;
  onClose: () => void;
}) {
  const displayConfig = useDisplayEdgeTypeConfig(edgeType);
  const t = useTranslations();
  const textTransform = useTextTransform();
  const queryEngine = useQueryEngine();

  const { edgeStyle, saveEdgeStyle } = useEdgeStyling(edgeType);

  const [openedDraft] = useState(() => toDraft(edgeStyle));
  const form = useAppForm({
    defaultValues: openedDraft,
    validationLogic: revalidateLogic(),
    validators: { onDynamic: edgeStyleDraftSchema },
    onSubmit: ({ value }) => {
      saveEdgeStyle(edgeStyleDraftSchema.parse(value));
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

  // In SPARQL there are no edge attributes, so predicate is the only and default option
  const hideDisplayNameAttribute = queryEngine === "sparql";
  const selectOptions = (() => {
    const options: SelectOption[] = displayConfig.attributes.map(attr => ({
      value: attr.name,
      label: attr.displayLabel,
      labelIri: attr.displayLabelIri,
    }));

    options.unshift({
      label: t("edge-type"),
      value: RESERVED_TYPES_PROPERTY,
    });

    return options;
  })();

  function resetToDefault() {
    form.reset(toDraft(resolveEdgeStyle(edgeType)), {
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
              <DialogTitle>Customize Your {t("edge")} Style</DialogTitle>
              <DialogDescription>
                Changes here replace the default style for this {t("edge-type")}
                .
              </DialogDescription>
            </DialogHeader>
            <DialogBody>
              <FieldSet>
                <Field>
                  <FieldLabel className="sr-only">Preview</FieldLabel>
                  <PreviewSurface>
                    <form.Subscribe selector={state => state.values}>
                      {draft => (
                        <EdgePreview
                          edgeStyle={previewStyle(edgeStyle, draft)}
                          transform={textTransform}
                          className="zoom-90 px-4 py-3"
                        />
                      )}
                    </form.Subscribe>
                  </PreviewSurface>
                </Field>

                {hideDisplayNameAttribute ? null : (
                  <FieldGroup>
                    <form.AppField name="displayNameAttribute">
                      {field => (
                        <field.Wrapper>
                          <field.Label>
                            Display Name {t("property")}
                          </field.Label>
                          <field.Select placeholder="Select a display attribute">
                            {selectOptions.map(option => (
                              <SelectItem
                                key={option.value}
                                value={option.value}
                              >
                                <IriTooltip iri={option.labelIri}>
                                  <span>{option.label}</span>
                                </IriTooltip>
                              </SelectItem>
                            ))}
                          </field.Select>
                        </field.Wrapper>
                      )}
                    </form.AppField>
                  </FieldGroup>
                )}
                <FieldSet>
                  <FieldLegend>Label Styling</FieldLegend>
                  <FieldGroup className="grid grid-cols-2 gap-4">
                    <form.AppField name="labelColor">
                      {field => (
                        <field.Wrapper>
                          <field.Label>Background Color</field.Label>
                          <field.ColorPopover />
                        </field.Wrapper>
                      )}
                    </form.AppField>
                    <form.AppField name="labelBackgroundOpacity">
                      {field => (
                        <field.Wrapper>
                          <field.Label>Background Opacity</field.Label>
                          <field.NumberInput
                            {...styleNumberInputBounds(
                              "labelBackgroundOpacity",
                            )}
                            step={0.1}
                          />
                          <field.Error />
                        </field.Wrapper>
                      )}
                    </form.AppField>
                  </FieldGroup>
                  <FieldGroup className="grid grid-cols-3 gap-4">
                    <form.AppField name="labelBorderColor">
                      {field => (
                        <field.Wrapper>
                          <field.Label>Border Color</field.Label>
                          <field.ColorPopover />
                        </field.Wrapper>
                      )}
                    </form.AppField>
                    <form.AppField name="labelBorderWidth">
                      {field => (
                        <field.Wrapper>
                          <field.Label>Border Width</field.Label>
                          <field.NumberInput
                            {...styleNumberInputBounds("labelBorderWidth")}
                            step={0.5}
                          />
                          <field.Error />
                        </field.Wrapper>
                      )}
                    </form.AppField>
                    <form.AppField name="labelBorderStyle">
                      {field => (
                        <field.Wrapper>
                          <field.Label>Border Style</field.Label>
                          <field.Select placeholder="Select a border style">
                            <LineStyleItems />
                          </field.Select>
                        </field.Wrapper>
                      )}
                    </form.AppField>
                  </FieldGroup>
                </FieldSet>
                <FieldSet>
                  <FieldLegend>Line Styling</FieldLegend>
                  <FieldGroup className="grid grid-cols-3 gap-4">
                    <form.AppField name="lineColor">
                      {field => (
                        <field.Wrapper>
                          <field.Label>Line Color</field.Label>
                          <field.ColorPopover />
                        </field.Wrapper>
                      )}
                    </form.AppField>
                    <form.AppField name="lineThickness">
                      {field => (
                        <field.Wrapper>
                          <field.Label>Line Thickness</field.Label>
                          <field.NumberInput
                            {...styleNumberInputBounds("lineThickness")}
                            step={0.5}
                          />
                          <field.Error />
                        </field.Wrapper>
                      )}
                    </form.AppField>
                    <form.AppField name="lineStyle">
                      {field => (
                        <field.Wrapper>
                          <field.Label>Line Style</field.Label>
                          <field.Select placeholder="Select a line style">
                            <LineStyleItems />
                          </field.Select>
                        </field.Wrapper>
                      )}
                    </form.AppField>
                  </FieldGroup>
                  <FieldGroup className="grid grid-cols-2 gap-4">
                    <form.AppField name="sourceArrowStyle">
                      {field => (
                        <field.Wrapper>
                          <field.Label>Source Arrow Style</field.Label>
                          <field.Select placeholder="Select a source arrow style">
                            {ARROW_STYLE_OPTIONS.map(option => (
                              <SelectItem
                                key={option.value}
                                value={option.value}
                              >
                                <div className="flex flex-row items-center gap-3">
                                  {option.label}
                                  <option.Icon className="rotate-180" />
                                </div>
                              </SelectItem>
                            ))}
                          </field.Select>
                        </field.Wrapper>
                      )}
                    </form.AppField>
                    <form.AppField name="targetArrowStyle">
                      {field => (
                        <field.Wrapper>
                          <field.Label>Target Arrow Style</field.Label>
                          <field.Select placeholder="Select a target arrow style">
                            {ARROW_STYLE_OPTIONS.map(option => (
                              <SelectItem
                                key={option.value}
                                value={option.value}
                              >
                                <div className="flex flex-row items-center gap-3">
                                  {option.label}
                                  <option.Icon />
                                </div>
                              </SelectItem>
                            ))}
                          </field.Select>
                        </field.Wrapper>
                      )}
                    </form.AppField>
                  </FieldGroup>
                </FieldSet>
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

function LineStyleItems() {
  return LINE_STYLE_OPTIONS.map(option => (
    <SelectItem key={option.value} value={option.value}>
      <div className="flex flex-row items-center gap-3">
        {option.label}
        {option.icon}
      </div>
    </SelectItem>
  ));
}

/** The draft as the preview draws it: an empty number input keeps the saved value. */
function previewStyle(
  saved: EdgeStyle,
  draft: EdgeStyleDraftValues,
): EdgeStyle {
  return {
    ...saved,
    ...draft,
    labelBackgroundOpacity:
      draft.labelBackgroundOpacity ?? saved.labelBackgroundOpacity,
    labelBorderWidth: draft.labelBorderWidth ?? saved.labelBorderWidth,
    lineThickness: draft.lineThickness ?? saved.lineThickness,
  };
}
