import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseIkiModel } from "@ikijs/format";

// Stella is a copied file no script regenerates, so a format change that
// rejects her would otherwise show only as the page falling back to the vector
// sample.
describe("playground's starting model", () => {
  it("is a valid .iki model", () => {
    const raw: unknown = JSON.parse(
      readFileSync(new URL("../public/stella.iki", import.meta.url), "utf8"),
    );
    expect(() => parseIkiModel(raw)).not.toThrow();
  });
});
