import { useSelector } from "@tanstack/react-form";
import { useAtomValue, useSetAtom } from "jotai";
import localforage from "localforage";
import { CogIcon, SaveAllIcon } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { z } from "zod";

import {
  Button,
  FieldContent,
  FieldControl,
  Group,
  GroupHeader,
  GroupItem,
  GroupTitle,
  ImportantBlock,
  LabelledSetting,
  NotInProduction,
  SelectItem,
  SettingsPageDescription,
  SettingsPageHeader,
  SettingsPageIcon,
  SettingsPageTitle,
  SettingsPage,
} from "@/components";
import { addRemoveAnimationProps } from "@/components/CommonAnimationProps";
import { useAppForm, useAutoSaveListeners } from "@/components/form";
import {
  allowLoggingDbQueryAtom,
  defaultNeighborExpansionLimitAtom,
  defaultNeighborExpansionLimitEnabledAtom,
  diagnosticLoggingAtom,
  FOCUS_DEPTHS,
  type FocusDepth,
  focusDepthAtom,
  focusDepthSchema,
  type FocusMode,
  focusModeAtom,
  focusModeSchema,
  positiveWholeNumberSchema,
  showDebugActionsAtom,
} from "@/core";
import { saveLocalForageToFile } from "@/core/StateProvider/localDb";

import LoadConfigButton from "./LoadConfigButton";

const AUTO_SAVE_DEBOUNCE_MS = 150;

const settingRowClassName = "gap-8";
// Match the label of `LabelledSetting`, which the other settings pages still use. The switch's FieldControl takes the same line, so it centers on the label.
const settingLineClassName = "text-base leading-none";
const settingLabelClassName = `text-foreground text-pretty ${settingLineClassName}`;

const canvasBehaviorSchema = z.object({
  limitEnabled: z.boolean(),
  limit: positiveWholeNumberSchema,
});

/** The canvas settings as edited, before the schema accepts the limit. */
type CanvasBehaviorDraft = { limitEnabled: boolean; limit: number | undefined };

const focusSettingsSchema = z.object({
  mode: focusModeSchema,
  // The select holds the depth as text.
  depth: z.string().transform(Number).pipe(focusDepthSchema),
});

const FOCUS_MODE_LABELS: Record<FocusMode, string> = {
  off: "Off",
  select: "On select",
  hover: "On hover",
  "select-and-hover": "On select and hover",
};

const FOCUS_DEPTH_LABELS: Record<FocusDepth, string> = {
  1: "1 hop",
  2: "2 hops",
  3: "3 hops",
};

const diagnosticsSchema = z.object({
  diagnosticLogging: z.boolean(),
  allowLoggingDbQuery: z.boolean(),
  showDebugActions: z.boolean(),
});

export default function SettingsGeneral() {
  return (
    <SettingsPage>
      <SettingsPageHeader>
        <SettingsPageIcon>
          <CogIcon />
        </SettingsPageIcon>
        <SettingsPageTitle>General Settings</SettingsPageTitle>
        <SettingsPageDescription>
          Control how the canvas behaves, manage your configuration data, and
          configure diagnostic settings.
        </SettingsPageDescription>
      </SettingsPageHeader>

      <CanvasBehaviorSettings />

      <Group>
        <GroupHeader>
          <GroupTitle>Manage Configuration Data</GroupTitle>
        </GroupHeader>
        <GroupItem>
          <LabelledSetting
            label="Save configuration data"
            description="You can save your current configuration to a file, including all connections, styles, loaded schemas, etc."
          >
            <Button
              className="min-w-28"
              onClick={() => void saveLocalForageToFile(localforage)}
            >
              <SaveAllIcon />
              Save
            </Button>
          </LabelledSetting>
        </GroupItem>
        <GroupItem>
          <LabelledSetting
            label="Load configuration data"
            description="Restore previously saved configuration data."
          >
            <LoadConfigButton />
          </LabelledSetting>
          <ImportantBlock>
            <p className="text-pretty">
              Loading configuration data will overwrite all of your current data
              with the data within the configuration file.
            </p>
          </ImportantBlock>
        </GroupItem>
      </Group>

      <DiagnosticsSettings />
    </SettingsPage>
  );
}

function CanvasBehaviorSettings() {
  return (
    <Group>
      <GroupHeader>
        <GroupTitle>Canvas Behavior</GroupTitle>
      </GroupHeader>
      <NeighborExpansionLimitSettings />
      <FocusModeSettings />
    </Group>
  );
}

