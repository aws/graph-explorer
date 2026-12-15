import { describe, expect, test } from "vite-plus/test";

import { nearestPageOption } from "./pageOptions";

describe("nearestPageOption", () => {
  test.each([10, 20, 50, 100])("keeps %d, which the table offers", pageSize => {
    expect(nearestPageOption(pageSize)).toBe(pageSize);
  });

  test.each([
    [101, 100],
    [1000, 100],
  ])("reads %d as the largest size, %d", (pageSize, expected) => {
    expect(nearestPageOption(pageSize)).toBe(expected);
  });

  test.each([
    [1, 10],
    [5, 10],
    [9, 10],
  ])("reads %d as the smallest size, %d", (pageSize, expected) => {
    expect(nearestPageOption(pageSize)).toBe(expected);
  });

  test.each([
    [12, 10],
    [18, 20],
    [30, 20],
    [40, 50],
    [51, 50],
    [60, 50],
    [80, 100],
  ])("reads %d as the nearer size, %d", (pageSize, expected) => {
    expect(nearestPageOption(pageSize)).toBe(expected);
  });

  test.each([
    [15, 20],
    [35, 50],
    [75, 100],
  ])(
    "reads %d, halfway between two sizes, as the larger, %d",
    (pageSize, expected) => {
      expect(nearestPageOption(pageSize)).toBe(expected);
    },
  );
});
