import { RefreshCcwIcon } from "lucide-react";

import {
  Button,
  PanelHeader,
  PanelHeaderActions,
  PanelHeaderDivider,
  PanelTitle,
  Spinner,
} from "@/components";
import {
  DownloadScreenshotButton,
  GraphOptionsButton,
  MinimapToggleButton,
  RerunLayoutButton,
  SelectLayout,
  ZoomInButton,
  ZoomOutButton,
  ZoomToFitButton,
} from "@/components/Graph";
import { useSchemaSync } from "@/hooks/useSchemaSync";
import { ASCII, logger } from "@/utils";

import { schemaViewLayoutAlgorithmAtom } from "./schemaViewLayoutAlgorithm";
import { useSchemaViewMinimap } from "./Sidebar/schemaViewLayout";

/** Toolbar for schema graph with layout controls and schema refresh */
export function SchemaGraphToolbar() {
  const [showMinimap, setShowMinimap] = useSchemaViewMinimap();

  return (
    <PanelHeader>
      <PanelTitle>Schema Graph</PanelTitle>
      <PanelHeaderActions className="gap-1.5">
        <SelectLayout
          className="max-w-64 min-w-auto"
          layoutAtom={schemaViewLayoutAlgorithmAtom}
        />
        <RerunLayoutButton />
        <ZoomToFitButton />
        <MinimapToggleButton
          pressed={showMinimap}
          onPressedChange={setShowMinimap}
        />
        <GraphOptionsButton />

        <div className="flex-1" />

        <DownloadScreenshotButton />

        <PanelHeaderDivider />

        <ZoomInButton />
        <ZoomOutButton />

        <PanelHeaderDivider />

        <SchemaRefreshButton />
      </PanelHeaderActions>
    </PanelHeader>
  );
}

function SchemaRefreshButton() {
  const { refreshSchema, isFetching } = useSchemaSync();

  const handleRefresh = () => {
    logger.log("Schema graph: refresh schema requested");
    void refreshSchema();
  };

  return (
    <Button
      variant="outline"
      size="small"
      onClick={handleRefresh}
      disabled={isFetching}
    >
      <Spinner loading={isFetching}>
        <RefreshCcwIcon />
      </Spinner>
      Refresh{ASCII.NBSP}Schema
    </Button>
  );
}
