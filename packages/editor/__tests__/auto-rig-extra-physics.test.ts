import { describe, expect, it } from "vitest";
import type { IkiModel, IkiPhysics } from "@ikijs/format";
import { checkPhysics } from "@ikijs/engine";
import { ExtraPhysicsError, generateIkiFromLayerSet } from "../src";
import type { GenerateOptions } from "../src/auto-rig/types";
import { CANVAS, character } from "./helpers/character";

const bust = character();
const hairless = character({ hair: false });

const rigOf = (
  set: ReturnType<typeof character>,
  extra: Partial<GenerateOptions> = {},
): IkiModel =>
  generateIkiFromLayerSet(set.layers, CANVAS, { ...set.options, ...extra });

const rig = (extra: Partial<GenerateOptions> = {}) => rigOf(bust, extra);
const rigHairless = (extra: Partial<GenerateOptions> = {}) =>
  rigOf(hairless, extra);

const param = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  name: id,
  min: -1,
  max: 1,
  default: 0,
  ...extra,
});
const lift = param("ParamLift");

const spring = (extra: Record<string, unknown> = {}): IkiPhysics =>
  ({
    id: "liftLag",
    inputs: [{ parameter: "ParamAngleX", weight: 1, mode: "lag" }],
    output: { parameter: "ParamLift", scale: 1 },
    mass: 1,
    stiffness: 34,
    damping: 3.6,
    ...extra,
  }) as IkiPhysics;

const withSprings = (
  list: unknown,
  parameters: unknown[] = [lift],
  set = rig,
) => set({ extraParameters: parameters as never, extraPhysics: list as never });

/** The refusal's message, asserting its class and that it starts with `path`. */
const refused = (
  list: unknown,
  path: string,
  parameters: unknown[] = [lift],
  set = rig,
): string => {
  try {
    withSprings(list, parameters, set);
  } catch (e) {
    expect(e).toBeInstanceOf(ExtraPhysicsError);
    expect((e as Error).message.startsWith(path)).toBe(true);
    return (e as Error).message;
  }
  throw new Error("expected a refusal");
};

/** How many springs the rig brings of its own: the hair's. */
const OWN = rig().physics!.length;

describe("extraPhysics, emission", () => {
  it("appends a spring given with inputs after the rig's own, as given", () => {
    const plain = rig({ extraParameters: [lift] });
    expect(plain.physics).toHaveLength(OWN);
    const model = withSprings([spring()]);
    expect(model.physics).toHaveLength(OWN + 1);
    expect(model.physics!.slice(0, OWN)).toEqual(plain.physics);
    expect(model.physics![OWN]).toEqual(spring());
  });

  it("keeps `input` as given", () => {
    const one = spring({
      inputs: undefined,
      input: { parameter: "ParamAngleZ", weight: 0.5 },
    });
    const model = withSprings([one]);
    const last = model.physics![OWN];
    expect(last.input).toEqual({ parameter: "ParamAngleZ", weight: 0.5 });
    expect(last).not.toHaveProperty("inputs");
    expect(last.input).not.toHaveProperty("mode");
  });

  it("keeps list order", () => {
    const two = [
      spring({ id: "b" }),
      spring({ id: "a", output: { parameter: "ParamSway", scale: 2 } }),
    ];
    const model = withSprings(two, [lift, param("ParamSway")]);
    expect(model.physics!.slice(OWN).map((r) => r.id)).toEqual(["b", "a"]);
  });

  it("is byte-identical to the rig without the option when absent or empty", () => {
    const plain = JSON.stringify(rig());
    expect(JSON.stringify(rig({ extraPhysics: [] }))).toBe(plain);
    expect(JSON.stringify(rig({ extraPhysics: undefined }))).toBe(plain);
  });

  it("changes only parameters and physics with no bake", () => {
    const plain = rig({ extraParameters: [lift] });
    const model = withSprings([spring()]);
    const strip = ({ physics, ...rest }: IkiModel) => rest;
    expect(strip(model)).toEqual(strip(plain));
    expect(model.physics!.slice(0, OWN)).toEqual(plain.physics);
  });

  it("gives the caller's list alone on a set with no hair springs", () => {
    const model = withSprings([spring()], [lift], rigHairless);
    expect(model.physics).toEqual([spring()]);
  });

  it("omits physics on a hairless set given an empty list", () => {
    expect(rigHairless({ extraPhysics: [] }).physics).toBeUndefined();
  });
});

