import {
  NavBar,
  NavBarContent,
  NavBarTitle,
  RouteButtonGroup,
  PersistenceStatusIndicator,
  SchemaDiscoveryBoundary,
  Workspace,
  WorkspaceContent,
} from "@/components";
import { GraphProvider } from "@/components/Graph";
import { useActiveSavedConnection } from "@/connections";
import { EdgeStyleDialog } from "@/modules/EdgesStyling";
import { NodeStyleDialog } from "@/modules/NodesStyling";
import { SchemaGraph } from "@/modules/SchemaGraph";

export default function SchemaExplorer() {
  const savedConnection = useActiveSavedConnection();

  return (
    <Workspace>
      <NavBar logoVisible>
        <NavBarContent>
          <NavBarTitle
            title="Schema Explorer"
            subtitle={`Connection: ${savedConnection?.displayLabel || savedConnection?.id || "none"}`}
          />
          <PersistenceStatusIndicator />
        </NavBarContent>

        <RouteButtonGroup active="schema-explorer" />
      </NavBar>
      <WorkspaceContent>
        <SchemaDiscoveryBoundary requireEdgeConnections>
          <GraphProvider>
            <SchemaGraph />
          </GraphProvider>
          <NodeStyleDialog />
          <EdgeStyleDialog />
        </SchemaDiscoveryBoundary>
      </WorkspaceContent>
    </Workspace>
  );
}
