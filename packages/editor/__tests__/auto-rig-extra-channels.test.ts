import { describe, expect, it } from "vitest";
import type { IkiModel, IkiParameter } from "@ikijs/format";
import {
  ExtraParameterError,
  generateIkiFromLayerSet,
  type BakeReport,
  type CustomPart,
  type GenerateOptions,
  type RigBakes,
} from "../src";
import { parseBakes } from "../src/auto-rig/bakes";
import { BakeError, CustomPartError } from "../src/auto-rig/types";
import { CANVAS, character } from "./helpers/character";
import { fullBody } from "./helpers/full-body";
import {
  deformerWorld,
  landVertices,
  warpPointAt,
} from "./helpers/render-oracle";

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

  it("accepts an eye-set parameter id on a rig whose eyeSets do not declare it", () => {
    const m = rig({ extraParameters: [lift({ id: "ParamEyeSetSqueeze" })] });
    expect(m.parameters.some((p) => p.id === "ParamEyeSetSqueeze")).toBe(true);
  });

  it("refuses an id an eyeSets entry of the call declares", () => {
    const box = bust.layers.find((l) => l.role === "eye_L")!.bbox;
    const boxR = bust.layers.find((l) => l.role === "eye_R")!.bbox;
    const eyeSets = [
      {
        expression: "squeeze",
        eyes: {
          L: { fileName: "x.png", bbox: box },
          R: { fileName: "x.png", bbox: boxR },
        },
      },
    ];
    expect(() =>
      rig({ eyeSets, extraParameters: [lift({ id: "ParamEyeSetSqueeze" })] }),
    ).toThrow(/^extraParameters\[0\]\.id "ParamEyeSetSqueeze"/);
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

// ---------------------------------------------------------------------------
// A bake moves the hair and body role parts on a declared parameter.
// ---------------------------------------------------------------------------

type Point = [number, number];
type Box = { x: number; y: number; w: number; h: number };

const declared: IkiParameter[] = [
  { id: "ParamAngleX", min: -30, max: 30, default: 0 },
  { id: "ParamBodyAngleX", min: -10, max: 10, default: 0 },
  { id: "ParamLift", min: -1, max: 1, default: 0 },
];
const lattice = (cols: number, rows: number, dx = 1, dy = 2): Point[] =>
  Array.from({ length: (cols + 1) * (rows + 1) }, (_, k) => [
    dx * (k + 1),
    dy * (k + 1),
  ]);
const aTarget = (extra: Record<string, unknown> = {}) => ({
  param: "ParamLift",
  parts: ["hair_front"],
  grid: { cols: 2, rows: 1 },
  stops: { "1": lattice(2, 1) },
  ...extra,
});
const tail = (id: string, x: number): CustomPart => ({
  id,
  layer: { fileName: `${id}.png`, bbox: { x, y: 100, w: 120, h: 300 } },
  anchor: "face",
  tie: [x + 10, 110],
  after: "hair_back",
});

describe("parseBakes with role parts", () => {
  const sides = character({ sideLocks: true });
  const byRole = new Map(sides.layers.map((l) => [l.role, l]));
  const lift = new Set(["ParamLift"]);
  const parse = (input: unknown, custom?: CustomPart[]) =>
    parseBakes(input, custom, declared, byRole, lift);
  const refused = (input: unknown, custom?: CustomPart[]): string => {
    try {
      parse(input, custom);
    } catch (e) {
      expect(e).toBeInstanceOf(BakeError);
      return (e as Error).message;
    }
    throw new Error("expected a refusal");
  };
  const on = (parts: string[], param = "ParamLift") =>
    ({ targets: [aTarget({ parts, param })] }) as unknown;

  it("accepts the hair parts and the body on a declared parameter", () => {
    for (const id of [
      "hair_front",
      "hair_back",
      "hair_side_L",
      "hair_side_R",
      "body",
    ]) {
      expect(parse(on([id])).targets[0].parts).toEqual([id]);
    }
  });

  it("accepts a target that mixes a custom part and a role part", () => {
    const out = parse(on(["tail_L", "hair_front"]), [tail("tail_L", 50)]);
    expect(out.targets[0].parts).toEqual(["tail_L", "hair_front"]);
  });

  it("accepts role targets with no custom parts at all", () => {
    expect(() => parse(on(["hair_back"]), undefined)).not.toThrow();
    expect(() => parse(on(["hair_back"]), [])).not.toThrow();
  });

  it("takes the box from the role layers' rest boxes, grown by 2 px", () => {
    const f = byRole.get("hair_front")!.bbox;
    const b = byRole.get("hair_back")!.bbox;
    const x0 = Math.min(f.x, b.x) - 2;
    const y0 = Math.min(f.y, b.y) - 2;
    const x1 = Math.max(f.x + f.w, b.x + b.w) + 2;
    const y1 = Math.max(f.y + f.h, b.y + b.h) + 2;
    expect(parse(on(["hair_front", "hair_back"])).targets[0].box).toEqual({
      x: x0,
      y: y0,
      w: x1 - x0,
      h: y1 - y0,
    });
  });

  it("refuses a role part on a rig parameter, pointing at the plan and the patches", () => {
    const m = refused(on(["hair_front"], "ParamAngleX"));
    expect(m).toMatch(/^bakes\.targets\[0\]\.parts\[0\]/);
    for (const word of [
      "ParamAngleX",
      "rigPlan",
      "patches",
      "extraParameters",
    ]) {
      expect(m).toContain(word);
    }
  });

  it("refuses the body on a rig parameter without pointing at either", () => {
    const m = refused(on(["body"], "ParamBodyAngleX"));
    expect(m).toMatch(/^bakes\.targets\[0\]\.parts\[0\]/);
    expect(m).toContain("extraParameters");
    expect(m).not.toContain("rigPlan");
    expect(m).not.toContain("patches");
  });

  it("refuses each group of parts it cannot move, with its reason", () => {
    const reasons: [string[], string][] = [
      [["face", "blush_L"], "face plate"],
      [
        ["eye_L", "iris_L", "lash_closed_L", "brow_L", "nose", "lip_upper"],
        "feature lattice",
      ],
      [["arm_L", "forearm_L", "forearm_pose_L"], "arm"],
    ];
    for (const [ids, reason] of reasons) {
      for (const id of ids) {
        const m = refused(on([id]));
        expect(m, id).toMatch(/^bakes\.targets\[0\]\.parts\[0\]/);
        expect(m, id).toContain(`"${id}"`);
        expect(m, id).toContain(reason);
        expect(m, id).toContain("hair_front");
      }
    }
  });

  it("refuses a bakeable role the layer set lacks, and an unknown id", () => {
    const bust = new Map(character().layers.map((l) => [l.role, l]));
    let m = "";
    try {
      parseBakes(on(["hair_side_L"]), undefined, declared, bust, lift);
    } catch (e) {
      m = (e as Error).message;
    }
    expect(m).toMatch(/^bakes\.targets\[0\]\.parts\[0\]/);
    expect(m).toContain("hair_side_L");
    expect(m).toContain("layer set");
    m = refused(on(["nope"]), [tail("tail_L", 50)]);
    expect(m).toMatch(/^bakes\.targets\[0\]\.parts\[0\]/);
    expect(m).toContain("tail_L");
    expect(m).toContain("hair_front");
  });

  it("keeps meshes custom-only, and the refusal when nothing can be baked", () => {
    expect(
      refused({
        ...(on(["hair_front"]) as object),
        meshes: { hair_front: { cellPx: 20 } },
      }),
    ).toMatch(/^bakes\.meshes\.hair_front/);
    expect(() =>
      parseBakes(on(["hair_front"]), undefined, declared, byRole, new Set()),
    ).toThrow(/^bakes needs customParts or extraParameters/);
  });
});

describe("a bake on a role part, landed through the engine", () => {
  /** Where a part's vertices rest, canvas px. */
  const restCanvas = (model: IkiModel, id: string): Point[] => {
    const v = landVertices(model, id);
    const out: Point[] = [];
    for (let i = 0; i < v.length; i += 2) {
      out.push([
        v[i] + model.canvas.width / 2,
        model.canvas.height / 2 - v[i + 1],
      ]);
    }
    return out;
  };
  /** The canvas-px displacement the engine renders from rest at `params`. */
  const landed = (
    model: IkiModel,
    id: string,
    params: Record<string, number>,
  ): Point[] => {
    const rest = landVertices(model, id);
    const at = landVertices(model, id, params);
    const out: Point[] = [];
    for (let i = 0; i < rest.length; i += 2) {
      out.push([at[i] - rest[i], -(at[i + 1] - rest[i + 1])]);
    }
    return out;
  };
  const control = (
    cols: number,
    rows: number,
    box: Box,
    f: (x: number, y: number) => Point,
  ): Point[] => {
    const out: Point[] = [];
    for (let r = 0; r <= rows; r++) {
      for (let c = 0; c <= cols; c++) {
        out.push(f(box.x + (box.w * c) / cols, box.y + (box.h * r) / rows));
      }
    }
    return out;
  };
  const worst = (got: Point[], want: Point[]) =>
    Math.max(
      ...got.map(([x, y], i) => Math.hypot(x - want[i][0], y - want[i][1])),
    );
  const turn = (m: Point, [a, b, c, d]: number[]): Point => [
    a * m[0] + c * m[1],
    b * m[0] + d * m[1],
  ];
  /** A field affine in the canvas position, scaled by `k`. */
  const field = (k: number) => (x: number, y: number) =>
    [
      k * (4 + 0.01 * (x - 500) + 0.005 * (y - 300)),
      k * (-6 + 0.004 * (x - 500)),
    ] as Point;
  const rig = (
    set: {
      layers: ReturnType<typeof character>["layers"];
      options: GenerateOptions;
    },
    canvas: { width: number; height: number },
    bakes: RigBakes | undefined,
    extra: Partial<GenerateOptions> = {},
    params: IkiParameter[] = [lift()],
  ) =>
    generateIkiFromLayerSet(set.layers, canvas, {
      ...set.options,
      extraParameters: params as never,
      ...(bakes === undefined ? {} : { bakes }),
      ...extra,
    });
  const boxOf = (
    set: { layers: { role: string; bbox: Box }[] },
    role: string,
  ) => set.layers.find((l) => l.role === role)!.bbox;
  const channel = (
    set: { layers: { role: string; bbox: Box }[] },
    role: string,
    param = "ParamLift",
  ): RigBakes => {
    const box = boxOf(set, role);
    return {
      targets: [
        {
          param,
          parts: [role],
          box,
          grid: { cols: 3, rows: 3 },
          stops: {
            "1": control(3, 3, box, field(1)),
            "0.5": control(3, 3, box, field(0.5)),
          },
          mirror: true,
        },
      ],
    };
  };

  const sides = character({ sideLocks: true });
  it.each(["hair_front", "hair_back", "hair_side_L", "hair_side_R"])(
    "lands %s as written at each stop, mirrored and at the end, alone and with the head turned",
    (role) => {
      const model = rig(sides, CANVAS, channel(sides, role));
      const rest = restCanvas(model, role);
      const want = (k: number) => rest.map(([x, y]) => field(k)(x, y));
      // `mirror` writes the lattice flipped about the box's axis, dx negated.
      const box = boxOf(sides, role);
      const mirrored = (k: number) =>
        rest.map(([x, y]) => {
          const [dx, dy] = field(k)(2 * (box.x + box.w / 2) - x, y);
          return [-dx, dy] as Point;
        });
      for (const v of [1, 0.5]) {
        expect(
          worst(landed(model, role, { ParamLift: v }), want(v)),
        ).toBeLessThan(0.01);
        expect(
          worst(landed(model, role, { ParamLift: -v }), mirrored(v)),
        ).toBeLessThan(0.01);
      }
      // Linear between the stops.
      const half = landed(model, role, { ParamLift: 0.25 });
      expect(worst(half, want(0.25))).toBeLessThan(0.01);
      // With the turn applied, what the turn does on its own comes off.
      const turned = landed(model, role, { ParamAngleX: 30 });
      const both = landed(model, role, { ParamAngleX: 30, ParamLift: 1 });
      expect(
        worst(
          both.map(
            ([x, y], i) => [x - turned[i][0], y - turned[i][1]] as Point,
          ),
          want(1),
        ),
      ).toBeLessThan(0.01);
    },
  );

  it.each(["hair_front", "hair_back", "hair_side_L"])(
    "turns %s's channel with the head under a roll",
    (role) => {
      const model = rig(sides, CANVAS, channel(sides, role));
      const rest = restCanvas(model, role);
      const world = deformerWorld(model, "headDeformer", { ParamAngleZ: 30 });
      const linear = [world[0], world[1], world[2], world[3]];
      const rolled = landed(model, role, { ParamAngleZ: 30 });
      const both = landed(model, role, { ParamAngleZ: 30, ParamLift: 1 });
      // Model space is y-up, canvas y-down: turn the written (dx, -dy).
      const want = rest.map(([x, y]) => {
        const [dx, dy] = field(1)(x, y);
        const [tx, ty] = turn([dx, -dy], linear);
        return [tx, -ty] as Point;
      });
      expect(
        worst(
          both.map(
            ([x, y], i) => [x - rolled[i][0], y - rolled[i][1]] as Point,
          ),
          want,
        ),
      ).toBeLessThan(0.01);
    },
  );

  it("lands hair_front on a full body, and with the body turned adds in the head's frame", () => {
    const fb = fullBody();
    const model = rig(fb, fb.canvas, channel(fb, "hair_front"));
    const rest = restCanvas(model, "hair_front");
    const want = rest.map(([x, y]) => field(1)(x, y));
    expect(
      worst(landed(model, "hair_front", { ParamLift: 1 }), want),
    ).toBeLessThan(0.01);
    const pose = { ParamBodyAngleX: 10 };
    const world = deformerWorld(model, "headDeformer", pose);
    const linear = [world[0], world[1], world[2], world[3]];
    const own = landed(model, "hair_front", pose);
    const both = landed(model, "hair_front", { ...pose, ParamLift: 1 });
    const turned = rest.map(([x, y]) => {
      const [dx, dy] = field(1)(x, y);
      const [tx, ty] = turn([dx, -dy], linear);
      return [tx, -ty] as Point;
    });
    expect(
      worst(
        both.map(([x, y], i) => [x - own[i][0], y - own[i][1]] as Point),
        turned,
      ),
    ).toBeLessThan(0.01);
  });

  it("is byte-identical to the rig without the channel once its parameter and warps are removed", () => {
    const fb = fullBody();
    const bakes: RigBakes = {
      targets: [
        ...channel(fb, "hair_front").targets,
        {
          param: "ParamLift",
          parts: ["body"],
          box: boxOf(fb, "body"),
          grid: { cols: 1, rows: 1 },
          stops: {
            "1": [
              [2, 0],
              [2, 0],
              [2, 0],
              [2, 0],
            ],
          },
        },
      ],
    };
    const withChannel = rig(fb, fb.canvas, bakes);
    const plain = rig(fb, fb.canvas, undefined, {}, []);
    const stripped = JSON.parse(JSON.stringify(withChannel)) as IkiModel;
    stripped.parameters = stripped.parameters.filter(
      (p) => p.id !== "ParamLift",
    );
    for (const part of stripped.parts) {
      if (part.warps === undefined) continue;
      part.warps = part.warps.filter((w) => w.parameter !== "ParamLift");
      if (part.warps.length === 0) delete part.warps;
    }
    expect(stripped).toEqual(JSON.parse(JSON.stringify(plain)));
  });

  it("lands the channel again after a rigPlan retune, and reports the role parts", () => {
    const reports: BakeReport[][] = [];
    const model = rig(sides, CANVAS, channel(sides, "hair_front"), {
      rigPlan: { turn: { amount: 0.8 }, hair: { crown: 0.5 } },
      onBakesApplied: (r) => reports.push(r),
    });
    const rest = restCanvas(model, "hair_front");
    expect(
      worst(
        landed(model, "hair_front", { ParamLift: 1 }),
        rest.map(([x, y]) => field(1)(x, y)),
      ),
    ).toBeLessThan(0.01);
    expect(reports).toHaveLength(1);
    expect(reports[0].map((r) => r.part)).toEqual(["hair_front"]);
  });

  describe("a rigid custom part named with hair_front", () => {
    const pin: CustomPart = {
      id: "pin",
      layer: { fileName: "pin.png", bbox: { x: 320, y: 220, w: 60, h: 200 } },
      anchor: "face",
      tie: [330, 230],
      after: "hair_back",
      rigid: true,
    };
    const both = (f: (x: number, y: number) => Point): RigBakes => {
      const hf = boxOf(sides, "hair_front");
      const x0 = Math.min(hf.x, 320) - 2;
      const y0 = Math.min(hf.y, 220) - 2;
      const box = {
        x: x0,
        y: y0,
        w: Math.max(hf.x + hf.w, 380) + 2 - x0,
        h: Math.max(hf.y + hf.h, 420) + 2 - y0,
      };
      return {
        targets: [
          {
            param: "ParamLift",
            parts: ["pin", "hair_front"],
            box,
            grid: { cols: 1, rows: 1 },
            stops: { "1": control(1, 1, box, f) },
          },
        ],
      };
    };
    const go = (bakes: RigBakes) =>
      rig(sides, CANVAS, bakes, { customParts: [pin] });

    it("is refused a shear, as on any parameter", () => {
      expect(() => go(both((_x, y) => [0.2 * (y - 320), 0]))).toThrow(
        /"pin" is rigid/,
      );
    });
    it("takes one displacement for every control point", () => {
      expect(() => go(both(() => [7, -3]))).not.toThrow();
    });
  });
});

describe("a bake on the body, landed through the engine", () => {
  const fb = fullBody();
  const bodyBox = fb.layers.find((l) => l.role === "body")!.bbox;
  const flat = (dx: number, dy: number): Point[] => [
    [dx, dy],
    [dx, dy],
    [dx, dy],
    [dx, dy],
  ];
  const bake = (
    param: string,
    stops: Record<string, Point[]>,
    cols = 1,
    rows = 1,
    id?: string,
  ) => ({
    ...(id === undefined ? {} : { id }),
    param,
    parts: ["body"],
    box: bodyBox,
    grid: { cols, rows },
    stops,
  });
  const rigBody = (targets: unknown[], params: IkiParameter[] = [lift()]) =>
    generateIkiFromLayerSet(fb.layers, fb.canvas, {
      ...fb.options,
      extraParameters: params as never,
      bakes: { targets } as RigBakes,
    });
  const bodyOf = (model: IkiModel) => model.parts.find((p) => p.id === "body")!;
  const warpOf = (model: IkiModel) =>
    model.deformers!.find((d) => d.id === "bodyWarp")! as unknown as {
      grid: { points: number[] };
    };
  /** The rest vertices in the generator's own arithmetic, canvas px. */
  const restOf = (model: IkiModel): Point[] => {
    const p = bodyOf(model);
    const out: Point[] = [];
    for (let i = 0; i < p.mesh!.vertices.length; i += 2) {
      out.push([
        p.transform.x + p.mesh!.vertices[i] * p.width + fb.canvas.width / 2,
        fb.canvas.height / 2 -
          (p.transform.y + p.mesh!.vertices[i + 1] * p.height),
      ]);
    }
    return out;
  };
  const rightRoom = (model: IkiModel) => {
    const pts = warpOf(model).grid.points;
    const edge =
      Math.max(...pts.filter((_, i) => i % 2 === 0)) + fb.canvas.width / 2;
    return edge - Math.max(...restOf(model).map(([x]) => x));
  };
  const landedBody = (model: IkiModel, params: Record<string, number>) => {
    const rest = landVertices(model, "body");
    const at = landVertices(model, "body", params);
    const out: Point[] = [];
    for (let i = 0; i < rest.length; i += 2) {
      out.push([at[i] - rest[i], -(at[i + 1] - rest[i + 1])]);
    }
    return out;
  };
  const refusal = (fn: () => unknown): string => {
    try {
      fn();
    } catch (e) {
      expect(e).toBeInstanceOf(BakeError);
      return (e as Error).message;
    }
    throw new Error("expected a refusal");
  };

  // Legs shift sideways, the rows above hold: row 0 and 1 of 3 at zero.
  const legShift = (k: number): Point[] => {
    const rows = [0, 0, 4 * k, 4 * k];
    return rows.flatMap((dx) => [[dx, 0] as Point, [dx, 0] as Point]);
  };
  const hipsRow = (model: IkiModel) => {
    const ys = warpOf(model).grid.points.filter((_, i) => i % 2 === 1);
    // the second-to-last row line is the hips'
    const uniq = [...new Set(ys)];
    return uniq[uniq.length - 2];
  };

  it("lands the body as written at each stop and the range end", () => {
    const model = rigBody([
      bake("ParamLift", { "1": legShift(1), "0.5": legShift(0.5) }, 1, 3),
    ]);
    const rest = restOf(model);
    // Written: the lattice (cols 1, rows 3), read at each rest vertex.
    const want = (k: number) =>
      rest.map(([, y]) => {
        const t = ((y - bodyBox.y) / bodyBox.h) * 3;
        const r = Math.min(2, Math.floor(t));
        const lo = [0, 0, 4 * k, 4 * k][r];
        const hi = [0, 0, 4 * k, 4 * k][r + 1];
        return [lo + (hi - lo) * (t - r), 0] as Point;
      });
    for (const [v, k] of [
      [1, 1],
      [0.5, 0.5],
    ] as const) {
      const got = landedBody(model, { ParamLift: v });
      const w = want(k);
      expect(
        Math.max(
          ...got.map(([x, y], i) => Math.hypot(x - w[i][0], y - w[i][1])),
        ),
      ).toBeLessThan(0.01);
    }
  });

  it("rides the body warp: under the hips' line the delta stays as written at any pose", () => {
    const model = rigBody([bake("ParamLift", { "1": flat(3, 1) })]);
    const rest = landVertices(model, "body");
    const anchor = hipsRow(model);
    for (const pose of [
      { ParamAngleX: 30 },
      { ParamBodyAngleX: 10 },
      { ParamBodyAngleX: -10, ParamAngleX: -30 },
    ]) {
      const plain = landVertices(model, "body", pose);
      const both = landVertices(model, "body", { ...pose, ParamLift: 1 });
      let under = 0;
      let off = 0;
      for (let i = 0; i < rest.length; i += 2) {
        // Under the line at rest and still under it once displaced.
        const stillUnder = rest[i + 1] - 1 <= anchor;
        // Every vertex lands where the warp maps rest + written.
        const mapped = warpPointAt(
          model,
          "bodyWarp",
          rest[i] + 3,
          rest[i + 1] - 1,
          pose,
        );
        off = Math.max(
          off,
          Math.hypot(both[i] - mapped.x, both[i + 1] - mapped.y),
        );
        if (stillUnder) {
          under++;
          expect(both[i] - plain[i]).toBeCloseTo(3, 1);
          expect(both[i + 1] - plain[i + 1]).toBeCloseTo(-1, 1);
        }
      }
      expect(under).toBeGreaterThan(0);
      expect(off).toBeLessThan(0.01);
    }
  });

  it("lands where the warp maps a vertex lifted from under the hips' line, not as written", () => {
    // Zero over the top two lattice rows, rising to 20 px up at the bottom:
    // the vertices on the hips' line are lifted into the ramp.
    const up: Point[] = [0, 0, -20, -20].flatMap((dy) => [
      [0, dy] as Point,
      [0, dy] as Point,
    ]);
    const model = rigBody([bake("ParamLift", { "1": up }, 1, 3)]);
    const rest = landVertices(model, "body");
    const pose = { ParamBodyAngleX: 10, ParamLift: 1 };
    const plain = landVertices(model, "body", { ParamBodyAngleX: 10 });
    const both = landVertices(model, "body", pose);
    const anchor = hipsRow(model);
    let gap = 0;
    let checked = 0;
    for (let i = 0; i < rest.length; i += 2) {
      // The mesh's row lines are rounded to 1e-5 of the box.
      if (Math.abs(rest[i + 1] - anchor) > 0.05) continue;
      checked++;
      // The written displacement of this vertex, from the lattice.
      const y = fb.canvas.height / 2 - rest[i + 1];
      const f = ((y - bodyBox.y) / bodyBox.h) * 3;
      const dyCanvas = f <= 2 ? -20 * Math.max(0, f - 1) : -20;
      const mapped = warpPointAt(
        model,
        "bodyWarp",
        rest[i],
        rest[i + 1] - dyCanvas,
        pose,
      );
      expect(
        Math.hypot(both[i] - mapped.x, both[i + 1] - mapped.y),
      ).toBeLessThan(0.01);
      gap = Math.max(
        gap,
        Math.hypot(
          both[i] - plain[i] - 0,
          both[i + 1] - plain[i + 1] - -dyCanvas,
        ),
      );
    }
    expect(checked).toBeGreaterThan(0);
    expect(gap).toBeGreaterThan(0.05);
  });

  describe("its room: the lattice's 6 px past the body", () => {
    it("refuses a stop 0.01 px past the lattice, naming what it needs", () => {
      const model0 = rigBody([bake("ParamLift", { "1": flat(1, 0) })]);
      const room = rightRoom(model0);
      expect(room).toBeGreaterThan(5.9);
      expect(room).toBeLessThan(6.1);
      const m = refusal(() =>
        rigBody([
          bake("ParamLift", { "1": flat(room + 0.01, 0) }, 1, 1, "shift"),
        ]),
      );
      expect(m).toMatch(/^bakes\.targets\[0\]/);
      for (const word of ["shift", "body", "ParamLift", "x", "0.01"]) {
        expect(m).toContain(word);
      }
      expect(m).toContain(room.toFixed(2));
    });

    it("passes a stop of exactly the room, and lands there", () => {
      const room = rightRoom(rigBody([bake("ParamLift", { "1": flat(1, 0) })]));
      const model = rigBody([bake("ParamLift", { "1": flat(room, 0) })]);
      const got = landedBody(model, { ParamLift: 1 });
      expect(
        Math.max(...got.map(([x, y]) => Math.hypot(x - room, y))),
      ).toBeLessThan(0.01);
    });

    const two: IkiParameter[] = [
      lift(),
      { id: "ParamChest", name: "Chest", min: -1, max: 1, default: 0 },
    ];
    it("refuses two channels that each fit and leave the lattice together", () => {
      const m = refusal(() =>
        rigBody(
          [
            bake("ParamLift", { "1": flat(4, 0) }, 1, 1, "a"),
            bake("ParamChest", { "1": flat(4, 0) }, 1, 1, "b"),
          ],
          two,
        ),
      );
      expect(m).toContain("a");
      expect(m).toContain("b");
      expect(m).toContain("ParamLift");
      expect(m).toContain("ParamChest");
    });

    it("passes the pair scaled to fit, and a pair pulling opposite ways", () => {
      expect(() =>
        rigBody(
          [
            bake("ParamLift", { "1": flat(2.9, 0) }),
            bake("ParamChest", { "1": flat(2.9, 0) }),
          ],
          two,
        ),
      ).not.toThrow();
      expect(() =>
        rigBody(
          [
            bake("ParamLift", { "1": flat(5, 0) }),
            bake("ParamChest", { "1": flat(-5, 0) }),
          ],
          two,
        ),
      ).not.toThrow();
    });
  });
});
