import { describe, expect, it } from "vitest";
import { RIG_PLAN_FIELDS, type RigPlanField } from "@ikijs/editor";
import { parseIkiModel, type IkiModel } from "@ikijs/format";
import { AutoRigInputError } from "../src/limits";
import {
  MAX_LADDER_VALUES,
  MAX_LADDER_VALUES_WITH_SWEEP,
  formatLadderReport,
  ladderPoses,
  ladderValues,
  measureLadder,
  movedRegion,
  type LadderPose,
  type LadderReport,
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

// ── measuring ────────────────────────────────────────────────────────────────

const POSES: LadderPose[] = [
  { name: "ParamAngleX_-30", values: { ParamAngleX: -30 } },
  { name: "ParamAngleX_30", values: { ParamAngleX: 30 } },
];

interface PartSpec {
  id: string;
  /** Model px; the part's own size and the centre's offset from the canvas centre. */
  w?: number;
  h?: number;
  x?: number;
  y?: number;
  vertices?: number[];
  indices?: number[];
  /** x shift at ParamAngleX -30 and +30, as a fraction of the width. */
  shift?: [number, number];
  /** Per vertex, in place of `shift`. */
  perVertex?: (i: number) => [number, number];
}

const QUAD_V = [-0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, 0.5];
const QUAD_I = [0, 1, 2, 1, 3, 2];

function ladderModel(parts: PartSpec[]): IkiModel {
  return parseIkiModel({
    version: 1,
    name: "t",
    canvas: { width: 400, height: 400 },
    parameters: [{ id: "ParamAngleX", min: -30, max: 30, default: 0 }],
    parts: parts.map((p, order) => {
      const vertices = p.vertices ?? QUAD_V;
      const n = vertices.length / 2;
      const at = p.perVertex ?? (() => p.shift ?? [0, 0]);
      const offsets = (side: 0 | 1) =>
        Array.from({ length: n }, (_, i) => [at(i)[side], 0]).flat();
      return {
        id: p.id,
        color: [1, 1, 1, 1],
        width: p.w ?? 200,
        height: p.h ?? 200,
        transform: { x: p.x ?? 0, y: p.y ?? 0 },
        order,
        mesh: {
          vertices,
          uvs: vertices.map((v) => Math.min(1, Math.max(0, v + 0.5))),
          indices: p.indices ?? QUAD_I,
        },
        warps: [
          {
            parameter: "ParamAngleX",
            keyforms: [
              { value: -30, offsets: offsets(0) },
              { value: 0, offsets: offsets(0).map(() => 0) },
              { value: 30, offsets: offsets(1) },
            ],
          },
        ],
      };
    }),
  });
}

/** An n by n grid over the same box as the quad, two triangles a cell. */
function grid(n: number): { vertices: number[]; indices: number[] } {
  const vertices: number[] = [];
  for (let r = 0; r <= n; r++) {
    for (let c = 0; c <= n; c++) vertices.push(c / n - 0.5, r / n - 0.5);
  }
  const indices: number[] = [];
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const a = r * (n + 1) + c;
      indices.push(a, a + 1, a + n + 1, a + 1, a + n + 2, a + n + 1);
    }
  }
  return { vertices, indices };
}

