import { describe, expect, test } from "vite-plus/test";

import { truncateLabel } from "./truncateLabel";

/** One unit of width per UTF-16 code unit. */
const measure = (text: string) => text.length;

describe("truncateLabel", () => {
  test("returns text that fits unchanged", () => {
    expect(truncateLabel("Alice", 5, measure)).toStrictEqual("Alice");
  });

  test("keeps both ends of a UUID", () => {
    expect(
      truncateLabel("123e4567-E89B-12d3-a456-426614174000", 15, measure),
    ).toStrictEqual("123e456…4174000");
  });

  test("keeps both ends of a numeric ID", () => {
    expect(truncateLabel("-1234567890123", 8, measure)).toStrictEqual(
      "-123…123",
    );
  });

  test("keeps both ends of a hex ID", () => {
    expect(truncateLabel("0xDEADBEEFCAFE1234", 10, measure)).toStrictEqual(
      "0xDEA…1234",
    );
  });

  test("cuts prose at a word break that costs at most 3 graphemes", () => {
    expect(
      truncateLabel("The quick brown fox jumps", 13, measure),
    ).toStrictEqual("The quick…");
  });

  test("cuts prose mid-word when the nearest word break is further back", () => {
    expect(
      truncateLabel("The quick brown fox jumps", 9, measure),
    ).toStrictEqual("The quic…");
  });

  test("keeps the whole last word when the cut falls on a space", () => {
    expect(truncateLabel("ab cd efgh", 6, measure)).toStrictEqual("ab cd…");
  });

  test("drops trailing punctuation before the ellipsis", () => {
    expect(truncateLabel("Alpha, beta, gamma", 8, measure)).toStrictEqual(
      "Alpha…",
    );
  });

  test("cuts the end of a long word with no spaces", () => {
    expect(
      truncateLabel("Supercalifragilisticexpialidocious", 12, measure),
    ).toStrictEqual("Supercalifr…");
  });

  test("never splits a grapheme", () => {
    expect([
      truncateLabel("🇺🇸🇺🇸🇺🇸🇺🇸🇺🇸", 11, measure),
      truncateLabel("cafe\u0301cafe\u0301cafe\u0301", 5, measure),
    ]).toStrictEqual(["🇺🇸🇺🇸…", "caf…"]);
  });

  test("returns only an ellipsis when nothing else fits", () => {
    expect([
      truncateLabel("Anything", 1, measure),
      truncateLabel("Anything", 0, measure),
    ]).toStrictEqual(["…", "…"]);
  });
});
