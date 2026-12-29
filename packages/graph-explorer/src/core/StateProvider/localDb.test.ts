// @vitest-environment happy-dom

import {
  createRandomDate,
  createRandomInteger,
  createRandomName,
} from "@shared/utils/testing";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  test,
  vi,
} from "vite-plus/test";
import { z } from "zod";

import type { SavedConnection } from "@/connections";

import { toJsonFileData } from "@/utils/fileData";
import {
  createRandomSavedConnection,
  createRandomSchema,
} from "@/utils/testing";

import type { SchemaStorageModel } from "./schema";

import {
  addRestoredPrefix,
  createBackupData,
  hasRestoredPrefix,
  type LocalDb,
  readBackupDataFromFile,
  removePrefixFromRestoredEntries,
  removeRestoredPrefix,
  renameEntry,
  restoreBackup,
} from "./localDb";
import { serializeData } from "./serializeData";

describe("exportFromLocalForage", () => {
  let timestamp: Date;
  let appVersion: string;

  beforeEach(() => {
    // tell vitest we use mocked time
    vi.useFakeTimers();

    // set the system time to a random Date
    timestamp = createRandomDate();
    vi.setSystemTime(timestamp);

    // set a random app version
    appVersion = `${createRandomInteger()}.${createRandomInteger()}.${createRandomInteger()}`;
    vi.stubGlobal("__GRAPH_EXP_VERSION__", appVersion);
  });

  afterEach(() => {
    // restoring date after each test run
    vi.useRealTimers();
  });

  it("should return empty envelope when no data to backup", async () => {
    const localForage = createFakeLocalDb();
    const result = await createBackupData(localForage);

    expect(result).toEqual({
      backupSource: "Graph Explorer",
      backupSourceVersion: appVersion,
      backupTimestamp: timestamp,
      backupVersion: "1.0",
      data: {},
    });
  });

  it("should return envelope with data", async () => {
    const localDb = createFakeLocalDb();

    // set up data
    const config = createRandomSavedConnection();
    const schema = createRandomSchema();
    const configMap = new Map([[config.id, config]]);
    const schemaMap = new Map([[config.id, schema]]);

    // add to storage
    await localDb.setItem("schema", schemaMap);
    await localDb.setItem("configuration", configMap);
    await localDb.setItem("active-configuration", config.id);

    // perform backup
    const result = await createBackupData(localDb);

    expect(result).toEqual({
      backupSource: "Graph Explorer",
      backupSourceVersion: appVersion,
      backupTimestamp: timestamp,
      backupVersion: "1.0",
      data: {
        "active-configuration": config.id,
        configuration: configMap,
        schema: schemaMap,
      },
    });
  });

  it("should be able to restore", async () => {
    const localDb = createFakeLocalDb();

    // set up data
    const config = createRandomSavedConnection();
    const schema = createRandomSchema();
    const configMap = new Map([[config.id, config]]);
    const schemaMap = new Map([[config.id, schema]]);

    // add to storage
    await localDb.setItem("schema", schemaMap);
    await localDb.setItem("configuration", configMap);
    await localDb.setItem("active-configuration", config.id);

    // perform backup
    const backupBefore = await createBackupData(localDb);
    const serialized = serializeData(backupBefore);
    const blob = toJsonFileData(serialized);

    // perform restore
    const backupData = await readBackupDataFromFile(blob);
    await restoreBackup(backupData, localDb);

    // Verify
    const backupAfter = await createBackupData(localDb);
    expect(backupBefore).toEqual(backupAfter);
  });

  it("should be able to restore when previous restore goes wrong", async () => {
    const localDb = createFakeLocalDb();

    // set up data
    const config = createRandomSavedConnection();
    const schema = createRandomSchema();
    const configMap = new Map([[config.id, config]]);
    const schemaMap = new Map([[config.id, schema]]);

    // add to storage
    await localDb.setItem("schema", schemaMap);
    await localDb.setItem("configuration", configMap);
    await localDb.setItem("active-configuration", config.id);
    await localDb.setItem(addRestoredPrefix("schema"), schemaMap);
    await localDb.setItem(addRestoredPrefix("configuration"), configMap);
    await localDb.setItem(addRestoredPrefix("active-configuration"), config.id);

    // perform backup
    const originalBackupData = await createBackupData(localDb);
    const serialized = serializeData(originalBackupData);
    const blob = toJsonFileData(serialized);

    // perform restore
    const backupData = await readBackupDataFromFile(blob);
    await restoreBackup(backupData, localDb);

    // Verify
    const keys = await localDb.keys();
    expect(keys).toEqual(
      expect.not.arrayContaining([
        addRestoredPrefix("schema"),
        addRestoredPrefix("configuration"),
        addRestoredPrefix("active-configuration"),
      ]),
    );
  });

  it("should not restore the query logging setting", async () => {
    const localDb = createFakeLocalDb();
    const config = createRandomSavedConnection();
    const configMap = new Map([[config.id, config]]);
    await localDb.setItem("configuration", configMap);
    await localDb.setItem("allowLoggingDbQuery", true);

    const backup = await createBackupData(localDb);
    const blob = toJsonFileData(serializeData(backup));
    const backupData = await readBackupDataFromFile(blob);
    expect(backupData.data.allowLoggingDbQuery).toBe(true);

    await restoreBackup(backupData, localDb);

    expect(await localDb.getItem("allowLoggingDbQuery")).toBeUndefined();
    expect(await localDb.keys()).not.toContain("allowLoggingDbQuery");
    expect(await localDb.getItem("configuration")).toEqual(configMap);
  });

  it("should turn off query logging when the backup does not contain it", async () => {
    const sourceDb = createFakeLocalDb();
    const config = createRandomSavedConnection();
    await sourceDb.setItem("configuration", new Map([[config.id, config]]));
    const backup = await createBackupData(sourceDb);
    const blob = toJsonFileData(serializeData(backup));
    const backupData = await readBackupDataFromFile(blob);

    const localDb = createFakeLocalDb();
    await localDb.setItem("allowLoggingDbQuery", true);

    await restoreBackup(backupData, localDb);

    expect(await localDb.getItem("allowLoggingDbQuery")).toBeUndefined();
  });

  it("should fail restore when not backup data", async () => {
    // set up data
    const config = createRandomSavedConnection();
    const schema = createRandomSchema();
    const configMap = new Map([[config.id, config]]);
    const schemaMap = new Map([[config.id, schema]]);

    // No backup envelope
    const backupBefore = {
      schema: schemaMap,
      configuration: configMap,
      "active-configuration": config.id,
    };
    const serialized = serializeData(backupBefore);
    const blob = toJsonFileData(serialized);

    const error = await readBackupDataFromFile(blob).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(z.ZodError);
    expect(z.prettifyError(error as z.ZodError)).toMatchInlineSnapshot(`
      "✖ Invalid input: expected string, received undefined
        → at backupSource
      ✖ Invalid input: expected string, received undefined
        → at backupSourceVersion
      ✖ Invalid input: expected string, received undefined
        → at backupVersion
      ✖ Invalid input: expected date, received Date
        → at backupTimestamp
      ✖ Invalid input: expected record, received undefined
        → at data"
    `);
  });
});