describe("measureLadder", () => {
  it("reads the written difference as the largest, at its point and pose, with the mean", () => {
    // Only the top right vertex differs: 20 px at -30 (40 against 20) and
    // 10 px at +30 (30 against 20).
    const current = ladderModel([{ id: "p", shift: [-0.1, 0.1] }]);
    const other = ladderModel([
      {
        id: "p",
        perVertex: (i) => (i === 3 ? [-0.2, 0.15] : [-0.1, 0.1]),
      },
    ]);
    const [part] = measureLadder([current, other], 0, POSES);
    expect(part.id).toBe("p");
    expect(part.moves[0]).toBeNull();
    const move = part.moves[1]!;
    expect(move.largestPx).toBeCloseTo(20, 4);
    expect(move.pose).toBe("ParamAngleX_-30");
    expect(move.point[0]).toBeCloseTo(300, 4);
    expect(move.point[1]).toBeCloseTo(100, 4);
    expect(move.meanPx).toBeCloseTo(30 / 8, 4);
    expect(move.samples).toBe(4);
  });

  it("names the pose of the larger difference when it is the other", () => {
    const current = ladderModel([{ id: "p", shift: [-0.1, 0.1] }]);
    const other = ladderModel([{ id: "p", shift: [-0.15, 0.2] }]);
    const move = measureLadder([current, other], 0, POSES)[0].moves[1]!;
    expect(move.largestPx).toBeCloseTo(20, 4);
    expect(move.pose).toBe("ParamAngleX_30");
  });

  it("reads 0 for an identical part", () => {
    const current = ladderModel([{ id: "p", shift: [-0.1, 0.1] }]);
    const move = measureLadder([current, current], 0, POSES)[0].moves[1]!;
    expect(move.largestPx).toBe(0);
    expect(move.meanPx).toBe(0);
    expect(move.samples).toBe(4);
  });

  it("reads the same landing through another grid over the same box", () => {
    const g = grid(3);
    const current = ladderModel([{ id: "p", shift: [-0.1, 0.1] }]);
    const other = ladderModel([{ id: "p", ...g, shift: [-0.1, 0.1] }]);
    const move = measureLadder([current, other], 0, POSES)[0].moves[1]!;
    expect(move.largestPx).toBeCloseTo(0, 6);
    expect(move.samples).toBe(4);
  });

  it("reports a part whose rest mesh is collapsed as unmeasured", () => {
    const collapsed = (shift: [number, number]): PartSpec => ({
      id: "inner",
      vertices: [0, 0, 0, 0, 0, 0, 0, 0],
      shift,
    });
    const current = ladderModel([collapsed([-0.1, 0.1])]);
    const other = ladderModel([collapsed([-0.3, 0.3])]);
    const [part] = measureLadder([current, other], 0, POSES);
    expect(part.moves).toEqual([null, null]);
  });

  it("measures over the located samples only", () => {
    // Vertex 4 sits outside every triangle, so no rest triangle holds it.
    const v = [...QUAD_V, 0.9, 0.9];
    const spec = (far: number): PartSpec => ({
      id: "p",
      vertices: v,
      perVertex: (i) => (i === 4 ? [-far, far] : [-0.1, 0.1]),
    });
    const current = ladderModel([spec(0.1)]);
    const other = ladderModel([spec(0.5)]);
    const move = measureLadder([current, other], 0, POSES)[0].moves[1]!;
    expect(move.samples).toBe(4);
    expect(move.largestPx).toBeCloseTo(0, 6);
    expect(move.meanPx).toBeCloseTo(0, 6);
  });
});

