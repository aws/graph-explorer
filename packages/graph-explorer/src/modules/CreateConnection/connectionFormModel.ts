import { MAX_FETCH_TIMEOUT_MS } from "@shared/constants";
import {
  type ConnectionConfig,
  type NeptuneServiceType,
  neptuneServiceTypeOptions,
  type QueryEngine,
  queryEngineOptions,
} from "@shared/types";
import { z } from "zod";

import { isDirectConnection, type SavedConnection } from "@/connections";
import {
  positiveWholeNumberError,
  storedPositiveWholeNumberSchema,
} from "@/core";
import { formatDate, isAbsoluteHttpUrl } from "@/utils";
import {
  DEFAULT_FETCH_TIMEOUT,
  DEFAULT_NODE_EXPAND_LIMIT,
} from "@/utils/constants";

/** Parses the query language a select reports as a plain string. */
export const queryEngineSchema = z.enum(queryEngineOptions);

/** Parses the Neptune service type a select reports as a plain string. */
export const serviceTypeSchema = z.enum(neptuneServiceTypeOptions);

// Stored connections aren't validated on read. A value outside its type falls
// back to what a new connection starts with, so the form shows the fallback and
// saving replaces the bad value instead of writing it back.
const storedQueryEngineSchema = queryEngineSchema.catch("gremlin");
const storedServiceTypeSchema = serviceTypeSchema.catch("neptune-db");

/** The values the connection form edits, one per control. */
export type ConnectionFormValues = {
  name: string;
  graphDbUrl: string;
  queryEngine: QueryEngine;
  directConnection: boolean;
  awsAuthEnabled: boolean;
  serviceType: NeptuneServiceType;
  awsRegion: string;
  fetchTimeoutEnabled: boolean;
  fetchTimeoutMs: number | undefined;
  nodeExpansionLimitEnabled: boolean;
  nodeExpansionLimit: number | undefined;
};

/** Curried setter for one field of the form. */
export type SetConnectionFormField = <Field extends keyof ConnectionFormValues>(
  field: Field,
) => (value: ConnectionFormValues[Field]) => void;

/** The message to show beside each field that failed validation. */
export type ConnectionFormErrors = {
  name?: string;
  graphDbUrl?: string;
  awsRegion?: string;
  fetchTimeoutMs?: string;
  nodeExpansionLimit?: string;
};

/** Either the normalized values, ready to save, or the errors that block them. */
export type ConnectionFormValidation =
  | { valid: true; values: ConnectionFormValues }
  | { valid: false; errors: ConnectionFormErrors };

/** Form values for a new connection, named after when it was started. */
export function createNewConnectionForm(now: Date): ConnectionFormValues {
  return mapToConnectionForm(
    `Connection (${formatDate(now, "yyyy-MM-dd HH:mm")})`,
    undefined,
  );
}

/**
 * Maps a connection into form values under the given name. The caller picks the
 * name because only it knows the fallback: a stored connection falls back to
 * its id, and a connection that hasn't been saved has no id.
 */
export function mapToConnectionForm(
  name: string,
  connection: ConnectionConfig | undefined,
): ConnectionFormValues {
  const fetchTimeoutMs = storedPositiveWholeNumberSchema.parse(
    connection?.fetchTimeoutMs,
  );
  const nodeExpansionLimit = storedPositiveWholeNumberSchema.parse(
    connection?.nodeExpansionLimit,
  );
  return {
    name,
    graphDbUrl: connection?.graphDbUrl || "",
    queryEngine: storedQueryEngineSchema.parse(connection?.queryEngine),
    directConnection: isDirectConnection(connection),
    awsAuthEnabled: connection?.awsAuthEnabled || false,
    serviceType: storedServiceTypeSchema.parse(connection?.serviceType),
    awsRegion: connection?.awsRegion || "",
    fetchTimeoutEnabled: fetchTimeoutMs !== undefined,
    fetchTimeoutMs,
    nodeExpansionLimitEnabled: nodeExpansionLimit !== undefined,
    nodeExpansionLimit,
  };
}

/**
 * Maps a saved connection into form values, named the way the rest of the app
 * shows it: by its label, or by its id when it has none.
 */
export function mapSavedConnectionToConnectionForm(
  connection: SavedConnection,
): ConnectionFormValues {
  return mapToConnectionForm(
    connection.displayLabel || connection.id,
    connection.connection,
  );
}

