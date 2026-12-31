import { describe, expect, it } from "vitest";
import {
  StandardParameter as P,
  type IkiGrid2DWarp,
  type IkiModel,
  type IkiPart,
} from "@ikijs/format";
import {
  PatchError,
  generateIkiFromLayerSet,
  type PatchReport,
  type RigPatch,
  type TurnSolveReport,
} from "@ikijs/editor";
import { GRID_X, Y_STOPS } from "../src/auto-rig/grid";
import { boxOfLayer, roundTo, type Box } from "../src/auto-rig/layout";
import { applyPatches } from "../src/auto-rig/patches";
import { CANVAS, character } from "./helpers/character";
import { fullBody } from "./helpers/full-body";

const { layers, options } = character();
const layerOf = (role: string) => layers.find((l) => l.role === role)!;
/** The unit of `by` and `falloff`. */
const FACE_W = layerOf("face").cropW;
/** Half the rig's rounding of a projected grid offset (0.001 px) and of a part's (1e-4
 *  of its box): how far a patched offset may sit from old + delta. */
const GRID_TOL = 0.0005 + 1e-9;
const PART_TOL = 0.5e-4 + 1e-9;

interface Rigged {
  model: IkiModel;
  turn?: TurnSolveReport;
  patches?: PatchReport[];
}

function rig(patches?: RigPatch[]): Rigged {
  let turn: TurnSolveReport | undefined;
  let applied: PatchReport[] | undefined;
  const model = generateIkiFromLayerSet(layers, CANVAS, {
    ...options,
    patches,
    onTurnSolved: (r) => {
      turn = r;
    },
    onPatchesApplied: (r) => {
      applied = r;
    },
  });
  return { model, turn, patches: applied };
}

const base = rig();

/** A feature grid's rest points and its `warp2d`. */
function gridOf(model: IkiModel, id: string) {
  const d = model.deformers!.find((q) => q.id === id);
  if (d?.kind !== "warp" || d.warp2d === undefined) {
    throw new Error(`${id} is not a feature grid`);
  }
  const points: [number, number][] = [];
  for (let k = 0; k < d.grid.points.length; k += 2) {
    points.push([d.grid.points[k], d.grid.points[k + 1]]);
  }
  return { cols: d.grid.cols, points, warp2d: d.warp2d };
}

/** `warp2d`'s keyform at (`ax`, `ay`). */
const stopOf = (w: IkiGrid2DWarp, ax: number, ay: number) =>
  w.keyforms2d[
    w.valuesY.indexOf(ay) * w.valuesX.length + w.valuesX.indexOf(ax)
  ];

const partOf = (model: IkiModel, id: string): IkiPart =>
  model.parts.find((p) => p.id === id)!;

/** A part's keyform at `param` = `value` (the first, as the applier picks). */
function keyformOf(model: IkiModel, id: string, param: string, value: number) {
  return partOf(model, id)
    .warps!.filter((w) => w.parameter === param)
    .flatMap((w) => w.keyforms)
    .find((k) => k.value === value)!;
}

/** The point indices whose rest position lies in `role`'s rest box over
 *  fractions `x` and `y` (y down), as a region names them. */
function insideRegion(
  points: [number, number][],
  role: string,
  x: [number, number],
  y: [number, number],
): number[] {
  const b = boxOfLayer(layerOf(role));
  const w = b.x1 - b.x0;
  const h = b.y1 - b.y0;
  return points.flatMap(([px, py], i) =>
    px >= b.x0 + x[0] * w &&
    px <= b.x0 + x[1] * w &&
    py <= b.y1 - y[0] * h &&
    py >= b.y1 - y[1] * h
      ? [i]
      : [],
  );
}

const R30 = { [P.AngleX]: -30, [P.AngleY]: 0 };
const WHOLE: Pick<RigPatch["region"], "x" | "y"> = { x: [0, 1], y: [0, 1] };

