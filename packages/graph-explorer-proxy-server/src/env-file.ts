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
    String.raw`${blankLines}PROXY_SERVER_HTTPS_CONNECTION=([^\n]+)\n`,
    String.raw`${blankLines}GRAPH_EXP_HTTPS_CONNECTION=([^\n]+)(?:\n|$)`,
  ].join(""),
  "g",
);

/**
 * Whether process-environment.sh could have written a block with these
 * values. Only the exact "true" applied the preset, which alone wrote a port
 * or log line, set GRAPH_EXP_HTTPS_CONNECTION to false, and kept
 * PROXY_SERVER_HTTPS_CONNECTION only as a true in any letter case.
 */
function scriptCouldHaveWritten(
  notebook: string,
  hasPresetLines: boolean,
  https: string,
  graphExpHttps: string,
) {
  if (notebook !== "true") {
    return !hasPresetLines;
  }
  return (
    (https === "false" || https.toLowerCase() === "true") &&
    graphExpHttps === "false"
  );
}

/** The lines from `first` to `last`, both included, numbered from 1. */
export type LineRange = { first: number; last: number };

function newlinesIn(text: string) {
  return text.split("\n").length - 1;
}

/**
 * Blanks the blocks of lines that earlier versions appended to `.env` at
 * every start, wherever they sit, and lists the lines ignored. Each block
 * becomes as many blank lines, so the lines that remain keep their numbers
 * in the file. Only whole blocks qualify, so a line the operator wrote
 * stays, even when it sets the same key. Line breaks come back as `\n`,
 * since dotenv reads CRLF and bare CR as line breaks too. Ranges that touch
 * are joined into one.
 */
export function stripLegacyStartupBlocks(text: string): {
  text: string;
  ignoredLines: LineRange[];
} {
  const normalized = text.replace(/\r\n?/g, "\n");
  const kept: string[] = [];
  const ignoredLines: LineRange[] = [];
  let index = 0;
  let line = 1;
  for (const match of normalized.matchAll(legacyStartupBlock)) {
    const [block, notebook, port, logStyle, https, graphExpHttps] = match;
    const before = normalized.slice(index, match.index);
    kept.push(before);
    line += newlinesIn(before);
    index = match.index + block.length;

    const newlines = newlinesIn(block);
    const hasPresetLines = port !== undefined || logStyle !== undefined;
    if (
      !scriptCouldHaveWritten(notebook, hasPresetLines, https, graphExpHttps)
    ) {
      kept.push(block);
      line += newlines;
      continue;
    }

    kept.push("\n".repeat(newlines));
    const first = line;
    const last = first + (block.endsWith("\n") ? newlines : newlines + 1) - 1;
    const previous = ignoredLines.at(-1);
    if (previous !== undefined && previous.last + 1 === first) {
      previous.last = last;
    } else {
      ignoredLines.push({ first, last });
    }
    line += newlines;
  }
  kept.push(normalized.slice(index));
  return { text: kept.join(""), ignoredLines };
}

const conjunction = new Intl.ListFormat("en", { type: "conjunction" });

/** The startup warning for the `.env` lines {@link stripLegacyStartupBlocks} ignored, if any. */
export function legacyLinesWarnings(ignoredLines: LineRange[]): string[] {
  if (ignoredLines.length === 0) {
    return [];
  }
  const list = conjunction.format(
    ignoredLines.map(({ first, last }) => `${first}-${last}`),
  );
  return [
    `Ignored lines ${list} of .env, which earlier versions of Graph Explorer added at every start. You can delete them.`,
  ];
}
