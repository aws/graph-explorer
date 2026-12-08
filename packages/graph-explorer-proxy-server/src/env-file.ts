/** Zero or more blank or whitespace-only lines. */
const blankLines = String.raw`(?:[ \t]*\n)*`;

// The lines process-environment.sh appended on every start from v1.4.0 on,
// in their fixed order, with or without the blank lines between them. Their
// values restated the environment, config.json, or a default, which startup
// now reads directly. Each key starts a line, so the newline that ends the
// operator's last line stays theirs. A block takes the one blank line before
// it, as every appended block began with one.
const legacyStartupBlock = new RegExp(
  [
    String.raw`(?<=^|\n)(?:[ \t]*\n)?`,
    String.raw`NEPTUNE_NOTEBOOK=([^\n]+)\n`,
    String.raw`(?:${blankLines}(PROXY_SERVER(?:_HTTP)?_PORT=9250\n))?`,
    String.raw`(?:${blankLines}(LOG_STYLE=cloudwatch\n))?`,
    String.raw`${blankLines}PROXY_SERVER_HTTPS_CONNECTION=[^\n]+\n`,
    String.raw`${blankLines}GRAPH_EXP_HTTPS_CONNECTION=[^\n]+(?:\n|$)`,
  ].join(""),
  "g",
);

/** The lines `first` through `last` of a file, counted from 1. */
export type LineRange = { first: number; last: number };

/**
 * Blanks the blocks of lines that earlier versions appended to `.env` at
 * every start, wherever they sit, and reports the lines ignored, with
 * neighboring blocks as one range. Each block becomes as many blank lines,
 * so the lines that remain keep their numbers in the file. Only whole blocks
 * qualify, so a line the operator wrote stays, even when it sets the same
 * key. Line breaks come back as `\n`, since dotenv reads CRLF and bare CR as
 * line breaks too.
 */
export function stripLegacyStartupBlocks(text: string): {
  text: string;
  ignoredLines: LineRange[];
} {
  const ignoredLines: LineRange[] = [];
  const normalized = text.replace(/\r\n?/g, "\n");
  let countedOffset = 0;
  let countedLine = 1;
  const blanked = normalized.replace(
    legacyStartupBlock,
    (
      block: string,
      notebook: string,
      port: string | undefined,
      logStyle: string | undefined,
      offset: number,
    ) => {
      // The preset is the only reason for a port or log line, and it applies
      // only to an exact "true".
      const isPreset = port !== undefined || logStyle !== undefined;
      if (isPreset && notebook !== "true") {
        return block;
      }

      const newlines = block.split("\n").length - 1;
      const first =
        countedLine +
        normalized.slice(countedOffset, offset).split("\n").length -
        1;
      countedOffset = offset;
      countedLine = first;
      const last = first + (block.endsWith("\n") ? newlines : newlines + 1) - 1;
      const previous = ignoredLines.at(-1);
      if (previous?.last === first - 1) {
        previous.last = last;
      } else {
        ignoredLines.push({ first, last });
      }
      return "\n".repeat(newlines);
    },
  );
  return { text: blanked, ignoredLines };
}
