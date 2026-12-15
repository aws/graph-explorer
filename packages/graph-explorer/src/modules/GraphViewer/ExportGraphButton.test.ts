// @vitest-environment happy-dom

import { act } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { z } from "zod";

import * as FileData from "@/utils/fileData";
import { createRandomGraphViewLayout, DbState } from "@/utils/testing";
import { renderHookWithState } from "@/utils/testing/renderHookWithJotai";

import { useExportGraph } from "./ExportGraphButton";

/** The part of a saved graph file this test reads. */
const SavedLayoutSchema = z.object({ data: z.object({ layout: z.string() }) });

describe("useExportGraph", () => {
  it("writes the Graph View's chosen layout into the file", async () => {
    const saveFile = vi
      .spyOn(FileData, "saveFile")
      .mockResolvedValue(undefined);
    const dbState = new DbState().withGraphViewLayout({
      ...createRandomGraphViewLayout(),
      layoutAlgorithm: "DAGRE_LR",
    });
    const { result } = renderHookWithState(() => useExportGraph(), dbState);

    await act(() => result.current());

    const [file] = saveFile.mock.calls[0];
    const saved = SavedLayoutSchema.parse(JSON.parse(await file.text()));
    expect(saved.data.layout).toBe("DAGRE_LR");
  });
});
