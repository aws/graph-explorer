import { expect } from "vite-plus/test";

import type { EnvironmentValues } from "../env.ts";

import { legacyStartupBlock, withoutBlankLines } from "../testing.ts";

/** What `GET /defaultConnection` returned. */
export type DefaultConnectionResponse =
  | { status: 404 }
  | { status: 200; body: unknown }
  /** The response was served but isn't JSON. Holds its text. */
  | { status: 200; invalidJson: string };

/** What a start leaves behind, whether or not the server runs afterwards. */
export type LeftBehind = {
  /** Whether this start generated the self-signed certificate. */
  certificatesGenerated: boolean;
};

type OriginKey = "PROXY_SERVER_CORS_ORIGIN" | "PROXY_SERVER_ALLOWED_DB_ORIGINS";

/** {@link EnvironmentValues} with its origins as plain strings, so an expectation writes them as literals. */
type ObservedEnvironment = Omit<Partial<EnvironmentValues>, OriginKey> & {
  PROXY_SERVER_CORS_ORIGIN?: string[];
  PROXY_SERVER_ALLOWED_DB_ORIGINS?: ReadonlySet<string>;
};

/** A server that started, with everything an operator can observe about it. */
export type ServerStart = LeftBehind & {
  /** Every field of the server's settings that isn't undefined. */
  environment: ObservedEnvironment;
  listener: { protocol: "http" | "https"; port: number };
  defaultConnection: DefaultConnectionResponse;
  /** Every warning the start logged, in order. */
  warnings: string[];
  /**
   * The line the server logged when it skipped the certificate step for the
   * notebook preset or because HTTPS is off.
   */
  httpsNotice: string | undefined;
};

/**
 * The server stops on `serverFailed`: the startup error it printed, such as
 * for a setting or a `config.json` it can't use, or the certificate error it
 * stopped on.
 */
export type ServerFailure = LeftBehind & { serverFailed: string };

/** What one start of the container does. */
export type StartupOutcome = { started: ServerStart } | ServerFailure;

type DeploymentInputs = {
  /** Describes the inputs only, so it stays true when the outcome changes. */
  name: string;
  /** Values passed with `docker run -e`. */
  dockerEnv?: Record<string, string>;
  /**
   * config.json is a hand-edited file, so a boolean field there can hold
   * null, a number, or an arbitrary string instead of a JSON boolean. A
   * string is written as is, for text a reader has to handle.
   */
  configJson?: Record<string, boolean | string | number | null> | string;
  /**
   * Content already in `.env` before the first start, as an operator might
   * mount. A string is written as is.
   */
  existingEnvFile?: Record<string, string> | string;
  /** Content already in `.env.local`, which the server reads before `.env`. */
  existingEnvLocalFile?: string;
  /** Certificate files already in `cert-info` before the first start, from a certificate Graph Explorer generated for `localhost`. */
  existingCertificates?: "all" | "server-only";
  /** A `defaultConnection.json` already in the configuration folder. */
  mountedDefaultConnection?: Record<string, unknown>;
  /** Every row sets HOST=localhost unless this is false or `-e` sets it. */
  host?: false;
  /**
   * Makes the configuration folder, or a file in it, read-only before the
   * start, as a read-only mount does. A missing file is created empty first.
   */
  readOnly?: "configFolder" | ".env" | "defaultConnection.json";
};

/**
 * A way to run the image, and what it does. A second start is a
 * `docker restart`, which keeps the container's files, or a new container
 * that mounts the same configuration folder and config.json.
 */
export type Deployment = DeploymentInputs &
  (
    | { secondStart?: undefined; expected: StartupOutcome }
    | {
        secondStart: "restart" | "new-container";
        expected: [first: StartupOutcome, second: StartupOutcome];
      }
  );

/** Expects the server to stop because the preset meets an HTTPS `true` set in `place`. */
export function notebookConflict(place: string): ServerFailure {
  return {
    serverFailed: `Graph Explorer can't start, because NEPTUNE_NOTEBOOK and PROXY_SERVER_HTTPS_CONNECTION are both true. The Neptune Notebook preset serves Graph Explorer over HTTP and doesn't generate TLS certificates. PROXY_SERVER_HTTPS_CONNECTION is set in ${place}. Set it to false or remove it to run under the notebook preset, or set NEPTUNE_NOTEBOOK to false to run with TLS.`,
    certificatesGenerated: false,
  };
}

/** The problem the server reports for a `NEPTUNE_NOTEBOOK` key in `config.json`. */
const notebookKeyProblem =
  "NEPTUNE_NOTEBOOK isn't a config.json setting. Pass -e NEPTUNE_NOTEBOOK=true instead.";

/** The problem the server reports for a `NEPTUNE_NOTEBOOK` key set to false in `config.json`. */
const notebookFalseKeyProblem =
  "NEPTUNE_NOTEBOOK isn't a config.json setting. Remove it, since only -e NEPTUNE_NOTEBOOK=true turns the Neptune Notebook preset on.";

/** Expects the server to stop on a `config.json` whose settings have the `problems`, in order. */
export function configJsonRefusal(...problems: string[]): ServerFailure {
  return {
    serverFailed: expect.stringMatching(
      new RegExp(
        `^Graph Explorer can't start, because \\S*config\\.json has settings it can't use:${problems.map(problem => `\\n- ${RegExp.escape(problem)}`).join("")}$`,
      ),
    ),
    // The server reads config.json before its certificate step.
    certificatesGenerated: false,
  };
}

/** Expects the server to stop on a `config.json` that isn't plain JSON. */
export function configJsonNotJson(): ServerFailure {
  return {
    serverFailed: expect.stringMatching(
      /^Graph Explorer can't start, because \S*config\.json isn't valid JSON: [\s\S]+\. config\.json must be plain JSON, without comments or trailing commas\.$/,
    ),
    // The server reads config.json before its certificate step.
    certificatesGenerated: false,
  };
}

/** Expects the server to stop on the text settings it can't use, one line each. */
export function settingRefusal(...lines: string[]): ServerFailure {
  return {
    serverFailed:
      "Graph Explorer can't start, because it can't use these settings:\n" +
      lines.join("\n"),
    // The server reads its settings before its certificate step.
    certificatesGenerated: false,
  };
}

export function deprecated(name: string) {
  return `${name} is deprecated. Use PROXY_SERVER_PORT instead.`;
}

export function configJsonOverride(key: string) {
  return `${key} from the environment overrides a different value in config.json.`;
}

export function ignored(name: string, value: number, port: number) {
  return `${name} (${value}) is ignored because PROXY_SERVER_PORT (${port}) is set. ${name} is deprecated, remove it.`;
}

/** The warning for the `.env` lines earlier versions appended, such as `ignoredLines("2-7 and 9-20")`. */
export function ignoredLines(list: string) {
  return `Ignored lines ${list} of .env, which earlier versions of Graph Explorer added at every start. You can delete them.`;
}

/** The warning for a `NEPTUNE_NOTEBOOK=true` in `file`, which only the environment sets. */
export function ignoredNotebook(file: string) {
  return `NEPTUNE_NOTEBOOK in ${file} is ignored. Set NEPTUNE_NOTEBOOK in the environment instead, such as --env NEPTUNE_NOTEBOOK=true with docker run.`;
}

const noConnectionWarning =
  "There's no Default Connection, because USING_PROXY_SERVER, set in the environment, is true but GRAPH_CONNECTION_URL isn't set. Set GRAPH_CONNECTION_URL, or set USING_PROXY_SERVER to false to connect directly to PUBLIC_OR_PROXY_ENDPOINT.";

/** `environment` without the fields whose value is undefined. */
export function definedFields(
  environment: ObservedEnvironment,
): ObservedEnvironment {
  return Object.fromEntries(
    Object.entries(environment).filter(([, value]) => value !== undefined),
  );
}

const presetNotice =
  "Neptune Notebook preset enabled. Skipping self-signed certificate generation.";
const httpsOffNotice =
  "SSL disabled. Skipping self-signed certificate generation.";

export const https: ServerStart = {
  environment: {
    HOST: "localhost",
    PROXY_SERVER_LISTEN_ADDRESS: "::",
    NEPTUNE_NOTEBOOK: false,
    PROXY_SERVER_HTTPS_CONNECTION: true,
    LOG_LEVEL: "info",
    LOG_STYLE: "default",
  },
  listener: { protocol: "https", port: 443 },
  certificatesGenerated: true,
  defaultConnection: { status: 404 },
  warnings: [],
  httpsNotice: undefined,
};
export const http: ServerStart = {
  environment: { ...https.environment, PROXY_SERVER_HTTPS_CONNECTION: false },
  listener: { protocol: "http", port: 80 },
  certificatesGenerated: false,
  defaultConnection: { status: 404 },
  warnings: [],
  httpsNotice: httpsOffNotice,
};
export const notebook: ServerStart = {
  environment: {
    ...http.environment,
    NEPTUNE_NOTEBOOK: true,
    PROXY_SERVER_PORT: 9250,
    LOG_STYLE: "cloudwatch",
  },
  listener: { protocol: "http", port: 9250 },
  certificatesGenerated: false,
  defaultConnection: { status: 404 },
  warnings: [],
  httpsNotice: presetNotice,
};

/**
 * A start that serves like `base`, apart from `changes`. Their `environment`
 * merges over the base's, and a field set to undefined is removed.
 */
export function served(
  base: ServerStart,
  {
    environment = {},
    ...changes
  }: Partial<Omit<ServerStart, "environment">> & {
    environment?: ObservedEnvironment;
  } = {},
): StartupOutcome {
  return {
    started: {
      ...base,
      ...changes,
      environment: definedFields({ ...base.environment, ...environment }),
    },
  };
}

export const standardTls = served(https);
export const standardHttp = served(http);
export const notebookPreset = served(notebook);

/** What an HTTP container, an HTTPS container, and a notebook container each appended per start. */
const httpContainerBlock = {
  neptuneNotebook: "false",
  https: "false",
  graphExpHttps: "true",
};
const httpsContainerBlock = {
  neptuneNotebook: "false",
  https: "true",
  graphExpHttps: "true",
};
const notebookContainerBlock = {
  neptuneNotebook: "true",
  logStyle: true,
  https: "false",
  graphExpHttps: "false",
} as const;

