import "color";

/*
 * `color` converts to and from OKLab and OKLCH at runtime, through
 * `color-convert`, but its type definitions leave those models out.
 */

declare module "color" {
  interface ColorInstance {
    oklab(): ColorInstance;
    oklch(): ColorInstance;
  }
}
