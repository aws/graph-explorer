import { configJsonPath } from "./paths.ts";
import { startServer } from "./start-server.ts";

startServer({ argv: process.argv.slice(2), configJsonPath });