/**
 * BACKWARD COMPATIBILITY — PERSISTED DATA
 *
 * The full backup/restore flow snapshots every localforage key verbatim and
 * restores it without merging or reshaping. A backup taken from an older
 * install may contain a `configuration` entry whose `SavedConnection` carries
 * a stray `schema` field (the legacy in-memory schema leg that no released
 * writer populates but that may exist in stale IndexedDB blobs).
 *
 * This pins that such a backup round-trips losslessly: the extra field is
 * carried through untouched and restore succeeds. It guards against a refactor
 * that drops `SavedConnection.schema` introducing strict parsing that would
 * reject or mangle a legacy backup.
 *
 * DO NOT delete or weaken this test without confirming that legacy backups are
 * no longer a concern.
 */
describe("backward compatibility: legacy schema field on stored configuration", () => {
  let appVersion: string;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(createRandomDate());
    appVersion = `${createRandomInteger()}.${createRandomInteger()}.${createRandomInteger()}`;
    vi.stubGlobal("__GRAPH_EXP_VERSION__", appVersion);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("round-trips a configuration entry carrying a legacy embedded schema", async () => {
    const localDb = createFakeLocalDb();

    // A stored config in the legacy shape: the schema is duplicated onto the
    // SavedConnection itself. The current type no longer declares `schema`, so
    // we cast to attach it — simulating a stale IndexedDB blob written by an
    // older version.
    const config = createRandomSavedConnection();
    const schema = createRandomSchema();
    const legacyConfig = { ...config, schema } as SavedConnection & {
      schema: SchemaStorageModel;
    };

    const configMap = new Map([[config.id, legacyConfig]]);
    const schemaMap = new Map([[config.id, schema]]);

    await localDb.setItem("schema", schemaMap);
    await localDb.setItem("configuration", configMap);
    await localDb.setItem("active-configuration", config.id);

    // Backup -> serialize -> file -> parse -> restore
    const backupBefore = await createBackupData(localDb);
    const blob = toJsonFileData(serializeData(backupBefore));
    const backupData = await readBackupDataFromFile(blob);
    await restoreBackup(backupData, localDb);

    // The restored configuration must still carry the stray schema field,
    // untouched, alongside an intact connection.
    const restoredConfigMap =
      await localDb.getItem<typeof configMap>("configuration");
    const restoredConfig = restoredConfigMap?.get(config.id);
    expect(restoredConfig?.schema).toEqual(schema);
    expect(restoredConfig?.connection).toEqual(config.connection);

    // And the whole snapshot round-trips with no loss.
    const backupAfter = await createBackupData(localDb);
    expect(backupBefore).toEqual(backupAfter);
  });
});