/** The far side of the turn, over the whole right eye: right and a little
 *  up on screen. */
const gridOp: RigPatch = {
  target: "eyeWarp_R",
  at: R30,
  region: { role: "eye_R", ...WHOLE },
  by: { dx: 0.01, dy: -0.005 },
};
const gridInside = insideRegion(
  gridOf(base.model, "eyeWarp_R").points,
  "eye_R",
  [0, 1],
  [0, 1],
);

/** The plate's middle on the turn: right and down on screen. Its edges sit
 *  between the plate's vertex columns and rows. */
const FACE_X: [number, number] = [0.31, 0.69];
const FACE_Y: [number, number] = [0.3, 0.5];
const faceOp: RigPatch = {
  target: "face",
  at: { [P.AngleX]: -30 },
  region: { role: "face", x: FACE_X, y: FACE_Y },
  by: { dx: 0.01, dy: 0.02 },
};
const faceVertices = partOf(base.model, "face").mesh!.vertices;
/** The plate's vertices across its rest box, from the left and the top. */
const faceFractions = Array.from(
  { length: faceVertices.length / 2 },
  (_, i): [number, number] => [
    faceVertices[2 * i] + 0.5,
    0.5 - faceVertices[2 * i + 1],
  ],
);
const faceInside = faceFractions.flatMap(([u, t], i) =>
  u >= FACE_X[0] && u <= FACE_X[1] && t >= FACE_Y[0] && t <= FACE_Y[1]
    ? [i]
    : [],
);

