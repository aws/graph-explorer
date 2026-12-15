import { beforeEach, describe, expect, test, vi } from "vite-plus/test";

describe("env", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  test("GRAPH_EXP_FEEDBACK_URL defaults to the page for a new GitHub issue", async () => {
    vi.stubEnv("GRAPH_EXP_FEEDBACK_URL", undefined);
    const { env } = await import("./env");

    expect(env.GRAPH_EXP_FEEDBACK_URL).toBe(
      "https://github.com/aws/graph-explorer/issues/new/choose",
    );
  });

  test("GRAPH_EXP_FEEDBACK_URL takes the value the build sets", async () => {
    vi.stubEnv("GRAPH_EXP_FEEDBACK_URL", "https://example.com/feedback");
    const { env } = await import("./env");

    expect(env.GRAPH_EXP_FEEDBACK_URL).toBe("https://example.com/feedback");
  });

  test("GRAPH_EXP_FEEDBACK_URL falls back to the default when the build sets it empty", async () => {
    vi.stubEnv("GRAPH_EXP_FEEDBACK_URL", "");
    const { env } = await import("./env");

    expect(env.GRAPH_EXP_FEEDBACK_URL).toBe(
      "https://github.com/aws/graph-explorer/issues/new/choose",
    );
  });
});