describe("movedRegion", () => {
  const still: PartSpec = { id: "still", w: 20, h: 20, x: -190, y: 190 };

  it("boxes the landings of the points that moved, padded", () => {
    // +30: 20 px against 30 px; -30 the same. Landings span x 80..330, y 100..300.
    const current = ladderModel([{ id: "p", shift: [-0.1, 0.1] }, still]);
    const other = ladderModel([{ id: "p", shift: [-0.1, 0.15] }, still]);
    expect(movedRegion([current, other], 0, POSES)).toEqual({
      x: 55,
      y: 75,
      w: 300,
      h: 250,
    });
  });

  it("takes the ladder's lowest and highest model, whichever is the current", () => {
    const low = ladderModel([{ id: "p", shift: [-0.1, 0.1] }]);
    const mid = ladderModel([{ id: "p", shift: [-0.1, 0.3] }]);
    const high = ladderModel([{ id: "p", shift: [-0.1, 0.15] }]);
    expect(movedRegion([low, mid, high], 1, POSES)).toEqual({
      x: 55,
      y: 75,
      w: 300,
      h: 250,
    });
  });

  it("clamps the padded box to the canvas", () => {
    const at = (shift: [number, number]): PartSpec => ({
      id: "p",
      w: 100,
      h: 100,
      x: -150,
      shift,
    });
    const region = movedRegion(
      [ladderModel([at([-0.1, 0.1])]), ladderModel([at([-0.1, 0.2])])],
      0,
      POSES,
    );
    expect(region).toEqual({ x: 0, y: 137, w: 133, h: 126 });
  });

  it("widens a long thin box to at most 3:1", () => {
    const flat = (shift: [number, number]): PartSpec => ({
      id: "p",
      h: 10,
      shift,
    });
    expect(
      movedRegion(
        [ladderModel([flat([-0.1, 0.1])]), ladderModel([flat([-0.1, 0.15])])],
        0,
        POSES,
      ),
    ).toEqual({ x: 55, y: 150, w: 300, h: 100 });
  });

  it("gives none when no point moves more than 0.5 px", () => {
    const current = ladderModel([{ id: "p", shift: [-0.1, 0.1] }]);
    const same = ladderModel([{ id: "p", shift: [-0.1, 0.1] }]);
    const near = ladderModel([{ id: "p", shift: [-0.1, 0.1 + 0.4 / 200] }]);
    expect(movedRegion([current, same], 0, POSES)).toBeNull();
    expect(movedRegion([current, near], 0, POSES)).toBeNull();
  });

  it("leaves a sample without a landing out of the box", () => {
    const v = [...QUAD_V, 0.9, 0.9];
    const spec = (far: number): PartSpec => ({
      id: "p",
      vertices: v,
      perVertex: (i) => (i === 4 ? [-far, far] : [-0.1, 0.1]),
    });
    expect(
      movedRegion(
        [ladderModel([spec(0.1)]), ladderModel([spec(0.5)])],
        0,
        POSES,
      ),
    ).toBeNull();
  });
});

// ── the report ───────────────────────────────────────────────────────────────

const move = (largestPx: number, pose = "ParamAngleX_-30") => ({
  largestPx,
  point: [100, 300] as [number, number],
  pose,
  meanPx: largestPx / 2,
  samples: 4,
});

function report(over: Partial<LadderReport> = {}): LadderReport {
  const turn = {
    achieved: { eyeShift: 0.5, farEyeRatio: 0.8, silhouetteRatio: 0.9 },
    clamped: [] as string[],
  };
  return {
    field: "hair.crown",
    current: 0.25,
    values: [0, 0.25, 0.5],
    recommended: [0, 0.5],
    step: 0.25,
    poses: ["ParamAngleX_-30", "ParamAngleX_30"],
    sheet: "out/sheet.png",
    crops: ["out/crops-ParamAngleX_-30.png", "out/crops-ParamAngleX_30.png"],
    region: { x: 55, y: 75, w: 300, h: 250 },
    rows: [
      {
        value: 0,
        effective: 0,
        requested: 0,
        clampedAt: null,
        turn,
        folds: { count: 2, added: ["hair_front"] },
        model: "out/v0/model.iki",
        sweepSheet: "out/v0/turn/sheet.png",
      },
      {
        value: 0.25,
        effective: 0.25,
        requested: 0.25,
        clampedAt: null,
        turn,
        folds: { count: 1, added: [] },
        model: "out/v0.25/model.iki",
        sweepSheet: "out/v0.25/turn/sheet.png",
      },
      {
        value: 0.5,
        effective: 0.4,
        requested: 0.5,
        clampedAt: 0.4,
        turn: null,
        folds: { count: 1, added: [] },
        model: "out/v0.5/model.iki",
        sweepSheet: "out/v0.5/turn/sheet.png",
      },
    ],
    parts: [
      {
        id: "hair_front",
        moves: [move(3.78), null, move(2.5, "ParamAngleX_30")],
      },
      { id: "face", moves: [move(0.01), null, move(0.02)] },
      { id: "body", moves: [move(0), null, move(0)] },
      { id: "mouth_inner", moves: [null, null, null] },
    ],
    custom: [],
    bakes: false,
    ...over,
  };
}

