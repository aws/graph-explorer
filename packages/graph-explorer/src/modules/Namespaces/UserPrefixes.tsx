import { revalidateLogic } from "@tanstack/react-form";
import { useAtomCallback } from "jotai/utils";
import { type KeyboardEvent, useCallback, useState } from "react";
import { Virtuoso } from "react-virtuoso";
import { z } from "zod";

import type { IriNamespace, RdfPrefix } from "@/utils/rdf";

import {
  AddIcon,
  Button,
  DeleteIcon,
  ListRow,
  ListRowContent,
  ListRowSubtitle,
  ListRowTitle,
  NamespaceIcon,
  PanelEmptyState,
  PanelFooter,
  SearchBar,
  useSearchItems,
} from "@/components";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/Dialog";
import { useAppForm } from "@/components/form";
import { useActiveSavedConnection } from "@/connections";
import {
  activeConnectionIdAtom,
  type PrefixTypeConfig,
  schemaAtom,
} from "@/core";
import { usePrefixes } from "@/core/StateProvider/schema";

const UserPrefixes = () => {
  const items = useCustomPrefixes();
  const [opened, setOpened] = useState(false);

  return (
    <div className="flex h-full grow flex-col">
      {items.length > 0 ? (
        <SearchablePrefixes items={items} onOpen={() => setOpened(true)} />
      ) : (
        <EmptyState onCreate={() => setOpened(true)} />
      )}
      <EditPrefixModal opened={opened} onClose={() => setOpened(false)} />
    </div>
  );
};

function useCustomPrefixes() {
  const prefixes = usePrefixes();
  return prefixes.userPrefixes;
}

function SearchablePrefixes({
  items,
  onOpen,
}: {
  items: PrefixTypeConfig[];
  onOpen: () => void;
}) {
  const { filteredItems, search, setSearch } = useSearchItems(
    items,
    config => `${config.prefix} ${config.uri}`,
  );

  return (
    <div className="flex h-full grow flex-col">
      <div className="w-full shrink-0 px-3 py-2">
        <SearchBar
          search={search}
          searchPlaceholder="Search for Namespaces or URIs"
          onSearch={setSearch}
        />
      </div>
      <SearchResults filteredItems={filteredItems} className="grow" />
      <PanelFooter className="flex shrink-0 flex-row justify-end">
        <Button variant="primary" onClick={onOpen}>
          <AddIcon />
          Create
        </Button>
      </PanelFooter>
    </div>
  );
}

function SearchResults({
  filteredItems,
  className,
}: {
  className?: string;
  filteredItems: PrefixTypeConfig[];
}) {
  return (
    <Virtuoso
      className={className}
      components={{
        EmptyPlaceholder: NoSearchResults,
      }}
      data={filteredItems}
      itemContent={(_index, prefix) => <Row prefix={prefix} />}
    />
  );
}

function Row({ prefix }: { prefix: PrefixTypeConfig }) {
  const onDeletePrefix = useDeletePrefixCallback(prefix.prefix);
  return (
    <div className="px-3 py-1.5">
      <ListRow className="min-h-12">
        <NamespaceIcon className="text-primary size-5 shrink-0" />
        <ListRowContent>
          <ListRowTitle>{prefix.prefix}</ListRowTitle>
          <ListRowSubtitle className="break-all">{prefix.uri}</ListRowSubtitle>
        </ListRowContent>
        <Button
          variant="danger-ghost"
          size="icon"
          tooltip="Delete custom prefix"
          onClick={onDeletePrefix}
        >
          <DeleteIcon />
        </Button>
      </ListRow>
    </div>
  );
}

function NoSearchResults() {
  return (
    <PanelEmptyState
      className="p-6"
      title="No Namespaces Found"
      subtitle="No custom namespaces found matching your search"
      icon={<NamespaceIcon />}
    />
  );
}

function EmptyState({ onCreate }: { onCreate: () => void }) {
  return (
    <PanelEmptyState
      className="p-6"
      title="No Namespaces"
      subtitle="No custom namespaces stored"
      icon={<NamespaceIcon />}
      actionLabel="Create a new namespace"
      onAction={onCreate}
    />
  );
}

