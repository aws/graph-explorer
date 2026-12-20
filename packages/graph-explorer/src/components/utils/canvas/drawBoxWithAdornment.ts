import type { AutoBoundingBox } from "./types";

import addPadding, { type AddPaddingOptions } from "./addPadding";
import adjustAnchor, { type AdjustAnchorOptions } from "./adjustAnchor";
import applyStyle from "./applyStyle";
import drawRectangle, { type DrawRectangleOptions } from "./drawRectangle";

export type TextStyle = {
  bold?: boolean;
  /** CSS font weight, such as 600. Takes precedence over `bold`. */
  fontWeight?: number;
  color?: string;
  fontFamily?: string;
  fontSize?: number;
};

export type DrawBoxWithAdornmentOptions = DrawRectangleOptions &
  AddPaddingOptions &
  AdjustAnchorOptions &
  TextStyle & {
    title?: string;
    text?: string;
    maxWidth?: number;
    /** The box's smallest width, padding included, such as its height to keep a short text round. */
    minWidth?: number;
    titleFormat?: "uppercase" | "lowercase";
  };

const BASE_FONT_FAMILY = `-apple-system, BlinkMacSystemFont, "Segoe UI", "Roboto", "Oxygen", "Ubuntu", "Cantarell", "Fira Sans", "Droid Sans", "Helvetica Neue", sans-serif`;

const TEXT_GAP = 1;

// Bounds memory: display names come from the database, so the set of texts is unbounded.
const MAX_CACHED_ENTRIES_PER_FONT = 50_000;

type TruncatedText = { width: number; text: string };

const textWidthsByFont = new Map<string, Map<string, number>>();
const truncationsByFont = new Map<string, Map<string, TruncatedText>>();

function getFont(textStyles: TextStyle): string {
  return `${textStyles.fontWeight ?? (textStyles.bold ? "bold" : "")} ${textStyles.fontSize || 8}px ${
    textStyles.fontFamily || BASE_FONT_FAMILY
  }`;
}

/** The value cached for `key` in `font`, computing and caching it on a miss. */
function getCachedForFont<T>(
  cachesByFont: Map<string, Map<string, T>>,
  font: string,
  key: string,
  compute: () => T,
): T {
  let cache = cachesByFont.get(font);
  if (!cache) {
    cache = new Map();
    cachesByFont.set(font, cache);
  }

  const cached = cache.get(key);
  if (cached !== undefined) {
    return cached;
  }

  if (cache.size >= MAX_CACHED_ENTRIES_PER_FONT) {
    cache.clear();
  }
  const value = compute();
  cache.set(key, value);
  return value;
}

/** Width of `text` in `font`, which must be the context's current font, cached across frames. */
function measureTextWidth(
  context: CanvasRenderingContext2D,
  font: string,
  text: string,
): number {
  return getCachedForFont(
    textWidthsByFont,
    font,
    text,
    () => context.measureText(text).width,
  );
}

/** `text` shortened with an ellipsis to fit `maxWidth` in `font`, the context's current font, cached across frames. */
function truncateText(
  context: CanvasRenderingContext2D,
  font: string,
  text: string,
  maxWidth: number,
): TruncatedText {
  const width = measureTextWidth(context, font, text);
  if (width <= maxWidth) {
    return { width, text };
  }

  return getCachedForFont(
    truncationsByFont,
    font,
    `${maxWidth}\u0000${text}`,
    () => {
      let actualText = text;
      let actualWidth = width;
      // Steps stay uncached so a long name doesn't fill the width cache with near-copies of itself.
      while (actualWidth > maxWidth) {
        actualText = actualText.substring(0, actualText.length - 4) + "...";
        actualWidth = context.measureText(actualText).width;
      }
      return { width: actualWidth, text: actualText };
    },
  );
}

const drawBoxWithAdornment = (
  context: CanvasRenderingContext2D,
  boundingBox: AutoBoundingBox,
  options: DrawBoxWithAdornmentOptions = {},
) => {
  context.save();
  const { title, text, maxWidth, titleFormat } = options;
  const font = getFont(options);
  context.font = font;
  const fontHeight = options.fontSize || 8;
  const textColor = options.color ?? "rgba(255, 255, 255)";
  let actualText = text;

  let actualTitle =
    titleFormat === "uppercase"
      ? title?.toUpperCase()
      : titleFormat === "lowercase"
        ? title?.toLowerCase()
        : title;

  let actualBox = {
    ...boundingBox,
    height:
      boundingBox.height === "auto"
        ? actualTitle
          ? fontHeight * 2
          : fontHeight
        : boundingBox.height,
    width: boundingBox.width === "auto" ? 24 : boundingBox.width,
  };

  // If text is defined, adjust the box and truncate the text (if needed)
  if (text) {
    const textWidth = measureTextWidth(context, font, text);
    actualBox.width = Math.min(textWidth, maxWidth || Number.MAX_SAFE_INTEGER);
    const result = truncateText(context, font, text, actualBox.width);
    actualText = result.text;
  }

  // Max between the text and the title width (title won't be truncated)
  if (actualTitle) {
    const titleWidth = measureTextWidth(context, font, actualTitle);
    actualBox.width = Math.min(
      Math.max(titleWidth, actualBox.width),
      maxWidth || Number.MAX_SAFE_INTEGER,
    );
    const result = truncateText(context, font, actualTitle, actualBox.width);
    actualTitle = result.text;
  }

  if (options.minWidth) {
    actualBox.width = Math.max(
      actualBox.width,
      options.minWidth -
        (options.paddingLeft ?? 0) -
        (options.paddingRight ?? 0),
    );
  }

  // Add padding and anchor adjustment
  actualBox = adjustAnchor(actualBox, options);
  actualBox = addPadding(actualBox, options);

  drawRectangle(context, actualBox, options);
  applyStyle(context, options);

  context.textAlign = "center";
  context.fillStyle = textColor;

  if (actualText) {
    context.textBaseline = actualTitle ? "bottom" : "middle";
    context.fillText(
      actualText,
      actualBox.x + actualBox.width / 2,
      actualTitle
        ? actualBox.y +
            TEXT_GAP +
            (actualBox.height > fontHeight * 2
              ? actualBox.height
              : fontHeight * 2) -
            (options.paddingBottom || 0)
        : actualBox.y + actualBox.height / 2,
    );
  }

  if (actualTitle) {
    context.font = getFont({
      ...options,
      bold: true,
      fontSize: (options.fontSize || 6) - 2,
    });
    context.textBaseline = "top";
    context.fillText(
      actualTitle,
      actualBox.x + actualBox.width / 2,
      actualBox.y + (options.paddingTop || 0),
    );
  }

  context.restore();
};

export default drawBoxWithAdornment;