/** Maps form values into the connection they describe. */
export function mapToConnection(
  values: ConnectionFormValues,
): ConnectionConfig {
  // A direct request never reaches the Proxy Server that would sign it.
  const routing = values.directConnection
    ? { proxyConnection: false }
    : {
        awsAuthEnabled: values.awsAuthEnabled,
        serviceType: values.serviceType,
        awsRegion: values.awsRegion,
      };
  return {
    graphDbUrl: values.graphDbUrl,
    queryEngine: values.queryEngine,
    ...routing,
    fetchTimeoutMs: values.fetchTimeoutEnabled
      ? values.fetchTimeoutMs
      : undefined,
    nodeExpansionLimit: values.nodeExpansionLimitEnabled
      ? values.nodeExpansionLimit
      : undefined,
  };
}

/** Normalizes the form values and reports any field that blocks saving them. */
export function validateConnectionForm(
  form: ConnectionFormValues,
): ConnectionFormValidation {
  const values = { ...form, graphDbUrl: normalizeUrlField(form.graphDbUrl) };

  const errors: ConnectionFormErrors = {};
  if (!values.name) {
    errors.name = "Name is required";
  }
  const graphDbUrlError = validateGraphDbUrl(values);
  if (graphDbUrlError) {
    errors.graphDbUrl = graphDbUrlError;
  }
  if (!values.directConnection && values.awsAuthEnabled && !values.awsRegion) {
    errors.awsRegion = "Region is required";
  }
  const timeoutError = fetchTimeoutError(
    values.fetchTimeoutEnabled,
    values.fetchTimeoutMs,
  );
  if (timeoutError) {
    errors.fetchTimeoutMs = timeoutError;
  }
  const nodeExpansionLimitError = validateOverride(
    values.nodeExpansionLimitEnabled,
    values.nodeExpansionLimit,
  );
  if (nodeExpansionLimitError) {
    errors.nodeExpansionLimit = nodeExpansionLimitError;
  }

  return Object.keys(errors).length > 0
    ? { valid: false, errors }
    : { valid: true, values };
}

/**
 * Sets one field, along with the fields that depend on it: enabling an
 * override fills in its default.
 */
export function updateConnectionForm<Field extends keyof ConnectionFormValues>(
  form: ConnectionFormValues,
  field: Field,
  value: ConnectionFormValues[Field],
): ConnectionFormValues {
  const updated: ConnectionFormValues = { ...form, [field]: value };
  if (field === "fetchTimeoutEnabled") {
    updated.fetchTimeoutMs = value ? DEFAULT_FETCH_TIMEOUT : undefined;
  }
  if (field === "nodeExpansionLimitEnabled") {
    updated.nodeExpansionLimit = value ? DEFAULT_NODE_EXPAND_LIMIT : undefined;
  }
  return updated;
}

/**
 * Whether the advanced disclosure should start open. A connection that already
 * overrides one of these settings would otherwise hide that fact behind a
 * collapsed section, so editing it looks like the defaults are in force.
 */
export function hasAdvancedOverrides(form: ConnectionFormValues): boolean {
  return form.fetchTimeoutEnabled || form.nodeExpansionLimitEnabled;
}

function validateOverride(
  enabled: boolean,
  value: number | undefined,
): string | undefined {
  return enabled ? positiveWholeNumberError(value) : undefined;
}

function fetchTimeoutError(
  enabled: boolean,
  value: number | undefined,
): string | undefined {
  if (!enabled) {
    return undefined;
  }
  return (
    positiveWholeNumberError(value) ??
    (value !== undefined && value > MAX_FETCH_TIMEOUT_MS
      ? `Enter ${MAX_FETCH_TIMEOUT_MS} (24 hours) or less`
      : undefined)
  );
}

/**
 * Whether an error sits inside the advanced disclosure, which must then open so
 * the error is not hidden behind it.
 */
export function hasAdvancedErrors(errors: ConnectionFormErrors): boolean {
  return !!errors.fetchTimeoutMs || !!errors.nodeExpansionLimit;
}

function normalizeUrlField(value: string) {
  return value.replace(/[\r\n]/g, "").trim();
}

function validateGraphDbUrl(values: ConnectionFormValues): string | undefined {
  if (!values.graphDbUrl) {
    return "URL is required";
  }
  // The browser resolves anything else against this page or as a scheme.
  if (values.directConnection && !isAbsoluteHttpUrl(values.graphDbUrl)) {
    return "Enter a full URL starting with http:// or https:// to connect directly from your browser";
  }
}
