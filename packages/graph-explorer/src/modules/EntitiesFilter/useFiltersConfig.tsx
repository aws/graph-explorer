import { atom, useAtomValue, useSetAtom } from "jotai";

import type { EdgeType, VertexType } from "@/core";

import { VertexIconByType } from "@/components";
import { EdgeIcon } from "@/components/icons";
import {
  activeSchemaAtom,
  edgesTypesFilteredAtom,
  nodesTypesFilteredAtom,
  useDisplayEdgeTypeConfigs,
  useDisplayVertexTypeConfigs,
} from "@/core";

const selectedVerticesSelector = atom(get => {
  const filteredNodeTypes = get(nodesTypesFilteredAtom);
  const selected = new Set<VertexType>();
  for (const { type } of get(activeSchemaAtom).vertices) {
    if (!filteredNodeTypes.has(type)) selected.add(type);
  }
  return selected;
});

const selectedEdgesSelector = atom(get => {
  const filteredEdgeTypes = get(edgesTypesFilteredAtom);
  const selected = new Set<EdgeType>();
  for (const { type } of get(activeSchemaAtom).edges) {
    if (!filteredEdgeTypes.has(type)) selected.add(type);
  }
  return selected;
});

const useFiltersConfig = () => {
  const vtConfigs = useDisplayVertexTypeConfigs();
  const etConfigs = useDisplayEdgeTypeConfigs();
  const setNodesTypesFiltered = useSetAtom(nodesTypesFilteredAtom);
  const setEdgesTypesFiltered = useSetAtom(edgesTypesFilteredAtom);
  const selectedVertexTypes = useAtomValue(selectedVerticesSelector);
  const selectedConnectionTypes = useAtomValue(selectedEdgesSelector);

  const addVertex = (vertex: string) => {
    setNodesTypesFiltered(
      prevVertexList => new Set([...prevVertexList, vertex]),
    );
  };

  const deleteVertex = (vertex: string) => {
    setNodesTypesFiltered(
      prevVertexList =>
        new Set(
          [...prevVertexList].filter(prevVertex => prevVertex !== vertex),
        ),
    );
  };

  const addConnection = (connection: string) => {
    setEdgesTypesFiltered(
      prevConnectionList => new Set([...prevConnectionList, connection]),
    );
  };

  const deleteConnection = (connection: string) => {
    setEdgesTypesFiltered(
      prevConnectionList =>
        new Set(
          [...prevConnectionList].filter(
            prevConnection => prevConnection !== connection,
          ),
        ),
    );
  };

  const onChangeVertexTypes = (vertexId: string, isSelected: boolean): void => {
    if (isSelected) {
      deleteVertex(vertexId);
    } else {
      addVertex(vertexId);
    }
  };

  const onChangeAllVertexTypes = (isSelected: boolean): void => {
    setNodesTypesFiltered(isSelected ? new Set() : new Set(vtConfigs.keys()));
  };

  const onChangeConnectionTypes = (
    connectionId: string,
    isSelected: boolean,
  ): void => {
    if (isSelected) {
      deleteConnection(connectionId);
    } else {
      addConnection(connectionId);
    }
  };

  const onChangeAllConnectionTypes = (isSelected: boolean): void => {
    setEdgesTypesFiltered(isSelected ? new Set() : new Set(etConfigs.keys()));
  };

  const vertexTypesCheckboxes = Array.from(vtConfigs.values()).map(
    vertexConfig => {
      return {
        id: vertexConfig.type,
        text: vertexConfig.displayLabel,
        textIri: vertexConfig.displayLabelIri,
        endAdornment: <VertexIconByType vertexType={vertexConfig.type} />,
      };
    },
  );

  const connectionTypesCheckboxes = Array.from(etConfigs.values()).map(
    edgeConfig => {
      return {
        id: edgeConfig.type,
        text: edgeConfig.displayLabel,
        textIri: edgeConfig.displayLabelIri,
        endAdornment: <EdgeIcon />,
      };
    },
  );

  return {
    selectedVertexTypes,
    vertexTypes: vertexTypesCheckboxes,
    onChangeVertexTypes,
    onChangeAllVertexTypes,
    selectedConnectionTypes,
    connectionTypes: connectionTypesCheckboxes,
    onChangeConnectionTypes,
    onChangeAllConnectionTypes,
  };
};

export default useFiltersConfig;