describe("rig patches: replay", () => {
  it("leaves the rig byte-identical without patches, or with none", () => {
    const absent = JSON.stringify(
      generateIkiFromLayerSet(layers, CANVAS, options),
    );
    const empty = rig([]);
    expect(JSON.stringify(base.model)).toBe(absent);
    expect(JSON.stringify(empty.model)).toBe(absent);
    // The echo comes whenever patches are given, an empty list included.
    expect(base.patches).toBeUndefined();
    expect(empty.patches).toEqual([]);
  });

  it("moves only the named grid stop and carries its correction linearly to rest", () => {
    expect(gridInside.length).toBeGreaterThan(0);
    const { model } = rig([gridOp]);
    const before = gridOf(base.model, "eyeWarp_R");
    const after = gridOf(model, "eyeWarp_R");
    const was = stopOf(before.warp2d, -30, 0).offsets;
    const now = stopOf(after.warp2d, -30, 0).offsets;
    before.points.forEach((_, i) => {
      const dx = now[2 * i] - was[2 * i];
      const dy = now[2 * i + 1] - was[2 * i + 1];
      if (gridInside.includes(i)) {
        expect(Math.abs(dx - 0.01 * FACE_W)).toBeLessThanOrEqual(GRID_TOL);
        // Up on screen is up in the model.
        expect(Math.abs(dy - 0.005 * FACE_W)).toBeLessThanOrEqual(GRID_TOL);
      } else {
        expect([dx, dy]).toEqual([0, 0]);
      }
    });
    expect(stopOf(after.warp2d, 0, 0).offsets.every((o) => o === 0)).toBe(true);
    // A half turn still takes half the correction. The extra samples of
    // the underlying curve must not cut a patch short or leak it past rest.
    const restored = structuredClone(model);
    const grid = gridOf(restored, "eyeWarp_R").warp2d;
    for (const ax of grid.valuesX.filter((x) => x < 0)) {
      for (const ay of grid.valuesY.filter((y) => Math.abs(y) < 30)) {
        const sample = stopOf(grid, ax, ay);
        const original = stopOf(before.warp2d, ax, ay).offsets;
        before.points.forEach((_, i) => {
          const w = gridInside.includes(i)
            ? (-ax / 30) * (1 - Math.abs(ay) / 30)
            : 0;
          const dx = sample.offsets[2 * i] - original[2 * i];
          const dy = sample.offsets[2 * i + 1] - original[2 * i + 1];
          // Intermediate nod rows also rotate the patched point and round
          // the result to the grid. Unpatched points stay exact.
          const tol = !w ? 0 : ay === 0 ? GRID_TOL : 0.2;
          expect(Math.abs(dx - w * 0.01 * FACE_W)).toBeLessThanOrEqual(tol);
          expect(Math.abs(dy - w * 0.005 * FACE_W)).toBeLessThanOrEqual(tol);
        });
        sample.offsets = original;
      }
    }
    expect(restored).toEqual(base.model);
  });

  it("eases a falloff op's move past the region and counts what it moved", () => {
    const fall = 0.1 * FACE_W;
    const x: [number, number] = [0.3, 0.7];
    const y: [number, number] = [0.3, 0.7];
    const full = 0.05 * FACE_W;
    const { model, patches } = rig([
      {
        target: "eyeWarp_R",
        at: { [P.AngleX]: 0, [P.AngleY]: 30 },
        region: { role: "eye_R", x, y },
        by: { dx: 0.05, dy: 0 },
        falloff: 0.1,
      },
    ]);
    const { points, warp2d } = gridOf(base.model, "eyeWarp_R");
    const was = stopOf(warp2d, 0, 30).offsets;
    const now = stopOf(gridOf(model, "eyeWarp_R").warp2d, 0, 30).offsets;
    const b = boxOfLayer(layerOf("eye_R"));
    const [x0, x1] = x.map((f) => b.x0 + f * (b.x1 - b.x0));
    const [top, bottom] = y.map((f) => b.y1 - f * (b.y1 - b.y0));
    const past: { d: number; move: number }[] = [];
    let near = 0;
    points.forEach(([px, py], i) => {
      const d = Math.hypot(
        Math.max(x0 - px, 0, px - x1),
        Math.max(bottom - py, 0, py - top),
      );
      const move = now[2 * i] - was[2 * i];
      expect(now[2 * i + 1]).toBe(was[2 * i + 1]);
      if (d === 0) {
        expect(Math.abs(move - full)).toBeLessThanOrEqual(GRID_TOL);
      } else if (d < fall) {
        expect(move).toBeGreaterThanOrEqual(0);
        expect(move).toBeLessThan(full);
        past.push({ d, move });
      } else {
        expect(move).toBe(0);
      }
      if (d < fall) near++;
    });
    // Points past the region moved, the farther the less (each move is
    // rounded to 0.001 px).
    expect(past.length).toBeGreaterThan(0);
    past.sort((p, q) => p.d - q.d);
    for (let k = 1; k < past.length; k++) {
      expect(past[k].move).toBeLessThanOrEqual(past[k - 1].move + 0.001 + 1e-9);
    }
    expect(past[0].move).toBeGreaterThan(past[past.length - 1].move);
    expect(patches![0].moved).toBe(near);
  });

  it("carries a part correction to rest on the patched side and only inside the region", () => {
    expect(faceInside.length).toBeGreaterThan(0);
    const { model } = rig([faceOp]);
    const face = partOf(base.model, "face");
    const restored = structuredClone(model);
    for (const ax of GRID_X.filter((x) => x < 0)) {
      const before = keyformOf(base.model, "face", P.AngleX, ax).offsets;
      const sample = keyformOf(restored, "face", P.AngleX, ax);
      faceFractions.forEach((_, i) => {
        const dx = sample.offsets[2 * i] - before[2 * i];
        const dy = sample.offsets[2 * i + 1] - before[2 * i + 1];
        if (faceInside.includes(i)) {
          // In the part's local units. Down on screen is down in the model.
          const w = -ax / 30;
          expect(
            Math.abs(dx - (w * 0.01 * FACE_W) / face.width),
          ).toBeLessThanOrEqual(PART_TOL);
          expect(
            Math.abs(dy + (w * 0.02 * FACE_W) / face.height),
          ).toBeLessThanOrEqual(PART_TOL);
        } else expect([dx, dy]).toEqual([0, 0]);
      });
      sample.offsets = before;
    }
    // The diagonal turn reads the corrected x. Only the same vertices on
    // the same side can have moved there.
    const grid = partOf(restored, "face").warp2d!;
    for (const ax of grid.valuesX.filter((x) => x < 0)) {
      for (const ay of grid.valuesY.filter((y) => y !== 0)) {
        const dst = stopOf(grid, ax, ay).offsets;
        const original = stopOf(face.warp2d!, ax, ay).offsets;
        for (const i of faceInside) {
          dst[2 * i] = original[2 * i];
          dst[2 * i + 1] = original[2 * i + 1];
        }
      }
    }
    expect(restored).toEqual(base.model);
  });

  it("gives the same rig whatever order the ops come in", () => {
    const corner: RigPatch = {
      target: "eyeWarp_R",
      at: R30,
      region: { role: "eye_R", x: [0.5, 1], y: [0, 0.5] },
      by: { dx: -0.013, dy: 0.007 },
      falloff: 0.07,
    };
    expect(JSON.stringify(rig([gridOp, corner]).model)).toBe(
      JSON.stringify(rig([corner, gridOp]).model),
    );
    // Three contributions to the same point, in different orders. The
    // one-point tests below put their sum exactly on a rounding tie.
    const [a, b, c] = [0.012, 0.017, 0.021].map(
      (dy): RigPatch => ({
        target: "eyeWarp_R",
        at: R30,
        region: { role: "eye_R", ...WHOLE },
        by: { dx: 0, dy },
      }),
    );
    expect(JSON.stringify(rig([a, b, c]).model)).toBe(
      JSON.stringify(rig([c, a, b]).model),
    );
  });

  it("echoes what each op moved", () => {
    const { points, cols } = gridOf(base.model, "eyeWarp_R");
    const col = gridInside.map((k) => k % (cols + 1));
    const row = gridInside.map((k) => Math.floor(k / (cols + 1)));
    const px = (dx: number, dy: number) =>
      Math.round(Math.hypot(dx, dy) * FACE_W * 10) / 10;
    expect(rig([gridOp, faceOp]).patches).toEqual([
      {
        index: 0,
        target: "eyeWarp_R",
        at: R30,
        moved: gridInside.length,
        of: points.length,
        cols: [Math.min(...col), Math.max(...col)],
        rows: [Math.min(...row), Math.max(...row)],
        maxPx: px(0.01, -0.005),
      },
      {
        index: 1,
        target: "face",
        at: { [P.AngleX]: -30 },
        moved: faceInside.length,
        of: faceFractions.length,
        maxPx: px(0.01, 0.02),
      },
    ]);
  });

  it("reports the turn of the patched rig", () => {
    // The eyes ride +x at AngleX 30 and −x at −30: each op takes 0.02 face
    // widths (8 px) back toward the axis off one eye at one stop, about 4 px
    // off the pair's mean, 0.015 of the 262 px head half-width.
    const inward = (side: "L" | "R", ax: number, dx: number): RigPatch => ({
      target: `eyeWarp_${side}`,
      at: { [P.AngleX]: ax, [P.AngleY]: 0 },
      region: { role: `eye_${side}`, ...WHOLE },
      by: { dx, dy: 0 },
      falloff: 0.1,
    });
    const { turn } = rig([inward("L", 30, -0.02), inward("R", -30, 0.02)]);
    expect(turn!.achieved.eyeShift).toBeLessThan(
      base.turn!.achieved.eyeShift - 0.01,
    );
  });
});

