import type { QueryEngine } from "@shared/types";

import { MAX_FETCH_TIMEOUT_MS } from "@shared/constants";
import { useQueryClient } from "@tanstack/react-query";
import { useAtomCallback } from "jotai/utils";
import { ChevronRightIcon } from "lucide-react";
import { useCallback, useState } from "react";

import {
  Button,
  CheckboxField,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  FormItem,
  InfoTooltip,
  InputField,
  Label,
  SelectField,
  TextAreaField,
} from "@/components";
import { DialogBody, DialogFooter } from "@/components/Dialog";
import {
  createNewConnectionId,
  normalizeConnection,
  type SavedConnection,
  useActivateConnection,
} from "@/connections";
import { allGraphSessionsAtom, savedConnectionsAtom, schemaAtom } from "@/core";
import useResetState from "@/core/StateProvider/useResetState";
import { logger } from "@/utils";

import {
  type ConnectionFormValues,
  createNewConnectionForm,
  hasAdvancedErrors,
  hasAdvancedOverrides,
  mapToConnection,
  mapSavedConnectionToConnectionForm,
  queryEngineSchema,
  type SetConnectionFormField,
  updateConnectionForm,
  validateConnectionForm,
} from "./connectionFormModel";
import { ConnectionMethodField } from "./ConnectionMethodField";

const CONNECTIONS_OP: {
  label: string;
  value: QueryEngine;
}[] = [
  { label: "Gremlin - PG (Property Graph)", value: "gremlin" },
  { label: "OpenCypher - PG (Property Graph)", value: "openCypher" },
  { label: "SPARQL - RDF (Resource Description Framework)", value: "sparql" },
];

export type CreateConnectionProps = {
  existingConnection?: SavedConnection;
  /**
   * Seeds a new connection form with prefilled, fully editable values. Unlike
   * `existingConnection`, this stays in "add" mode and does not run the
   * meaningful-change reset logic.
   */
  initialValues?: ConnectionFormValues;
  onClose(outcome: CreateConnectionOutcome): void;
};

/** Whether the form closed by saving the connection or by the user backing out. */
export type CreateConnectionOutcome = "saved" | "cancelled";

