import { startServer } from "../start-server.ts";

/**
 * Starts the server for spawned tests. The path in the first argument stands
 * in for the repository root's `config.json`, so a developer's own can't
 * reach them, and a `config.json` in CONFIGURATION_FOLDER_PATH replaces it.
 * Any further arguments go to the server as they are.
 */
const [configJsonPath, ...argv] = process.argv.slice(2);
if (!configJsonPath) {
  throw new Error("Pass the config.json path as the first argument.");
}
startServer({ argv, configJsonPath });
