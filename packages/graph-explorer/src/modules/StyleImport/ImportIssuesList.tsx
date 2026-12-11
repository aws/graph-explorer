import type { GeneralImportIssue } from "@/core/styling";

import {
  AlertDialogBody,
  Group,
  GroupHeader,
  GroupItem,
  GroupTitle,
} from "@/components";

/** Renders the structural problems that stopped a styling file loading. */
export function ImportIssuesList({ issues }: { issues: GeneralImportIssue[] }) {
  return (
    <AlertDialogBody>
      <Group size="small">
        <GroupHeader>
          <GroupTitle>File structure</GroupTitle>
        </GroupHeader>
        {issues.map((issue, i) => (
          <GroupItem key={i} className="gx-wrap-break-word space-y-1 text-xs">
            <div>
              <span className="font-mono">{issue.location}</span>:{" "}
              {issue.message}
            </div>
          </GroupItem>
        ))}
      </Group>
    </AlertDialogBody>
  );
}
