/**
 * The one place that parses the URL-valued startup settings, and the only
 * constructor of {@link Origin}.
 */
import { z } from "zod";

/** An origin read from a startup setting, as `URL.origin` writes it. */
export type Origin = string & z.$brand<"Origin">;

/** A list of origins separated by commas, where an empty value is unset. */
function originList<Item extends z.ZodType<unknown, string>>(item: Item) {
  return z
    .string()
    .transform(value => value || undefined)
    .transform(value => value?.split(",").map(origin => origin.trim()))
    .pipe(z.array(item).optional());
}

/** One HTTP or HTTPS URL entry of an origin list. */
function originEntry(urlError: string) {
  // Zod refuses `http:host` only while this regex reads exactly /^https?$/.
  return z.url({ protocol: /^https?$/, error: urlError, abort: true });
}

/** The rule refusing an origin entry of `setting` that holds an `@`. */
function withoutAt(setting: string) {
  return [
    (value: string) => !value.includes("@"),
    {
      error: `${setting} has an entry with an @. An origin is a scheme, host, and port only, so remove the user info, path, query, or fragment that holds the @.`,
    },
  ] as const;
}

/** Reads `PROXY_SERVER_CORS_ORIGIN`. */
export const corsOriginSetting = originList(
  originEntry(
    "PROXY_SERVER_CORS_ORIGIN must be HTTP or HTTPS URLs separated by commas, such as https://example.com.",
  )
    .refine(...withoutAt("PROXY_SERVER_CORS_ORIGIN"))
    .transform(value => new URL(value).origin)
    .brand<"Origin">(),
);

/** Reads `PROXY_SERVER_ALLOWED_DB_ORIGINS`. */
export const allowedDbOriginsSetting = originList(
  originEntry(
    "PROXY_SERVER_ALLOWED_DB_ORIGINS must be HTTP or HTTPS URLs separated by commas, such as https://neptune:8182.",
  )
    .refine(
      value => {
        const { pathname } = new URL(value);
        return pathname === "/" || pathname === "";
      },
      {
        error:
          "PROXY_SERVER_ALLOWED_DB_ORIGINS must be origins only, such as https://neptune:8182, without a path.",
        abort: true,
      },
    )
    .refine(...withoutAt("PROXY_SERVER_ALLOWED_DB_ORIGINS"))
    .transform(value => new URL(value).origin)
    .brand<"Origin">(),
).transform(origins => origins && new Set(origins));
