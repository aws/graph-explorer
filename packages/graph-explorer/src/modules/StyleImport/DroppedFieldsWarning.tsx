import { AlertTriangleIcon } from "lucide-react";
import { useId } from "react";

import type { DroppedField } from "@/core/styling";

import {
  Group,
  GroupHeader,
  GroupItem,
  GroupMedia,
  GroupTitle,
} from "@/components";

/**
 * The warning's user-facing text, kept in one place so it can be reviewed and
 * changed together.
 */
export const droppedFieldsText = {
  title: (count: number) =>
    `${count} ${count === 1 ? "value" : "values"} left out`,
  description: {
    preview:
      "Graph Explorer can’t read these values, so it leaves them out. A type you load uses the default for each value left out, which replaces any current value. To keep a value, fix it in the file and load it again.",
    nothingToLoad:
      "Graph Explorer can’t read these values, so it left them out. To load them, fix them in the file and try again.",
  } satisfies Record<DroppedFieldsContext, string>,
  entityLabel: {
    vertex: "Node",
    edge: "Edge",
  } satisfies Record<DroppedField["entityType"], string>,
  valueLabel: "value:",
};

/**
 * Where the warning shows: above the load preview, or in the dialog that says
 * there's nothing to load.
 */
type DroppedFieldsContext = "preview" | "nothingToLoad";

/** Longest rejected value shown; a rejected `data:` icon can be megabytes. */
const MAX_VALUE_LENGTH = 100;

/**
 * Lists each field the parser left out of a styling file, with its type, so
 * the user can see what the load leaves out. Renders nothing when no field was
 * left out.
 */
export function DroppedFieldsWarning({
  droppedFields,
  context,
}: {
  droppedFields: DroppedField[];
  context: DroppedFieldsContext;
}) {
  const titleId = useId();
  if (droppedFields.length === 0) {
    return null;
  }
  return (
    <Group
      variant="warning"
      size="small"
      // eslint-disable-next-line jsx-a11y/prefer-tag-over-role -- Group renders a styled div, and role="group" gives it group semantics without swapping it for a fieldset
      role="group"
      aria-labelledby={titleId}
    >
      <GroupHeader>
        <GroupMedia>
          <AlertTriangleIcon />
        </GroupMedia>
        <GroupTitle id={titleId}>
          {droppedFieldsText.title(droppedFields.length)}
        </GroupTitle>
      </GroupHeader>
      <GroupItem className="text-xs">
        {droppedFieldsText.description[context]}
      </GroupItem>
      {droppedFields.map((field, i) => (
        <GroupItem key={i} className="gx-wrap-break-word space-y-1 text-xs">
          <div>
            {droppedFieldsText.entityLabel[field.entityType]}{" "}
            <span className="text-foreground font-mono font-medium">
              {field.typeName}
            </span>
            {" → "}
            <span className="font-mono">{field.field}</span>: {field.message}
          </div>
          <div className="text-muted-foreground">
            {droppedFieldsText.valueLabel}{" "}
            <span className="font-mono">{formatIssueValue(field.value)}</span>
          </div>
        </GroupItem>
      ))}
    </Group>
  );
}

function formatIssueValue(value: unknown): string {
  const formatted = formatRawValue(value);
  return formatted.length > MAX_VALUE_LENGTH
    ? `${formatted.slice(0, MAX_VALUE_LENGTH)}…`
    : formatted;
}

function formatRawValue(value: unknown): string {
  if (typeof value === "string") {
    return `"${value}"`;
  }
  if (value === undefined) {
    return "undefined";
  }
  return JSON.stringify(value);
}
