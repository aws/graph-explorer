import { describe, expect, it } from "vite-plus/test";

import {
  type LineRange,
  legacyLinesWarnings,
  stripLegacyStartupBlocks,
} from "./env-file.ts";
import { legacyStartupBlock, withoutBlankLines } from "./testing.ts";

const standardBlock = legacyStartupBlock({
  neptuneNotebook: "false",
  https: "true",
  graphExpHttps: "true",
});

/** The lines of a block that holds no port or log style: three lines and their blank lines. */
const standardBlockLines = 6;

/** A block an operator tidied by removing its blank lines. */
const tidiedBlock = withoutBlankLines(standardBlock);

/** The lines of a tidied block that holds no port or log style. */
const tidiedBlockLines = 3;

/** What an ignored block becomes, so every other line keeps its number in the file. */
function blankLines(count: number) {
  return "\n".repeat(count);
}

function lines(first: number, last: number): LineRange {
  return { first, last };
}

/**
 * BACKWARD COMPATIBILITY: LINES EARLIER VERSIONS APPENDED TO .env
 *
 * From v1.4.0 through v3.3.0, process-environment.sh appended a block of lines
 * to the mounted `.env` on every start: NEPTUNE_NOTEBOOK, then for the
 * notebook preset a port line (PROXY_SERVER_HTTP_PORT=9250 through v3.3.0,
 * PROXY_SERVER_PORT=9250 after) and LOG_STYLE=cloudwatch, then
 * PROXY_SERVER_HTTPS_CONNECTION, then GRAPH_EXP_HTTPS_CONNECTION. Anyone
 * upgrading from those versions has a configuration folder full of them,
 * sometimes tidied so the blank lines between them are gone.
 *
 * Do not delete while upgrades from 3.3.0 or earlier are supported.
 */
