import { describe, expect, it } from "vitest";
import {
  ExtraParameterError,
  generateIkiFromLayerSet,
  type CustomPart,
  type GenerateOptions,
} from "../src";
import { CustomPartError } from "../src/auto-rig/types";
import { CANVAS, character } from "./helpers/character";
import { landVertices } from "./helpers/render-oracle";

const bust = character();

const rig = (extra: Partial<GenerateOptions> = {}) =>
  generateIkiFromLayerSet(bust.layers, CANVAS, { ...bust.options, ...extra });

const lift = (extra: Record<string, unknown> = {}) => ({
  id: "ParamLift",
  name: "Lift",
  min: -1,
  max: 1,
  default: 0,
  ...extra,
});

const refused = (input: unknown): string => {
  try {
    rig({ extraParameters: input as never });
  } catch (e) {
    expect(e).toBeInstanceOf(ExtraParameterError);
    return (e as Error).message;
  }
  throw new Error("expected a refusal");
};

describe("extraParameters, accepted", () => {
  it("appends the declared parameters to the model's list, in order", () => {
    const plain = rig();
    const list = [
      lift(),
      { id: "ParamSway", name: "Sway", min: 0, max: 2, default: 1 },
    ];
    const model = rig({ extraParameters: list });
    expect(model.parameters.slice(0, plain.parameters.length)).toEqual(
      plain.parameters,
    );
    expect(model.parameters.slice(plain.parameters.length)).toEqual(list);
  });

  it("is byte-identical to the rig without the option when absent or empty", () => {
    const plain = JSON.stringify(rig());
    expect(JSON.stringify(rig({ extraParameters: [] }))).toBe(plain);
    expect(JSON.stringify(rig({ extraParameters: undefined }))).toBe(plain);
  });

  it("changes nothing but the parameter list when no bake uses it", () => {
    const { parameters: a, ...plain } = rig();
    const { parameters: b, ...withList } = rig({ extraParameters: [lift()] });
    expect(b).toHaveLength(a.length + 1);
    expect(withList).toEqual(plain);
  });
});

describe("extraParameters, refused", () => {
  it("refuses a list that is not an array, or has more than 16 entries", () => {
    expect(refused({})).toMatch(/^extraParameters must be an array/);
    const many = Array.from({ length: 17 }, (_, i) => lift({ id: `P${i}` }));
    expect(refused(many)).toMatch(/^extraParameters has 17 entries/);
  });

  it("refuses an entry that is not a plain object, or has an unknown key", () => {
    expect(refused([3])).toMatch(
      /^extraParameters\[0\] must be a plain object/,
    );
    expect(refused([null])).toMatch(
      /^extraParameters\[0\] must be a plain object/,
    );
    expect(refused([lift({ extra: 1 })])).toMatch(
      /^extraParameters\[0\]\.extra is not one of/,
    );
  });

  it("refuses an id that is not a plain identifier, or is __proto__", () => {
    for (const id of ["1Lift", "Lift-X", "", 5, undefined]) {
      expect(refused([lift({ id })])).toMatch(
        /^extraParameters\[0\]\.id must be a plain identifier/,
      );
    }
    expect(refused([lift({ id: "__proto__" })])).toMatch(
      /^extraParameters\[0\]\.id "__proto__"/,
    );
  });

  it("refuses a standard id, declared by the rig or not", () => {
    expect(refused([lift(), lift({ id: "ParamAngleX" })])).toMatch(
      /^extraParameters\[1\]\.id "ParamAngleX"/,
    );
    expect(bust.layers.some((l) => l.role.startsWith("arm"))).toBe(false);
    expect(refused([lift({ id: "ParamArmL" })])).toMatch(
      /^extraParameters\[0\]\.id "ParamArmL"/,
    );
  });

  it("refuses an eye-set parameter id even when the layer set draws no eye set", () => {
    expect(refused([lift({ id: "ParamEyeSetSqueeze" })])).toMatch(
      /^extraParameters\[0\]\.id "ParamEyeSetSqueeze"/,
    );
  });

  it("refuses a repeated id", () => {
    expect(refused([lift(), lift()])).toMatch(
      /^extraParameters\[1\]\.id "ParamLift" repeats/,
    );
  });

  it("refuses a missing or empty name", () => {
    for (const name of [undefined, "", 3]) {
      expect(refused([lift({ name })])).toMatch(
        /^extraParameters\[0\]\.name must be a non-empty string/,
      );
    }
  });

  it("refuses a non-finite min, max or default", () => {
    for (const key of ["min", "max", "default"]) {
      for (const v of [NaN, Infinity, "0", undefined]) {
        expect(refused([lift({ [key]: v })])).toMatch(
          new RegExp(
            `^extraParameters\\[0\\]\\.${key} must be a finite number`,
          ),
        );
      }
    }
  });

  it("refuses min >= max and a default outside the range", () => {
    expect(refused([lift({ min: 1, max: 1 })])).toMatch(
      /^extraParameters\[0\]\.min 1 must be below max 1/,
    );
    expect(refused([lift({ min: 2, max: 1, default: 1 })])).toMatch(
      /^extraParameters\[0\]\.min/,
    );
    expect(refused([lift({ default: 2 })])).toMatch(
      /^extraParameters\[0\]\.default 2 is outside/,
    );
    expect(refused([lift({ default: -2 })])).toMatch(
      /^extraParameters\[0\]\.default -2 is outside/,
    );
  });
});

describe("what the list feeds", () => {
  const BOX = { x: 320, y: 220, w: 60, h: 200 };
  const pin = (extra: Partial<CustomPart> = {}): CustomPart => ({
    id: "pin",
    layer: { fileName: "pin.png", bbox: BOX },
    anchor: "face",
    tie: [330, 230],
    after: "hair_back",
    ...extra,
  });

  it("keeps an occlusion off a declared parameter", () => {
    try {
      rig({
        extraParameters: [lift()],
        customParts: [
          pin({
            occlusion: {
              by: ["hair_front"],
              parameter: "ParamLift",
              stops: [{ value: 0.5, amount: 1 }],
            },
          }),
        ],
      });
    } catch (e) {
      expect(e).toBeInstanceOf(CustomPartError);
      expect((e as Error).message).toMatch(
        /^customParts\[0\]\.occlusion\.parameter/,
      );
      return;
    }
    throw new Error("expected a refusal");
  });

  it("lands a custom part baked on a declared parameter as written", () => {
    const dx = 7;
    const dy = -4;
    const model = rig({
      extraParameters: [lift()],
      customParts: [pin()],
      bakes: {
        targets: [
          {
            param: "ParamLift",
            parts: ["pin"],
            box: BOX,
            grid: { cols: 1, rows: 1 },
            stops: {
              "1": [
                [dx, dy],
                [dx, dy],
                [dx, dy],
                [dx, dy],
              ],
            },
          },
        ],
      },
    });
    const rest = landVertices(model, "pin");
    const at = landVertices(model, "pin", { ParamLift: 1 });
    let worst = 0;
    for (let i = 0; i < rest.length; i += 2) {
      worst = Math.max(
        worst,
        Math.hypot(at[i] - rest[i] - dx, -(at[i + 1] - rest[i + 1]) - dy),
      );
    }
    expect(worst).toBeLessThan(0.01);
  });
});
