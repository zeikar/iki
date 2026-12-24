import { describe, expect, it } from "vitest";
import {
  IkiFormatError,
  type IkiExpression,
  type IkiModel,
  type IkiMotionClip,
} from "@ikijs/format";
import {
  EyeSetError,
  ExtraAnimationError,
  generateIkiFromLayerSet,
  type EyeSet,
  type GenerateOptions,
} from "../src";
import { CANVAS, character } from "./helpers/character";

const { layers, options } = character({ extras: true });

const ear = {
  id: "ParamEarPose",
  name: "Ear Pose",
  min: -1,
  max: 1,
  default: 0,
};
const lift = { id: "ParamLift", name: "Lift", min: -1, max: 1, default: 0 };
const liftSpring = {
  id: "liftLag",
  input: { parameter: "ParamAngleX", weight: 1, mode: "lag" as const },
  output: { parameter: "ParamLift", scale: 1 },
  mass: 1,
  stiffness: 34,
  damping: 3.6,
};

const rigOf = (
  set: { layers: typeof layers },
  extra: Record<string, unknown> = {},
): IkiModel =>
  generateIkiFromLayerSet(set.layers, CANVAS, {
    ...options,
    extraParameters: [ear],
    ...(extra as Partial<GenerateOptions>),
  });
const rig = (extra: Record<string, unknown> = {}) => rigOf({ layers }, extra);

/** The refusal's message, asserting its class and that it starts with `path`. */
const refused = (
  extra: Record<string, unknown>,
  path: string,
  set = { layers },
): string => {
  try {
    rigOf(set, extra);
  } catch (e) {
    expect(e).toBeInstanceOf(ExtraAnimationError);
    expect(e).not.toBeInstanceOf(IkiFormatError);
    const message = (e as Error).message;
    expect(message.startsWith(path), message).toBe(true);
    return message;
  }
  throw new Error("expected a refusal");
};

const expression = (m: IkiModel, id: string): IkiExpression => {
  const e = m.expressions!.find((x) => x.id === id);
  if (e === undefined) throw new Error(`no expression ${id}`);
  return e;
};

const clip = (
  parameter: string,
  extra: Partial<IkiMotionClip> = {},
): IkiMotionClip => ({
  description: `Moves ${parameter}.`,
  duration: 1,
  curves: [
    {
      parameter,
      keys: [
        [0, 0],
        [0.5, 0.6],
        [1, 0],
      ],
    },
  ],
  ...extra,
});

const base = rig();

describe("extraExpressions, merged", () => {
  it("replaces a default's term in place and appends a new one", () => {
    const m = rig({
      extraExpressions: [
        {
          id: "smile",
          parameters: [
            { parameter: "ParamBrowLY", value: 0.6 },
            { parameter: "ParamEarPose", value: 0.5, blend: "add" },
          ],
        },
      ],
    });
    const before = expression(base, "smile");
    const after = expression(m, "smile");
    expect(after.description).toBe(before.description);
    expect(after.parameters).toEqual([
      ...before.parameters.map((t) =>
        t.parameter === "ParamBrowLY"
          ? { parameter: "ParamBrowLY", value: 0.6 }
          : t,
      ),
      { parameter: "ParamEarPose", value: 0.5, blend: "add" },
    ]);
    // An absent blend stays absent.
    expect(
      after.parameters.find((t) => t.parameter === "ParamBrowLY"),
    ).not.toHaveProperty("blend");
    expect(m.expressions!.map((e) => e.id)).toEqual(
      base.expressions!.map((e) => e.id),
    );
  });

  it("replaces a default's description when given", () => {
    const m = rig({
      extraExpressions: [
        {
          id: "sad",
          description: "Sulking.",
          parameters: [{ parameter: "ParamMouthForm", value: -1 }],
        },
      ],
    });
    expect(expression(m, "sad").description).toBe("Sulking.");
  });

  it("appends a new expression after the defaults, in list order", () => {
    const extraExpressions = [
      {
        id: "half-smile",
        description: "A lopsided half smile.",
        parameters: [{ parameter: "ParamMouthForm", value: 0.4 }],
      },
      {
        id: "윙크",
        description: "A wink.",
        parameters: [
          { parameter: "ParamEyeLOpen", value: 0, blend: "multiply" },
        ],
      },
    ];
    const m = rig({ extraExpressions });
    expect(m.expressions!.map((e) => e.id)).toEqual([
      ...base.expressions!.map((e) => e.id),
      "half-smile",
      "윙크",
    ]);
    expect(m.expressions!.slice(-2)).toEqual(extraExpressions);
  });
});

