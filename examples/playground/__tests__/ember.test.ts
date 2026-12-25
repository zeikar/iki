import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { parseIkiModel } from "@ikijs/format";

// `pnpm corpus` rewrites the other models and not this one, so a format change
// that rejects her would show only as an error on the page.
it("Ember is a valid .iki model", () => {
  const raw: unknown = JSON.parse(
    readFileSync(new URL("../public/ember.iki", import.meta.url), "utf8"),
  );
  expect(() => parseIkiModel(raw)).not.toThrow();
});
