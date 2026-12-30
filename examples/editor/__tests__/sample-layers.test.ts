import { describe, expect, it } from "vitest";
import { parseLayerRoles } from "@ikijs/editor";
import { DEFAULT_LAYER_NAMES, SAMPLE_LAYER_NAMES } from "../src/sample-layers";

describe("the bundled layer sets", () => {
  // The globs in sample-layers.ts match nothing, silently, if the corpus
  // character one points at is moved or renamed.
  it.each([
    ["default", DEFAULT_LAYER_NAMES],
    ["sample", SAMPLE_LAYER_NAMES],
  ])(
    "%s: a layer set the auto-rig takes, every name a role, the required ones present",
    (_, names) => {
      expect(names.length).toBeGreaterThan(0);
      // Throws on an unknown or doubled role, a missing required one, or a
      // mouth set it cannot rig.
      expect(() => parseLayerRoles([...names])).not.toThrow();
    },
  );
});