describe("extraMotions and extraLoops, merged by group", () => {
  it("adds a group and replaces Nod whole, the other groups in their order", () => {
    const nod = [clip("ParamAngleY"), clip("ParamAngleX")];
    const m = rig({
      extraMotions: {
        EarFlick: [clip("ParamEarPose")],
        Nod: nod,
        "1": [clip("ParamAngleZ")],
      },
    });
    const groups = Object.keys(base.motions!);
    // Own-key enumeration: an integer-like name comes first.
    expect(Object.keys(m.motions!)).toEqual(["1", ...groups, "EarFlick"]);
    expect(m.motions!.Nod).toEqual(nod);
    expect(m.motions!.EarFlick).toEqual([clip("ParamEarPose")]);
    for (const g of groups.filter((g) => g !== "Nod")) {
      expect(m.motions![g]).toEqual(base.motions![g]);
    }
  });

  it("adds a loop, replaces Listening and writes Idle", () => {
    const m = rig({
      extraLoops: {
        Purr: [clip("ParamEarPose")],
        Listening: [clip("ParamAngleZ")],
        Idle: [clip("ParamAngleX")],
      },
    });
    expect(Object.keys(m.loops!)).toEqual([
      ...Object.keys(base.loops!),
      "Purr",
      "Idle",
    ]);
    expect(m.loops!.Listening).toEqual([clip("ParamAngleZ")]);
    expect(m.loops!.Thinking).toEqual(base.loops!.Thinking);
    expect(m.loops!.Idle).toEqual([clip("ParamAngleX")]);
  });

  it("keeps a __proto__ group as an own key", () => {
    const group = JSON.parse(
      `{"__proto__": ${JSON.stringify([clip("ParamEarPose")])}}`,
    ) as Record<string, IkiMotionClip[]>;
    const m = rig({ extraMotions: group, extraLoops: group });
    for (const record of [m.motions!, m.loops!]) {
      expect(Object.hasOwn(record, "__proto__")).toBe(true);
      expect(Object.keys(record).at(-1)).toBe("__proto__");
    }
  });

  it("is byte-identical to the rig without the options when absent or empty", () => {
    const plain = JSON.stringify(base);
    expect(
      JSON.stringify(
        rig({ extraExpressions: [], extraMotions: {}, extraLoops: {} }),
      ),
    ).toBe(plain);
    expect(
      JSON.stringify(
        rig({
          extraExpressions: undefined,
          extraMotions: undefined,
          extraLoops: undefined,
        }),
      ),
    ).toBe(plain);
  });
});

