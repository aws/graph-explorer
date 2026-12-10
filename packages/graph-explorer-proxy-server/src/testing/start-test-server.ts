import { startServer } from "../start-server.ts";

/**
 * Starts the server for spawned tests, reading `config.json` from the path in
 * the first argument, so a developer's own root `config.json` can't reach
 * them. Any further arguments go to the server as they are.
 */
const [configJsonPath, ...argv] = process.argv.slice(2);
if (!configJsonPath) {
  throw new Error("Pass the config.json path as the first argument.");
}
startServer({ argv, configJsonPath });
