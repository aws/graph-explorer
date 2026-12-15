// @vitest-environment happy-dom
import * as fileSaver from "file-saver";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { SavedConnection } from "@/connections";

import { stubDocumentUrl } from "@/utils/testing";
import { createRandomSavedConnection } from "@/utils/testing/randomData";

import { exportConnectionWithFeedback } from "./exportConnection";

vi.mock("file-saver", () => ({ saveAs: vi.fn() }));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

const saveAsMock = vi.mocked(fileSaver.saveAs);
const toastErrorMock = vi.mocked(toast.error);

function makeConnection(
  connection: SavedConnection["connection"],
): SavedConnection {
  return { ...createRandomSavedConnection(), connection };
}

describe("exportConnectionWithFeedback", () => {
  beforeEach(() => {
    stubDocumentUrl();
  });

  it("exports a connection that has a url and reports success", () => {
    const exported = exportConnectionWithFeedback(
      makeConnection({
        graphDbUrl: "https://example.com",
        queryEngine: "gremlin",
      }),
      undefined,
    );

    expect(exported).toBe(true);
    expect(saveAsMock).toHaveBeenCalledTimes(1);
    expect(toastErrorMock).not.toHaveBeenCalled();
  });

  it("reports failure and does not export when the url is only whitespace", () => {
    const exported = exportConnectionWithFeedback(
      makeConnection({ graphDbUrl: "  \r\n  ", queryEngine: "gremlin" }),
      undefined,
    );

    expect(exported).toBe(false);
    expect(saveAsMock).not.toHaveBeenCalled();
    expect(toastErrorMock).toHaveBeenCalledTimes(1);
  });

  it("reports failure and does not export when the proxy server URL cannot be resolved", () => {
    stubDocumentUrl("http://localhost/renamed/");

    const exported = exportConnectionWithFeedback(
      makeConnection({
        graphDbUrl: "https://example.com",
        queryEngine: "gremlin",
      }),
      undefined,
    );

    expect(exported).toBe(false);
    expect(saveAsMock).not.toHaveBeenCalled();
    expect(toastErrorMock).toHaveBeenCalledWith("Cannot Export Connection", {
      description: expect.stringContaining("/explorer"),
    });
  });

  it("reports failure and does not export when there is no connection", () => {
    const exported = exportConnectionWithFeedback(
      makeConnection(undefined),
      undefined,
    );

    expect(exported).toBe(false);
    expect(saveAsMock).not.toHaveBeenCalled();
    expect(toastErrorMock).toHaveBeenCalledTimes(1);
  });
});