test("Rename key", async () => {
  const localDb = createFakeLocalDb();
  const oldKey = createRandomName("OldKey");
  const newKey = createRandomName("NewKey");
  const value = createRandomName("Value");
  await localDb.setItem(oldKey, value);

  await renameEntry(oldKey, newKey, localDb);

  expect(await localDb.getItem(newKey)).toBe(value);
  expect(await localDb.getItem(oldKey)).toBeUndefined();
});

test("Add restored prefix", () => {
  const key = createRandomName("Key");
  expect(addRestoredPrefix(key)).toEqual(`RESTORED-ENTRY-${key}`);

  const resultWithoutPrefix = createRandomName("Key");
  expect(hasRestoredPrefix(resultWithoutPrefix)).toBeFalsy();
});

test("Has restored prefix", () => {
  const resultWithPrefix = addRestoredPrefix(createRandomName("Key"));
  expect(hasRestoredPrefix(resultWithPrefix)).toBeTruthy();

  const resultWithoutPrefix = createRandomName("Key");
  expect(hasRestoredPrefix(resultWithoutPrefix)).toBeFalsy();
});

test("Remove restored prefix", () => {
  const key = createRandomName("Key");
  const keyWithPrefix = addRestoredPrefix(key);
  const result = removeRestoredPrefix(keyWithPrefix);

  expect(result).toEqual(key);
  expect(keyWithPrefix).not.toEqual(key);
  expect(result).not.toEqual(keyWithPrefix);
});

test("Remove prefix from restored entries", async () => {
  const localDb = createFakeLocalDb([
    [createRandomName("Key"), createRandomName("Value")],
    [createRandomName("Key"), createRandomName("Value")],
    [
      `${addRestoredPrefix(createRandomName("Key"))}`,
      createRandomName("Value"),
    ],
    [
      `${addRestoredPrefix(createRandomName("Key"))}`,
      createRandomName("Value"),
    ],
  ]);

  await removePrefixFromRestoredEntries(localDb);

  const keys = await localDb.keys();
  expect(keys.filter(hasRestoredPrefix)).toHaveLength(0);
  expect(keys).toHaveLength(4);
});

/** Fake database using a map as the data source. */
function createFakeLocalDb(
  initialState?: Iterable<readonly [string, unknown]> | null,
): LocalDb {
  const map = new Map<string, unknown>(initialState);

  return {
    // oxlint-disable-next-line @typescript-eslint/require-await -- the fake must return Promises to match the LocalDb interface
    async getItem<T>(key: string) {
      return map.get(key) as T;
    },
    // oxlint-disable-next-line @typescript-eslint/require-await -- the fake must return Promises to match the LocalDb interface
    async setItem<T>(key: string, value: T) {
      map.set(key, value);
      return value;
    },
    // oxlint-disable-next-line @typescript-eslint/require-await -- the fake must return Promises to match the LocalDb interface
    async removeItem(key) {
      map.delete(key);
    },
    // oxlint-disable-next-line @typescript-eslint/require-await -- the fake must return Promises to match the LocalDb interface
    async clear() {
      map.clear();
    },
    // oxlint-disable-next-line @typescript-eslint/require-await -- the fake must return Promises to match the LocalDb interface
    async keys() {
      return [...map.keys()];
    },
  };
}