describe("the editor's own refusals", () => {
  it("refuses a non-array or a non-object entry", () => {
    refused({ extraExpressions: {} }, "extraExpressions must be an array");
    refused({ extraExpressions: [3] }, "extraExpressions[0] must be a plain");
  });

  it("refuses a new id without a description, listing the rig's", () => {
    const message = refused(
      { extraExpressions: [{ id: "pout", parameters: [] }] },
      "extraExpressions[0].description",
    );
    expect(message).toContain("new expression");
    expect(message).toContain(base.expressions!.map((e) => e.id).join(", "));
    // A default the rig left out is new here: no blush and no gaze, no shy.
    const faceless = {
      layers: layers.filter(
        (l) => !/^(blush|iris|pupil|highlight)_/.test(l.role),
      ),
    };
    refused(
      {
        extraExpressions: [
          {
            id: "shy",
            parameters: [{ parameter: "ParamMouthForm", value: -1 }],
          },
        ],
      },
      "extraExpressions[0].description",
      faceless,
    );
    // squeeze is the rig's only with its set.
    refused(
      {
        extraExpressions: [
          {
            id: "squeeze",
            parameters: [{ parameter: "ParamEyeLOpen", value: 0 }],
          },
        ],
      },
      "extraExpressions[0].description",
    );
  });

  it("refuses a physics output in a term, a motion curve and a loop curve", () => {
    const springs = {
      extraParameters: [ear, lift],
      extraPhysics: [liftSpring],
    };
    for (const [parameter, writer] of [
      ["ParamHairSwayX", 'the rig\'s spring "hairSway"'],
      ["ParamLift", "extraPhysics[0]"],
    ]) {
      expect(
        refused(
          {
            ...springs,
            extraExpressions: [
              { id: "smile", parameters: [{ parameter, value: 1 }] },
            ],
          },
          `extraExpressions[0].parameters[0].parameter "${parameter}"`,
        ),
      ).toContain(writer);
      expect(
        refused(
          { ...springs, extraMotions: { Sway: [clip(parameter)] } },
          `extraMotions["Sway"][0].curves[0].parameter "${parameter}"`,
        ),
      ).toContain(writer);
      expect(
        refused(
          { ...springs, extraLoops: { Sway: [clip(parameter)] } },
          `extraLoops["Sway"][0].curves[0].parameter "${parameter}"`,
        ),
      ).toContain(writer);
    }
  });

  it("refuses a term on an eye set's parameter", () => {
    expect(
      refused(
        {
          eyeSets: [eyeSet("laugh")],
          extraExpressions: [
            {
              id: "smile",
              parameters: [{ parameter: "ParamEyeSetLaugh", value: 1 }],
            },
          ],
        },
        'extraExpressions[0].parameters[0].parameter "ParamEyeSetLaugh"',
      ),
    ).toContain("eyeSets");
  });

  it("refuses a curve on an eye set's parameter", () => {
    for (const field of ["extraMotions", "extraLoops"]) {
      expect(
        refused(
          {
            eyeSets: [eyeSet("laugh")],
            [field]: { Sway: [clip("ParamEyeSetLaugh")] },
          },
          `${field}["Sway"][0].curves[0].parameter "ParamEyeSetLaugh"`,
        ),
      ).toContain("eyeSets");
    }
  });

  it("refuses a hole in a term, clip, curve or key array", () => {
    refused(
      {
        extraExpressions: [
          { id: "smile", description: "s", parameters: new Array(1) },
        ],
      },
      "extraExpressions[0].parameters[0]",
    );
    refused({ extraMotions: { Hi: new Array(1) } }, 'extraMotions["Hi"][0]');
    refused({ extraLoops: { Hi: new Array(1) } }, 'extraLoops["Hi"][0]');
    const c = clip("ParamEarPose");
    refused(
      { extraMotions: { Hi: [{ ...c, curves: new Array(1) }] } },
      'extraMotions["Hi"][0].curves[0]',
    );
    refused(
      {
        extraLoops: {
          Hi: [{ ...c, curves: [{ ...c.curves[0], keys: new Array(1) }] }],
        },
      },
      'extraLoops["Hi"][0].curves[0].keys[0]',
    );
  });

  it("refuses a repeated id", () => {
    const smile = {
      id: "smile",
      parameters: [{ parameter: "ParamMouthForm", value: 1 }],
    };
    refused(
      { extraExpressions: [smile, smile] },
      'extraExpressions[1].id "smile" repeats an earlier entry',
    );
  });

  it("refuses a key the format does not define", () => {
    const term = { parameter: "ParamMouthForm", value: 1 };
    refused(
      { extraExpressions: [{ id: "smile", parameters: [term], fadeIn: 0 }] },
      "extraExpressions[0].fadeIn is not one of id, description, parameters",
    );
    refused(
      {
        extraExpressions: [
          { id: "smile", parameters: [{ ...term, weight: 1 }] },
        ],
      },
      "extraExpressions[0].parameters[0].weight is not one of parameter, value, blend",
    );
    refused(
      { extraMotions: { EarFlick: [{ ...clip("ParamEarPose"), loop: true }] } },
      'extraMotions["EarFlick"][0].loop is not one of',
    );
    const c = clip("ParamEarPose");
    refused(
      {
        extraLoops: {
          Purr: [{ ...c, curves: [{ ...c.curves[0], ease: "in" }] }],
        },
      },
      'extraLoops["Purr"][0].curves[0].ease is not one of parameter, keys, interpolation',
    );
  });

  it("keeps a group's own name when it contains ' loops['", () => {
    refused(
      { extraMotions: { "ear loops[1]": [] } },
      'extraMotions["ear loops[1]"]',
    );
  });

  it("refuses a null description on a default expression", () => {
    refused(
      {
        extraExpressions: [
          {
            id: "smile",
            description: null,
            parameters: [{ parameter: "ParamMouthForm", value: 1 }],
          },
        ],
      },
      "extraExpressions[0].description",
    );
  });

  it("refuses extraMotions.Idle, pointing at extraLoops", () => {
    expect(
      refused(
        { extraMotions: { Idle: [clip("ParamAngleX")] } },
        'extraMotions["Idle"]',
      ),
    ).toContain('extraLoops["Idle"]');
  });
});

