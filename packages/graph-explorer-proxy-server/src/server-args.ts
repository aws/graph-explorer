import { parseArgs } from "util";

import { StartupError } from "./startup-error.ts";

/**
 * `--use-image-defaults` is how the Docker image starts: it serves HTTPS and
 * listens on every interface unless a setting says otherwise. Throws a
 * `StartupError` naming any other argument.
 */
export function parseServerArgs(argv: string[]) {
  const { values, tokens } = parseArgs({
    args: argv,
    options: { "use-image-defaults": { type: "boolean", default: false } },
    strict: false,
    allowPositionals: true,
    tokens: true,
  });

  for (const token of tokens) {
    if (
      token.kind === "option" &&
      token.name === "use-image-defaults" &&
      !token.inlineValue
    ) {
      continue;
    }
    const argument = argv[token.index];
    throw new StartupError(
      `Graph Explorer doesn't take the argument "${argument}". Remove it from the container's command or args, and set settings with -e, .env, or config.json instead.`,
    );
  }

  return { "use-image-defaults": values["use-image-defaults"] === true };
}