/** The `.env` earlier images shipped in their configuration folder, which set only the feedback URL. */
const earlierImageEnvFile =
  "## Feedback URL\nGRAPH_EXP_FEEDBACK_URL=https://github.com/aws/graph-explorer/issues/new/choose\n";

const clusterUrl = "https://my-cluster.us-west-2.neptune.amazonaws.com:8182";

/** Default Connection settings for a proxied Neptune database with IAM. */
const connectionSettings = [
  `GRAPH_CONNECTION_URL=${clusterUrl}`,
  "GRAPH_TYPE=gremlin",
  "SERVICE_TYPE=neptune-db",
  "IAM=true",
  "AWS_REGION=us-west-2",
  "GRAPH_EXP_FETCH_REQUEST_TIMEOUT=60000",
  "GRAPH_EXP_NODE_EXPANSION_LIMIT=500",
]
  .map(line => `${line}\n`)
  .join("");

/** The Default Connection of a proxied Neptune database with nothing else set. */
function proxiedConnection(
  extra: Record<string, unknown> = {},
  url = clusterUrl,
) {
  return {
    GRAPH_EXP_CONNECTION_URL: url,
    GRAPH_EXP_SERVICE_TYPE: "neptune-db",
    GRAPH_EXP_IAM: false,
    GRAPH_EXP_AWS_REGION: "",
    GRAPH_EXP_USING_PROXY_SERVER: true,
    ...extra,
  };
}

/** The warning for IAM on without AWS_REGION, with IAM set in `place`. */
function noRegionWarning(place: string) {
  return `IAM, set in ${place}, is true but AWS_REGION isn't set, so the proxy can't sign queries for the database. Set AWS_REGION to the database's region, such as us-east-1.`;
}

/** A start that serves `body` as the Default Connection, over `base`. */
function servingConnection(body: unknown, base: ServerStart = https) {
  return served(base, { defaultConnection: { status: 200, body } });
}

/**
 * Expects the server to stop because it can't generate certificates for lack
 * of HOST and `missing` of the files in cert-info are absent.
 */
function noCertificateFiles(missing: string[]): ServerFailure {
  return {
    serverFailed: `Missing certificate files in ./cert-info: ${missing.join(" ")}. Set HOST to generate a self-signed certificate, such as --env HOST=<hostname> with docker run, or HOST=<hostname> in .env.`,
    certificatesGenerated: false,
  };
}

/**
 * Startup scenarios for the one image the Dockerfile builds, which starts the
 * server with `--use-image-defaults`. The container's environment is `HOST` plus
 * the `-e` flags.
 */
