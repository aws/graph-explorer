import type { ComponentProps } from "react";

import { cn } from "@/utils";

/** Settings page wrapper; constrains width and spaces out its `Group` sections */
export function SettingsPage({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("max-w-[80ch] space-y-9", className)} {...props} />;
}