describe("backward compatibility: lines earlier versions appended to .env", () => {
  it("strips one block", () => {
    expect(stripLegacyStartupBlocks(standardBlock)).toStrictEqual({
      text: blankLines(standardBlockLines),
      ignoredLines: [lines(1, 6)],
    });
  });

  it("strips three repeated blocks", () => {
    expect(stripLegacyStartupBlocks(standardBlock.repeat(3))).toStrictEqual({
      text: blankLines(3 * standardBlockLines),
      ignoredLines: [lines(1, 18)],
    });
  });

  it("keeps the operator's lines before the blocks", () => {
    expect(
      stripLegacyStartupBlocks(`LOG_LEVEL=debug\n${standardBlock.repeat(2)}`),
    ).toStrictEqual({
      text: `LOG_LEVEL=debug\n${blankLines(2 * standardBlockLines)}`,
      ignoredLines: [lines(2, 13)],
    });
  });

  it.for([
    ["PROXY_SERVER_PORT", true],
    ["PROXY_SERVER_PORT", false],
    ["PROXY_SERVER_HTTP_PORT", true],
    ["PROXY_SERVER_HTTP_PORT", false],
    [undefined, true],
    [undefined, false],
  ] as const)(
    "strips a notebook block with port %s and log style %s",
    ([port, logStyle]) => {
      const block = legacyStartupBlock({
        neptuneNotebook: "true",
        port,
        logStyle: logStyle || undefined,
        https: "false",
        graphExpHttps: "false",
      });

      const blockLines =
        standardBlockLines + (port ? 2 : 0) + (logStyle ? 2 : 0);
      expect(stripLegacyStartupBlocks(block)).toStrictEqual({
        text: blankLines(blockLines),
        ignoredLines: [lines(1, blockLines)],
      });
    },
  );

  it("strips blocks with other values", () => {
    const block = legacyStartupBlock({
      neptuneNotebook: "TRUE",
      https: "TRUE",
      graphExpHttps: "yes",
    });

    expect(stripLegacyStartupBlocks(block).text).toBe(
      blankLines(standardBlockLines),
    );
  });

  // Under the notebook preset the script wrote GRAPH_EXP_HTTPS_CONNECTION=false
  // and a PROXY_SERVER_HTTPS_CONNECTION of false or a true in any letter case.
  it("strips a notebook block whose PROXY_SERVER_HTTPS_CONNECTION is TRUE", () => {
    const block = legacyStartupBlock({
      neptuneNotebook: "true",
      https: "TRUE",
      graphExpHttps: "false",
    });

    expect(stripLegacyStartupBlocks(block)).toStrictEqual({
      text: blankLines(standardBlockLines),
      ignoredLines: [lines(1, standardBlockLines)],
    });
  });

  it.for([
    [
      "GRAPH_EXP_HTTPS_CONNECTION=true",
      { https: "false", graphExpHttps: "true" },
    ],
    [
      "PROXY_SERVER_HTTPS_CONNECTION=maybe",
      { https: "maybe", graphExpHttps: "false" },
    ],
  ] as const)(
    "keeps a notebook block the script couldn't have written, with %s",
    ([, values]) => {
      const text = legacyStartupBlock({
        neptuneNotebook: "true",
        logStyle: true,
        ...values,
      });

      expect(stripLegacyStartupBlocks(text)).toStrictEqual({
        text,
        ignoredLines: [],
      });
    },
  );

  it("keeps a lone PROXY_SERVER_HTTPS_CONNECTION=false the operator wrote", () => {
    const text = "PROXY_SERVER_HTTPS_CONNECTION=false\n";

    expect(stripLegacyStartupBlocks(text)).toStrictEqual({
      text,
      ignoredLines: [],
    });
  });

  // The #2504 file: the operator's line, then what one start appended.
  it("keeps the operator's PROXY_SERVER_HTTPS_CONNECTION=false when a block follows it", () => {
    expect(
      stripLegacyStartupBlocks(
        `PROXY_SERVER_HTTPS_CONNECTION=false\n${standardBlock}`,
      ),
    ).toStrictEqual({
      text: `PROXY_SERVER_HTTPS_CONNECTION=false\n${blankLines(standardBlockLines)}`,
      ignoredLines: [lines(2, 7)],
    });
  });

  // The first block's leading newline ends the operator's last line, so it
  // adds one line fewer.
  it("counts a file without a trailing newline", () => {
    expect(
      stripLegacyStartupBlocks(`LOG_LEVEL=debug${standardBlock.repeat(2)}`),
    ).toStrictEqual({
      text: `LOG_LEVEL=debug${blankLines(2 * standardBlockLines)}`,
      ignoredLines: [lines(2, 12)],
    });
  });

  it("keeps a port line in a block whose NEPTUNE_NOTEBOOK isn't true", () => {
    const text = legacyStartupBlock({
      neptuneNotebook: "false",
      port: "PROXY_SERVER_PORT",
      https: "false",
      graphExpHttps: "true",
    });

    expect(stripLegacyStartupBlocks(text)).toStrictEqual({
      text,
      ignoredLines: [],
    });
  });

  it("strips a block followed by an operator line", () => {
    expect(
      stripLegacyStartupBlocks(`${standardBlock}LOG_LEVEL=debug\n`),
    ).toStrictEqual({
      text: `${blankLines(standardBlockLines)}LOG_LEVEL=debug\n`,
      ignoredLines: [lines(1, 6)],
    });
  });

  it("strips a block followed by a blank line", () => {
    expect(stripLegacyStartupBlocks(`${standardBlock}\n`)).toStrictEqual({
      text: blankLines(standardBlockLines + 1),
      ignoredLines: [lines(1, 6)],
    });
  });

  it("keeps the operator's own line between blocks", () => {
    expect(
      stripLegacyStartupBlocks(
        `${standardBlock}PROXY_SERVER_HTTPS_CONNECTION=false\n${standardBlock}`,
      ),
    ).toStrictEqual({
      text: `${blankLines(standardBlockLines)}PROXY_SERVER_HTTPS_CONNECTION=false\n${blankLines(standardBlockLines)}`,
      ignoredLines: [lines(1, 6), lines(8, 13)],
    });
  });

  it("keeps the operator's lines apart when a block sits between lines without a newline", () => {
    expect(stripLegacyStartupBlocks(`A=1${standardBlock}B=2\n`)).toStrictEqual({
      text: `A=1${blankLines(standardBlockLines)}B=2\n`,
      ignoredLines: [lines(2, 6)],
    });
  });

  it("keeps a block that is missing a line", () => {
    const text =
      "\nNEPTUNE_NOTEBOOK=false\n\nPROXY_SERVER_HTTPS_CONNECTION=true\n";

    expect(stripLegacyStartupBlocks(text)).toStrictEqual({
      text,
      ignoredLines: [],
    });
  });

  it("strips a block with every blank line removed", () => {
    expect(stripLegacyStartupBlocks(tidiedBlock)).toStrictEqual({
      text: blankLines(tidiedBlockLines),
      ignoredLines: [lines(1, 3)],
    });
  });

  it("strips three tidied blocks in a row", () => {
    expect(stripLegacyStartupBlocks(tidiedBlock.repeat(3))).toStrictEqual({
      text: blankLines(3 * tidiedBlockLines),
      ignoredLines: [lines(1, 9)],
    });
  });

  it("strips tidied and original blocks mixed", () => {
    expect(
      stripLegacyStartupBlocks(
        `LOG_LEVEL=debug\n${standardBlock}${tidiedBlock}${standardBlock}`,
      ),
    ).toStrictEqual({
      text: `LOG_LEVEL=debug\n${blankLines(2 * standardBlockLines + tidiedBlockLines)}`,
      ignoredLines: [lines(2, 16)],
    });
  });

  it("strips a tidied notebook block with its port and log style", () => {
    const block = withoutBlankLines(
      legacyStartupBlock({
        neptuneNotebook: "true",
        port: "PROXY_SERVER_HTTP_PORT",
        logStyle: true,
        https: "false",
        graphExpHttps: "false",
      }),
    );

    expect(stripLegacyStartupBlocks(block)).toStrictEqual({
      text: blankLines(5),
      ignoredLines: [lines(1, 5)],
    });
  });

  it("strips a block whose blank lines hold whitespace", () => {
    expect(
      stripLegacyStartupBlocks(standardBlock.replaceAll("\n\n", "\n \t\n")),
    ).toStrictEqual({
      text: blankLines(standardBlockLines),
      ignoredLines: [lines(1, 6)],
    });
  });

  // Each appended block began with a blank line, so one blank line before a
  // tidied block is the block's, and the rest are the operator's.
  it("counts one blank line before a tidied block and none after it", () => {
    expect(
      stripLegacyStartupBlocks(`A=1\n\n\n${tidiedBlock}\n\nB=2\n`),
    ).toStrictEqual({
      text: `A=1\n${blankLines(2 + tidiedBlockLines + 2)}B=2\n`,
      ignoredLines: [lines(3, 6)],
    });
  });

  it("strips a tidied block that ends the file without a newline", () => {
    expect(
      stripLegacyStartupBlocks(`LOG_LEVEL=debug\n${tidiedBlock.trimEnd()}`),
    ).toStrictEqual({
      text: `LOG_LEVEL=debug\n${blankLines(tidiedBlockLines - 1)}`,
      ignoredLines: [lines(2, 4)],
    });
  });

  it("keeps a tidied block with an operator line between two keys", () => {
    const text =
      "NEPTUNE_NOTEBOOK=false\nLOG_LEVEL=debug\nPROXY_SERVER_HTTPS_CONNECTION=false\nGRAPH_EXP_HTTPS_CONNECTION=true\n";

    expect(stripLegacyStartupBlocks(text)).toStrictEqual({
      text,
      ignoredLines: [],
    });
  });

  it("keeps a tidied block whose first key is inside another line", () => {
    const text = `# ${tidiedBlock}`;

    expect(stripLegacyStartupBlocks(text)).toStrictEqual({
      text,
      ignoredLines: [],
    });
  });

  it("keeps a block whose NEPTUNE_NOTEBOOK isn't true and strips the standard block after it", () => {
    const handEdited = legacyStartupBlock({
      neptuneNotebook: "false",
      port: "PROXY_SERVER_PORT",
      https: "false",
      graphExpHttps: "true",
    });

    expect(
      stripLegacyStartupBlocks(`${handEdited}${standardBlock}`),
    ).toStrictEqual({
      text: `${handEdited}${blankLines(standardBlockLines)}`,
      ignoredLines: [lines(9, 14)],
    });
  });

  it("keeps the on-disk line numbers of a key set on both sides of a block", () => {
    const { text } = stripLegacyStartupBlocks(
      `LOG_STYLE=default\n${standardBlock}LOG_STYLE=cloudwatch\n`,
    );

    expect(text.split("\n").slice(0, 8)).toStrictEqual([
      "LOG_STYLE=default",
      ...Array<string>(6).fill(""),
      "LOG_STYLE=cloudwatch",
    ]);
  });

  it("strips a tidied block with several blank lines between two of its keys", () => {
    expect(
      stripLegacyStartupBlocks(
        "NEPTUNE_NOTEBOOK=false\n\n\n\nPROXY_SERVER_HTTPS_CONNECTION=true\nGRAPH_EXP_HTTPS_CONNECTION=true\n",
      ),
    ).toStrictEqual({ text: blankLines(6), ignoredLines: [lines(1, 6)] });
  });

  it("takes a whitespace-only line as the blank line before a block", () => {
    expect(
      stripLegacyStartupBlocks(`LOG_LEVEL=debug\n  \t\n${tidiedBlock}`),
    ).toStrictEqual({
      text: `LOG_LEVEL=debug\n${blankLines(tidiedBlockLines + 1)}`,
      ignoredLines: [lines(2, 5)],
    });
  });

  it.for([
    ["CRLF", "\r\n"],
    ["bare CR", "\r"],
  ])("finds blocks written with %s line breaks", ([, lineBreak]) => {
    expect(
      stripLegacyStartupBlocks(
        `LOG_LEVEL=debug\n${standardBlock}${tidiedBlock}`.replaceAll(
          "\n",
          lineBreak,
        ),
      ),
    ).toStrictEqual({
      text: `LOG_LEVEL=debug\n${blankLines(standardBlockLines + tidiedBlockLines)}`,
      ignoredLines: [lines(2, 10)],
    });
  });

  it("leaves a file with no blocks as it was", () => {
    const text = "LOG_LEVEL=debug\nHOST=example.com\n";

    expect(stripLegacyStartupBlocks(text)).toStrictEqual({
      text,
      ignoredLines: [],
    });
    expect(stripLegacyStartupBlocks("")).toStrictEqual({
      text: "",
      ignoredLines: [],
    });
  });
});

describe("legacyLinesWarnings", () => {
  it("gives no warning when no lines were ignored", () => {
    expect(legacyLinesWarnings([])).toStrictEqual([]);
  });

  it("names every range of ignored lines", () => {
    expect(legacyLinesWarnings([lines(2, 7), lines(9, 20)])).toStrictEqual([
      "Ignored lines 2-7 and 9-20 of .env, which earlier versions of Graph Explorer added at every start. You can delete them.",
    ]);
  });
});
