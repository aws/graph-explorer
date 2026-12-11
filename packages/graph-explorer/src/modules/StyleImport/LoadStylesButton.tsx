import { useAtomValue } from "jotai";
import { AlertTriangleIcon, FolderOpenIcon, InfoIcon } from "lucide-react";
import { startTransition, useActionState } from "react";
import { toast } from "sonner";

import type {
  DroppedField,
  GeneralImportIssue,
  StylingParseResult,
} from "@/core/styling";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogBody,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
  Button,
  Dialog,
  FileButton,
} from "@/components";
import {
  userEdgeStylesAtom,
  userVertexStylesAtom,
} from "@/core/StateProvider/storageAtoms";
import { parseStylingFile, StylingParseError } from "@/core/styling";
import { logger } from "@/utils";
import {
  createDisplayError,
  type DisplayError,
} from "@/utils/createDisplayError";

import type { StyleImportItem, StyleImportPlan } from "./styleImportPlan";

import { DroppedFieldsWarning } from "./DroppedFieldsWarning";
import { ImportIssuesList } from "./ImportIssuesList";
import { StyleImportModal } from "./StyleImportModal";
import { buildStyleImportPlan } from "./styleImportPlan";
import { useApplyStyleImport } from "./useApplyStyleImport";

/**
 * What the load flow is showing. `closed` is the resting state. A valid file
 * with actionable styles opens `picking` (the selective modal); a valid file
 * whose styles all already match resolves to `empty`. Parse failures split by
 * cause: `invalid` carries structural issues, `failed` a single envelope-level
 * message. A valid file can still carry `droppedFields`, the values the parser
 * left out.
 */
type LoadState =
  | { kind: "closed" }
  | {
      kind: "picking";
      fileName: string;
      plan: StyleImportPlan;
      droppedFields: DroppedField[];
    }
  | { kind: "empty"; allMatched: boolean; droppedFields: DroppedField[] }
  | { kind: "invalid"; issues: GeneralImportIssue[] }
  | { kind: "failed"; error: DisplayError };

type LoadAction =
  | { type: "submitFile"; file: File }
  | { type: "loaded" }
  | { type: "dismiss" };

export function LoadStylesButton() {
  const applyStyleImport = useApplyStyleImport();
  const userVertexStyles = useAtomValue(userVertexStylesAtom);
  const userEdgeStyles = useAtomValue(userEdgeStylesAtom);

  // The action runs as an event and may await the file read, so it doubles as
  // an async reducer. React tracks `isPending` across the await, so `state`
  // stays the single source of truth for what the flow shows.
  async function runLoad(
    _state: LoadState,
    action: LoadAction,
  ): Promise<LoadState> {
    switch (action.type) {
      case "submitFile":
        try {
          logger.log(`Style import: parsing ${action.file.name}`);
          const parsed = await parseStylingFile(action.file);
          return toPickingOrEmpty(action.file.name, parsed);
        } catch (error) {
          return toErrorState(error);
        }
      case "loaded":
      case "dismiss":
        return { kind: "closed" };
    }
  }

  function toPickingOrEmpty(
    fileName: string,
    parsed: StylingParseResult,
  ): LoadState {
    if (parsed.droppedFields.length > 0) {
      // A rejected value can be a megabyte data URI, so the log leaves it out.
      logger.warn(
        "Style import left out invalid values",
        parsed.droppedFields.map(
          ({ entityType, typeName, field, message }) => ({
            entityType,
            typeName,
            field,
            message,
          }),
        ),
      );
    }
    const plan = buildStyleImportPlan(parsed, userVertexStyles, userEdgeStyles);
    if (plan.items.length === 0) {
      // No cards to show for two different reasons: the file carried no styles
      // at all, or every style it carried already matches. The copy differs, so
      // distinguish them by whether anything was skipped as identical.
      logger.log(
        `Style import: nothing to apply (${plan.skippedCount} already match)`,
      );
      return {
        kind: "empty",
        allMatched: plan.skippedCount > 0,
        droppedFields: parsed.droppedFields,
      };
    }
    logger.log(`Style import: ${plan.items.length} styles to review`);
    return {
      kind: "picking",
      fileName,
      plan,
      droppedFields: parsed.droppedFields,
    };
  }

  const [state, dispatchAction, isPending] = useActionState(runLoad, {
    kind: "closed",
  });

  // The action awaits, so every dispatch must run inside a transition — else a
  // pending update can reveal the nearest Suspense fallback.
  function dispatch(action: LoadAction) {
    startTransition(() => dispatchAction(action));
  }

  function load(items: StyleImportItem[]) {
    const nodeCount = items.filter(item => item.kind === "vertex").length;
    const edgeCount = items.length - nodeCount;
    logger.log(
      `Style import: applying ${nodeCount} node and ${edgeCount} edge styles`,
    );
    applyStyleImport(items);
    dispatch({ type: "loaded" });
    toast.success(
      `Loaded ${items.length} ${items.length === 1 ? "style" : "styles"}`,
    );
  }

  return (
    <>
      <FileButton
        onChange={file => file && dispatch({ type: "submitFile", file })}
        accept="application/json"
        asChild
      >
        <Button className="min-w-28" disabled={isPending}>
          <FolderOpenIcon />
          Load
        </Button>
      </FileButton>

      <Dialog
        open={state.kind === "picking"}
        onOpenChange={open => !open && dispatch({ type: "dismiss" })}
      >
        {state.kind === "picking" ? (
          <StyleImportModal
            fileName={state.fileName}
            plan={state.plan}
            droppedFields={state.droppedFields}
            onLoad={load}
            onClose={() => dispatch({ type: "dismiss" })}
          />
        ) : null}
      </Dialog>

      <AlertDialog
        open={
          state.kind === "empty" ||
          state.kind === "invalid" ||
          state.kind === "failed"
        }
        onOpenChange={open => !open && dispatch({ type: "dismiss" })}
      >
        {state.kind === "empty" ? (
          <LoadEmptyContent
            allMatched={state.allMatched}
            droppedFields={state.droppedFields}
          />
        ) : null}
        {state.kind === "invalid" ? (
          <LoadInvalidContent issues={state.issues} />
        ) : null}
        {state.kind === "failed" ? (
          <LoadFailedContent error={state.error} />
        ) : null}
      </AlertDialog>
    </>
  );
}

