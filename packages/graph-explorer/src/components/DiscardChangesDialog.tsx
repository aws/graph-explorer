import { Trash2Icon } from "lucide-react";
import { type RefObject, useRef } from "react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
} from "./AlertDialog";

/** Asks whether to discard a form's unsaved changes. */
export function DiscardChangesDialog({
  open,
  onOpenChange,
  onDiscard,
  fallbackFocusRef,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDiscard: () => void;
  /** Receives focus on Keep Editing when nothing focusable had focus, such as after an outside click. */
  fallbackFocusRef: RefObject<HTMLElement | null>;
}) {
  // Opened without a trigger, so Radix has nothing to return focus to on close.
  const returnFocusRef = useRef<HTMLElement | null>(null);

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent
        onOpenAutoFocus={() => {
          const active = document.activeElement;
          returnFocusRef.current =
            active instanceof HTMLElement && active !== document.body
              ? active
              : fallbackFocusRef.current;
        }}
        onCloseAutoFocus={event => {
          event.preventDefault();
          returnFocusRef.current?.focus();
        }}
      >
        <AlertDialogHeader>
          <AlertDialogMedia className="bg-danger-subtle text-danger-foreground">
            <Trash2Icon />
          </AlertDialogMedia>
          <AlertDialogTitle>Discard Unsaved Changes?</AlertDialogTitle>
          <AlertDialogDescription>
            Your changes haven&apos;t been saved. Discarding them can&apos;t be
            undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Keep Editing</AlertDialogCancel>
          <AlertDialogAction variant="primary-danger" onClick={onDiscard}>
            Discard Changes
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
