import { describe, expect, it } from "vite-plus/test";

import { parseServerArgs } from "./server-args.ts";
import { StartupError } from "./startup-error.ts";

describe("parseServerArgs", () => {
  it("defaults to no image defaults", () => {
    expect(parseServerArgs([])).toStrictEqual({ "use-image-defaults": false });
  });

  it("reads --use-image-defaults", () => {
    expect(parseServerArgs(["--use-image-defaults"])).toStrictEqual({
      "use-image-defaults": true,
    });
  });

  it("refuses --config-json, naming it", () => {
    expect(() =>
      parseServerArgs(["--config-json", "/tmp/config.json"]),
    ).toThrow(
      new StartupError(
        `Graph Explorer doesn't take the argument "--config-json". Remove it from the container's command or args, and set settings with -e, .env, or config.json instead.`,
      ),
    );
  });

  it("refuses --use-image-defaults given a value, naming the option", () => {
    expect(() => parseServerArgs(["--use-image-defaults=x"])).toThrow(
      new StartupError(
        `Graph Explorer doesn't take the argument "--use-image-defaults=x". Remove it from the container's command or args, and set settings with -e, .env, or config.json instead.`,
      ),
    );
  });

  it("refuses an unknown option, naming it", () => {
    expect(() => parseServerArgs(["--port", "80"])).toThrow(
      new StartupError(
        `Graph Explorer doesn't take the argument "--port". Remove it from the container's command or args, and set settings with -e, .env, or config.json instead.`,
      ),
    );
  });

  it("refuses a positional argument, naming it", () => {
    expect(() => parseServerArgs(["serve"])).toThrow(
      new StartupError(
        `Graph Explorer doesn't take the argument "serve". Remove it from the container's command or args, and set settings with -e, .env, or config.json instead.`,
      ),
    );
  });

  it("refuses grouped short flags, naming them as written", () => {
    expect(() => parseServerArgs(["-abc"])).toThrow(
      new StartupError(
        `Graph Explorer doesn't take the argument "-abc". Remove it from the container's command or args, and set settings with -e, .env, or config.json instead.`,
      ),
    );
  });

  it("doesn't swallow an error that isn't about the arguments", () => {
    expect(() => parseServerArgs(42 as never)).not.toThrow(StartupError);
    expect(() => parseServerArgs(42 as never)).toThrow(TypeError);
  });
});