function toErrorState(error: unknown): LoadState {
  if (error instanceof StylingParseError) {
    logger.warn("Style import rejected the file", error.issues);
    return { kind: "invalid", issues: error.issues };
  }
  logger.warn("Style import could not read the file", error);
  return { kind: "failed", error: createDisplayError(error) };
}

function LoadFailedContent({ error }: { error: DisplayError }) {
  return (
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogMedia className="bg-danger-subtle text-danger-foreground">
          <AlertTriangleIcon />
        </AlertDialogMedia>
        <AlertDialogTitle>{error.title}</AlertDialogTitle>
        <AlertDialogDescription>{error.message}</AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogAction>Close</AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  );
}

function LoadInvalidContent({ issues }: { issues: GeneralImportIssue[] }) {
  return (
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogMedia className="bg-danger-subtle text-danger-foreground">
          <AlertTriangleIcon />
        </AlertDialogMedia>
        <AlertDialogTitle>Load Failed</AlertDialogTitle>
        <AlertDialogDescription>
          This file isn&apos;t a styling file Graph Explorer can read. Choose a
          styling file saved from Graph Explorer and try again.
        </AlertDialogDescription>
      </AlertDialogHeader>
      <ImportIssuesList issues={issues} />
      <AlertDialogFooter>
        <AlertDialogAction>Close</AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  );
}

/** The No Styles dialog's title and description for why nothing is left to load. */
function loadEmptyText(allMatched: boolean, hasDroppedFields: boolean) {
  if (hasDroppedFields) {
    return {
      title: "No Styles to Load",
      description: allMatched
        ? "Graph Explorer left out the values below, and every other style in the file already matches your current styles."
        : "Graph Explorer left out the values below, and nothing else in the file is left to load.",
    };
  }
  if (allMatched) {
    return {
      title: "No Styles to Load",
      description:
        "The file was read successfully, but every style in it already matches your current styles.",
    };
  }
  return {
    title: "No Styles Found",
    description:
      "The file was read successfully but contained no styles to load.",
  };
}

function LoadEmptyContent({
  allMatched,
  droppedFields,
}: {
  allMatched: boolean;
  droppedFields: DroppedField[];
}) {
  const hasDroppedFields = droppedFields.length > 0;
  const { title, description } = loadEmptyText(allMatched, hasDroppedFields);
  return (
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogMedia className="bg-primary-subtle text-primary-foreground">
          <InfoIcon />
        </AlertDialogMedia>
        <AlertDialogTitle>{title}</AlertDialogTitle>
        <AlertDialogDescription>{description}</AlertDialogDescription>
      </AlertDialogHeader>
      {hasDroppedFields ? (
        <AlertDialogBody>
          <DroppedFieldsWarning
            droppedFields={droppedFields}
            context="nothingToLoad"
          />
        </AlertDialogBody>
      ) : null}
      <AlertDialogFooter>
        <AlertDialogAction>Close</AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  );
}
