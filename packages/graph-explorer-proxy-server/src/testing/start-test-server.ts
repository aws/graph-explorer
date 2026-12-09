import { startServer } from "../start-server.ts";

/**
 * Starts the server for spawned tests, reading `config.json` from the path in
 * the first argument, so a developer's own root `config.json` can't reach them.
 */
const [configJsonPath] = process.argv.slice(2);
if (!configJsonPath) {
  throw new Error("Pass the config.json path as the first argument.");
}
startServer({ configJsonPath });
