import type { LayoutWorkerCommand } from "./layoutProtocol";

import { guardWorkerScope } from "./workerScopeGuard";

const post = guardWorkerScope(self, command => void runCommand(command));

// klayjs installs its message listener when it loads, so it loads only after
// the guard. A static import would be reordered by import sorting.
const computeModule = import("./computeLayout");

async function runCommand({ runId, request }: LayoutWorkerCommand) {
  const layouts = await computeModule.catch((error: unknown) => {
    post(
      { type: "error", runId, kind: "unavailable", message: messageOf(error) },
      [],
    );
    return null;
  });
  if (!layouts) {
    return;
  }
  try {
    const positions = await layouts.computeLayout(request, progress =>
      post({ type: "progress", runId, positions: progress }, [progress.buffer]),
    );
    post({ type: "done", runId, positions }, [positions.buffer]);
  } catch (error) {
    post(
      {
        type: "error",
        runId,
        kind: isStackOverflow(error) ? "stackOverflow" : "failed",
        message: messageOf(error),
      },
      [],
    );
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Whether a layout ran out of stack. Safari gives workers a far shallower
 * stack than the main thread, so a deep layout can overflow only here.
 */
function isStackOverflow(error: unknown): boolean {
  if (error instanceof RangeError) {
    return /call stack/i.test(error.message);
  }
  // Gecko's InternalError isn't in the standard library's types.
  return (
    error instanceof Error &&
    error.name === "InternalError" &&
    /recursion/i.test(error.message)
  );
}
