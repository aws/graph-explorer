/** A layout could not run or apply. */
export class LayoutError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "LayoutError";
    Object.setPrototypeOf(this, LayoutError.prototype);
  }
}
