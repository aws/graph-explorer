import { useAtomValue } from "jotai";
import { SaveIcon } from "lucide-react";

import { Button } from "@/components";
import { useActiveSavedConnection } from "@/connections";
import {
  edgesAtom,
  graphViewLayoutAlgorithmAtom,
  nodesAtom,
  useExplorer,
} from "@/core";
import { saveFile, toJsonFileData } from "@/utils/fileData";

import { createDefaultFileName, createExportedGraph } from "./exportedGraph";

export function ExportGraphButton() {
  const exportGraph = useExportGraph();

  return (
    <Button
      tooltip="Save graph to file"
      variant="ghost"
      size="icon"
      onClick={() => void exportGraph()}
    >
      <SaveIcon />
    </Button>
  );
}

export function useExportGraph() {
  const vertexIds = Array.from(useAtomValue(nodesAtom).keys());
  const edgeIds = Array.from(useAtomValue(edgesAtom).keys());
  const connection = useExplorer().connection;
  const savedConnection = useActiveSavedConnection();
  const layout = useAtomValue(graphViewLayoutAlgorithmAtom);

  const exportGraph = async () => {
    const fileName = createDefaultFileName(
      savedConnection?.displayLabel ?? "Connection",
    );
    const exportData = createExportedGraph({
      vertexIds,
      edgeIds,
      connection,
      layout,
    });
    const fileToSave = toJsonFileData(exportData);
    await saveFile(fileToSave, fileName);
  };

  return exportGraph;
}
