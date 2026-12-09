import { useId } from "react";

import { LabelledSetting, Switch } from "@/components";
import { useHighlightOnExpand } from "@/core";

export function HighlightOnExpandSetting() {
  const [highlightOnExpand, setHighlightOnExpand] = useHighlightOnExpand();
  const id = useId();

  return (
    <LabelledSetting
      label="Highlight on expand"
      description="Shows a fading ring around the nodes an expand adds, and around nodes already on the canvas that gained an edge."
      htmlFor={id}
    >
      <Switch
        id={id}
        checked={highlightOnExpand}
        onCheckedChange={setHighlightOnExpand}
      />
    </LabelledSetting>
  );
}
