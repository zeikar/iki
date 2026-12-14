import { describe, expect, it } from "vitest";
import { RIG_PLAN_FIELDS, type RigPlanField } from "@ikijs/editor";
import type { IkiModel } from "@ikijs/format";
import { AutoRigInputError } from "../src/limits";
import {
  MAX_LADDER_VALUES,
  MAX_LADDER_VALUES_WITH_SWEEP,
  ladderPoses,
  ladderValues,
} from "../src/rig-plan-ladder";

function field(path: string): RigPlanField {
  const f = RIG_PLAN_FIELDS.find((x) => x.path === path);
  if (!f) throw new Error(`no catalog field ${path}`);
  return f;
}

function model(params: { id: string; default: number }[]): IkiModel {
  return {
    parameters: params.map((p) => ({ ...p, min: -30, max: 30 })),
  } as unknown as IkiModel;
}

describe("ladderValues", () => {
  it("walks hair.crown's recommended span", () => {
    const f = field("hair.crown");
    expect(ladderValues(f, f.default)).toEqual([0, 0.25, 0.5]);
  });

  it("walks turn.featureLead without float drift", () => {
    const f = field("turn.featureLead");
    const v = ladderValues(f, f.default);
    expect(v).toEqual([0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.2, 1.3, 1.4]);
  });

  it("adds a current value off the grid in order and not twice on it", () => {
    const f = field("hair.crown");
    expect(ladderValues(f, 0.125)).toEqual([0, 0.125, 0.25, 0.5]);
    expect(ladderValues(f, 0.5)).toEqual([0, 0.25, 0.5]);
  });

  it("uses given values with the current one added, a half step kept", () => {
    const f = field("hair.crown");
    expect(ladderValues(f, 0.25, [0.125])).toEqual([0.125, 0.25]);
    expect(ladderValues(f, 0.25, [0.5, 0.125])).toEqual([0.125, 0.25, 0.5]);
    expect(ladderValues(f, 0.25, [0.25, 0.5])).toEqual([0.25, 0.5]);
  });

  it("refuses a value out of range by its index as passed", () => {
    const f = field("hair.crown");
    expect(() => ladderValues(f, 0.25, [0.5, 0, 1.5])).toThrow(
      /^values\[2\] 1\.5 is outside hair\.crown's range \[0, 1\]/,
    );
    expect(() => ladderValues(f, 0.25, [-0.1])).toThrow(/^values\[0\]/);
  });

  it("refuses a value that is not finite", () => {
    const f = field("hair.crown");
    expect(() => ladderValues(f, 0.25, [0.5, Number.NaN])).toThrow(
      /^values\[1\] must be a finite number/,
    );
    expect(() => ladderValues(f, 0.25, [Infinity])).toThrow(/^values\[0\]/);
  });

  it("refuses fewer than two values, telling hair.outlineFollow to pass values", () => {
    const f = field("hair.outlineFollow");
    expect(() => ladderValues(f, f.default)).toThrow(AutoRigInputError);
    expect(() => ladderValues(f, f.default)).toThrow(/pass values/);
    expect(() => ladderValues(field("hair.crown"), 0.25, [0.25])).toThrow(
      /at least 2/,
    );
  });

  it("refuses more than 10 values, and more than 4 with sweeps", () => {
    const f = field("turn.featureLead");
    const eleven = Array.from({ length: 11 }, (_, i) => i / 10);
    expect(MAX_LADDER_VALUES).toBe(10);
    expect(() => ladderValues(f, 1, eleven)).toThrow(/more than 10/);
    expect(ladderValues(f, 1, eleven.slice(0, 9))).toHaveLength(10);

    expect(MAX_LADDER_VALUES_WITH_SWEEP).toBe(4);
    expect(ladderValues(f, 1, [0.5, 0.7, 0.9], true)).toHaveLength(4);
    expect(() => ladderValues(f, 1, [0.5, 0.7, 0.9, 1.1], true)).toThrow(
      /more than 4 with sweep: true/,
    );
    expect(() => ladderValues(f, f.default, undefined, true)).toThrow(
      /more than 4 with sweep/,
    );
  });
});

describe("ladderPoses", () => {
  const head = model([
    { id: "ParamAngleX", default: 0 },
    { id: "ParamEyeLOpen", default: 1 },
    { id: "ParamEyeROpen", default: 1 },
    { id: "ParamHairSwayX", default: 0 },
    { id: "ParamHairBackSway", default: 0 },
  ]);

  it("gives the turn fields -30, -15, 15 and 30", () => {
    for (const path of ["hair.crown", "turn.amount"]) {
      expect(ladderPoses(field(path), head).map((p) => p.values)).toEqual([
        { ParamAngleX: -30 },
        { ParamAngleX: -15 },
        { ParamAngleX: 15 },
        { ParamAngleX: 30 },
      ]);
    }
  });

  it("gives each eye at 0 and halfway to its default for eyes.blink", () => {
    expect(ladderPoses(field("eyes.blink"), head).map((p) => p.values)).toEqual(
      [
        { ParamEyeLOpen: 0 },
        { ParamEyeLOpen: 0.5 },
        { ParamEyeROpen: 0 },
        { ParamEyeROpen: 0.5 },
      ],
    );
  });

  it("gives 10 and 20 per parameter for hair.sway", () => {
    expect(ladderPoses(field("hair.sway"), head).map((p) => p.values)).toEqual([
      { ParamHairSwayX: 10 },
      { ParamHairSwayX: 20 },
      { ParamHairBackSway: 10 },
      { ParamHairBackSway: 20 },
    ]);
  });

  it("drops a parameter the model does not declare, and throws with none left", () => {
    const noBack = model([{ id: "ParamHairSwayX", default: 0 }]);
    expect(
      ladderPoses(field("hair.sway"), noBack).map((p) => p.values),
    ).toEqual([{ ParamHairSwayX: 10 }, { ParamHairSwayX: 20 }]);
    expect(() =>
      ladderPoses(
        field("hair.crown"),
        model([{ id: "ParamEyeLOpen", default: 1 }]),
      ),
    ).toThrow(AutoRigInputError);
  });

  it("names each pose file-safely from its settings", () => {
    const names = ladderPoses(field("hair.crown"), head).map((p) => p.name);
    expect(names).toEqual([
      "ParamAngleX_-30",
      "ParamAngleX_-15",
      "ParamAngleX_15",
      "ParamAngleX_30",
    ]);
    for (const n of ladderPoses(field("eyes.blink"), head).map((p) => p.name)) {
      expect(n).toMatch(/^[A-Za-z0-9][A-Za-z0-9_.-]*$/);
    }
  });
});