const CreateConnection = ({
  existingConnection,
  initialValues,
  onClose,
}: CreateConnectionProps) => {
  const queryClient = useQueryClient();
  const activateConnection = useActivateConnection();

  const connectionId = existingConnection?.id;
  // Compared and shown with the app's defaults, so a stored connection without a query language or with a trailing slash does not look changed.
  const existingConnectionConfig =
    existingConnection &&
    normalizeConnection(existingConnection.connection || { graphDbUrl: "" });

  const onSave = useAtomCallback(
    useCallback(
      (_get, set, data: ConnectionFormValues) => {
        if (!connectionId) {
          const newConnectionId = createNewConnectionId();
          const newConnection: SavedConnection = {
            id: newConnectionId,
            displayLabel: data.name,
            connection: mapToConnection(data),
          };
          logger.log("Saving new connection", {
            newConnectionId,
            newConnection,
          });
          set(savedConnectionsAtom, prevConnections => {
            const updatedConnections = new Map(prevConnections);
            updatedConnections.set(newConnectionId, newConnection);
            return updatedConnections;
          });
          activateConnection(newConnectionId);
          return;
        }

        set(savedConnectionsAtom, prev => {
          const updated = new Map(prev);
          const currentConnection = updated.get(connectionId);
          const updatedConnection: SavedConnection = {
            ...currentConnection,
            id: connectionId,
            displayLabel: data.name,
            connection: mapToConnection(data),
          };
          logger.log("Updating existing connection", {
            connectionId,
            currentConnection,
            updatedConnection,
          });
          updated.set(connectionId, updatedConnection);
          return updated;
        });

        const original = existingConnectionConfig;
        const dbUrlChange = original?.graphDbUrl !== data.graphDbUrl;
        const typeChange = original?.queryEngine !== data.queryEngine;

        if (dbUrlChange || typeChange) {
          logger.log(
            "Clearing cached schema and previous graph session because connection to database meaningfully changed",
            { original, updated: data },
          );

          // Force a sync of the schema by deleting the existing schema cache, which is now invalid
          set(schemaAtom, prevSchemaMap => {
            const updatedSchema = new Map(prevSchemaMap);
            updatedSchema.delete(connectionId);
            return updatedSchema;
          });

          // Delete previous session data
          set(allGraphSessionsAtom, prev => {
            const updatedGraphs = new Map(prev);
            logger.log("Deleting previous graph session");
            updatedGraphs.delete(connectionId);
            return updatedGraphs;
          });

          // Reseting all query state. Using `removeQueries()` to ensure initial data is recalculated.
          // This ensures dependent queries execute in the right order
          queryClient.removeQueries();
        }
      },
      [activateConnection, connectionId, existingConnectionConfig, queryClient],
    ),
  );

  const [form, setForm] = useState<ConnectionFormValues>(() =>
    existingConnection
      ? mapSavedConnectionToConnectionForm({
          ...existingConnection,
          connection: existingConnectionConfig,
        })
      : (initialValues ?? createNewConnectionForm(new Date())),
  );
  const [showErrors, setShowErrors] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(() =>
    hasAdvancedOverrides(form),
  );

  const setField: SetConnectionFormField = field => value =>
    setForm(prev => updateConnectionForm(prev, field, value));
  // A number field reports `null` once it is cleared, despite its typing.
  const setNumberField =
    (field: "fetchTimeoutMs" | "nodeExpansionLimit") =>
    (value: number | null) =>
      setField(field)(value ?? undefined);

  const validation = validateConnectionForm(form);
  const errors = showErrors && !validation.valid ? validation.errors : null;

  const reset = useResetState();
  const onSubmit = () => {
    if (!validation.valid) {
      setShowErrors(true);
      if (hasAdvancedErrors(validation.errors)) {
        setAdvancedOpen(true);
      }
      return;
    }

    onSave(validation.values);
    reset();
    onClose("saved");
  };

  return (
    <>
      <DialogBody className="gap-6">
        <FormItem>
          <Label>Name</Label>
          <InputField
            aria-label="Name"
            value={form.name}
            onChange={setField("name")}
            errorMessage={errors?.name}
            validationState={errors?.name ? "invalid" : "valid"}
          />
        </FormItem>
        <FormItem>
          <Label>
            Database URL
            <InfoTooltip>
              Provide the endpoint URL for your graph database, e.g., an Amazon
              Neptune cluster endpoint, a Gremlin Server URL, or a SPARQL
              endpoint. Unless the connection method is &quot;Directly from your
              browser&quot;, the Graph Explorer server connects to this
              endpoint, so it must be reachable from the host where Graph
              Explorer runs.
            </InfoTooltip>
          </Label>
          <TextAreaField
            aria-label="Database URL"
            data-autofocus={true}
            value={form.graphDbUrl}
            onChange={setField("graphDbUrl")}
            errorMessage={errors?.graphDbUrl}
            placeholder="https://neptune-cluster.amazonaws.com:8182"
            validationState={errors?.graphDbUrl ? "invalid" : "valid"}
          />
        </FormItem>
        <FormItem>
          <Label>Query Language</Label>
          <SelectField
            aria-label="Query Language"
            options={CONNECTIONS_OP}
            value={form.queryEngine}
            onValueChange={value =>
              setField("queryEngine")(queryEngineSchema.parse(value))
            }
          />
        </FormItem>

        <ConnectionMethodField
          directConnection={form.directConnection}
          awsAuthEnabled={form.awsAuthEnabled}
          awsRegion={form.awsRegion}
          serviceType={form.serviceType}
          regionError={errors?.awsRegion}
          setField={setField}
        />
        <Collapsible
          open={advancedOpen}
          onOpenChange={setAdvancedOpen}
          className="group flex flex-col gap-6"
        >
          {/* Renders its own button rather than `asChild` onto a div, so the
              disclosure stays keyboard operable and announces its expanded state. */}
          <CollapsibleTrigger className="group/advanced-trigger text-foreground focus-visible:focus-ring flex w-fit cursor-pointer flex-row items-center gap-2 rounded-md text-sm leading-tight font-medium">
            <ChevronRightIcon className="text-muted-foreground size-5 shrink-0 transition-transform duration-200 ease-in-out group-data-open/advanced-trigger:rotate-90" />
            Advanced options
          </CollapsibleTrigger>
          <CollapsibleContent className="flex flex-col gap-6">
            <CheckboxField
              label="Set a fetch timeout"
              description="Cancels a request that runs longer than the timeout, up to 24 hours. Useful for large datasets that are slow to fetch."
              checked={form.fetchTimeoutEnabled}
              onCheckedChange={setField("fetchTimeoutEnabled")}
            />
            {form.fetchTimeoutEnabled && (
              <FormItem className="pl-7">
                <Label>Fetch Timeout (ms)</Label>
                <InputField
                  aria-label="Fetch Timeout (ms)"
                  type="number"
                  value={form.fetchTimeoutMs}
                  onChange={setNumberField("fetchTimeoutMs")}
                  min={1}
                  max={MAX_FETCH_TIMEOUT_MS}
                  errorMessage={errors?.fetchTimeoutMs}
                  validationState={errors?.fetchTimeoutMs ? "invalid" : "valid"}
                />
              </FormItem>
            )}
            <CheckboxField
              label="Limit neighbors per expansion"
              description="Caps how many neighbors one expansion returns for this connection, in place of the app-wide default."
              checked={form.nodeExpansionLimitEnabled}
              onCheckedChange={setField("nodeExpansionLimitEnabled")}
            />
            {form.nodeExpansionLimitEnabled && (
              <FormItem className="pl-7">
                <Label>Neighbor Expansion Limit</Label>
                <InputField
                  aria-label="Neighbor Expansion Limit"
                  type="number"
                  value={form.nodeExpansionLimit}
                  onChange={setNumberField("nodeExpansionLimit")}
                  min={1}
                  errorMessage={errors?.nodeExpansionLimit}
                  validationState={
                    errors?.nodeExpansionLimit ? "invalid" : "valid"
                  }
                />
              </FormItem>
            )}
          </CollapsibleContent>
        </Collapsible>
      </DialogBody>
      <DialogFooter>
        <Button variant="outline" onClick={() => onClose("cancelled")}>
          Cancel
        </Button>
        <Button variant="primary" onClick={onSubmit}>
          {!connectionId ? "Add Connection" : "Update Connection"}
        </Button>
      </DialogFooter>
    </>
  );
};

export default CreateConnection;
