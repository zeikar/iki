import { afterAll, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { RIG_PLAN_FIELDS, type RigPlanField } from "@ikijs/editor";
import { parseIkiModel, type IkiModel } from "@ikijs/format";
import { AutoRigInputError } from "../src/limits";
import { composeLayersFromParts } from "../src/compose";
import { probeRig } from "../src/probe";
import { findBrowser } from "../src/render-browser";
import { renderPoses } from "../src/render-poses";
import { sheetGrid } from "../src/sheet";
import { textSize } from "../src/illustration-grid";
import { autoRigFromLayers } from "../src/tools";
import { writePartsSet } from "./helpers/parts";
import {
  MAX_LADDER_VALUES,
  MAX_LADDER_VALUES_WITH_SWEEP,
  formatLadderReport,
  ladderPoses,
  ladderValues,
  measureLadder,
  movedRegion,
  overviewLabel,
  renderRigPlanLadder,
  rowMark,
  valueMark,
  type LadderInput,
  type LadderPose,
  type LadderReport,
} from "../src/rig-plan-ladder";

// Both delegate to the real ones unless a test swaps one in for a call.
vi.mock("../src/tools", async (importOriginal) => {
  const real = await importOriginal<typeof import("../src/tools")>();
  return { ...real, autoRigFromLayers: vi.fn(real.autoRigFromLayers) };
});
vi.mock("../src/render-poses", async (importOriginal) => {
  const real = await importOriginal<typeof import("../src/render-poses")>();
  return { ...real, renderPoses: vi.fn(real.renderPoses) };
});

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

  it("keeps the current value as passed, not the grid value it rounds to", () => {
    const f = field("turn.featureLead");
    const current = 1.1 + 0.1;
    const out = ladderValues(f, current);
    expect(out).toContain(current);
    expect(out).toHaveLength(9);
    expect(ladderValues(f, current, [1, 1.2])).toEqual([1, current]);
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
    { id: "ParamAngleY", default: 0 },
    { id: "ParamEyeLOpen", default: 1 },
    { id: "ParamEyeROpen", default: 1 },
    { id: "ParamHairSwayX", default: 0 },
    { id: "ParamHairBackSway", default: 0 },
  ]);

  it("puts the torso on both parameters that turn it", () => {
    const body = model([
      { id: "ParamAngleX", default: 0 },
      { id: "ParamBodyAngleX", default: 0 },
    ]);
    expect(ladderPoses(field("body.angle"), body).map((p) => p.values)).toEqual(
      [
        { ParamBodyAngleX: -10 },
        { ParamBodyAngleX: -5 },
        { ParamBodyAngleX: 5 },
        { ParamBodyAngleX: 10 },
        { ParamAngleX: 15 },
        { ParamAngleX: 30 },
      ],
    );
  });

  it("puts the nod on ParamAngleY alone", () => {
    expect(ladderPoses(field("nod.angle"), head).map((p) => p.values)).toEqual([
      { ParamAngleY: -30 },
      { ParamAngleY: -15 },
      { ParamAngleY: 15 },
      { ParamAngleY: 30 },
    ]);
  });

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

  it("gives each swing at two values for hair.sway", () => {
    expect(ladderPoses(field("hair.sway"), head).map((p) => p.values)).toEqual([
      { ParamHairSwayX: 10 },
      { ParamHairSwayX: 20 },
      { ParamHairBackSway: 6 },
      { ParamHairBackSway: 12 },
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

  it("measures a 40,000-vertex part through an identical rest mesh in about a second", () => {
    const g = grid(200);
    const current = ladderModel([{ id: "p", ...g, shift: [-0.1, 0.1] }]);
    const other = ladderModel([{ id: "p", ...g, shift: [-0.2, 0.2] }]);
    const started = Date.now();
    const move = measureLadder([current, other], 0, POSES)[0].moves[1]!;
    expect(Date.now() - started).toBeLessThan(3000);
    expect(move.samples).toBe(201 * 201);
    expect(move.largestPx).toBeCloseTo(20, 4);
  }, 120_000);

  it("lands a vertex through the first triangle that holds it, as probe_rig does, where the mesh overlaps itself", () => {
    // Vertices 4 to 6 sit inside the quad and form a triangle of their own:
    // the quad's triangles hold them first, so a move of those vertices alone
    // moves nothing the probe lands.
    const v = [...QUAD_V, -0.1, -0.1, 0.1, -0.1, 0, 0.1];
    const spec = (far: number): PartSpec => ({
      id: "p",
      vertices: v,
      indices: [...QUAD_I, 4, 5, 6],
      perVertex: (i) => (i >= 4 ? [-far, far] : [-0.1, 0.1]),
    });
    const move = measureLadder(
      [ladderModel([spec(0.1)]), ladderModel([spec(0.5)])],
      0,
      POSES,
    )[0].moves[1]!;
    expect(move.largestPx).toBeLessThan(1e-3);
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

  it("prints field values exactly and measurements to a millipixel", () => {
    const text = formatLadderReport(
      report({
        current: 0.0625,
        values: [0.0625, 0.063],
        rows: report()
          .rows.slice(0, 2)
          .map((r, i) => ({
            ...r,
            value: [0.0625, 0.063][i],
            effective: [0.0625, 0.063][i],
          })),
      }),
    );
    expect(text).toContain("current 0.0625, values 0.0625 0.063,");
    expect(text).toContain("VALUE 0.0625 (current): hair.crown=0.0625;");
    expect(text).toContain("VALUE 0.063: hair.crown=0.063;");
  });

  it("prints a MOVED point's rest coordinates as the rest mesh has them", () => {
    const at: [number, number] = [527, 582.9999923706055];
    const parts = [
      { id: "nose", moves: [{ ...move(3.78), point: at }, null, null] },
    ];
    expect(formatLadderReport(report({ parts }))).toContain(
      "0 3.78px at (527, 582.9999923706055) ParamAngleX_-30",
    );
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

// ── renderRigPlanLadder ──────────────────────────────────────────────────────

// Temp dirs live UNDER cwd (node_modules is gitignored), as the other tests do.
const createdDirs: string[] = [];
function tmpDir(): string {
  const d = fs.mkdtempSync(
    path.join(process.cwd(), "node_modules", ".iki-mcp-ladder-"),
  );
  createdDirs.push(d);
  return d;
}
afterAll(() => {
  for (const d of createdDirs) fs.rmSync(d, { recursive: true, force: true });
});

describe("overviewLabel", () => {
  it("uses only characters the bitmap font draws (no space)", () => {
    const label = overviewLabel("[0.25]", POSES[0]);
    expect(label).toBe("[0.25]_AX_-30");
    expect(label).toMatch(/^[0-9A-Za-z._[\]-]+$/);
  });

  it("keeps every catalog pose's exact value in the longest overview", () => {
    const declared = model([
      { id: "ParamAngleX", default: 0 },
      { id: "ParamAngleY", default: 0 },
      { id: "ParamBodyAngleX", default: 0 },
      { id: "ParamEyeLOpen", default: 1 },
      { id: "ParamEyeROpen", default: 1 },
      { id: "ParamHairSwayX", default: 0 },
      { id: "ParamHairBackSway", default: 0 },
    ]);
    const advance = textSize("ab").w - textSize("a").w;
    for (const f of RIG_PLAN_FIELDS) {
      const poses = ladderPoses(f, declared);
      const grid = sheetGrid(
        MAX_LADDER_VALUES * poses.length,
        { w: 720, h: 720 },
        { cols: poses.length },
      );
      const fits = Math.floor((grid.cell.w - textSize("a").w) / advance) + 1;
      const labels = new Set<string>();
      for (let i = 0; i < MAX_LADDER_VALUES; i++) {
        for (const p of poses) {
          const label = overviewLabel(rowMark(i, i === 9), p);
          expect(label.length).toBeLessThanOrEqual(fits);
          const [, v] = Object.entries(p.values)[0];
          expect(label).toMatch(new RegExp(`_${v}$`));
          labels.add(label);
        }
      }
      expect(labels.size).toBe(MAX_LADDER_VALUES * poses.length);
    }
  });

  it("marks a row by its place in the report, and a crop by its exact value", () => {
    expect(rowMark(2, false)).toBe("r3");
    expect(rowMark(9, true)).toBe("[r10]");
    expect(valueMark(0.0625, true)).toBe("[0.0625]");
    expect(valueMark(0.063, false)).toBe("0.063");
  });
});

describe("renderRigPlanLadder refusals", () => {
  const layers = [{ path: "never-read.png" }];
  const refusal = async (over: Partial<LadderInput>) => {
    const r = await renderRigPlanLadder({
      layers,
      field: "hair.crown",
      outDir: tmpDir(),
      ...over,
    });
    if (r.ok) throw new Error("expected a refusal");
    return r;
  };

  it("refuses a field not in the catalog", async () => {
    const r = await refusal({ field: "hair.nope" });
    expect(r.kind).toBe("refusal");
    expect(r.error).toMatch(/^field "hair\.nope" is not one of turn\.amount/);
  });

  it("refuses hair.outlineFollow without values", async () => {
    const r = await refusal({ field: "hair.outlineFollow" });
    expect(r.error).toMatch(/pass values/);
  });

  it("refuses a value out of range, and five values with sweep", async () => {
    expect((await refusal({ values: [0.5, 2] })).error).toMatch(/^values\[1\]/);
    const r = await refusal({
      field: "turn.amount",
      values: [0.5, 0.6, 0.7, 0.8, 0.9],
      sweep: true,
    });
    expect(r.error).toMatch(/more than 4 with sweep/);
  });

  it.each([
    ["null", { hair: { crown: null } }, undefined],
    ["a string", { hair: { crown: "0.5" } }, undefined],
    ["a value just past the range", { hair: { crown: 1.0000000001 } }, [0, 1]],
  ])(
    "refuses a rigPlan whose current value is %s, by its path",
    async (_, rigPlan, values) => {
      const r = await refusal({ rigPlan: rigPlan as never, values });
      expect(r.kind).toBe("refusal");
      expect(r.error).toMatch(/rigPlan\.hair\.crown/);
    },
  );

  it("refuses an outDir outside the working directory", async () => {
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), "iki-ladder-out-"));
    createdDirs.push(outside);
    const r = await refusal({ outDir: outside });
    expect(r.error).toMatch(/escapes the working directory/);
  });

  it("refuses without a browser and leaves outDir empty", async () => {
    const outDir = tmpDir();
    const was = process.env.CHROME_PATH;
    process.env.CHROME_PATH = path.join(outDir, "not-a-browser");
    try {
      const r = await refusal({ outDir });
      expect(r.kind).toBe("refusal");
    } finally {
      if (was === undefined) delete process.env.CHROME_PATH;
      else process.env.CHROME_PATH = was;
    }
    expect(fs.readdirSync(outDir)).toEqual([]);
  });
});

describe.skipIf(findBrowser() === undefined)(
  "renderRigPlanLadder in a browser",
  () => {
    const fixtures = new Map<string, { layers: { path: string }[] }>();
    async function parts(omit: string[] = []) {
      const key = omit.join(",");
      const cached = fixtures.get(key);
      if (cached) return cached;
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "iki-ladder-parts-"));
      createdDirs.push(dir);
      await writePartsSet(dir, { omit });
      const work = tmpDir();
      const composed = await composeLayersFromParts({
        partsDir: dir,
        outDir: work,
      });
      if (!composed.ok) throw new Error(composed.error);
      const made = { layers: composed.layers.map((l) => ({ path: l.path })) };
      fixtures.set(key, made);
      return made;
    }

    const ok = async (input: LadderInput) => {
      const r = await renderRigPlanLadder(input);
      if (!r.ok) throw new Error(r.error);
      return r;
    };

    it("rigs turn.amount at two values and writes models, stills, sheets and crops", async () => {
      const { layers } = await parts();
      const outDir = tmpDir();
      const r = await ok({
        layers,
        field: "turn.amount",
        values: [1.3],
        outDir,
      });
      const real = fs.realpathSync(outDir);

      expect(r.values.map((v) => v.value)).toEqual([1, 1.3]);
      expect(r.values.map((v) => v.current)).toEqual([true, false]);
      for (const v of r.values) {
        expect(v.model).toBe(path.join(real, `v${v.value}`, "model.iki"));
        expect(fs.existsSync(v.model)).toBe(true);
        expect(v.turn).toBeDefined();
        expect(v.sweepSheet).toBeUndefined();
        expect(fs.existsSync(path.join(v.dir, "turn"))).toBe(false);
        for (const p of r.poses) {
          expect(fs.existsSync(path.join(v.dir, `${p.name}.png`))).toBe(true);
          expect(fs.existsSync(path.join(v.dir, `${p.name}-crop.png`))).toBe(
            true,
          );
        }
      }
      // No model anywhere else under the output directory.
      const iki = fs
        .readdirSync(real, { recursive: true })
        .map(String)
        .filter((f) => f.endsWith(".iki"));
      expect(iki.sort()).toEqual(["v1.3/model.iki", "v1/model.iki"]);

      expect(r.sheet).toBe(path.join(real, "sheet.png"));
      const sheet = await sharp(r.sheet).metadata();
      expect(sheet.width).toBeLessThanOrEqual(2000);
      expect(sheet.height).toBeLessThanOrEqual(2000);
      expect(r.region).not.toBeNull();
      expect(r.crops).toEqual(
        r.poses.map((p) => path.join(real, `crops-${p.name}.png`)),
      );
      for (const [i, crop] of r.crops.entries()) {
        const meta = await sharp(crop).metadata();
        const one = await sharp(
          path.join(r.values[0].dir, `${r.poses[i].name}-crop.png`),
        ).metadata();
        const grid = sheetGrid(
          2,
          { w: one.width!, h: one.height! },
          { cols: 2 },
        );
        expect(grid.rows).toBe(1);
        expect(grid.cell.w).toBeLessThanOrEqual(720);
        expect([meta.width, meta.height]).toEqual([grid.width, grid.height]);
      }

      // The report numbers equal two direct probes.
      const move = r.values[1].moved.find((m) => m.id === "face")!;
      expect(move.largestPx).toBeGreaterThan(0);
      expect(move.samples).toBeGreaterThan(0);
      expect(r.report).toMatch(/^MOVED face: /m);
      const pose = r.poses.find((p) => p.name === move.pose)!.values;
      const displacement = async (modelPath: string) => {
        const p = await probeRig({
          modelPath,
          queries: [
            { op: "displacement", part: "face", points: [move.point], pose },
          ],
        });
        if (!p.ok || !("results" in p)) throw new Error("probe failed");
        const q = p.results[0];
        if (q.op === "paint" || q.points[0] === null) {
          throw new Error("no landing");
        }
        return q.points[0];
      };
      const a = await displacement(r.values[0].model);
      const b = await displacement(r.values[1].model);
      expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeCloseTo(
        move.largestPx,
        1,
      );
      expect(r.report).not.toContain("NO REGION");
    }, 120_000);

    // The two sweeps take up to a minute under CI's coverage run.
    it("returns each value's turn sweep sheet with sweep: true", async () => {
      const { layers } = await parts();
      const r = await ok({
        layers,
        field: "turn.amount",
        values: [1.3],
        outDir: tmpDir(),
        sweep: true,
      });
      for (const v of r.values) {
        expect(v.sweepSheet).toBe(path.join(v.dir, "turn", "sheet.png"));
        expect(fs.existsSync(v.sweepSheet!)).toBe(true);
      }
      expect(r.report).toContain("sweep ");
    }, 180_000);

    it("sweeps the nod of a field that is judged on it", async () => {
      const { layers } = await parts();
      const r = await ok({
        layers,
        rigPlan: { turn: { angle: 28 } },
        field: "nod.angle",
        values: [25],
        outDir: tmpDir(),
        sweep: true,
      });
      expect(r.values.map((v) => v.sweepSheet)).toEqual(
        r.values.map((v) => path.join(v.dir, "turn-nod", "sheet.png")),
      );
    }, 180_000);

    it("counts the folds the render found at the poses it was asked for", async () => {
      const { layers } = await parts();
      const real = (input: Parameters<typeof renderPoses>[0]) =>
        vi
          .importActual<
            typeof import("../src/render-poses")
          >("../src/render-poses")
          .then((m) => m.renderPoses(input));
      vi.mocked(renderPoses)
        .mockImplementationOnce(real)
        .mockImplementationOnce(async (input) => {
          const r = await real(input);
          if (!r.ok) return r;
          const flipped = {
            target: { kind: "part" as const, id: "only_at_asked_pose" },
            kind: "flip" as const,
          };
          return {
            ...r,
            folds: { ...r.folds, offenders: [...r.folds.offenders, flipped] },
          };
        });
      const out = await ok({
        layers,
        field: "turn.amount",
        values: [1.3],
        outDir: tmpDir(),
      });
      expect(out.values[1].folds.added).toEqual(["part only_at_asked_pose"]);
      expect(out.values[1].folds.count).toBe(out.values[0].folds.count + 1);
      expect(out.report).toContain("(new part only_at_asked_pose)");
    }, 120_000);

    it("stamps the models with the generator it is given", async () => {
      const { layers } = await parts();
      const generator = {
        tool: "@ikijs/mcp@9.9.9",
        rigger: "@ikijs/editor@9.9.9",
      };
      const out = await ok({
        layers,
        field: "turn.amount",
        values: [1.3],
        outDir: tmpDir(),
        generator,
      });
      for (const v of out.values) {
        expect(JSON.parse(fs.readFileSync(v.model, "utf8")).generator).toEqual(
          generator,
        );
      }
    }, 120_000);

    it("refuses a field a turnTargets cue fitted, rendering nothing", async () => {
      const { layers } = await parts();
      const base = await autoRigFromLayers({
        layers,
        outputPath: path.join(tmpDir(), "base.iki"),
      });
      if (!base.ok || !base.turn) throw new Error("no base turn");
      const outDir = tmpDir();
      const r = await renderRigPlanLadder({
        layers,
        field: "turn.amount",
        values: [1.3],
        outDir,
        turnTargets: { eyeShift: base.turn.achieved.eyeShift * 0.9 },
      });
      expect(r.ok).toBe(false);
      if (r.ok) return;
      expect(r.kind).toBe("refusal");
      expect(r.error).toMatch(/turn\.amount/);
      expect(r.error).toMatch(/turnTargets\.eyeShift/);
      expect(fs.existsSync(path.join(outDir, "sheet.png"))).toBe(false);
      const pngs = fs
        .readdirSync(outDir, { recursive: true })
        .map(String)
        .filter((f) => f.endsWith(".png"));
      expect(pngs).toEqual([]);
    }, 120_000);

    it("refuses a field a projected turn leaves nothing to do, and the angle a cue fitted", async () => {
      const { layers } = await parts();
      const refused = async (over: Partial<LadderInput>) => {
        const r = await renderRigPlanLadder({
          layers,
          field: "turn.angle",
          outDir: tmpDir(),
          ...over,
        });
        if (r.ok) throw new Error("expected a refusal");
        expect(r.kind).toBe("refusal");
        return r.error;
      };
      expect(
        await refused({
          field: "hair.crown",
          values: [0.5],
        }),
      ).toContain("Set rigPlan.turn.angle to 0");
      // Try both the parallax (only amount is fitted) and a projected turn.
      expect(
        await refused({
          values: [28],
          rigPlan: { turn: { angle: 0 } },
          turnTargets: { eyeShift: 0.15 },
        }),
      ).toMatch(/^turn\.angle is fitted by turnTargets\.eyeShift/);
    }, 120_000);

    it("ladders normally on a set with no nose, which ignores turnTargets", async () => {
      const { layers } = await parts(["nose.png"]);
      const r = await ok({
        layers,
        field: "turn.amount",
        values: [1.3],
        outDir: tmpDir(),
        turnTargets: { eyeShift: 0.2 },
      });
      expect(r.values[0].effective).not.toBe(r.values[1].effective);
      for (const v of r.values) expect(v.turn).toBeUndefined();
      expect(r.report).toContain("turn none");
    }, 120_000);

    it("reports no region when the values rig one model, listing and removing no crop", async () => {
      const { layers } = await parts();
      const outDir = tmpDir();
      const planted = path.join(outDir, "crops-old.png");
      fs.writeFileSync(planted, "earlier call");
      const r = await ok({
        layers,
        rigPlan: { turn: { angle: 0 } },
        field: "hair.outlineFollow",
        values: [0.1],
        outDir,
      });
      const [a, b] = r.values.map((v) => fs.readFileSync(v.model));
      expect(a.equals(b)).toBe(true);
      expect(r.region).toBeNull();
      expect(r.crops).toEqual([]);
      expect(r.report).toContain("NO REGION");
      expect(fs.existsSync(r.sheet)).toBe(true);
      expect(fs.readFileSync(planted, "utf8")).toBe("earlier call");
    }, 120_000);

    describe("stops", () => {
      it("stops on a render that could not load a texture, writing no sheet", async () => {
        const { layers } = await parts();
        const outDir = tmpDir();
        vi.mocked(renderPoses).mockImplementationOnce(async (input) => {
          const real = await vi
            .importActual<
              typeof import("../src/render-poses")
            >("../src/render-poses")
            .then((m) => m.renderPoses(input));
          return real.ok ? { ...real, failedTextures: [2, 5] } : real;
        });
        const r = await renderRigPlanLadder({
          layers,
          field: "turn.amount",
          values: [1.3],
          outDir,
        });
        expect(r.ok).toBe(false);
        if (r.ok) return;
        expect(r.kind).toBe("stop");
        expect(r.error).toBe(
          "LADDER STOPPED: turn.amount 1: the render could not load texture 2, 5",
        );
        expect(fs.existsSync(path.join(outDir, "sheet.png"))).toBe(false);
      }, 120_000);

      it("stops on a rig whose custom gate threw, before any render", async () => {
        const { layers } = await parts();
        const outDir = tmpDir();
        vi.mocked(renderPoses).mockClear();
        vi.mocked(autoRigFromLayers).mockImplementationOnce(async (input) => {
          const real = await vi
            .importActual<typeof import("../src/tools")>("../src/tools")
            .then((m) => m.autoRigFromLayers(input));
          if (!real.ok) return real;
          return {
            ...real,
            customParts: {
              parts: [],
              gate: {
                ok: false,
                faceWidth: 0,
                limits: {} as never,
                poses: 0,
                parts: [],
                failed: ["gate error: boom"],
              },
            },
          };
        });
        const r = await renderRigPlanLadder({
          layers,
          field: "turn.amount",
          values: [1.3],
          outDir,
        });
        expect(r.ok).toBe(false);
        if (r.ok) return;
        expect(r.kind).toBe("stop");
        expect(r.error).toBe(
          "LADDER STOPPED: turn.amount 1: custom gate error: boom",
        );
        expect(vi.mocked(renderPoses)).not.toHaveBeenCalled();
      }, 120_000);
    });
  },
);
