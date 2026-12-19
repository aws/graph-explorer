import { describe, expect, it } from "vite-plus/test";

import { stripCommonIndent } from "@/utils";
import { LABELS } from "@/utils/constants";

import type { TabularColumnInstance } from "../../helpers/tableInstanceToTabularInstance";

import { transformToCsv } from "./transformToCsv";

describe("transformToCsv", () => {
  it("should transform empty data to empty csv", () => {
    const result = transformToCsv([], []);
    expect(result).toBe("");
  });

  it("should transform data to csv", () => {
    const result = transformToCsv(
      [
        {
          id: "1",
          name: "test",
          age: 10,
          gender: "male",
        },
      ],
      [
        createColumn("id"),
        createColumn("name"),
        createColumn("age"),
        createColumn("gender"),
      ],
    );
    expect(csv(result)).toEqual(
      csv(`
        id,name,age,gender
        1,test,10,male
      `),
    );
  });

  it("should handle data with commas", () => {
    const result = transformToCsv(
      [
        {
          name: "LastName, FirstName",
          age: 10,
        },
      ],
      [createColumn("name"), createColumn("age")],
    );
    expect(csv(result)).toEqual(
      csv(`
        name,age
        "LastName, FirstName",10
      `),
    );
  });

  it("should transform data to csv and only include provided columns", () => {
    const result = transformToCsv(
      [
        {
          id: "1",
          name: "test",
          age: 10,
          gender: "male",
        },
      ],
      [createColumn("name"), createColumn("age")],
    );
    expect(csv(result)).toEqual(
      csv(`
        name,age
        test,10
      `),
    );
  });

  it("should ignore missing properties in data", () => {
    const result = transformToCsv(
      [
        {
          id: "1",
          name: "test",
          age: 10,
          gender: "male",
        },
        {
          id: "2",
          name: "other test",
          gender: "female",
        },
      ],
      [
        createColumn("id"),
        createColumn("name"),
        createColumn("age"),
        createColumn("gender"),
      ],
    );
    expect(csv(result)).toEqual(
      csv(`
        id,name,age,gender
        1,test,10,male
        2,other test,,female
      `),
    );
  });

  it("should transform data to csv with data that contains 'original' property", () => {
    const result = transformToCsv(
      [
        {
          id: "1",
          name: "test",
          age: 10,
          gender: "male",
          original: {
            idButDifferent: "1",
            nameButDifferent: "test",
            ageButDifferent: 10,
            genderButDifferent: "male",
          },
        },
      ],
      [
        createColumn("id"),
        createColumn("name"),
        createColumn("age"),
        createColumn("gender"),
      ],
    );
    expect(csv(result)).toEqual(
      csv(`
        id,name,age,gender
        1,test,10,male
      `),
    );
  });

  it("should handle function accessors", () => {
    const result = transformToCsv(
      [
        {
          id: "1",
          name: "test",
          age: 10,
        },
      ],
      [
        createColumn("id"),
        createColumnWithFunction("fullName", row => `${row.name} (${row.id})`),
        createColumn("age"),
      ],
    );
    expect(csv(result)).toEqual(
      csv(`
        id,fullName,age
        1,test (1),10
      `),
    );
  });

  it("should handle mixed string and function accessors", () => {
    const result = transformToCsv(
      [
        {
          id: "1",
          name: "test",
          age: 10,
          gender: "male",
        },
      ],
      [
        createColumn("id"),
        createColumn("name"),
        createColumnWithFunction("ageGroup", row =>
          row.age >= 18 ? "adult" : "minor",
        ),
        createColumn("gender"),
      ],
    );
    expect(csv(result)).toEqual(
      csv(`
        id,name,ageGroup,gender
        1,test,minor,male
      `),
    );
  });

  it("should handle function accessors that return null or undefined", () => {
    const result = transformToCsv(
      [
        {
          id: "1",
          name: "test",
          age: 10,
        },
      ],
      [
        createColumn("id"),
        createColumn("name"),
        createColumnWithFunction("optional", () => null),
        createColumnWithFunction("optional2", () => undefined),
        createColumn("age"),
      ],
    );
    expect(csv(result)).toEqual(
      csv(`
        id,name,optional,optional2,age
        1,test,,,10
      `),
    );
  });

  it("should handle columns with null accessor", () => {
    const result = transformToCsv(
      [
        {
          id: "1",
          name: "test",
        },
      ],
      [
        createColumn("id"),
        createColumnWithAccessor("name", null),
        createColumn("name"),
      ],
    );
    expect(csv(result)).toEqual(
      csv(`
        id,name,name
        1,,test
      `),
    );
  });

  it("should export placeholder values as empty cells", () => {
    const result = transformToCsv(
      [
        {
          name: LABELS.MISSING_VALUE,
        },
      ],
      [createColumn("name")],
    );
    expect(csv(result)).toEqual(
      csv(`
        name
        
      `),
    );
  });

  it("should export MISSING_TYPE as empty cell with string accessor", () => {
    const result = transformToCsv(
      [
        {
          type: LABELS.MISSING_TYPE,
          name: "test",
        },
      ],
      [createColumn("type"), createColumn("name")],
    );
    expect(csv(result)).toEqual(
      csv(`
        type,name
        ,test
      `),
    );
  });

  it("should export EMPTY_VALUE as empty cell with string accessor", () => {
    const result = transformToCsv(
      [
        {
          description: LABELS.EMPTY_VALUE,
          name: "test",
        },
      ],
      [createColumn("description"), createColumn("name")],
    );
    expect(csv(result)).toEqual(
      csv(`
        description,name
        ,test
      `),
    );
  });

  it("should export all placeholder constants as empty cells in same row", () => {
    const result = transformToCsv(
      [
        {
          type: LABELS.MISSING_TYPE,
          value: LABELS.MISSING_VALUE,
          description: LABELS.EMPTY_VALUE,
          name: "test",
        },
      ],
      [
        createColumn("type"),
        createColumn("value"),
        createColumn("description"),
        createColumn("name"),
      ],
    );
    expect(csv(result)).toEqual(
      csv(`
        type,value,description,name
        ,,,test
      `),
    );
  });

  it("should export MISSING_VALUE as empty cell when returned by function accessor", () => {
    const result = transformToCsv(
      [
        {
          id: "1",
          name: "test",
        },
      ],
      [
        createColumn("id"),
        createColumnWithFunction("computed", () => LABELS.MISSING_VALUE),
        createColumn("name"),
      ],
    );
    expect(csv(result)).toEqual(
      csv(`
        id,computed,name
        1,,test
      `),
    );
  });

  it("should export MISSING_TYPE as empty cell when returned by function accessor", () => {
    const result = transformToCsv(
      [
        {
          id: "1",
          name: "test",
        },
      ],
      [
        createColumn("id"),
        createColumnWithFunction("computed", () => LABELS.MISSING_TYPE),
        createColumn("name"),
      ],
    );
    expect(csv(result)).toEqual(
      csv(`
        id,computed,name
        1,,test
      `),
    );
  });

  it("should export EMPTY_VALUE as empty cell when returned by function accessor", () => {
    const result = transformToCsv(
      [
        {
          id: "1",
          name: "test",
        },
      ],
      [
        createColumn("id"),
        createColumnWithFunction("computed", () => LABELS.EMPTY_VALUE),
        createColumn("name"),
      ],
    );
    expect(csv(result)).toEqual(
      csv(`
        id,computed,name
        1,,test
      `),
    );
  });

  it("should handle mixed placeholder values from string and function accessors", () => {
    const result = transformToCsv(
      [
        {
          id: "1",
          type: LABELS.MISSING_TYPE,
          name: "test",
        },
      ],
      [
        createColumn("id"),
        createColumn("type"),
        createColumnWithFunction("computed", () => LABELS.MISSING_VALUE),
        createColumn("name"),
      ],
    );
    expect(csv(result)).toEqual(
      csv(`
        id,type,computed,name
        1,,,test
      `),
    );
  });

  it("should handle multiple rows with placeholder values", () => {
    const result = transformToCsv(
      [
        {
          id: "1",
          type: LABELS.MISSING_TYPE,
          name: "first",
        },
        {
          id: "2",
          type: "Person",
          name: LABELS.MISSING_VALUE,
        },
        {
          id: "3",
          type: "Company",
          name: LABELS.EMPTY_VALUE,
        },
      ],
      [createColumn("id"), createColumn("type"), createColumn("name")],
    );
    expect(csv(result)).toEqual(
      csv(`
        id,type,name
        1,,first
        2,Person,
        3,Company,
      `),
    );
  });
});

function createColumn<T extends object>(
  key: keyof T,
): TabularColumnInstance<T> {
  return {
    instance: {
      id: key,
    },
    definition: {
      accessor: key,
    },
  } as TabularColumnInstance<T>;
}

function createColumnWithFunction<T extends object>(
  id: string,
  accessor: (row: T) => unknown,
): TabularColumnInstance<T> {
  return {
    instance: {
      id,
    },
    definition: {
      accessor,
    },
  } as TabularColumnInstance<T>;
}

function createColumnWithAccessor<T extends object>(
  id: string,
  accessor: string | ((row: T) => unknown) | null,
): TabularColumnInstance<T> {
  return {
    instance: {
      id,
    },
    definition: {
      accessor,
    },
  } as TabularColumnInstance<T>;
}

/** Removes leading space evenly across all lines, removes empty lines, and normalizes line endings. */
function csv(value: string) {
  return stripCommonIndent(value)
    .replace(/^\s*\n/gm, "")
    .replace(/\r\n|\r|\n/g, "\n");
}