function useDeletePrefixCallback(prefix: string) {
  return useAtomCallback(
    useCallback(
      (get, set) => {
        const activeConnectionId = get(activeConnectionIdAtom);

        if (!activeConnectionId) {
          return;
        }

        set(schemaAtom, prevSchemas => {
          const updatedSchemas = new Map(prevSchemas);
          const activeSchema = updatedSchemas.get(activeConnectionId);

          updatedSchemas.set(activeConnectionId, {
            ...activeSchema,
            vertices: activeSchema?.vertices || [],
            edges: activeSchema?.edges || [],
            prefixes: (activeSchema?.prefixes || []).filter(
              prefixConfig => prefixConfig.prefix !== prefix,
            ),
          });

          return updatedSchemas;
        });
      },
      [prefix],
    ),
  );
}

const prefixFormSchema = z.object({
  prefix: z.string().min(1, "Namespace is required"),
  uri: z.string().min(1, "URI is required"),
});

/** Enter in a field doesn't submit; only Create Namespace does. */
function ignoreEnter(e: KeyboardEvent<HTMLInputElement>) {
  if (e.key === "Enter") {
    e.preventDefault();
  }
}

function EditPrefixModal({
  opened,
  onClose,
}: {
  opened: boolean;
  onClose: () => void;
}) {
  return (
    <Dialog open={opened} onOpenChange={onClose}>
      <DialogContent>
        {/* Mounted only while the dialog is open, so each open starts a fresh draft. */}
        <CreatePrefixForm onClose={onClose} />
      </DialogContent>
    </Dialog>
  );
}

function CreatePrefixForm({ onClose }: { onClose: () => void }) {
  const savedConnection = useActiveSavedConnection();

  const connectionId = savedConnection?.id;
  const onSave = useAtomCallback(
    useCallback(
      (_get, set, prefix: string, uri: string) => {
        if (!connectionId) {
          return;
        }

        set(schemaAtom, prevSchemas => {
          const updatedSchemas = new Map(prevSchemas);
          const activeSchema = updatedSchemas.get(connectionId);

          updatedSchemas.set(connectionId, {
            ...activeSchema,
            vertices: activeSchema?.vertices || [],
            edges: activeSchema?.edges || [],
            prefixes: [
              ...(activeSchema?.prefixes || []),
              { prefix: prefix as RdfPrefix, uri: uri as IriNamespace },
            ],
          });

          return updatedSchemas;
        });
      },
      [connectionId],
    ),
  );

  const form = useAppForm({
    defaultValues: { prefix: "", uri: "" },
    validationLogic: revalidateLogic(),
    validators: { onDynamic: prefixFormSchema },
    // Keep Create Namespace active after a failed submit, as it was before useAppForm.
    canSubmitWhenInvalid: true,
    onSubmit: ({ value }) => {
      const { prefix, uri } = prefixFormSchema.parse(value);
      onSave(prefix, uri);
      onClose();
    },
  });

  return (
    <form.AppForm>
      <form
        className="flex min-h-0 flex-col"
        noValidate
        onSubmit={e => {
          e.preventDefault();
          e.stopPropagation();
          void form.handleSubmit();
        }}
      >
        <DialogHeader>
          <DialogTitle>Create Namespace</DialogTitle>
          <DialogDescription>Create a new SPARQL namespace</DialogDescription>
        </DialogHeader>
        <DialogBody>
          <form.AppField name="prefix">
            {field => (
              <field.Wrapper>
                <field.Label>Namespace</field.Label>
                <field.Input placeholder="Namespace" onKeyDown={ignoreEnter} />
                <field.Error />
              </field.Wrapper>
            )}
          </form.AppField>
          <form.AppField name="uri">
            {field => (
              <field.Wrapper>
                <field.Label>URI</field.Label>
                <field.Input placeholder="URI" onKeyDown={ignoreEnter} />
                <field.Error />
              </field.Wrapper>
            )}
          </form.AppField>
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <form.SubmitButton variant="primary">
            Create Namespace
          </form.SubmitButton>
        </DialogFooter>
      </form>
    </form.AppForm>
  );
}

export default UserPrefixes;