describe("rig patches: refusals", () => {
  /** The `PatchError` op `patches[0]` is refused with. */
  function refusal(op: unknown): string {
    let thrown: unknown;
    try {
      rig([op as RigPatch]);
    } catch (e) {
      thrown = e;
    }
    expect(thrown).toBeInstanceOf(PatchError);
    const { message } = thrown as PatchError;
    expect(message.startsWith("patches[0]")).toBe(true);
    return message;
  }

  it("refuses an unknown target, listing the patchable ones", () => {
    const message = refusal({ ...gridOp, target: "eyeWarp_X" });
    for (const id of ["eyeWarp_L", "eyeWarp_R", "mouthWarp", "face"]) {
      expect(message).toContain(id);
    }
  });

  it("refuses a stop the grid has not, naming its stops", () => {
    expect(
      refusal({ ...gridOp, at: { [P.AngleX]: -15, [P.AngleY]: 0 } }),
    ).toContain("[-30, 0, 30]");
    // The mesh's extra curve samples are not new patch targets either.
    expect(refusal({ ...faceOp, at: { [P.AngleX]: -15 } })).toContain(
      "warp stops",
    );
    // A grid's stop names both angles.
    expect(refusal({ ...gridOp, at: { [P.AngleX]: -30 } })).toContain(P.AngleY);
  });

  it("refuses a grid's rest stop, pointing at the ±30 stops", () => {
    expect(
      refusal({ ...gridOp, at: { [P.AngleX]: 0, [P.AngleY]: 0 } }),
    ).toContain("±30");
  });

  it("refuses a part's rest stop, naming its other stops and its grid", () => {
    const message = refusal({
      target: "lash_L",
      at: { [P.EyeOpenLeft]: 1 },
      region: { role: "lash_L", ...WHOLE },
      by: { dx: 0, dy: 0.01 },
    });
    expect(message).toContain(`${P.EyeOpenLeft}@0`);
    expect(message).toContain("eyeWarp_L");
  });

  it("refuses the stop where the rig shuts a part, the drawn lash's too, but not a lash's stop before it", () => {
    const at = (target: string, open: number): RigPatch => ({
      target,
      at: { [P.EyeOpenLeft]: open },
      region: { role: target, ...WHOLE },
      by: { dx: 0, dy: 0.01 },
    });
    expect(refusal(at("eye_L", 0))).toContain("eyeWarp_L");
    // Shut, the drawn lash has no height: the shut lashes are what show.
    expect(refusal(at("lash_L", 0))).toContain("shuts lash_L on purpose");
    expect(rig([at("lash_L", 0.25)]).patches![0].moved).toBeGreaterThan(0);
  });

  it("refuses a pose forearm off the end of the raise where it is as drawn", () => {
    const pose = fullBody({ arms: true, poses: true });
    const role = "forearm_pose_R";
    const patches: RigPatch[] = [
      {
        target: role,
        at: { [P.ArmPoseRight]: 0.5 },
        region: { role, ...WHOLE },
        by: { dx: 0, dy: 0.01 },
      },
    ];
    expect(() =>
      generateIkiFromLayerSet(pose.layers, pose.canvas, {
        ...pose.options,
        patches,
      }),
    ).toThrow(
      "ParamArmPoseR=0.5 is where the rig shuts forearm_pose_R on purpose",
    );
  });

  it("refuses a part's roll stop, which would turn the displacement off the screen axes", () => {
    const message = refusal({
      target: "hair_front",
      at: { [P.AngleZ]: 30 },
      region: { role: "hair_front", ...WHOLE },
      by: { dx: 0.01, dy: 0 },
    });
    expect(message).toContain("that parameter rolls");
    expect(message).toContain(`${P.AngleX}@`);
  });

  it("refuses a part's stop that names two parameters, listing its stops", () => {
    expect(
      refusal({ ...faceOp, at: { [P.AngleX]: -30, [P.AngleY]: 30 } }),
    ).toContain(`${P.AngleX}@-30,0,30`);
  });

  it("refuses a role the set has not, listing its roles", () => {
    const message = refusal({
      ...gridOp,
      region: { role: "tail", ...WHOLE },
    });
    expect(message).toContain('"tail"');
    for (const role of ["face", "eye_R", "hair_front"]) {
      expect(message).toContain(role);
    }
  });

  it("refuses a region that catches no point, quoting the target's extent", () => {
    const { points } = gridOf(base.model, "eyeWarp_R");
    const b = boxOfLayer(layerOf("eye_R"));
    const r2 = (v: number) => Math.round(v * 100) / 100;
    const range = (v: number[]) =>
      `[${r2(Math.min(...v))}, ${r2(Math.max(...v))}]`;
    const fx = points.map(([x]) => (x - b.x0) / (b.x1 - b.x0));
    const fy = points.map(([, y]) => (b.y1 - y) / (b.y1 - b.y0));
    expect(
      refusal({ ...gridOp, region: { role: "eye_R", x: [2, 3], y: [0, 1] } }),
    ).toContain(`x ${range(fx)}, y ${range(fy)} of eye_R's box`);
  });

  it("refuses an unknown key, listing the known ones", () => {
    const message = refusal({ ...gridOp, size: 2 });
    expect(message).toContain("patches[0].size");
    expect(message).toContain("falloff");
    expect(refusal({ ...gridOp, by: { dx: 0.01, dy: 0, dz: 1 } })).toContain(
      "patches[0].by.dz is not one of dx, dy",
    );
  });

  it("refuses a number that is not finite", () => {
    expect(
      refusal({ ...gridOp, by: { dx: Number.POSITIVE_INFINITY, dy: 0 } }),
    ).toMatch(/^patches\[0\]\.by\.dx must be a finite number/);
  });
});