describe("extraPhysics, accepted", () => {
  it("takes an input on a rig parameter, on ParamAmbientSway and on a second declared parameter", () => {
    for (const parameter of [
      "ParamAngleX",
      "ParamBodyAngleX",
      "ParamAmbientSway",
      "ParamOther",
    ]) {
      const model = withSprings(
        [spring({ inputs: [{ parameter, weight: 1 }] })],
        [lift, param("ParamOther")],
      );
      expect(model.physics).toHaveLength(OWN + 1);
    }
  });

  it("takes several inputs of both modes", () => {
    const model = withSprings([
      spring({
        inputs: [
          { parameter: "ParamAngleX", weight: 1, mode: "lag" },
          { parameter: "ParamAngleZ", weight: 0.4, mode: "follow" },
          { parameter: "ParamAmbientSway", weight: 0.25 },
        ],
      }),
    ]);
    expect(model.physics![OWN].inputs).toHaveLength(3);
  });

  it("takes damping 0, a negative weight and a negative scale", () => {
    const model = withSprings([
      spring({
        damping: 0,
        inputs: [{ parameter: "ParamAngleX", weight: -1, mode: "lag" }],
        output: { parameter: "ParamLift", scale: -2 },
      }),
    ]);
    expect(model.physics![OWN].damping).toBe(0);
  });

  it("gives a model with the warp and the rig when its parameter is baked on hair_front", () => {
    const front = bust.layers.find((l) => l.role === "hair_front")!.bbox;
    const model = rig({
      extraParameters: [lift] as never,
      extraPhysics: [spring()],
      bakes: {
        targets: [
          {
            param: "ParamLift",
            parts: ["hair_front"],
            box: front,
            grid: { cols: 1, rows: 1 },
            stops: {
              "1": [
                [3, 0],
                [3, 0],
                [3, 0],
                [3, 0],
              ],
            },
          },
        ],
      },
    });
    expect(model.physics![OWN]).toEqual(spring());
    expect(JSON.stringify(model)).toContain("ParamLift");
    expect(
      model.parts.some((p) =>
        (p.warps ?? []).some((w) => JSON.stringify(w).includes("ParamLift")),
      ),
    ).toBe(true);
  });
});

describe("extraPhysics, refused by shape", () => {
  it("a non-array", () => {
    refused({}, "extraPhysics must be an array");
  });
  it("17 entries", () => {
    const many = Array.from({ length: 17 }, (_, i) => spring({ id: `s${i}` }));
    refused(many, "extraPhysics has 17 entries");
  });
  it("an entry that is not a plain object", () => {
    refused([null], "extraPhysics[0]");
    refused([[]], "extraPhysics[0]");
    refused(["x"], "extraPhysics[0]");
  });
  it("an unknown key on the entry, on an input and on output", () => {
    refused([spring({ extra: 1 })], "extraPhysics[0].extra");
    refused(
      [
        spring({
          inputs: [{ parameter: "ParamAngleX", weight: 1, extra: 1 }],
        }),
      ],
      "extraPhysics[0].inputs[0].extra",
    );
    refused(
      [
        spring({
          input: { parameter: "ParamAngleX", weight: 1, extra: 1 },
          inputs: undefined,
        }),
      ],
      "extraPhysics[0].input.extra",
    );
    refused(
      [spring({ output: { parameter: "ParamLift", scale: 1, extra: 1 } })],
      "extraPhysics[0].output.extra",
    );
  });
  it("both input and inputs, neither", () => {
    refused(
      [spring({ input: { parameter: "ParamAngleZ", weight: 1 } })],
      "extraPhysics[0]",
    );
    refused([spring({ inputs: undefined })], "extraPhysics[0]");
  });
  it("inputs empty or not an array", () => {
    refused([spring({ inputs: [] })], "extraPhysics[0].inputs");
    refused([spring({ inputs: {} })], "extraPhysics[0].inputs");
  });
  it("a hole in the list", () => {
    refused(new Array(1), "extraPhysics[0]");
    // eslint-disable-next-line no-sparse-arrays
    refused([spring({ id: "a" }), , spring({ id: "b" })], "extraPhysics[1]");
  });
  it("a hole in inputs", () => {
    refused([spring({ inputs: new Array(1) })], "extraPhysics[0].inputs[0]");
  });
  it("a mode that is neither follow nor lag", () => {
    refused(
      [
        spring({
          inputs: [{ parameter: "ParamAngleX", weight: 1, mode: "snap" }],
        }),
      ],
      "extraPhysics[0].inputs[0].mode",
    );
  });
});

