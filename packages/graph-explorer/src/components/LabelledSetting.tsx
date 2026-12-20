import type { PropsWithChildren } from "react";

export function LabelledSetting({
  label,
  description,
  htmlFor,
  children,
}: PropsWithChildren<{
  label: string;
  description?: string;
  htmlFor?: string;
}>) {
  return (
    // Wraps the control below the label when there is no room for both, as
    // in the settings dialog on a phone.
    <div className="group/labelled-setting flex flex-row flex-wrap items-center gap-x-8 gap-y-3">
      <label
        htmlFor={htmlFor}
        className="block min-w-40 flex-1 space-y-1 group-has-disabled/labelled-setting:cursor-not-allowed group-has-disabled/labelled-setting:opacity-70"
      >
        <p className="text-foreground text-base leading-none font-medium text-pretty">
          {label}
        </p>
        {description ? (
          <p className="text-muted-foreground text-sm leading-normal font-normal text-pretty">
            {description}
          </p>
        ) : null}
      </label>
      {children}
    </div>
  );
}