describe("formatLadderReport", () => {
  it("heads the report with the field, the values and the poses", () => {
    const text = formatLadderReport(report());
    expect(text.split("\n")[0]).toBe(
      "LADDER hair.crown: current 0.25, values 0 0.25 0.5, recommended 0..0.5 step 0.25, poses ParamAngleX_-30 ParamAngleX_30",
    );
    expect(text).toContain("SHEET out/sheet.png");
    expect(text).toContain("CROP out/crops-ParamAngleX_-30.png");
    expect(text).toContain("REGION x 55 y 75 w 300 h 250");
  });

  it("writes a VALUE line per value, with the current one marked", () => {
    const lines = formatLadderReport(report())
      .split("\n")
      .filter((l) => l.startsWith("VALUE"));
    expect(lines).toHaveLength(3);
    expect(lines[0]).toMatch(/^VALUE 0: hair\.crown=0;/);
    expect(lines[1]).toMatch(/^VALUE 0\.25 \(current\): /);
    expect(lines[0]).toContain(
      "turn eyeShift 0.5 farEyeRatio 0.8 silhouetteRatio 0.9 clamped none",
    );
    expect(lines[0]).toContain("folds 2 (new hair_front)");
    expect(lines[1]).toContain("folds 1");
    expect(lines[1]).not.toContain("new");
    expect(lines[0]).toContain("model out/v0/model.iki");
    expect(lines[0]).toContain("sweep out/v0/turn/sheet.png");
  });

  it("shows a clamp, and turn none for a result with no turn report", () => {
    const line = formatLadderReport(report())
      .split("\n")
      .find((l) => l.startsWith("VALUE 0.5"))!;
    expect(line).toContain("hair.crown=0.4 (requested 0.5, clamped at 0.4)");
    expect(line).toContain("turn none");
  });

  it("names the sweep sheet only with sweeps", () => {
    const base = report();
    const rows = base.rows.map((r) => ({ ...r, sweepSheet: undefined }));
    const text = formatLadderReport({ ...base, rows });
    expect(text).not.toContain("sweep ");
  });

  it("writes MOVED lines for parts at 0.05 px or more, and counts the rest", () => {
    const text = formatLadderReport(report());
    const moved = text.split("\n").filter((l) => l.startsWith("MOVED"));
    expect(moved).toEqual([
      "MOVED hair_front: 0 3.78px at (100, 300) ParamAngleX_-30 mean 1.89px; 0.5 2.5px at (100, 300) ParamAngleX_30 mean 1.25px",
    ]);
    expect(text).toContain("2 parts moved less than 0.05 px");
  });

  it("writes UNMEASURED only when a part has no comparable sample", () => {
    expect(formatLadderReport(report())).toContain("UNMEASURED mouth_inner");
    const parts = report().parts.filter((p) => p.id !== "mouth_inner");
    expect(formatLadderReport(report({ parts }))).not.toContain("UNMEASURED");
  });

  it("writes CUSTOM lines only with custom parts, and BAKES only with bakes", () => {
    const plain = formatLadderReport(report());
    expect(plain).not.toContain("CUSTOM");
    expect(plain).not.toContain("BAKES");
    const text = formatLadderReport(
      report({
        custom: [
          {
            id: "hairpin",
            values: [
              { tie: 1.1, slide: 2.995, ok: false },
              { tie: 1.1, slide: 0.772, ok: true },
              { tie: null, slide: 7.041, ok: false },
            ],
          },
        ],
        bakes: true,
      }),
    );
    expect(text).toContain(
      "CUSTOM hairpin: 0 tie 1.1px slide 2.995px FAIL; 0.25 tie 1.1px slide 0.772px pass; 0.5 tie - slide 7.041px FAIL",
    );
    expect(text).toMatch(/^BAKES: .*applied unchanged at every value/m);
  });

  it("says there is no region, and lists no crop beside it", () => {
    const text = formatLadderReport(report({ region: null, crops: [] }));
    expect(text).toMatch(
      /NO REGION: no sample moved more than 0\.5 px between 0 and 0\.5/,
    );
    expect(text).toContain("rig the same picture");
    expect(text).not.toContain("CROP");
    expect(text).not.toContain("REGION x");
  });
});