export const deployments: Deployment[] = [
  {
    name: "nothing about HTTPS set",
    // HTTPS defaults to on, and HOST generates the certificate.
    expected: standardTls,
  },
  {
    name: "-e PROXY_SERVER_HTTPS_CONNECTION=false",
    dockerEnv: { PROXY_SERVER_HTTPS_CONNECTION: "false" },
    // HTTPS off serves HTTP on its default port, without a certificate.
    expected: standardHttp,
  },
  {
    name: "-e PROXY_SERVER_LISTEN_ADDRESS=127.0.0.1",
    dockerEnv: { PROXY_SERVER_LISTEN_ADDRESS: "127.0.0.1" },
    // Host networking keeps the server private this way.
    expected: served(https, {
      environment: { PROXY_SERVER_LISTEN_ADDRESS: "127.0.0.1" },
    }),
  },
  {
    name: "PROXY_SERVER_LISTEN_ADDRESS=127.0.0.1 in .env",
    existingEnvFile: "PROXY_SERVER_LISTEN_ADDRESS=127.0.0.1\n",
    // A file in the configuration folder outranks the image defaults.
    expected: served(https, {
      environment: { PROXY_SERVER_LISTEN_ADDRESS: "127.0.0.1" },
    }),
  },
  {
    name: "-e PROXY_SERVER_HTTP_PORT=8080 and HTTPS off",
    dockerEnv: {
      PROXY_SERVER_HTTPS_CONNECTION: "false",
      PROXY_SERVER_HTTP_PORT: "8080",
    },
    // The deprecated variable still sets the HTTP port, with a warning.
    expected: served(http, {
      environment: { PROXY_SERVER_HTTP_PORT: 8080 },
      listener: { protocol: "http", port: 8080 },
      warnings: [deprecated("PROXY_SERVER_HTTP_PORT")],
    }),
  },
  {
    name: "-e PROXY_SERVER_HTTPS_PORT=8443",
    dockerEnv: { PROXY_SERVER_HTTPS_PORT: "8443" },
    // The deprecated variable still sets the TLS port, with a warning.
    expected: served(https, {
      environment: { PROXY_SERVER_HTTPS_PORT: 8443 },
      listener: { protocol: "https", port: 8443 },
      warnings: [deprecated("PROXY_SERVER_HTTPS_PORT")],
    }),
  },
  {
    name: "-e PROXY_SERVER_PORT=8080 and HTTPS off",
    dockerEnv: {
      PROXY_SERVER_HTTPS_CONNECTION: "false",
      PROXY_SERVER_PORT: "8080",
    },
    // PROXY_SERVER_PORT sets the port for either protocol.
    expected: served(http, {
      environment: { PROXY_SERVER_PORT: 8080 },
      listener: { protocol: "http", port: 8080 },
    }),
  },
  {
    name: "-e PROXY_SERVER_PORT=8443",
    dockerEnv: { PROXY_SERVER_PORT: "8443" },
    // PROXY_SERVER_PORT sets the port for either protocol.
    expected: served(https, {
      environment: { PROXY_SERVER_PORT: 8443 },
      listener: { protocol: "https", port: 8443 },
    }),
  },
  {
    name: "-e PROXY_SERVER_PORT=9250 and -e PROXY_SERVER_HTTPS_PORT=8443",
    dockerEnv: {
      PROXY_SERVER_PORT: "9250",
      PROXY_SERVER_HTTPS_PORT: "8443",
    },
    // PROXY_SERVER_PORT beats the deprecated variable, which is ignored with a
    // warning.
    expected: served(https, {
      environment: { PROXY_SERVER_PORT: 9250, PROXY_SERVER_HTTPS_PORT: 8443 },
      listener: { protocol: "https", port: 9250 },
      warnings: [ignored("PROXY_SERVER_HTTPS_PORT", 8443, 9250)],
    }),
  },
  {
    name: "PROXY_SERVER_HTTP_PORT=8080 in .env with -e PROXY_SERVER_HTTPS_CONNECTION=false",
    existingEnvFile: { PROXY_SERVER_HTTP_PORT: "8080" },
    dockerEnv: { PROXY_SERVER_HTTPS_CONNECTION: "false" },
    // The server reads .env, so its deprecated port applies, with a warning.
    expected: served(http, {
      environment: { PROXY_SERVER_HTTP_PORT: 8080 },
      listener: { protocol: "http", port: 8080 },
      warnings: [deprecated("PROXY_SERVER_HTTP_PORT")],
    }),
  },
  {
    name: "PROXY_SERVER_PORT=8081 in .env with -e PROXY_SERVER_HTTPS_CONNECTION=false",
    existingEnvFile: { PROXY_SERVER_PORT: "8081" },
    dockerEnv: { PROXY_SERVER_HTTPS_CONNECTION: "false" },
    // The server reads .env, so its port applies.
    expected: served(http, {
      environment: { PROXY_SERVER_PORT: 8081 },
      listener: { protocol: "http", port: 8081 },
    }),
  },
  {
    name: "PROXY_SERVER_PORT=8081 in .env with -e PROXY_SERVER_HTTP_PORT=8080 and HTTPS off",
    existingEnvFile: { PROXY_SERVER_PORT: "8081" },
    dockerEnv: {
      PROXY_SERVER_HTTPS_CONNECTION: "false",
      PROXY_SERVER_HTTP_PORT: "8080",
    },
    // PROXY_SERVER_PORT beats the deprecated variable even though -e beats
    // .env for the same name.
    expected: served(http, {
      environment: { PROXY_SERVER_PORT: 8081, PROXY_SERVER_HTTP_PORT: 8080 },
      listener: { protocol: "http", port: 8081 },
      warnings: [ignored("PROXY_SERVER_HTTP_PORT", 8080, 8081)],
    }),
  },
  {
    name: "LOG_STYLE=cloudwatch in .env",
    existingEnvFile: { LOG_STYLE: "cloudwatch" },
    // The server reads .env. Earlier images set LOG_STYLE in their ENV, which
    // beat a mounted .env.
    expected: served(https, {
      environment: { LOG_STYLE: "cloudwatch" },
    }),
  },
  {
    name: "-e NEPTUNE_NOTEBOOK=true with PROXY_SERVER_HTTP_PORT=8080 in .env",
    existingEnvFile: { PROXY_SERVER_HTTP_PORT: "8080" },
    dockerEnv: { NEPTUNE_NOTEBOOK: "true" },
    // The preset fills only unset settings and sees the .env port, so it
    // leaves the port alone. Earlier versions set PROXY_SERVER_PORT=9250 over it.
    expected: served(notebook, {
      environment: {
        PROXY_SERVER_PORT: undefined,
        PROXY_SERVER_HTTP_PORT: 8080,
      },
      listener: { protocol: "http", port: 8080 },
      warnings: [deprecated("PROXY_SERVER_HTTP_PORT")],
    }),
  },
  {
    name: "-e PROXY_SERVER_HTTPS_CONNECTION=true",
    dockerEnv: { PROXY_SERVER_HTTPS_CONNECTION: "true" },
    // HTTPS on, and HOST generates the certificate.
    expected: standardTls,
  },
  {
    name: "-e PROXY_SERVER_HTTPS_CONNECTION=TRUE",
    dockerEnv: { PROXY_SERVER_HTTPS_CONNECTION: "TRUE" },
    // The server reads HTTPS without regard to case and sets up the
    // certificate from that same value, so HOST generates it.
    expected: standardTls,
  },
  {
    name: "config.json HTTPS true",
    configJson: { PROXY_SERVER_HTTPS_CONNECTION: true },
    // config.json turns HTTPS on, and HOST generates the certificate.
    expected: standardTls,
  },
  {
    name: "config.json HTTPS false",
    configJson: { PROXY_SERVER_HTTPS_CONNECTION: false },
    // config.json turns HTTPS off.
    expected: standardHttp,
  },
  {
    name: "config.json HTTPS true and -e HTTPS false",
    dockerEnv: { PROXY_SERVER_HTTPS_CONNECTION: "false" },
    configJson: { PROXY_SERVER_HTTPS_CONNECTION: true },
    // -e beats config.json, so the server serves HTTP and skips the
    // certificate, with a warning.
    expected: served(http, {
      warnings: [configJsonOverride("PROXY_SERVER_HTTPS_CONNECTION")],
    }),
  },
  {
    name: "config.json HTTPS false and -e HTTPS true",
    dockerEnv: { PROXY_SERVER_HTTPS_CONNECTION: "true" },
    configJson: { PROXY_SERVER_HTTPS_CONNECTION: false },
    // -e beats config.json, and the certificate step uses the same value, so
    // HOST generates one and it serves TLS, with a warning.
    expected: served(https, {
      warnings: [configJsonOverride("PROXY_SERVER_HTTPS_CONNECTION")],
    }),
  },
  {
    name: "-e NEPTUNE_NOTEBOOK=true",
    dockerEnv: { NEPTUNE_NOTEBOOK: "true" },
    // The preset serves HTTP on 9250 with cloudwatch logs.
    expected: notebookPreset,
  },
  {
    name: "-e NEPTUNE_NOTEBOOK=true and -e PROXY_SERVER_HTTP_PORT=8080",
    dockerEnv: { NEPTUNE_NOTEBOOK: "true", PROXY_SERVER_HTTP_PORT: "8080" },
    // An explicit port keeps the preset from setting its own.
    expected: served(notebook, {
      environment: {
        PROXY_SERVER_PORT: undefined,
        PROXY_SERVER_HTTP_PORT: 8080,
      },
      listener: { protocol: "http", port: 8080 },
      warnings: [deprecated("PROXY_SERVER_HTTP_PORT")],
    }),
  },
  {
    name: "-e NEPTUNE_NOTEBOOK=true and -e PROXY_SERVER_PORT=8080",
    dockerEnv: { NEPTUNE_NOTEBOOK: "true", PROXY_SERVER_PORT: "8080" },
    // An explicit port keeps the preset from setting its own.
    expected: served(notebook, {
      environment: { PROXY_SERVER_PORT: 8080 },
      listener: { protocol: "http", port: 8080 },
    }),
  },
  {
    name: "-e NEPTUNE_NOTEBOOK=true with HTTPS off, PROXY_SERVER_PORT=9250, and PROXY_SERVER_HTTP_PORT=9250",
    dockerEnv: {
      NEPTUNE_NOTEBOOK: "true",
      PROXY_SERVER_HTTPS_CONNECTION: "false",
      PROXY_SERVER_PORT: "9250",
      PROXY_SERVER_HTTP_PORT: "9250",
    },
    // Notebook scripts set both port variables while older images ignore
    // PROXY_SERVER_PORT, so matching values start without a warning.
    expected: served(notebook, {
      environment: { PROXY_SERVER_HTTP_PORT: 9250 },
    }),
  },
  {
    name: "-e NEPTUNE_NOTEBOOK=true and -e PROXY_SERVER_HTTPS_CONNECTION=true",
    dockerEnv: {
      NEPTUNE_NOTEBOOK: "true",
      PROXY_SERVER_HTTPS_CONNECTION: "true",
    },
    // The preset serves HTTP only, so it refuses an explicit HTTPS request and
    // names where it is set.
    expected: notebookConflict("the environment"),
  },
  {
    name: "-e NEPTUNE_NOTEBOOK=true and -e PROXY_SERVER_HTTPS_CONNECTION=false",
    dockerEnv: {
      NEPTUNE_NOTEBOOK: "true",
      PROXY_SERVER_HTTPS_CONNECTION: "false",
    },
    // The preset with HTTPS off, as the SageMaker lifecycle script runs it.
    expected: notebookPreset,
  },
  {
    name: "a sagemaker-* tag without NEPTUNE_NOTEBOOK",
    // The sagemaker-* tags are aliases of the standard image, which bakes no
    // preset, so it starts like the standard image with TLS.
    expected: standardTls,
  },
  {
    name: "-e NEPTUNE_NOTEBOOK=false",
    dockerEnv: { NEPTUNE_NOTEBOOK: "false" },
    // No preset, so HTTPS defaults to on.
    expected: standardTls,
  },
  {
    name: "-e NEPTUNE_NOTEBOOK=true and -e PROXY_SERVER_HTTPS_CONNECTION=TRUE",
    dockerEnv: {
      NEPTUNE_NOTEBOOK: "true",
      PROXY_SERVER_HTTPS_CONNECTION: "TRUE",
    },
    // The server reads HTTPS without regard to case, so TRUE conflicts with
    // the preset.
    expected: notebookConflict("the environment"),
  },
  {
    name: "-e NEPTUNE_NOTEBOOK=true and -e PROXY_SERVER_HTTPS_CONNECTION=true without HOST",
    dockerEnv: {
      NEPTUNE_NOTEBOOK: "true",
      PROXY_SERVER_HTTPS_CONNECTION: "true",
    },
    host: false,
    // The server refuses the preset with HTTPS on before its certificate step,
    // so the missing HOST never comes up.
    expected: notebookConflict("the environment"),
  },
  {
    name: "-e NEPTUNE_NOTEBOOK=true with config.json NEPTUNE_NOTEBOOK and HTTPS true",
    dockerEnv: { NEPTUNE_NOTEBOOK: "true" },
    configJson: { NEPTUNE_NOTEBOOK: true, PROXY_SERVER_HTTPS_CONNECTION: true },
    // The server reads config.json itself and refuses a NEPTUNE_NOTEBOOK key,
    // before it reaches the notebook conflict.
    expected: configJsonRefusal(notebookKeyProblem),
  },
  {
    name: "-e NEPTUNE_NOTEBOOK=true with config.json NEPTUNE_NOTEBOOK true and HTTPS false",
    dockerEnv: { NEPTUNE_NOTEBOOK: "true" },
    configJson: {
      NEPTUNE_NOTEBOOK: true,
      PROXY_SERVER_HTTPS_CONNECTION: false,
    },
    // The server reads config.json itself and refuses a NEPTUNE_NOTEBOOK key.
    expected: configJsonRefusal(notebookKeyProblem),
  },
  ...[null, "yes", 0].map((value): Deployment => ({
    name: `-e NEPTUNE_NOTEBOOK=true with config.json NEPTUNE_NOTEBOOK true and HTTPS ${JSON.stringify(value)}`,
    dockerEnv: { NEPTUNE_NOTEBOOK: "true" },
    configJson: {
      NEPTUNE_NOTEBOOK: true,
      PROXY_SERVER_HTTPS_CONNECTION: value,
    },
    // The server reads config.json itself and refuses both an HTTPS value
    // that isn't a flag and a NEPTUNE_NOTEBOOK key.
    expected: configJsonRefusal(
      "PROXY_SERVER_HTTPS_CONNECTION must be true or false.",
      notebookKeyProblem,
    ),
  })),
  {
    name: '-e NEPTUNE_NOTEBOOK=true with config.json NEPTUNE_NOTEBOOK true and HTTPS "TRUE"',
    dockerEnv: { NEPTUNE_NOTEBOOK: "true" },
    configJson: {
      NEPTUNE_NOTEBOOK: true,
      PROXY_SERVER_HTTPS_CONNECTION: "TRUE",
    },
    // The server reads config.json itself and refuses a NEPTUNE_NOTEBOOK key,
    // before it reaches the notebook conflict.
    expected: configJsonRefusal(notebookKeyProblem),
  },
  {
    name: "-e NEPTUNE_NOTEBOOK=true and -e PROXY_SERVER_HTTPS_CONNECTION=yes",
    dockerEnv: {
      NEPTUNE_NOTEBOOK: "true",
      PROXY_SERVER_HTTPS_CONNECTION: "yes",
    },
    // The environment's value takes effect, and the server can't read it as
    // HTTPS on or off.
    expected: settingRefusal(
      '- PROXY_SERVER_HTTPS_CONNECTION must be "true" or "false", in any letter case. It\'s set in the environment.',
    ),
  },
  {
    name: "-e NEPTUNE_NOTEBOOK=true and -e GRAPH_EXP_HTTPS_CONNECTION=true",
    dockerEnv: { NEPTUNE_NOTEBOOK: "true", GRAPH_EXP_HTTPS_CONNECTION: "true" },
    // GRAPH_EXP_HTTPS_CONNECTION doesn't change how the server listens.
    expected: notebookPreset,
  },
  {
    name: "-e NEPTUNE_NOTEBOOK=true with config.json NEPTUNE_NOTEBOOK and GRAPH_EXP_HTTPS_CONNECTION true",
    dockerEnv: { NEPTUNE_NOTEBOOK: "true" },
    configJson: { NEPTUNE_NOTEBOOK: true, GRAPH_EXP_HTTPS_CONNECTION: true },
    // The server reads config.json itself and refuses a NEPTUNE_NOTEBOOK key.
    expected: configJsonRefusal(notebookKeyProblem),
  },
  ...["TRUE", "True", "1", "yes"].flatMap((value): Deployment[] => [
    {
      name: `-e NEPTUNE_NOTEBOOK=${value}`,
      dockerEnv: { NEPTUNE_NOTEBOOK: value },
      // Only an exact "true" applies the preset, so HTTPS defaults to on.
      expected: standardTls,
    },
    {
      name: `-e NEPTUNE_NOTEBOOK=${value} and -e PROXY_SERVER_HTTPS_CONNECTION=false`,
      dockerEnv: {
        NEPTUNE_NOTEBOOK: value,
        PROXY_SERVER_HTTPS_CONNECTION: "false",
      },
      // Only an exact "true" applies the preset, so it serves plain HTTP.
      expected: standardHttp,
    },
  ]),
  {
    name: "-e PROXY_SERVER_HTTPS_CONNECTION=",
    dockerEnv: { PROXY_SERVER_HTTPS_CONNECTION: "" },
    // The server counts the empty value as unset, so the image default turns
    // HTTPS on and HOST generates the certificate. Earlier versions refused
    // the empty value.
    expected: standardTls,
  },
  {
    name: "-e NEPTUNE_NOTEBOOK=true with config.json HTTPS true and no NEPTUNE_NOTEBOOK key",
    dockerEnv: { NEPTUNE_NOTEBOOK: "true" },
    configJson: { PROXY_SERVER_HTTPS_CONNECTION: true },
    // The preset applies with a config.json too, so config.json's HTTPS true
    // conflicts with it. Earlier versions let config.json turn the preset off.
    expected: notebookConflict("config.json"),
  },
  {
    name: "-e NEPTUNE_NOTEBOOK=true and a config.json without the key",
    dockerEnv: { NEPTUNE_NOTEBOOK: "true" },
    configJson: {},
    // The preset applies with a config.json too. Earlier versions let any
    // config.json turn the preset off and served TLS.
    expected: notebookPreset,
  },
  {
    name: "config.json NEPTUNE_NOTEBOOK and HTTPS true without HOST",
    configJson: { NEPTUNE_NOTEBOOK: true, PROXY_SERVER_HTTPS_CONNECTION: true },
    host: false,
    // The server reads config.json before its certificate step and refuses a
    // NEPTUNE_NOTEBOOK key, so the missing HOST never comes up.
    expected: configJsonRefusal(notebookKeyProblem),
  },
  {
    name: "-e NEPTUNE_NOTEBOOK=true with config.json NEPTUNE_NOTEBOOK and HTTPS true without HOST",
    dockerEnv: { NEPTUNE_NOTEBOOK: "true" },
    configJson: { NEPTUNE_NOTEBOOK: true, PROXY_SERVER_HTTPS_CONNECTION: true },
    host: false,
    // The server reads config.json before its certificate step and refuses a
    // NEPTUNE_NOTEBOOK key, so the missing HOST never comes up.
    expected: configJsonRefusal(notebookKeyProblem),
  },
  {
    name: "config.json NEPTUNE_NOTEBOOK and HTTPS true",
    configJson: { NEPTUNE_NOTEBOOK: true, PROXY_SERVER_HTTPS_CONNECTION: true },
    // The server reads config.json itself and refuses a NEPTUNE_NOTEBOOK key,
    // before it reaches the notebook conflict.
    expected: configJsonRefusal(notebookKeyProblem),
  },
  {
    name: "-e NEPTUNE_NOTEBOOK=true with config.json NEPTUNE_NOTEBOOK false",
    dockerEnv: { NEPTUNE_NOTEBOOK: "true" },
    configJson: { NEPTUNE_NOTEBOOK: false },
    // The server reads config.json itself and refuses a NEPTUNE_NOTEBOOK key,
    // whatever its value, saying to remove a false one.
    expected: configJsonRefusal(notebookFalseKeyProblem),
  },
  {
    name: "config.json NEPTUNE_NOTEBOOK true",
    configJson: { NEPTUNE_NOTEBOOK: true },
    // The server reads config.json itself and refuses a NEPTUNE_NOTEBOOK key.
    expected: configJsonRefusal(notebookKeyProblem),
  },
  {
    name: "-e NEPTUNE_NOTEBOOK=true and -e PROXY_SERVER_HTTPS_CONNECTION=true, restarted",
    dockerEnv: {
      NEPTUNE_NOTEBOOK: "true",
      PROXY_SERVER_HTTPS_CONNECTION: "true",
    },
    secondStart: "restart",
    // The first start writes nothing, so the restart refuses the same way.
    expected: [
      notebookConflict("the environment"),
      notebookConflict("the environment"),
    ],
  },
  {
    name: "the SageMaker lifecycle script's -e flags, restarted",
    dockerEnv: {
      HOST: "127.0.0.1",
      PROXY_SERVER_HTTPS_CONNECTION: "false",
      NEPTUNE_NOTEBOOK: "true",
    },
    secondStart: "restart",
    // The preset applies on every start.
    expected: [
      served(notebook, { environment: { HOST: "127.0.0.1" } }),
      served(notebook, { environment: { HOST: "127.0.0.1" } }),
    ],
  },
  {
    name: "nothing about HTTPS set, restarted",
    secondStart: "restart",
    // The restart reuses the certificate generated at first start, since it
    // still names HOST, and serves TLS on it.
    expected: [standardTls, served(https, { certificatesGenerated: false })],
  },
  {
    name: "a read-only configuration folder",
    readOnly: "configFolder",
    // Startup only reads the configuration folder, so a read-only one starts.
    // Earlier versions wrote .env at every start and refused.
    expected: standardTls,
  },
  {
    name: "-e NEPTUNE_NOTEBOOK=true with a read-only configuration folder",
    dockerEnv: { NEPTUNE_NOTEBOOK: "true" },
    readOnly: "configFolder",
    // Startup only reads the configuration folder, so a read-only one starts.
    // Earlier versions wrote .env at every start and refused.
    expected: notebookPreset,
  },
  {
    name: "LOG_LEVEL=debug in a read-only .env",
    existingEnvFile: { LOG_LEVEL: "debug" },
    readOnly: ".env",
    // Startup only reads .env, so a read-only one starts with its settings.
    // Earlier versions wrote .env at every start and refused.
    expected: served(https, { environment: { LOG_LEVEL: "debug" } }),
  },
  {
    name: "-e PUBLIC_OR_PROXY_ENDPOINT with a read-only defaultConnection.json",
    dockerEnv: { PUBLIC_OR_PROXY_ENDPOINT: "https://endpoint:8182" },
    readOnly: "defaultConnection.json",
    // A legacy direct connection resolves to PUBLIC_OR_PROXY_ENDPOINT, which
    // the server serves without writing defaultConnection.json. Earlier
    // versions wrote the file at every start and refused.
    expected: servingConnection({
      GRAPH_EXP_CONNECTION_URL: "https://endpoint:8182",
      GRAPH_EXP_USING_PROXY_SERVER: false,
    }),
  },
  {
    name: "-e GRAPH_CONNECTION_URL with a read-only defaultConnection.json",
    dockerEnv: { GRAPH_CONNECTION_URL: "https://endpoint:8182" },
    readOnly: "defaultConnection.json",
    // A URL key is set, so the server serves the connection it builds rather
    // than the empty mounted file. Earlier versions wrote the file at every
    // start and refused.
    expected: servingConnection(proxiedConnection({}, "https://endpoint:8182")),
  },
  {
    name: "-e PUBLIC_OR_PROXY_ENDPOINT and -e USING_PROXY_SERVER=true with a read-only defaultConnection.json",
    dockerEnv: {
      PUBLIC_OR_PROXY_ENDPOINT: "https://endpoint:8182",
      USING_PROXY_SERVER: "true",
    },
    readOnly: "defaultConnection.json",
    // A proxied legacy connection needs GRAPH_CONNECTION_URL, which isn't set,
    // so there is no Default Connection. A URL key is set, so the server
    // doesn't serve the empty file the row makes read-only, and warns that it
    // doesn't.
    expected: served(https, {
      warnings: [
        noConnectionWarning,
        "Graph Explorer doesn't serve defaultConnection.json from the config folder while PUBLIC_OR_PROXY_ENDPOINT, set in the environment, is set. To serve it, remove PUBLIC_OR_PROXY_ENDPOINT and USING_PROXY_SERVER.",
      ],
    }),
  },
  {
    name: "PROXY_SERVER_HTTPS_CONNECTION=false in a mounted .env",
    existingEnvFile: { PROXY_SERVER_HTTPS_CONNECTION: "false" },
    // The .env value takes effect, so the server serves HTTP and skips the
    // certificate (#2504). Earlier versions appended a "true" after it, which
    // won.
    expected: standardHttp,
  },
  {
    name: "PROXY_SERVER_HTTPS_CONNECTION=true in a mounted .env",
    existingEnvFile: { PROXY_SERVER_HTTPS_CONNECTION: "true" },
    // The .env value turns HTTPS on, and HOST generates the certificate.
    expected: standardTls,
  },
  {
    name: "an operator .env with PROXY_SERVER_HTTPS_CONNECTION=false and all five certificate files present",
    existingEnvFile: { PROXY_SERVER_HTTPS_CONNECTION: "false" },
    existingCertificates: "all",
    // The .env value takes effect, so the server serves HTTP and leaves the
    // certificate files alone. Earlier versions appended a "true" after it and
    // served TLS.
    expected: standardHttp,
  },
  {
    name: "no HOST and no certificate files",
    host: false,
    // The certificate step needs HOST to generate a certificate, and finds no
    // server.key or server.crt to reuse, so the server stops naming the two.
    expected: noCertificateFiles(["server.key", "server.crt"]),
  },
  {
    name: "no HOST with all five certificate files in cert-info",
    host: false,
    existingCertificates: "all",
    // The certificate step reuses the files it finds.
    expected: served(https, {
      environment: { HOST: undefined },
      certificatesGenerated: false,
    }),
  },
  {
    name: "no HOST with only server.key and server.crt in cert-info",
    host: false,
    existingCertificates: "server-only",
    // The listener reads only these two files, so the certificate step reuses
    // them without the root CA and server.csr.
    expected: served(https, {
      environment: { HOST: undefined },
      certificatesGenerated: false,
    }),
  },
  {
    name: "a new container reusing the configuration folder",
    secondStart: "new-container",
    // The first start leaves the folder as it was, so the new container starts
    // the same way, and HOST generates a certificate in its empty cert-info.
    expected: [standardTls, standardTls],
  },
  {
    name: "-e GRAPH_CONNECTION_URL",
    dockerEnv: { GRAPH_CONNECTION_URL: clusterUrl },
    // GRAPH_CONNECTION_URL alone makes a proxied connection.
    expected: servingConnection(proxiedConnection()),
  },
  {
    name: "-e GRAPH_TYPE, GRAPH_CONNECTION_URL, and AWS_REGION with config.json setting all three",
    dockerEnv: {
      GRAPH_TYPE: "gremlin",
      GRAPH_CONNECTION_URL: "https://from-env:8182",
      AWS_REGION: "eu-west-1",
    },
    configJson: {
      GRAPH_TYPE: "sparql",
      GRAPH_CONNECTION_URL: "https://from-config:8182",
      AWS_REGION: "us-west-2",
    },
    // The server builds the Default Connection itself, and -e beats
    // config.json for each key, with a warning for each.
    expected: served(https, {
      defaultConnection: {
        status: 200,
        body: proxiedConnection(
          {
            GRAPH_EXP_GRAPH_TYPE: "gremlin",
            GRAPH_EXP_AWS_REGION: "eu-west-1",
          },
          "https://from-env:8182",
        ),
      },
      warnings: [
        configJsonOverride("GRAPH_TYPE"),
        configJsonOverride("GRAPH_CONNECTION_URL"),
        configJsonOverride("AWS_REGION"),
      ],
    }),
  },
  {
    name: "-e GRAPH_CONNECTION_URL with config.json HTTPS true and no GRAPH_CONNECTION_URL",
    dockerEnv: { GRAPH_CONNECTION_URL: clusterUrl },
    configJson: { PROXY_SERVER_HTTPS_CONNECTION: true },
    // The server builds the Default Connection one key at a time, so the -e
    // URL applies where config.json leaves it out.
    expected: servingConnection(proxiedConnection()),
  },
  {
    name: "-e USING_PROXY_SERVER=false with config.json GRAPH_CONNECTION_URL",
    dockerEnv: { USING_PROXY_SERVER: "false" },
    configJson: { GRAPH_CONNECTION_URL: clusterUrl },
    // The server builds the Default Connection one key at a time, so the -e
    // USING_PROXY_SERVER=false applies beside config.json's URL and makes a
    // direct connection.
    expected: servingConnection({
      GRAPH_EXP_CONNECTION_URL: clusterUrl,
      GRAPH_EXP_USING_PROXY_SERVER: false,
    }),
  },
  {
    name: "-e GRAPH_EXP_FETCH_REQUEST_TIMEOUT and GRAPH_EXP_NODE_EXPANSION_LIMIT with GRAPH_CONNECTION_URL",
    dockerEnv: {
      GRAPH_CONNECTION_URL: clusterUrl,
      GRAPH_EXP_FETCH_REQUEST_TIMEOUT: "60000",
      GRAPH_EXP_NODE_EXPANSION_LIMIT: "500",
    },
    // The server builds the Default Connection itself, with both settings as
    // numbers, which fixes #2291.
    expected: servingConnection(
      proxiedConnection({
        GRAPH_EXP_FETCH_REQUEST_TIMEOUT: 60000,
        GRAPH_EXP_NODE_EXPANSION_LIMIT: 500,
      }),
    ),
  },
  {
    name: "config.json GRAPH_EXP_FETCH_REQUEST_TIMEOUT and GRAPH_EXP_NODE_EXPANSION_LIMIT with GRAPH_CONNECTION_URL",
    configJson: {
      GRAPH_CONNECTION_URL: clusterUrl,
      GRAPH_EXP_FETCH_REQUEST_TIMEOUT: 60000,
      GRAPH_EXP_NODE_EXPANSION_LIMIT: 500,
    },
    // The server builds the Default Connection itself, with both settings as
    // numbers, which fixes #2291.
    expected: servingConnection(
      proxiedConnection({
        GRAPH_EXP_FETCH_REQUEST_TIMEOUT: 60000,
        GRAPH_EXP_NODE_EXPANSION_LIMIT: 500,
      }),
    ),
  },
  {
    name: "a plain JSON config.json with a proxied connection",
    configJson: {
      GRAPH_CONNECTION_URL: clusterUrl,
      SERVICE_TYPE: "neptune-graph",
      GRAPH_TYPE: "openCypher",
      IAM: true,
      AWS_REGION: "us-west-2",
      USING_PROXY_SERVER: true,
    },
    // The server builds the Default Connection from config.json's settings.
    expected: servingConnection(
      proxiedConnection({
        GRAPH_EXP_GRAPH_TYPE: "openCypher",
        GRAPH_EXP_SERVICE_TYPE: "neptune-graph",
        GRAPH_EXP_IAM: true,
        GRAPH_EXP_AWS_REGION: "us-west-2",
      }),
    ),
  },
  {
    name: "a plain JSON config.json with a direct connection",
    configJson: {
      PUBLIC_OR_PROXY_ENDPOINT: "https://endpoint:8182",
      USING_PROXY_SERVER: false,
    },
    // The server builds the Default Connection from config.json's settings.
    expected: servingConnection({
      GRAPH_EXP_CONNECTION_URL: "https://endpoint:8182",
      GRAPH_EXP_USING_PROXY_SERVER: false,
    }),
  },
  {
    name: "-e USING_PROXY_SERVER=true with config.json PUBLIC_OR_PROXY_ENDPOINT",
    dockerEnv: { USING_PROXY_SERVER: "true" },
    configJson: { PUBLIC_OR_PROXY_ENDPOINT: "https://endpoint:8182" },
    // The server's merge makes a proxied connection without
    // GRAPH_CONNECTION_URL, so there is no Default Connection.
    expected: served(https, { warnings: [noConnectionWarning] }),
  },
  {
    name: "-e IAM=True with GRAPH_CONNECTION_URL",
    dockerEnv: { GRAPH_CONNECTION_URL: clusterUrl, IAM: "True" },
    // The server reads IAM text in any letter case as the flag.
    // Without AWS_REGION, it also warns that nothing signs the queries.
    expected: served(https, {
      defaultConnection: {
        status: 200,
        body: proxiedConnection({ GRAPH_EXP_IAM: true }),
      },
      warnings: [noRegionWarning("the environment")],
    }),
  },
  {
    name: "a mounted defaultConnection.json",
    mountedDefaultConnection: {
      GRAPH_EXP_CONNECTION_URL: "https://mounted:8182",
      GRAPH_EXP_USING_PROXY_SERVER: true,
    },
    // No connection settings, so the mounted file is served as it is.
    expected: servingConnection({
      GRAPH_EXP_CONNECTION_URL: "https://mounted:8182",
      GRAPH_EXP_USING_PROXY_SERVER: true,
    }),
  },
  {
    name: "a mounted defaultConnection.json with -e GRAPH_CONNECTION_URL",
    mountedDefaultConnection: {
      GRAPH_EXP_CONNECTION_URL: "https://mounted:8182",
      GRAPH_EXP_USING_PROXY_SERVER: true,
    },
    dockerEnv: { GRAPH_CONNECTION_URL: clusterUrl },
    // The server builds the Default Connection from -e and serves it over the
    // mounted file.
    expected: servingConnection(proxiedConnection()),
  },
  {
    name: "a mounted defaultConnection.json with -e GRAPH_EXP_NODE_EXPANSION_LIMIT=0",
    mountedDefaultConnection: {
      GRAPH_EXP_CONNECTION_URL: "https://mounted:8182",
      GRAPH_EXP_USING_PROXY_SERVER: true,
    },
    dockerEnv: { GRAPH_EXP_NODE_EXPANSION_LIMIT: "0" },
    // 3.3 served the mounted file whatever -e held, so without a URL the bad
    // limit only warns and the mounted file is still served.
    expected: served(https, {
      defaultConnection: {
        status: 200,
        body: {
          GRAPH_EXP_CONNECTION_URL: "https://mounted:8182",
          GRAPH_EXP_USING_PROXY_SERVER: true,
        },
      },
      warnings: [
        "Graph Explorer ignores GRAPH_EXP_NODE_EXPANSION_LIMIT, set in the environment, because no source sets GRAPH_CONNECTION_URL or PUBLIC_OR_PROXY_ENDPOINT. Fix or remove it, since it stops startup once one is set: GRAPH_EXP_NODE_EXPANSION_LIMIT must be a whole number greater than 0.",
      ],
    }),
  },
  {
    name: "config.json with // comments and a trailing comma",
    configJson: `{
  // Connection to my cluster
  "GRAPH_CONNECTION_URL": "${clusterUrl}",
  "IAM": true, // sign requests
  "SERVICE_TYPE": "neptune-db",
  "AWS_REGION": "us-west-2",
  "GRAPH_TYPE": "gremlin",
  "PROXY_SERVER_HTTPS_CONNECTION": true,
  "GRAPH_EXP_FETCH_REQUEST_TIMEOUT": 240000,
  "GRAPH_EXP_NODE_EXPANSION_LIMIT": 500,
}
`,
    // The server reads config.json itself, as plain JSON, so a comment or a
    // trailing comma stops it.
    expected: configJsonNotJson(),
  },
  {
    name: "config.json with CRLF line endings",
    configJson: JSON.stringify(
      {
        GRAPH_CONNECTION_URL: clusterUrl,
        PROXY_SERVER_HTTPS_CONNECTION: false,
      },
      null,
      2,
    ).replaceAll("\n", "\r\n"),
    // JSON.parse reads the carriage returns as whitespace between values.
    expected: servingConnection(proxiedConnection(), http),
  },
  {
    name: 'config.json HTTPS "True"',
    configJson: { PROXY_SERVER_HTTPS_CONNECTION: "True" },
    // Like -e PROXY_SERVER_HTTPS_CONNECTION=TRUE, the server reads the value
    // without regard to case and sets up the certificate from it, so HOST
    // generates one.
    expected: standardTls,
  },
  {
    name: "config.json IAM null with GRAPH_CONNECTION_URL",
    configJson: { GRAPH_CONNECTION_URL: clusterUrl, IAM: null },
    // The server reads config.json itself and refuses an IAM that isn't a
    // flag.
    expected: configJsonRefusal("IAM must be true or false."),
  },
  {
    name: "config.json with PROXY_SERVER_HTTPS_CONNECTION false commented out",
    configJson: `{
  // "PROXY_SERVER_HTTPS_CONNECTION": false,
}
`,
    // The server reads config.json itself, as plain JSON, so the comment
    // stops it.
    expected: configJsonNotJson(),
  },
  {
    name: "an .env from an HTTP container after three starts",
    existingEnvFile: legacyStartupBlock(httpContainerBlock).repeat(3),
    dockerEnv: { PROXY_SERVER_HTTPS_CONNECTION: "false" },
    // The server ignores the appended blocks and logs their lines, and -e
    // turns HTTPS off.
    expected: served(http, { warnings: [ignoredLines("1-18")] }),
  },
  {
    name: "an .env from a notebook container after two starts with the 3.3.0 port line",
    existingEnvFile: legacyStartupBlock({
      ...notebookContainerBlock,
      port: "PROXY_SERVER_HTTP_PORT",
    }).repeat(2),
    dockerEnv: { NEPTUNE_NOTEBOOK: "true" },
    // The server ignores the appended blocks, v3.3.0's port line with them,
    // and the preset serves on its own port.
    expected: served(notebook, { warnings: [ignoredLines("1-20")] }),
  },
  {
    name: "an .env from a notebook container after two starts with the PROXY_SERVER_PORT line",
    existingEnvFile: legacyStartupBlock({
      ...notebookContainerBlock,
      port: "PROXY_SERVER_PORT",
    }).repeat(2),
    dockerEnv: { NEPTUNE_NOTEBOOK: "true" },
    // The server ignores the appended blocks, which only restated the preset.
    expected: served(notebook, { warnings: [ignoredLines("1-20")] }),
  },
  {
    name: "an .env from a notebook container after two starts, started without -e",
    existingEnvFile: legacyStartupBlock({
      ...notebookContainerBlock,
      port: "PROXY_SERVER_PORT",
    }).repeat(2),
    // The server ignores the notebook blocks, so without the preset it serves
    // TLS on the default port. Earlier versions read the blocks' port and log
    // style.
    expected: served(https, { warnings: [ignoredLines("1-20")] }),
  },
  {
    name: "a tidied .env from an HTTP container started without -e or HOST",
    existingEnvFile: withoutBlankLines(
      legacyStartupBlock(httpContainerBlock).repeat(2),
    ),
    host: false,
    existingCertificates: "all",
    // An operator tidied the blocks a container run with
    // -e PROXY_SERVER_HTTPS_CONNECTION=false left. The server ignores them, so
    // HTTPS defaults to on, and without HOST it reuses the certificates in
    // cert-info.
    expected: served(https, {
      environment: { HOST: undefined },
      certificatesGenerated: false,
      warnings: [ignoredLines("1-6")],
    }),
  },
  {
    name: "a tidied .env from a notebook container with the 3.3.0 port line",
    existingEnvFile: withoutBlankLines(
      legacyStartupBlock({
        ...notebookContainerBlock,
        port: "PROXY_SERVER_HTTP_PORT",
      }).repeat(2),
    ),
    dockerEnv: { NEPTUNE_NOTEBOOK: "true" },
    // The server ignores the tidied blocks, and the preset serves on its own
    // port.
    expected: served(notebook, { warnings: [ignoredLines("1-10")] }),
  },
  {
    name: "the #2504 .env: a user's PROXY_SERVER_HTTPS_CONNECTION=false followed by one block",
    existingEnvFile: `PROXY_SERVER_HTTPS_CONNECTION=false\n${legacyStartupBlock(httpsContainerBlock)}`,
    // The server ignores the appended block, so the operator's "false" takes
    // effect and it serves HTTP. Earlier versions read the block's "true".
    expected: served(http, { warnings: [ignoredLines("2-7")] }),
  },
  {
    name: "an .env with an HTTP block, an operator line, and two HTTPS blocks, without HOST",
    existingEnvFile: `LOG_STYLE=default\n${legacyStartupBlock(httpContainerBlock)}LOG_LEVEL=debug\n${legacyStartupBlock(httpsContainerBlock).repeat(2)}`,
    host: false,
    existingCertificates: "all",
    // The server ignores the blocks and reads the operator's lines, so HTTPS
    // defaults to on, and without HOST it reuses the existing certificates.
    expected: served(https, {
      environment: { HOST: undefined, LOG_LEVEL: "debug" },
      certificatesGenerated: false,
      warnings: [ignoredLines("2-7 and 9-20")],
    }),
  },
  {
    name: "an .env with an HTTP block, a blank line, and two HTTPS blocks, without HOST",
    existingEnvFile: `LOG_STYLE=default\n${legacyStartupBlock(httpContainerBlock)}\n${legacyStartupBlock(httpsContainerBlock).repeat(2)}`,
    host: false,
    existingCertificates: "all",
    // The server ignores the blocks, so HTTPS defaults to on, and without HOST
    // it reuses the existing certificates.
    expected: served(https, {
      environment: { HOST: undefined },
      certificatesGenerated: false,
      warnings: [ignoredLines("2-7 and 9-20")],
    }),
  },
  {
    name: "an .env from an HTTPS container in a new container",
    existingEnvFile: legacyStartupBlock(httpsContainerBlock),
    // The server ignores the appended block, so HTTPS defaults to on, and HOST
    // generates the certificate in the new container's cert-info.
    expected: served(https, { warnings: [ignoredLines("1-6")] }),
  },
  {
    name: "an empty configuration folder in a new container with all five certificate files present",
    existingCertificates: "all",
    // The files are the certificate Graph Explorer generated for HOST, so the certificate step reuses them.
    expected: served(https, { certificatesGenerated: false }),
  },
  {
    name: "an .env from an HTTPS container in a new container with all five certificate files present",
    existingEnvFile: legacyStartupBlock(httpsContainerBlock),
    existingCertificates: "all",
    // The server ignores the appended block and reuses the certificate in
    // cert-info, which names HOST.
    expected: served(https, {
      certificatesGenerated: false,
      warnings: [ignoredLines("1-6")],
    }),
  },
  {
    name: "the .env an earlier image shipped, after two starts of an HTTPS container",
    existingEnvFile: `${earlierImageEnvFile}${legacyStartupBlock(httpsContainerBlock).repeat(2)}`,
    // The server ignores the two appended blocks, lines 3-14, and keeps the
    // feedback lines. HTTPS is on by the image default.
    expected: served(https, { warnings: [ignoredLines("3-14")] }),
  },
  {
    name: "-e NEPTUNE_NOTEBOOK=true with PROXY_SERVER_PORT and LOG_STYLE in .env.local",
    dockerEnv: { NEPTUNE_NOTEBOOK: "true" },
    existingEnvLocalFile: "PROXY_SERVER_PORT=8082\nLOG_STYLE=default\n",
    // The preset fills only unset settings, so .env.local's port and log style
    // apply.
    expected: served(notebook, {
      environment: { PROXY_SERVER_PORT: 8082, LOG_STYLE: "default" },
      listener: { protocol: "http", port: 8082 },
    }),
  },
  {
    name: "config.json HTTPS false with HTTPS true in .env.local",
    configJson: { PROXY_SERVER_HTTPS_CONNECTION: false },
    existingEnvLocalFile: "PROXY_SERVER_HTTPS_CONNECTION=true\n",
    // .env.local beats config.json, and the certificate step uses the same
    // value, so HOST generates one.
    expected: standardTls,
  },
  {
    name: "config.json HTTPS true with HTTPS false in .env.local",
    configJson: { PROXY_SERVER_HTTPS_CONNECTION: true },
    existingEnvLocalFile: "PROXY_SERVER_HTTPS_CONNECTION=false\n",
    // .env.local beats config.json, so the server serves HTTP and skips the
    // certificate.
    expected: standardHttp,
  },
  {
    name: "-e NEPTUNE_NOTEBOOK=true with HTTPS true in .env.local",
    dockerEnv: { NEPTUNE_NOTEBOOK: "true" },
    existingEnvLocalFile: "PROXY_SERVER_HTTPS_CONNECTION=true\n",
    // The preset meets .env.local's HTTPS true, so the server refuses and
    // names the file.
    expected: notebookConflict(".env.local"),
  },
  {
    name: "-e NEPTUNE_NOTEBOOK=true with HTTPS false in .env.local",
    dockerEnv: { NEPTUNE_NOTEBOOK: "true" },
    existingEnvLocalFile: "PROXY_SERVER_HTTPS_CONNECTION=false\n",
    // .env.local's HTTPS off matches the preset.
    expected: notebookPreset,
  },
  {
    name: "a duplicated LOG_STYLE in .env",
    existingEnvFile: "LOG_STYLE=default\nLOG_STYLE=cloudwatch\n",
    // dotenv keeps the last line.
    expected: served(https, {
      environment: { LOG_STYLE: "cloudwatch" },
    }),
  },
  {
    name: "a wide .env with every server setting",
    host: false,
    existingCertificates: "all",
    existingEnvFile: {
      HOST: "graph.example.com",
      PROXY_SERVER_LISTEN_ADDRESS: "192.0.2.10",
      PROXY_SERVER_PORT: "8443",
      LOG_LEVEL: "debug",
      LOG_STYLE: "cloudwatch",
      PROXY_SERVER_CORS_ORIGIN: "https://app.example.com",
      PROXY_SERVER_ALLOWED_DB_ORIGINS: "https://db.example.com:8182",
    },
    // The server reads every server setting from .env, HOST included, and
    // generates a certificate for that HOST.
    expected: served(https, {
      environment: {
        HOST: "graph.example.com",
        PROXY_SERVER_LISTEN_ADDRESS: "192.0.2.10",
        PROXY_SERVER_PORT: 8443,
        LOG_LEVEL: "debug",
        LOG_STYLE: "cloudwatch",
        PROXY_SERVER_CORS_ORIGIN: ["https://app.example.com"],
        PROXY_SERVER_ALLOWED_DB_ORIGINS: new Set([
          "https://db.example.com:8182",
        ]),
      },
      listener: { protocol: "https", port: 8443 },
    }),
  },
  {
    name: "Default Connection settings in .env",
    existingEnvFile: connectionSettings,
    // The server builds the Default Connection from .env too.
    expected: servingConnection(
      proxiedConnection({
        GRAPH_EXP_GRAPH_TYPE: "gremlin",
        GRAPH_EXP_IAM: true,
        GRAPH_EXP_AWS_REGION: "us-west-2",
        GRAPH_EXP_FETCH_REQUEST_TIMEOUT: 60000,
        GRAPH_EXP_NODE_EXPANSION_LIMIT: 500,
      }),
    ),
  },
  {
    name: "Default Connection settings in .env.local",
    existingEnvLocalFile: connectionSettings,
    // The server builds the Default Connection from .env.local too.
    expected: servingConnection(
      proxiedConnection({
        GRAPH_EXP_GRAPH_TYPE: "gremlin",
        GRAPH_EXP_IAM: true,
        GRAPH_EXP_AWS_REGION: "us-west-2",
        GRAPH_EXP_FETCH_REQUEST_TIMEOUT: 60000,
        GRAPH_EXP_NODE_EXPANSION_LIMIT: 500,
      }),
    ),
  },
  {
    name: "GRAPH_CONNECTION_URL in .env and config.json",
    existingEnvFile: { GRAPH_CONNECTION_URL: "https://from-dotenv:8182" },
    configJson: { GRAPH_CONNECTION_URL: "https://from-config:8182" },
    // The server builds the Default Connection itself, and config.json beats
    // .env.
    expected: servingConnection(
      proxiedConnection({}, "https://from-config:8182"),
    ),
  },
  {
    name: "GRAPH_CONNECTION_URL in .env.local and config.json",
    existingEnvLocalFile: "GRAPH_CONNECTION_URL=https://from-local:8182\n",
    configJson: { GRAPH_CONNECTION_URL: "https://from-config:8182" },
    // The server builds the Default Connection itself, and .env.local beats
    // config.json.
    expected: servingConnection(
      proxiedConnection({}, "https://from-local:8182"),
    ),
  },
  {
    name: "the .env an earlier image shipped, with -e GRAPH_CONNECTION_URL",
    existingEnvFile: earlierImageEnvFile,
    dockerEnv: { GRAPH_CONNECTION_URL: clusterUrl },
    // That .env holds no Default Connection settings, so the server builds it from -e alone.
    expected: servingConnection(proxiedConnection()),
  },
  {
    name: "-e GRAPH_CONNECTION_URL= with config.json GRAPH_CONNECTION_URL",
    dockerEnv: { GRAPH_CONNECTION_URL: "" },
    configJson: { GRAPH_CONNECTION_URL: clusterUrl },
    // The server counts the empty -e value as unset, so config.json's URL
    // applies.
    expected: servingConnection(proxiedConnection()),
  },
  {
    name: "-e GRAPH_CONNECTION_URL with an empty config.json GRAPH_CONNECTION_URL",
    dockerEnv: { GRAPH_CONNECTION_URL: clusterUrl },
    configJson: { GRAPH_CONNECTION_URL: "" },
    // The -e URL takes effect, so config.json's empty URL is never checked,
    // but it's still a different value the environment overrides.
    expected: served(https, {
      defaultConnection: { status: 200, body: proxiedConnection() },
      warnings: [configJsonOverride("GRAPH_CONNECTION_URL")],
    }),
  },
  {
    name: "-e PROXY_SERVER_HTTPS_CONNECTION= with config.json HTTPS false",
    dockerEnv: { PROXY_SERVER_HTTPS_CONNECTION: "" },
    configJson: { PROXY_SERVER_HTTPS_CONNECTION: false },
    // The server counts the empty value as unset, so config.json's false
    // applies. Earlier versions refused the empty value.
    expected: standardHttp,
  },
  {
    name: "-e NEPTUNE_NOTEBOOK=false with config.json NEPTUNE_NOTEBOOK true",
    dockerEnv: { NEPTUNE_NOTEBOOK: "false" },
    configJson: { NEPTUNE_NOTEBOOK: true },
    // The server reads config.json itself and refuses a NEPTUNE_NOTEBOOK key.
    expected: configJsonRefusal(notebookKeyProblem),
  },
  {
    name: "-e PUBLIC_OR_PROXY_ENDPOINT",
    dockerEnv: { PUBLIC_OR_PROXY_ENDPOINT: "https://endpoint:8182" },
    // Earlier versions treated an unset USING_PROXY_SERVER as false, so the
    // legacy endpoint alone makes a direct connection.
    expected: servingConnection({
      GRAPH_EXP_CONNECTION_URL: "https://endpoint:8182",
      GRAPH_EXP_USING_PROXY_SERVER: false,
    }),
  },
  {
    name: "-e GRAPH_CONNECTION_URL with a .env PUBLIC_OR_PROXY_ENDPOINT",
    dockerEnv: { GRAPH_CONNECTION_URL: clusterUrl },
    existingEnvFile: { PUBLIC_OR_PROXY_ENDPOINT: "https://endpoint:8182" },
    // The server builds the Default Connection one key at a time, so the .env
    // endpoint applies beside the -e URL, and with USING_PROXY_SERVER unset
    // the connection is direct.
    expected: servingConnection({
      GRAPH_EXP_CONNECTION_URL: "https://endpoint:8182",
      GRAPH_EXP_USING_PROXY_SERVER: false,
    }),
  },
  {
    name: "-e PUBLIC_OR_PROXY_ENDPOINT and GRAPH_CONNECTION_URL with IAM, region, and service type",
    dockerEnv: {
      PUBLIC_OR_PROXY_ENDPOINT: "https://endpoint:8182",
      GRAPH_CONNECTION_URL: clusterUrl,
      IAM: "true",
      AWS_REGION: "us-west-2",
      SERVICE_TYPE: "neptune-db",
    },
    // An unset USING_PROXY_SERVER with the legacy endpoint stays direct, and
    // a direct connection drops IAM, region, and service type because the
    // browser sends its requests and nothing would sign them.
    expected: servingConnection({
      GRAPH_EXP_CONNECTION_URL: "https://endpoint:8182",
      GRAPH_EXP_USING_PROXY_SERVER: false,
    }),
  },
  {
    name: "-e USING_PROXY_SERVER=TRUE with both URLs",
    dockerEnv: {
      USING_PROXY_SERVER: "TRUE",
      PUBLIC_OR_PROXY_ENDPOINT: "https://endpoint:8182",
      GRAPH_CONNECTION_URL: clusterUrl,
    },
    // USING_PROXY_SERVER is read without regard to case, and a proxied
    // connection goes to GRAPH_CONNECTION_URL.
    expected: servingConnection(proxiedConnection()),
  },
  {
    name: "the SageMaker lifecycle script's environment",
    dockerEnv: {
      LOG_LEVEL: "info",
      HOST: "127.0.0.1",
      PUBLIC_OR_PROXY_ENDPOINT: "https://notebook.sagemaker.aws/proxy/9250",
      GRAPH_CONNECTION_URL: "https://neptune-cluster:8182",
      PROXY_SERVER_ALLOWED_DB_ORIGINS: "https://neptune-cluster:8182",
      USING_PROXY_SERVER: "true",
      IAM: "true",
      AWS_REGION: "us-west-2",
      SERVICE_TYPE: "neptune-db",
      PROXY_SERVER_HTTPS_CONNECTION: "false",
      NEPTUNE_NOTEBOOK: "true",
    },
    // The variables install-graph-explorer-lc.sh passes to `docker run`: the
    // preset, and a proxied IAM connection to the cluster.
    expected: servingConnection(
      {
        GRAPH_EXP_CONNECTION_URL: "https://neptune-cluster:8182",
        GRAPH_EXP_SERVICE_TYPE: "neptune-db",
        GRAPH_EXP_IAM: true,
        GRAPH_EXP_AWS_REGION: "us-west-2",
        GRAPH_EXP_USING_PROXY_SERVER: true,
      },
      {
        ...notebook,
        environment: {
          ...notebook.environment,
          HOST: "127.0.0.1",
          PROXY_SERVER_ALLOWED_DB_ORIGINS: new Set([
            "https://neptune-cluster:8182",
          ]),
        },
      },
    ),
  },
  {
    name: "-e SERVICE_TYPE=neptune-graph with GRAPH_CONNECTION_URL",
    dockerEnv: {
      SERVICE_TYPE: "neptune-graph",
      GRAPH_CONNECTION_URL: clusterUrl,
    },
    // Neptune Analytics speaks openCypher, so it's the graph type when
    // GRAPH_TYPE is unset.
    expected: servingConnection(
      proxiedConnection({
        GRAPH_EXP_GRAPH_TYPE: "openCypher",
        GRAPH_EXP_SERVICE_TYPE: "neptune-graph",
      }),
    ),
  },
  ...(
    [
      ["TRUE", true],
      ["FALSE", false],
    ] as const
  ).map(([value, flag]): Deployment => ({
    name: `-e IAM=${value} with GRAPH_CONNECTION_URL`,
    dockerEnv: { GRAPH_CONNECTION_URL: clusterUrl, IAM: value },
    // The server reads IAM text in any letter case as the flag. Without
    // AWS_REGION, a true one also warns that nothing signs the queries.
    expected: served(https, {
      defaultConnection: {
        status: 200,
        body: proxiedConnection({ GRAPH_EXP_IAM: flag }),
      },
      warnings: flag ? [noRegionWarning("the environment")] : [],
    }),
  })),
  {
    name: "-e IAM=yes with GRAPH_CONNECTION_URL",
    dockerEnv: { GRAPH_CONNECTION_URL: clusterUrl, IAM: "yes" },
    // The server renders real JSON, so IAM text that isn't true or false
    // passes through as a string, with a warning that browsers ignore it.
    expected: served(https, {
      defaultConnection: {
        status: 200,
        body: proxiedConnection({ GRAPH_EXP_IAM: "yes" }),
      },
      warnings: [
        "IAM, set in the environment, must be true or false, so browsers ignore the Default Connection. Set IAM to true or false.",
      ],
    }),
  },
  ...[" true", "true\n"].map((value): Deployment => ({
    name: `-e IAM=${JSON.stringify(value)} with GRAPH_CONNECTION_URL`,
    dockerEnv: { GRAPH_CONNECTION_URL: clusterUrl, IAM: value },
    // The server trims the space or line break around IAM text, so it reads
    // as the flag.
    // Without AWS_REGION, it also warns that nothing signs the queries.
    expected: served(https, {
      defaultConnection: {
        status: 200,
        body: proxiedConnection({ GRAPH_EXP_IAM: true }),
      },
      warnings: [noRegionWarning("the environment")],
    }),
  })),
  {
    name: "-e GRAPH_TYPE=Gremlin with GRAPH_CONNECTION_URL",
    dockerEnv: { GRAPH_CONNECTION_URL: clusterUrl, GRAPH_TYPE: "Gremlin" },
    // The server passes the graph type through as given, with a warning that
    // browsers ignore a query language they don't know.
    expected: served(https, {
      defaultConnection: {
        status: 200,
        body: proxiedConnection({ GRAPH_EXP_GRAPH_TYPE: "Gremlin" }),
      },
      warnings: [
        "GRAPH_TYPE, set in the environment, must be gremlin, openCypher, or sparql, so browsers ignore the Default Connection.",
      ],
    }),
  },
  {
    name: "config.json IAM 1 with GRAPH_CONNECTION_URL",
    configJson: { GRAPH_CONNECTION_URL: clusterUrl, IAM: 1 },
    // The server reads config.json itself and refuses an IAM that isn't a
    // flag.
    expected: configJsonRefusal("IAM must be true or false."),
  },
  {
    name: 'config.json IAM "true" with GRAPH_CONNECTION_URL',
    configJson: { GRAPH_CONNECTION_URL: clusterUrl, IAM: "true" },
    // The server reads config.json's flag text in any letter case, so the
    // string reads as the boolean.
    // Without AWS_REGION, it also warns that nothing signs the queries.
    expected: served(https, {
      defaultConnection: {
        status: 200,
        body: proxiedConnection({ GRAPH_EXP_IAM: true }),
      },
      warnings: [noRegionWarning("config.json")],
    }),
  },
  {
    name: "config.json GRAPH_EXP_FETCH_REQUEST_TIMEOUT as the bare number 1e999 with GRAPH_CONNECTION_URL",
    configJson: `{ "GRAPH_CONNECTION_URL": "${clusterUrl}", "GRAPH_EXP_FETCH_REQUEST_TIMEOUT": 1e999 }`,
    // The server reads config.json itself, and JSON.parse reads 1e999 as
    // Infinity, which the timeout refuses.
    expected: configJsonRefusal(
      "GRAPH_EXP_FETCH_REQUEST_TIMEOUT must be a whole number of milliseconds from 1 to 86400000 (24 hours), without quotes.",
    ),
  },
  {
    name: "-e GRAPH_EXP_NODE_EXPANSION_LIMIT=-5 with GRAPH_CONNECTION_URL",
    dockerEnv: {
      GRAPH_CONNECTION_URL: clusterUrl,
      GRAPH_EXP_NODE_EXPANSION_LIMIT: "-5",
    },
    // The server builds the Default Connection itself and stops on a limit
    // that isn't a whole number greater than 0.
    expected: settingRefusal(
      "- GRAPH_EXP_NODE_EXPANSION_LIMIT must be a whole number greater than 0. It's set in the environment.",
    ),
  },
  {
    name: "a duplicated PROXY_SERVER_PORT in .env.local",
    existingEnvLocalFile: "PROXY_SERVER_PORT=8081\nPROXY_SERVER_PORT=8082\n",
    // dotenv keeps the last line.
    expected: served(https, {
      environment: { PROXY_SERVER_PORT: 8082 },
      listener: { protocol: "https", port: 8082 },
    }),
  },
  {
    name: "config.json with a byte-order mark",
    configJson: "﻿" + JSON.stringify({ PROXY_SERVER_HTTPS_CONNECTION: false }),
    // The server skips a byte-order mark before the JSON, so config.json turns
    // HTTPS off.
    expected: standardHttp,
  },
  {
    name: "config.json with a space before a key's colon",
    configJson: '{ "PROXY_SERVER_HTTPS_CONNECTION" : false }',
    // The server parses config.json as JSON, where the space doesn't matter,
    // so HTTPS is off. Earlier versions' grep missed the key and served TLS.
    expected: standardHttp,
  },
  {
    name: "an empty config.json",
    configJson: "",
    // The server reads config.json itself, as plain JSON, so an empty file
    // stops it.
    expected: configJsonNotJson(),
  },
  {
    name: "a config.json holding only a comment",
    configJson: "// nothing yet\n",
    // The server reads config.json itself, as plain JSON, so a comment stops
    // it.
    expected: configJsonNotJson(),
  },
  {
    name: "a config.json that isn't JSON",
    configJson: '{ "PROXY_SERVER_HTTPS_CONNECTION": false',
    // The server reads config.json itself, as plain JSON, so the missing
    // brace stops it.
    expected: configJsonNotJson(),
  },
  {
    name: "config.json setting PROXY_SERVER_HTTPS_CONNECTION twice",
    configJson: `{
  "PROXY_SERVER_HTTPS_CONNECTION": false,
  "PROXY_SERVER_HTTPS_CONNECTION": true
}
`,
    // JSON.parse keeps the last value, true, so HOST generates the
    // certificate. Earlier versions joined both values and refused.
    expected: standardTls,
  },
  {
    name: "the #2504 .env with blank and whitespace-only lines between the block's keys",
    existingEnvFile:
      "PROXY_SERVER_HTTPS_CONNECTION=false\n" +
      "NEPTUNE_NOTEBOOK=false\n\n\n  \nPROXY_SERVER_HTTPS_CONNECTION=true\n\t\nGRAPH_EXP_HTTPS_CONNECTION=true\n",
    // The server ignores the block, whose blank lines hold whitespace, so the
    // operator's "false" takes effect and it serves HTTP. Earlier versions
    // read the block's "true".
    expected: served(http, { warnings: [ignoredLines("2-8")] }),
  },
  {
    name: "a tidied .env from an HTTP container started without -e, with HOST",
    existingEnvFile: withoutBlankLines(
      legacyStartupBlock(httpContainerBlock).repeat(2),
    ),
    // The server ignores the tidied blocks, so HTTPS defaults to on, and HOST
    // generates the certificate.
    expected: served(https, { warnings: [ignoredLines("1-6")] }),
  },
  {
    name: "-e GRAPH_EXP_HTTPS_CONNECTION= with config.json GRAPH_EXP_HTTPS_CONNECTION false",
    dockerEnv: { GRAPH_EXP_HTTPS_CONNECTION: "" },
    configJson: { GRAPH_EXP_HTTPS_CONNECTION: false },
    // Nothing reads the legacy key, so HTTPS defaults to on.
    expected: standardTls,
  },
  {
    name: "-e HOST with HOST=graph.example.com in .env.local",
    existingEnvLocalFile: "HOST=graph.example.com\n",
    // The environment's HOST wins over .env.local's.
    expected: standardTls,
  },
  {
    name: "HOST=graph.example.com in .env.local, without -e HOST",
    host: false,
    existingEnvLocalFile: "HOST=graph.example.com\n",
    // HOST from .env.local names the generated certificate.
    expected: served(https, { environment: { HOST: "graph.example.com" } }),
  },
  {
    name: "HOST in config.json and .env, without -e HOST",
    host: false,
    configJson: { HOST: "config.example.com" },
    existingEnvFile: { HOST: "dotenv.example.com" },
    // config.json comes before .env, so its HOST names the certificate.
    expected: served(https, { environment: { HOST: "config.example.com" } }),
  },
  {
    name: "-e NEPTUNE_NOTEBOOK=true with PROXY_SERVER_HTTPS_CONNECTION=true in .env",
    dockerEnv: { NEPTUNE_NOTEBOOK: "true" },
    existingEnvFile: { PROXY_SERVER_HTTPS_CONNECTION: "true" },
    // The preset meets .env's HTTPS true, so the server refuses and names the
    // file.
    expected: notebookConflict(".env"),
  },
  {
    name: "-e NEPTUNE_NOTEBOOK=true with LOG_STYLE=default in .env",
    dockerEnv: { NEPTUNE_NOTEBOOK: "true" },
    existingEnvFile: { LOG_STYLE: "default" },
    // The preset fills only unset settings, so .env's log style applies.
    expected: served(notebook, { environment: { LOG_STYLE: "default" } }),
  },
  {
    name: "a notebook block with its port changed to 8080, started with -e NEPTUNE_NOTEBOOK=true",
    dockerEnv: { NEPTUNE_NOTEBOOK: "true" },
    existingEnvFile: legacyStartupBlock({
      ...notebookContainerBlock,
      port: "PROXY_SERVER_PORT",
    }).replace("PROXY_SERVER_PORT=9250", "PROXY_SERVER_PORT=8080"),
    // An edited block is the operator's own lines, so its port applies. Its
    // NEPTUNE_NOTEBOOK line repeats the environment's, so it draws no warning.
    expected: served(notebook, {
      environment: { PROXY_SERVER_PORT: 8080 },
      listener: { protocol: "http", port: 8080 },
    }),
  },
  {
    name: "a notebook block with the 3.3.0 port line and GRAPH_EXP_HTTPS_CONNECTION changed to true",
    existingEnvFile: legacyStartupBlock({
      ...notebookContainerBlock,
      port: "PROXY_SERVER_HTTP_PORT",
      graphExpHttps: "true",
    }),
    // The script always wrote false there under the preset, so the block is
    // the operator's own lines: HTTP on its port with its log style. Its
    // NEPTUNE_NOTEBOOK line draws a warning, since only the environment sets it.
    expected: served(http, {
      environment: { PROXY_SERVER_HTTP_PORT: 9250, LOG_STYLE: "cloudwatch" },
      listener: { protocol: "http", port: 9250 },
      warnings: [ignoredNotebook(".env"), deprecated("PROXY_SERVER_HTTP_PORT")],
    }),
  },
  {
    name: "an HTTP block missing its GRAPH_EXP_HTTPS_CONNECTION line",
    existingEnvFile:
      "\nNEPTUNE_NOTEBOOK=false\n\nPROXY_SERVER_HTTPS_CONNECTION=false\n",
    // An edited block is the operator's own lines, so its HTTPS off applies.
    expected: standardHttp,
  },
  {
    name: "an HTTP block with LOG_LEVEL=debug added after its first line",
    existingEnvFile:
      "\nNEPTUNE_NOTEBOOK=false\nLOG_LEVEL=debug\n\nPROXY_SERVER_HTTPS_CONNECTION=false\n\nGRAPH_EXP_HTTPS_CONNECTION=true\n",
    // An edited block is the operator's own lines, so all of them apply.
    expected: served(http, { environment: { LOG_LEVEL: "debug" } }),
  },
];
