import { cva, type VariantProps } from "cva";
import { Slot } from "radix-ui";

import { cn } from "@/utils";

import { Tooltip, TooltipContent, TooltipTrigger } from "../Tooltip";

const buttonStyles = cva({
  base: "focus-visible:focus-ring inline-flex items-center justify-center gap-2 font-medium disabled:pointer-events-none disabled:opacity-50 disabled:saturate-0 aria-disabled:pointer-events-none aria-disabled:opacity-50 aria-disabled:saturate-0 [&_svg]:pointer-events-none [&_svg]:shrink-0",
  variants: {
    variant: {
      primary:
        "bg-primary hover:bg-primary-hover data-open:bg-primary-hover focus-visible:outline-background text-white",
      secondary:
        "text-foreground bg-neutral-subtle hover:bg-neutral-subtle-hover data-open:bg-neutral-subtle-hover",
      ghost:
        "text-primary-foreground hover:bg-primary-subtle data-open:bg-primary-subtle",
      outline:
        "text-foreground border-input-border hover:bg-muted data-open:border-primary border bg-transparent font-normal shadow-xs",
      "outline-danger":
        "text-danger-foreground border-input-border hover:bg-danger-subtle data-open:bg-danger-subtle border bg-transparent font-normal shadow-xs",
      "primary-danger":
        "bg-danger hover:bg-danger-hover data-open:bg-danger-hover focus-visible:outline-background text-white",
      danger:
        "bg-danger-subtle text-danger-foreground hover:bg-danger-subtle-hover data-open:bg-danger-subtle-hover",
      "danger-ghost":
        "text-danger-foreground hover:bg-danger-subtle data-open:bg-danger-subtle",
    },
    size: {
      small: "h-8 rounded-md px-3 text-sm [&_svg]:size-4",
      default: "h-10 rounded-md px-5 text-base [&_svg]:size-5",
      large: "h-12 rounded-md px-5 text-lg [&_svg]:size-6",

      "icon-small": "h-8 min-w-8 rounded-md text-sm [&_svg]:size-4",
      icon: "h-10 min-w-10 rounded-md text-base [&_svg]:size-[1.325rem]",
      "icon-large": "h-12 min-w-12 rounded-md text-lg [&_svg]:size-6",
    },
  },
  defaultVariants: {
    variant: "secondary",
    size: "default",
  },
});

export interface ButtonProps
  extends
    VariantProps<typeof buttonStyles>,
    Omit<React.ComponentPropsWithRef<"button">, "color"> {
  asChild?: boolean;
  /** When provided, displays a tooltip and adds screen reader text. */
  tooltip?: string;
}

/**
 * A flexible button component supporting multiple variants and sizes.
 * When `tooltip` is provided, renders with a tooltip and screen reader text.
 */
function Button({
  className,
  variant = "secondary",
  size,
  tooltip,
  children,
  asChild = false,
  ...props
}: ButtonProps) {
  // Slot types its props for any element because it passes them to the caller's child, which here takes button props.
  const Component = asChild
    ? (Slot.Root as React.ElementType<React.ComponentPropsWithRef<"button">>)
    : "button";
  const content = (
    <Component
      data-slot="button"
      data-variant={variant}
      data-size={size}
      aria-label={tooltip}
      className={cn(buttonStyles({ size, variant }), className)}
      {...props}
    >
      {children}
    </Component>
  );

  if (tooltip) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>{content}</TooltipTrigger>
        <TooltipContent>{tooltip}</TooltipContent>
      </Tooltip>
    );
  }

  return content;
}
Button.displayName = "Button";

/**
 * Wraps an action to stop click event propagation before executing.
 * Useful for buttons inside clickable containers.
 */
export function stopPropagation(action: () => void) {
  return (event: React.MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    action();
  };
}

export { Button };
