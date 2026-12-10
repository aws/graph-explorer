/**
 * The one place that parses the URL-valued startup settings, and the only
 * constructor of {@link Origin} and {@link DefaultConnectionUrl}.
 */
import { z } from "zod";

/** An origin read from a startup setting, as `URL.origin` writes it. */
export type Origin = string & z.$brand<"Origin">;

/** A Default Connection URL read from a startup setting: a value `URL.canParse` accepts, holding no `@`. */
export type DefaultConnectionUrl = string & z.$brand<"DefaultConnectionUrl">;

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

/** Reads the Default Connection URL `setting`. Text sources and `config.json` both read it with this rule. */
export function defaultConnectionUrlSetting(
  setting: "GRAPH_CONNECTION_URL" | "PUBLIC_OR_PROXY_ENDPOINT",
) {
  const error = `${setting} must be a URL, such as https://example.com:8182.`;
  // A brand on the outermost schema doesn't satisfy z.ZodType of the branded
  // type, which a settings rule must; one inside a pipe does.
  return z
    .string({ error })
    .refine(value => URL.canParse(value), { error, abort: true })
    .refine(
      // Refusing every @ covers user info and an @ in a path, query, or
      // fragment.
      value => !value.includes("@"),
      {
        error: `${setting} must be a URL without an @, such as https://example.com:8182. Remove any user info before the host, and write an @ in a path, query, or fragment as %40.`,
      },
    )
    .pipe(z.string().brand<"DefaultConnectionUrl">());
}
