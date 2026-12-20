const ELLIPSIS = "…";

/** Backing up to a word break may drop at most this many graphemes. */
const MAX_WORD_BREAK_BACKUP = 3;

/** Text that matches one of these keeps both ends, since its start and end tell values apart. */
const ID_PATTERNS: readonly RegExp[] = [
  // UUID
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
  // Hex string
  /^(0x)?[0-9a-f]{12,}$/i,
  // Integer
  /^-?\d+$/,
];

const TRAILING_JUNK = /^[\s,.;:\-–—/\\_|([{]$/u;
const WHITESPACE = /^\s$/u;

type Cut = (graphemes: string[], kept: number) => string;

/** Keeps `kept` graphemes split between both ends, the head taking the extra one. */
const cutMiddle: Cut = (graphemes, kept) => {
  const headLength = Math.ceil(kept / 2);
  const tailLength = kept - headLength;
  return (
    graphemes.slice(0, headLength).join("") +
    ELLIPSIS +
    graphemes.slice(graphemes.length - tailLength).join("")
  );
};

/** Keeps the first `kept` graphemes, before an ellipsis. */
const cutEnd: Cut = (graphemes, kept) =>
  graphemes.slice(0, kept).join("") + ELLIPSIS;

/** Shortens a `cutEnd` result to a nearby word break and drops trailing separators, giving up at most `MAX_WORD_BREAK_BACKUP` visible graphemes in all. */
function tidyEnd(graphemes: string[], kept: number): string {
  let end = kept;
  if (!WHITESPACE.test(graphemes[kept] ?? "")) {
    for (let i = kept - 1; i > 0 && i >= kept - MAX_WORD_BREAK_BACKUP; i--) {
      if (WHITESPACE.test(graphemes[i])) {
        end = i;
        break;
      }
    }
  }
  const floor = Math.max(0, kept - MAX_WORD_BREAK_BACKUP);
  while (end > floor && TRAILING_JUNK.test(graphemes[end - 1])) {
    end--;
  }
  // Spaces cost nothing visible, so they go past the limit.
  while (end > 0 && WHITESPACE.test(graphemes[end - 1])) {
    end--;
  }
  return end > 0 ? cutEnd(graphemes, end) : ELLIPSIS;
}

let graphemeSegmenter: Intl.Segmenter | undefined;

function splitGraphemes(text: string): string[] {
  graphemeSegmenter ??= new Intl.Segmenter(undefined, {
    granularity: "grapheme",
  });
  return Array.from(graphemeSegmenter.segment(text), ({ segment }) => segment);
}

/**
 * Shortens `text` with an ellipsis until `measure` says it fits `maxWidth`.
 * IDs lose their middle, and other text loses its end. A cut never splits a grapheme.
 */
export function truncateLabel(
  text: string,
  maxWidth: number,
  measure: (text: string) => number,
): string {
  if (measure(text) <= maxWidth) {
    return text;
  }

  const graphemes = splitGraphemes(text);
  const isId = ID_PATTERNS.some(pattern => pattern.test(text));
  const cut = isId ? cutMiddle : cutEnd;

  // The largest number of kept graphemes that fits, found by binary search.
  let fits = 0;
  let low = 1;
  let high = graphemes.length - 1;
  while (low <= high) {
    const kept = Math.floor((low + high) / 2);
    if (measure(cut(graphemes, kept)) <= maxWidth) {
      fits = kept;
      low = kept + 1;
    } else {
      high = kept - 1;
    }
  }

  if (fits === 0) {
    return ELLIPSIS;
  }
  return isId ? cutMiddle(graphemes, fits) : tidyEnd(graphemes, fits);
}