function NeighborExpansionLimitSettings() {
  const limitEnabled = useAtomValue(defaultNeighborExpansionLimitEnabledAtom);
  const limit = useAtomValue(defaultNeighborExpansionLimitAtom);
  const setLimitEnabled = useSetAtom(defaultNeighborExpansionLimitEnabledAtom);
  const setLimit = useSetAtom(defaultNeighborExpansionLimitAtom);

  const defaultValues: CanvasBehaviorDraft = { limitEnabled, limit };
  const autoSave = useAutoSaveListeners(AUTO_SAVE_DEBOUNCE_MS);
  const form = useAppForm({
    defaultValues,
    validators: { onChange: canvasBehaviorSchema },
    listeners: autoSave,
    onSubmit: ({ value }) => {
      const settings = canvasBehaviorSchema.parse(value);
      setLimitEnabled(settings.limitEnabled);
      setLimit(settings.limit);
    },
  });
  const isLimitEnabled = useSelector(
    form.store,
    state => state.values.limitEnabled,
  );

  return (
    <form
      noValidate
      className="divide-border divide-y"
      onSubmit={event => {
        event.preventDefault();
        void form.handleSubmit();
      }}
    >
      <GroupItem>
        <form.AppField
          name="limitEnabled"
          listeners={{
            // Restores the saved limit over an invalid draft, so it never blocks saving the switch. A valid draft is kept and saved.
            onChange: ({ value }) => {
              if (
                !value &&
                !positiveWholeNumberSchema.safeParse(
                  form.getFieldValue("limit"),
                ).success
              ) {
                form.resetField("limit");
              }
            },
          }}
        >
          {field => (
            <field.Wrapper
              orientation="horizontal"
              className={settingRowClassName}
            >
              <FieldContent className="gap-1">
                <field.Label className={settingLabelClassName}>
                  Default limit for neighbor expansion
                </field.Label>
                <field.Description className="text-pretty">
                  Applies when expanding nodes with double click or with the
                  expand button. This value can be overridden at the connection
                  level and in the expand sidebar.
                </field.Description>
              </FieldContent>
              <FieldControl className={settingLineClassName}>
                <field.Switch />
              </FieldControl>
            </field.Wrapper>
          )}
        </form.AppField>
      </GroupItem>

      <AnimatePresence initial={false}>
        {isLimitEnabled ? (
          <motion.div {...addRemoveAnimationProps} key="defaultNeighborLimit">
            <GroupItem className="bg-neutral-subtle/50">
              <form.AppField name="limit">
                {field => (
                  <field.Wrapper
                    orientation="horizontal"
                    className={settingRowClassName}
                  >
                    <FieldContent className="gap-1">
                      <field.Label className={settingLabelClassName}>
                        Neighbor expansion limit
                      </field.Label>
                      <field.Description className="text-pretty">
                        Maximum number of neighbors to expand per expansion, as
                        a whole number greater than 0.
                      </field.Description>
                    </FieldContent>
                    <div className="flex w-full max-w-64 flex-col gap-2">
                      <field.NumberInput
                        aria-label="Default neighbor expansion limit"
                        min={1}
                        step={1}
                      />
                      <field.Error />
                    </div>
                  </field.Wrapper>
                )}
              </form.AppField>
            </GroupItem>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </form>
  );
}

function FocusModeSettings() {
  const mode = useAtomValue(focusModeAtom);
  const depth = useAtomValue(focusDepthAtom);
  const setMode = useSetAtom(focusModeAtom);
  const setDepth = useSetAtom(focusDepthAtom);

  const autoSave = useAutoSaveListeners(AUTO_SAVE_DEBOUNCE_MS);
  const form = useAppForm({
    defaultValues: { mode, depth: String(depth) },
    validators: { onChange: focusSettingsSchema },
    listeners: autoSave,
    onSubmit: ({ value }) => {
      const settings = focusSettingsSchema.parse(value);
      setMode(settings.mode);
      setDepth(settings.depth);
    },
  });

  return (
    <form
      noValidate
      className="divide-border divide-y"
      onSubmit={event => {
        event.preventDefault();
        void form.handleSubmit();
      }}
    >
      <GroupItem>
        <form.AppField name="mode">
          {field => (
            <field.Wrapper
              orientation="horizontal"
              className={settingRowClassName}
            >
              <FieldContent className="gap-1">
                <field.Label className={settingLabelClassName}>
                  Focus mode
                </field.Label>
                <field.Description className="text-pretty">
                  Fades every node and edge outside the neighborhood of the
                  selected or hovered node or edge. The Focus button in the
                  details panel works in any mode.
                </field.Description>
              </FieldContent>
              <div className="w-full max-w-64">
                <field.Select placeholder="Select a focus mode">
                  {focusModeSchema.options.map(option => (
                    <SelectItem key={option} value={option}>
                      {FOCUS_MODE_LABELS[option]}
                    </SelectItem>
                  ))}
                </field.Select>
              </div>
            </field.Wrapper>
          )}
        </form.AppField>
      </GroupItem>
      <GroupItem>
        <form.AppField name="depth">
          {field => (
            <field.Wrapper
              orientation="horizontal"
              className={settingRowClassName}
            >
              <FieldContent className="gap-1">
                <field.Label className={settingLabelClassName}>
                  Default focus depth
                </field.Label>
                <field.Description className="text-pretty">
                  How many hops from the focused node or edge stay at full
                  strength.
                </field.Description>
              </FieldContent>
              <div className="w-full max-w-64">
                <field.Select placeholder="Select a focus depth">
                  {FOCUS_DEPTHS.map(option => (
                    <SelectItem key={option} value={String(option)}>
                      {FOCUS_DEPTH_LABELS[option]}
                    </SelectItem>
                  ))}
                </field.Select>
              </div>
            </field.Wrapper>
          )}
        </form.AppField>
      </GroupItem>
    </form>
  );
}

function DiagnosticsSettings() {
  const diagnosticLogging = useAtomValue(diagnosticLoggingAtom);
  const allowLoggingDbQuery = useAtomValue(allowLoggingDbQueryAtom);
  const showDebugActions = useAtomValue(showDebugActionsAtom);
  const setDiagnosticLogging = useSetAtom(diagnosticLoggingAtom);
  const setAllowLoggingDbQuery = useSetAtom(allowLoggingDbQueryAtom);
  const setShowDebugActions = useSetAtom(showDebugActionsAtom);

  const autoSave = useAutoSaveListeners(AUTO_SAVE_DEBOUNCE_MS);
  const form = useAppForm({
    defaultValues: { diagnosticLogging, allowLoggingDbQuery, showDebugActions },
    validators: { onChange: diagnosticsSchema },
    listeners: autoSave,
    onSubmit: ({ value }) => {
      const settings = diagnosticsSchema.parse(value);
      setDiagnosticLogging(settings.diagnosticLogging);
      setAllowLoggingDbQuery(settings.allowLoggingDbQuery);
      setShowDebugActions(settings.showDebugActions);
    },
  });

  return (
    <form
      noValidate
      onSubmit={event => {
        event.preventDefault();
        void form.handleSubmit();
      }}
    >
      <Group>
        <GroupHeader>
          <GroupTitle>Diagnostics</GroupTitle>
        </GroupHeader>
        <GroupItem>
          <form.AppField name="diagnosticLogging">
            {field => (
              <field.Wrapper
                orientation="horizontal"
                className={settingRowClassName}
              >
                <FieldContent className="gap-1">
                  <field.Label className={settingLabelClassName}>
                    Diagnostic logging
                  </field.Label>
                  <field.Description className="text-pretty">
                    Enables verbose logging to the browser console for
                    troubleshooting.
                  </field.Description>
                </FieldContent>
                <FieldControl className={settingLineClassName}>
                  <field.Switch />
                </FieldControl>
              </field.Wrapper>
            )}
          </form.AppField>
        </GroupItem>
        <GroupItem>
          <form.AppField name="allowLoggingDbQuery">
            {field => (
              <field.Wrapper
                orientation="horizontal"
                className={settingRowClassName}
              >
                <FieldContent className="gap-1">
                  <field.Label className={settingLabelClassName}>
                    Enable database query logging on proxy server
                  </field.Label>
                  <field.Description className="text-pretty">
                    Logs the generated database queries to the servers logger.
                    If you have encountered an issue this might be helpful with
                    diagnosing the root cause.
                  </field.Description>
                </FieldContent>
                <FieldControl className={settingLineClassName}>
                  <field.Switch />
                </FieldControl>
              </field.Wrapper>
            )}
          </form.AppField>
          <ImportantBlock>
            <p className="text-pretty">
              This <b>will not</b> log any data returned by the database
              queries. However, the node & edge labels, ID values, and any value
              filters will be present in the queries.
            </p>
          </ImportantBlock>
        </GroupItem>

        <NotInProduction>
          <GroupItem>
            <form.AppField name="showDebugActions">
              {field => (
                <field.Wrapper
                  orientation="horizontal"
                  className={settingRowClassName}
                >
                  <FieldContent className="gap-1">
                    <field.Label className={settingLabelClassName}>
                      Show debug actions
                    </field.Label>
                    <field.Description className="text-pretty">
                      Shows debug actions in various places around the app such
                      as buttons to delete the schema or reset the last sync
                      time.
                    </field.Description>
                  </FieldContent>
                  <FieldControl className={settingLineClassName}>
                    <field.Switch />
                  </FieldControl>
                </field.Wrapper>
              )}
            </form.AppField>
          </GroupItem>
        </NotInProduction>
      </Group>
    </form>
  );
}