describe("extraPhysics, refused by id and parameter", () => {
  it("an id that is not a plain identifier", () => {
    for (const id of ["", "1a", "a b", "a-b", 3]) {
      refused([spring({ id })], "extraPhysics[0].id");
    }
  });
  it("hairSway, hairTilt and hairBack, with or without hair", () => {
    for (const id of ["hairSway", "hairTilt", "hairBack"]) {
      refused([spring({ id })], "extraPhysics[0].id");
      refused([spring({ id })], "extraPhysics[0].id", [lift], rigHairless);
    }
  });
  it("a repeated id", () => {
    refused(
      [spring(), spring({ output: { parameter: "ParamSway", scale: 1 } })],
      "extraPhysics[1].id",
      [lift, param("ParamSway")],
    );
  });
  it("an input the model does not declare", () => {
    refused(
      [spring({ inputs: [{ parameter: "ParamAmbientSway", weight: 1 }] })],
      "extraPhysics[0].inputs[0].parameter",
      [lift],
      rigHairless,
    );
    refused(
      [spring({ inputs: [{ parameter: "ParamNope", weight: 1 }] })],
      "extraPhysics[0].inputs[0].parameter",
    );
    refused(
      [
        spring({
          inputs: undefined,
          input: { parameter: "ParamNope", weight: 1 },
        }),
      ],
      "extraPhysics[0].input.parameter",
    );
  });
  it("an input that is a rig spring's output", () => {
    refused(
      [spring({ inputs: [{ parameter: "ParamHairSwayX", weight: 1 }] })],
      "extraPhysics[0].inputs[0].parameter",
    );
  });
  it("an input that is an extraPhysics output, this entry's, an earlier one's or a later one's", () => {
    const own = spring({
      inputs: [{ parameter: "ParamLift", weight: 1 }],
    });
    refused([own], "extraPhysics[0].inputs[0].parameter");
    const sway = param("ParamSway");
    const a = spring({ id: "a" });
    const b = (parameter: string) =>
      spring({
        id: "b",
        inputs: [{ parameter, weight: 1 }],
        output: { parameter: "ParamSway", scale: 1 },
      });
    refused([a, b("ParamLift")], "extraPhysics[1].inputs[0].parameter", [
      lift,
      sway,
    ]);
    refused(
      [
        spring({ id: "a", inputs: [{ parameter: "ParamSway", weight: 1 }] }),
        b("ParamAngleX"),
      ],
      "extraPhysics[0].inputs[0].parameter",
      [lift, sway],
    );
  });
  it("a parameter twice in inputs", () => {
    refused(
      [
        spring({
          inputs: [
            { parameter: "ParamAngleX", weight: 1 },
            { parameter: "ParamAngleX", weight: 1, mode: "lag" },
          ],
        }),
      ],
      "extraPhysics[0].inputs[1].parameter",
    );
  });
  it("an output that is not an object", () => {
    refused([spring({ output: "ParamLift" })], "extraPhysics[0].output");
    refused([spring({ output: null })], "extraPhysics[0].output");
  });
  it("an output on a rig parameter, naming the spring when a rig spring drives it", () => {
    refused(
      [spring({ output: { parameter: "ParamAngleX", scale: 1 } })],
      "extraPhysics[0].output.parameter",
    );
    const m = refused(
      [spring({ output: { parameter: "ParamHairSwayX", scale: 1 } })],
      "extraPhysics[0].output.parameter",
    );
    expect(m).toContain("hairSway");
  });
  it("an output nothing declares, naming extraParameters", () => {
    const m = refused(
      [spring({ output: { parameter: "ParamNope", scale: 1 } })],
      "extraPhysics[0].output.parameter",
    );
    expect(m).toContain("extraParameters");
  });
  it("an output a second entry shares, naming the first", () => {
    const m = refused(
      [spring({ id: "a" }), spring({ id: "b" })],
      "extraPhysics[1].output.parameter",
    );
    expect(m).toContain("extraPhysics[0]");
  });
});