describe("the format's refusals, at the input's path", () => {
  it("an undeclared parameter in an expression term", () => {
    refused(
      {
        extraExpressions: [
          {
            id: "smile",
            parameters: [{ parameter: "ParamMouthForm", value: 1 }],
          },
          { id: "laugh", parameters: [{ parameter: "ParamNope", value: 1 }] },
        ],
      },
      'extraExpressions[1].parameters[0].parameter "ParamNope" is not a declared parameter',
    );
  });

  it("keys not increasing in a motion curve", () => {
    refused(
      {
        extraMotions: {
          EarFlick: [
            clip("ParamEarPose", {
              curves: [
                {
                  parameter: "ParamEarPose",
                  keys: [
                    [0, 0],
                    [0, 1],
                  ],
                },
              ],
            }),
          ],
        },
      },
      'extraMotions["EarFlick"][0].curves[0].keys[1][0] must be greater',
    );
  });

  it("a loop clip animating another parameter set", () => {
    refused(
      { extraLoops: { Purr: [clip("ParamEarPose"), clip("ParamAngleX")] } },
      'extraLoops["Purr"][1]',
    );
  });
});

// The character's eye_L is x 541..671, y 400..466 and eye_R x 330..460.
const eyeLayer = (x: number) => ({
  fileName: "x.png",
  bbox: { x, y: 380, w: 160, h: 110 },
});
const eyeSet = (expression: string): EyeSet => ({
  expression,
  eyes: { L: eyeLayer(525), R: eyeLayer(315) },
});

describe("an eye set on an extra expression", () => {
  const dizzy = {
    id: "dizzy",
    description: "Dizzy: eyes spinning, overwhelmed.",
    parameters: [{ parameter: "ParamEyeLOpen", value: 0, blend: "multiply" }],
  };

  it("names an extraExpressions expression", () => {
    const m = rig({ extraExpressions: [dizzy], eyeSets: [eyeSet("dizzy")] });
    expect(m.parameters.some((p) => p.id === "ParamEyeSetDizzy")).toBe(true);
    const own = expression(m, "dizzy");
    expect(own.parameters.at(-1)).toEqual({
      parameter: "ParamEyeSetDizzy",
      value: 1,
      blend: "overwrite",
    });
    expect([own.fadeIn, own.fadeOut]).toEqual([0.12, 0.2]);
    for (const e of m.expressions!) expect(e.fadeIn).toBe(0.12);
  });

  it("refuses a set on an id nobody gives, or on a non-identifier", () => {
    expect(() => rig({ eyeSets: [eyeSet("dizzy")] })).toThrow(EyeSetError);
    const halfSmile = { ...dizzy, id: "half-smile" };
    expect(() =>
      rig({ extraExpressions: [halfSmile], eyeSets: [eyeSet("half-smile")] }),
    ).toThrow(EyeSetError);
  });
});
