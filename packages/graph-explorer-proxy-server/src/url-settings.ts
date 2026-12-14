/**
 * The one place that parses the URL-valued startup settings, and the only
 * constructor of {@link Origin} and {@link DefaultConnectionUrl}.
 */
import { z } from "zod";

/** An origin read from a startup setting, as `URL.origin` writes it. */
export type Origin = string & z.$brand<"Origin">;

/** A Default Connection URL read from a startup setting: an HTTP or HTTPS URL with no user info and no `\`. */
export type DefaultConnectionUrl = string & z.$brand<"DefaultConnectionUrl">;

/** The settings that hold a Default Connection URL. */
export const defaultConnectionUrlSettings = [
  "GRAPH_CONNECTION_URL",
  "PUBLIC_OR_PROXY_ENDPOINT",
] as const;

/** A setting that holds a Default Connection URL. */
export type DefaultConnectionUrlSetting =
  (typeof defaultConnectionUrlSettings)[number];

/**
 * Whether the proxy can send an IAM-signed query to the database `url`: only
 * over HTTPS, since Neptune accepts only HTTPS. The proxy refuses a signed
 * query to any other URL.
 */
export function canSignRequestsTo(url: string) {
  return new URL(url).protocol === "https:";
}

/** A list of origins separated by commas, where an empty value is unset. */
function originList<Item extends z.ZodType<unknown, string>>(item: Item) {
  return z
    .string()
    .transform(value => value || undefined)
    .transform(value => value?.split(",").map(origin => origin.trim()))
    .pipe(z.array(item).optional());
}

/**
 * True when the database URL carries no user info.
 *
 * node-fetch refuses to build a request from a URL with an embedded username
 * or password, so such a connection has never been able to run a query.
 */
export function hasNoUserInfo(value: string) {
  try {
    const url = new URL(value);
    return !url.username && !url.password;
  } catch {
    // Not a URL at all; the format check reports that on its own.
    return true;
  }
}

/** An HTTP or HTTPS URL, refused with `error`. */
function httpUrl(error: string) {
  // Zod refuses `http:host` only while this regex reads exactly /^https?$/.
  return z.url({ protocol: /^https?$/, error, abort: true });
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
  httpUrl(
    "PROXY_SERVER_CORS_ORIGIN must be HTTP or HTTPS URLs separated by commas, such as https://example.com.",
  )
    .refine(...withoutAt("PROXY_SERVER_CORS_ORIGIN"))
    .transform(value => new URL(value).origin)
    .brand<"Origin">(),
);

/** Reads `PROXY_SERVER_ALLOWED_DB_ORIGINS`. */
export const allowedDbOriginsSetting = originList(
  httpUrl(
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

/** The rule for the Default Connection URL `setting`, which {@link defaultConnectionUrlReading} applies. */
export function defaultConnectionUrlSetting(
  setting: DefaultConnectionUrlSetting,
) {
  // A brand on the outermost schema doesn't satisfy z.ZodType of the branded
  // type, which a settings rule must; one inside a pipe does.
  return httpUrl(
    `${setting} must be an HTTP or HTTPS URL, such as https://example.com:8182.`,
  )
    .refine(
      // WHATWG URL reads a \ as /, so the text would name another host than
      // the one the proxy connects to, as in https://a.example\@b.example.
      value => !value.includes("\\"),
      {
        error: `${setting} must be a URL without a backslash, such as https://example.com:8182. Replace each backslash with /, or write it as %5C.`,
        abort: true,
      },
    )
    .refine(hasNoUserInfo, {
      error: `${setting} must be a URL without user info, such as https://example.com:8182. Remove the user info before the host.`,
    })
    .pipe(z.string().brand<"DefaultConnectionUrl">());
}

/** A Default Connection URL its rule refused, holding the rule's message and none of the value. */
export type RefusedDefaultConnectionUrl = { refused: string };

/** Whether `reading` is a Default Connection URL its rule refused. */
export function isRefusedUrl(
  reading: unknown,
): reading is RefusedDefaultConnectionUrl {
  return (
    typeof reading === "object" && reading !== null && "refused" in reading
  );
}

/** A Default Connection URL as a source sets it: a URL its rule accepts, or the refusal. */
export type DefaultConnectionUrlReading =
  | DefaultConnectionUrl
  | RefusedDefaultConnectionUrl;

/** Reads `value` with the rule for `setting`, keeping only the message of a refusal. */
function readingOf(
  setting: DefaultConnectionUrlSetting,
  value: unknown,
): DefaultConnectionUrlReading {
  const parsed = defaultConnectionUrlSetting(setting).safeParse(value);
  return parsed.success
    ? parsed.data
    : { refused: parsed.error.issues[0].message };
}

/**
 * Reads the Default Connection URL `setting` from a text source. A value its
 * rule refuses still reads, as the refusal, so the caller can decide whether
 * the Default Connection uses it.
 */
export function defaultConnectionUrlReading(
  setting: DefaultConnectionUrlSetting,
) {
  return z.string().transform(value => readingOf(setting, value));
}

/** Reads the Default Connection URL `setting` from `config.json` as {@link defaultConnectionUrlReading} does, with a value that isn't text refused too. */
export function defaultConnectionUrlJsonReading(
  setting: DefaultConnectionUrlSetting,
) {
  return z.unknown().transform(value => readingOf(setting, value));
}