describe("applyPatches", () => {
  const BOX: Box = { x0: -1, x1: 1, y0: -1, y1: 1 };

  /** The x offset `dxs` leave on a one-point grid's (−30, 0) keyform, from
   *  0: under a face 1 px wide, each `dx` is a term of exactly that many px. */
  function applied(dxs: number[]): number {
    const keyforms = Array.from(
      { length: GRID_X.length * Y_STOPS.length },
      () => [0, 0],
    );
    applyPatches(
      dxs.map((dx) => ({
        target: "g",
        at: R30,
        region: { role: "r", ...WHOLE },
        by: { dx, dy: 0 },
      })),
      {
        grids: new Map([
          [
            "g",
            {
              lattice: {
                box: BOX,
                cols: 0,
                rows: 0,
                points: [0, 0],
                step: 0.1,
              },
              keyforms,
            },
          ],
        ]),
        parts: [],
        boxOf: (role) => (role === "r" ? BOX : undefined),
        faceWidth: 1,
        parameters: [],
      },
    );
    return keyforms[
      Y_STOPS.indexOf(0) * GRID_X.length + GRID_X.indexOf(-30)
    ][0];
  }

  const orders = (v: number[]): number[][] =>
    v.length <= 1
      ? [v]
      : v.flatMap((x, i) =>
          orders([...v.slice(0, i), ...v.slice(i + 1)]).map((o) => [x, ...o]),
        );
  const sum = (v: number[]) => v.reduce((a, b) => a + b, 0);

  it("sums an offset's terms the same way whatever order the ops come in", () => {
    const terms = [0.1, 0.2, 0.05];
    // They add to 0.35, a tie of the 0.1 px rounding: added left to right,
    // some orders land just above it (0.4) and some just below (0.3).
    const naive = new Set(orders(terms).map((o) => roundTo(sum(o), 0.1)));
    expect([...naive].sort()).toEqual([0.3, 0.4]);
    const sorted = roundTo(sum([...terms].sort((a, b) => a - b)), 0.1);
    for (const o of orders(terms)) expect(applied(o)).toBe(sorted);
  });

  it("rounds an offset once, after summing its terms", () => {
    // Rounded per op, each 0.04 would round away to 0.
    expect(applied([0.04, 0.04])).toBe(0.1);
  });
});
