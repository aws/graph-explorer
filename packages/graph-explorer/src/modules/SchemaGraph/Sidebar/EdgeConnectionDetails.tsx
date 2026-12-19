import type { ComponentPropsWithRef } from "react";

import { EdgeIcon, Panel, PanelContent, toHumanString } from "@/components";
import { FocusPinButton } from "@/components/Graph";
import {
  createEdgeConnectionId,
  type EdgeConnection,
  useDisplayEdgeTypeConfig,
  useEdgeTypeTotal,
} from "@/core";
import { useTranslations } from "@/hooks";

import type { SchemaGraphSelectionItem } from "../SchemaGraph";

import { schemaViewFocusPinAtom } from "../schemaViewFocusPin";
import {
  Details,
  DetailsHeader,
  DetailsTitle,
  DetailsValue,
  EdgeConnectionRow,
  PropertiesDetails,
} from "./Details";
import { DetailsPanelHeader } from "./DetailsPanelHeader";
import { SchemaDiscoveryAlert } from "./SchemaDiscoveryAlert";

export type EdgeConnectionDetailsProps = {
  edgeConnection: EdgeConnection;
  onSelectionChange?: (item: SchemaGraphSelectionItem) => void;
} & ComponentPropsWithRef<typeof Panel>;

/** Displays detailed information about an edge connection including properties and total count */
export function EdgeConnectionDetails({
  edgeConnection,
  onSelectionChange,
  ...props
}: EdgeConnectionDetailsProps) {
  const t = useTranslations();
  const config = useDisplayEdgeTypeConfig(edgeConnection.edgeType);
  const total = useEdgeTypeTotal(edgeConnection.edgeType);

  return (
    <Panel {...props}>
      <DetailsPanelHeader />
      <PanelContent className="space-y-8 p-3">
        <div className="flex flex-row items-center gap-2">
          <DetailsHeader className="min-w-0 grow">
            <DetailsTitle>{t("edge-type")}</DetailsTitle>
            <DetailsValue>{edgeConnection.edgeType}</DetailsValue>
          </DetailsHeader>
          <FocusPinButton
            pinAtom={schemaViewFocusPinAtom}
            pin={{
              type: "edge-connection",
              id: createEdgeConnectionId(edgeConnection),
            }}
          />
          <div className="bg-muted text-muted-foreground flex aspect-square h-10 items-center justify-center rounded-md border shadow-xs">
            <EdgeIcon className="size-6" />
          </div>
        </div>

        {total != null && (
          <DetailsHeader>
            <DetailsTitle>Total Count</DetailsTitle>
            <DetailsValue>{toHumanString(total)}</DetailsValue>
          </DetailsHeader>
        )}

        <Details>
          <DetailsHeader>
            <DetailsTitle>{t("edge-connection")}</DetailsTitle>
          </DetailsHeader>
          <EdgeConnectionRow
            edgeConnection={edgeConnection}
            onSelectionChange={onSelectionChange}
          />
        </Details>

        <PropertiesDetails attributes={config.attributes} />

        <SchemaDiscoveryAlert />
      </PanelContent>
    </Panel>
  );
}
