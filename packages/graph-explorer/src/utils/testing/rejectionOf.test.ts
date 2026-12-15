import { describe, expect, it } from "vite-plus/test";

import { rejectionOf } from "./rejectionOf";

describe("rejectionOf", () => {
  it("returns the error a promise rejects with", async () => {
    const error = new TypeError("boom");

    await expect(rejectionOf(Promise.reject(error), TypeError)).resolves.toBe(
      error,
    );
  });

  it("fails when the promise rejects with another error type", async () => {
    const error = new Error("boom");

    await expect(
      rejectionOf(Promise.reject(error), TypeError),
    ).rejects.toStrictEqual(
      new Error("Expected a rejection with TypeError", { cause: error }),
    );
  });

  it("fails when the promise resolves", async () => {
    await expect(
      rejectionOf(Promise.resolve("value"), TypeError),
    ).rejects.toStrictEqual(
      new Error("Expected a rejection with TypeError, not a result"),
    );
  });
});
