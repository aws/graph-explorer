import { EyeIcon } from "lucide-react";
import { type ComponentPropsWithoutRef, useState } from "react";

import {
  Button,
  Chip,
  Tooltip,
  IriTooltip,
  TooltipContent,
  TooltipTrigger,
  VertexIcon,
} from "@/components";
import { useQueryEngine } from "@/connections";
import {
  createVertexType,
  useNeighbors,
  useNeighborByType as useNeighborsByType,
  useVertexStyle,
  type VertexId,
} from "@/core";
import useNeighborsOptions, {
  type NeighborOption,
} from "@/hooks/useNeighborsOptions";
import { cn } from "@/utils";

export type NeighborsListProps = {
  vertexId: VertexId;
} & ComponentPropsWithoutRef<"div">;

const MAX_NEIGHBOR_TYPE_ROWS = 5;

export default function NeighborsList({
  vertexId,
  className,
  ...props
}: NeighborsListProps) {
  const neighbors = useNeighbors(vertexId);
  const neighborsOptions = useNeighborsOptions(vertexId);
  const [showMore, setShowMore] = useState(false);

  return (
    <div
      className={cn("space-y-[1.125rem] border-b p-3", className)}
      {...props}
    >
      <div className="text-lg font-semibold">Neighbors ({neighbors.all})</div>
      <ul className="grid grid-cols-[1fr_auto_auto] gap-x-2 gap-y-3">
        {neighborsOptions
          .slice(0, showMore ? undefined : MAX_NEIGHBOR_TYPE_ROWS)
          .map(op => (
            <li key={op.value} className="contents">
              <NeighborTypeRow vertexId={vertexId} op={op} />
            </li>
          ))}
      </ul>

      <ExpandToggleButton
        itemCount={neighborsOptions.length}
        expanded={showMore}
        toggle={() => setShowMore(prev => !prev)}
      />
    </div>
  );
}

function NeighborTypeRow({
  vertexId,
  op,
}: {
  vertexId: VertexId;
  op: NeighborOption;
}) {
  const neighbors = useNeighborsByType(vertexId, createVertexType(op.value));
  const vertexStyle = useVertexStyle(op.config.type);

  return (
    <>
      <span className="flex items-center gap-2 font-medium break-all">
        <VertexIcon vertexStyle={vertexStyle} />
        <IriTooltip iri={op.labelIri}>
          <span>{op.label}</span>
        </IriTooltip>
      </span>
      <Tooltip>
        <TooltipTrigger asChild>
          <Chip className="min-w-12">
            <EyeIcon />
            {neighbors.fetched}
          </Chip>
        </TooltipTrigger>
        <TooltipContent>
          {`${neighbors.fetched} ${op.label} in the Graph View`}
        </TooltipContent>
      </Tooltip>
      <Chip className="min-w-12">{neighbors.all}</Chip>
    </>
  );
}

function ExpandToggleButton({
  itemCount,
  expanded,
  toggle,
}: {
  itemCount: number;
  expanded: boolean;
  toggle: () => void;
}) {
  const hasMore = itemCount > MAX_NEIGHBOR_TYPE_ROWS;
  const extraCount = hasMore ? itemCount - MAX_NEIGHBOR_TYPE_ROWS : 0;

  const queryEngine = useQueryEngine();
  const nodeTypeLabel = queryEngine === "sparql" ? "classes" : "labels";

  if (!hasMore) {
    return null;
  }

  return (
    <Button variant="ghost" onClick={() => toggle()}>
      {expanded
        ? `Hide ${extraCount} additional neighbor ${nodeTypeLabel}`
        : `Show ${extraCount} additional neighbor ${nodeTypeLabel}`}
    </Button>
  );
}
