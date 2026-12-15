/** The page sizes a table offers when the caller passes none. */
export const DEFAULT_PAGE_OPTIONS = [10, 20, 50, 100];

/**
 * The offered page size nearest to the given one. A size halfway between
 * two offered sizes reads as the larger, since the caller asked for at
 * least that many rows.
 */
export function nearestPageOption(pageSize: number): number {
  return DEFAULT_PAGE_OPTIONS.reduce((nearest, option) => {
    const distance = Math.abs(option - pageSize);
    const nearestDistance = Math.abs(nearest - pageSize);
    const isCloser =
      distance < nearestDistance ||
      (distance === nearestDistance && option > nearest);
    return isCloser ? option : nearest;
  });
}