describe("extraPhysics, refused by number", () => {
  const bad = [Number.NaN, Number.POSITIVE_INFINITY, "1", null];
  it("a non-finite weight, scale, mass, stiffness and damping", () => {
    for (const v of bad) {
      refused(
        [spring({ inputs: [{ parameter: "ParamAngleX", weight: v }] })],
        "extraPhysics[0].inputs[0].weight",
      );
      refused(
        [spring({ output: { parameter: "ParamLift", scale: v } })],
        "extraPhysics[0].output.scale",
      );
      refused([spring({ mass: v })], "extraPhysics[0].mass");
      refused([spring({ stiffness: v })], "extraPhysics[0].stiffness");
      refused([spring({ damping: v })], "extraPhysics[0].damping");
    }
  });
  it("mass 0 and negative, stiffness 0, negative damping", () => {
    refused([spring({ mass: 0 })], "extraPhysics[0].mass");
    refused([spring({ mass: -1 })], "extraPhysics[0].mass");
    refused([spring({ stiffness: 0 })], "extraPhysics[0].stiffness");
    refused([spring({ damping: -0.1 })], "extraPhysics[0].damping");
  });
});

describe("extraPhysics, constants the 1/60 s step cannot hold", () => {
  // Held equal to the engine's own verdict (`physics-check.ts`, springStepRadius
  // and springWhy), which `checkPhysics` reads as `unstable` for them.
  const table: [number, number, number, "accepted" | "refused"][] = [
    [1, 34, 3.6, "accepted"],
    [1, 77, 7, "accepted"],
    [1, 34, 0, "accepted"],
    [1, 14399, 0, "accepted"],
    [1, 100, 119, "accepted"],
    [0.01, 34, 3.6, "refused"],
    [1, 100, 130, "refused"],
    [1, 20000, 0, "refused"],
    [1, 14400, 0, "refused"],
  ];
  it.each(table)(
    "mass %f stiffness %f damping %f is refused exactly when the engine reads it unstable",
    (mass, stiffness, damping, verdict) => {
      const rigSpring = spring({ mass, stiffness, damping });
      const base = rig({ extraParameters: [lift] });
      const report = checkPhysics({
        ...base,
        physics: [...base.physics!, rigSpring],
      });
      const target = report.targets.find((t) => t.rig.id === "liftLag")!;
      const why =
        target.kind === "unstable" &&
        /^(spring step map|spring on its undamped)/.test(target.why!)
          ? target.why!
          : undefined;
      expect(why === undefined ? "accepted" : "refused").toBe(verdict);
      if (why === undefined) {
        expect(() => withSprings([rigSpring])).not.toThrow();
      } else {
        const m = refused([rigSpring], "extraPhysics[0]: ");
        expect(m).toContain(why);
      }
    },
  );
});
