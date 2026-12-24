import { describe, expect, it } from "vitest";
import { StandardParameter as P, parseIkiModel } from "@ikijs/format";
import {
  generateIkiFromLayerSet,
  parseLayerRoles,
  partIdsOfRole,
} from "@ikijs/editor";
import { solveContext } from "../src/auto-rig/context";
import { buildHeadFrame } from "../src/auto-rig/head";
import {
  gridMesh,
  boxOfLayer,
  bh,
  bw,
  cellsFor,
  cy,
  meshPoints,
  unionBoxes,
} from "../src/auto-rig/layout";
import {
  FROWN_DROP,
  mouthForm,
  mouthFrameOf,
  mouthWiden,
} from "../src/auto-rig/drivers";
import {
  CLOSED_MOUTH_EASE,
  CLOSED_SAG_MAX,
  END_TAPER,
  END_TAPER_FROM,
  FLICK_PULL,
  FLICK_SQUASH,
  LIP_ROLES,
  MOUTH_KNOT_PX,
  UPPER_SHARE,
  UPPER_THIN,
  buildMouthRig,
  frownDepth,
  closedMouthShift,
  columnOfKnot,
  mouthAnchor,
  mouthFold,
  mouthFoldWarp,
  mouthKnots,
  mouthMesh,
  mouthOpening,
  mouthRestShift,
  mouthRestLanding,
  teethLift,
} from "../src/auto-rig/mouth";
import {
  ClosedMouthError,
  LayerGeometryError,
  type ClosedMouthReport,
  type LayerInput,
} from "../src/auto-rig/types";
import { LIP_INSIDE_ROLES } from "../src/auto-rig/roles";
import { AMPLITUDE } from "../src/auto-rig/profile";
import { CANVAS, character } from "./helpers/character";
import * as oracle from "./helpers/render-oracle";
import {
  OPENING,
  heightAt,
  lipSet,
  topRow,
  type LipOptions,
} from "./helpers/lips";

const mapOf = (layers: LayerInput[]) => new Map(layers.map((l) => [l.role, l]));
const lips = (o?: LipOptions) => mapOf(lipSet(o));
/** `layer` with column `col` cleared on the rows `rows` of its crop. */
function cut(
  layer: LayerInput,
  col: number,
  rows: (k: number) => boolean,
): LayerInput {
  return {
    ...layer,
    rowRuns: layer.rowRuns!.map((runs, k) => {
      if (!rows(k)) return runs;
      const out: number[] = [];
      for (let i = 0; i < runs.length; i += 2) {
        const [a, b] = [runs[i], runs[i + 1]];
        if (col < a || col >= b) out.push(a, b);
        else {
          if (col > a) out.push(a, col);
          if (col + 1 < b) out.push(col + 1, b);
        }
      }
      return out;
    }),
  };
}

const COLS = Array.from(
  { length: OPENING.x1 - OPENING.x0 + 1 },
  (_, i) => OPENING.x0 + i,
);

describe("mouth.ts: the opening", () => {
  it("reads the opening's columns and each column's boundaries in model y", () => {
    const op = mouthOpening(lips());
    expect([op.x0, op.x1]).toEqual([470, 529]);
    for (const x of COLS) {
      const c = op.at(x);
      const h = heightAt(x);
      expect(c.T).toBe(500 - topRow(x));
      expect(c.Bb).toBe(500 - (topRow(x) + h + 2));
      expect(c.Tu).toBe(c.T);
      expect(c.lineTop).toBe(500 - (topRow(x) - 3));
      expect(c.lineH).toBe(3);
      expect(c.Bl).toBe(c.Bb);
      expect(c.H).toBe(h + 2);
      // The stroke thinned, at the share that puts it at the closed line's
      // top: the whole of it at the centre, less toward the tapered ends.
      expect(c.overlap).toBeCloseTo(
        (UPPER_THIN * 3 * (1 + op.line(x)!.squash)) / 2,
        9,
      );
    }
    expect(op.w).toBe(3);
    expect(op.at(op.centre).overlap).toBeCloseTo(UPPER_THIN * 3, 9);
    expect(op.at(470).overlap).toBeLessThan(op.at(480).overlap);
    expect(op.at(529).overlap).toBeLessThan(op.at(520).overlap);
    // The closing travel is pinned to the drawn line at the end columns and
    // smooth between: the line's bottom bends a whole row at each of its
    // integer-row steps, which a curve minus it would carry as a sawtooth;
    // the travel bends a seventh of that (the step averaged over 7 columns)
    // plus the parabola's own bend.
    const travel = (x: number) => op.at(x).seam - op.at(x).Tu;
    const curvature = (f: (x: number) => number) =>
      Math.max(
        ...COLS.slice(1, -1).map((x) =>
          Math.abs(f(x - 1) - 2 * f(x) + f(x + 1)),
        ),
      );
    expect(travel(470)).toBeCloseTo(0, 9);
    expect(travel(529)).toBeCloseTo(0, 9);
    expect(curvature((x) => op.at(x).Tu)).toBe(1);
    expect(curvature(travel)).toBeLessThanOrEqual(1 / 7 + 0.015);
    // Uncapped the fixture sags 0.146 of its width, so its parabola's vertex,
    // half way between the end columns, closes at the cap below the ends'
    // mean; this even opening's centre column is half a column past it.
    const c = op.at(op.centre);
    const t = (op.centre - op.x0) / (op.x1 - op.x0);
    expect((op.at(470).seam + op.at(529).seam) / 2 - c.seam).toBeCloseTo(
      CLOSED_SAG_MAX * COLS.length * 4 * t * (1 - t),
      9,
    );
    // Lower in model y than both ends: the fixture's U is deeper than its ∩.
    expect(c.seam).toBeLessThan(op.at(470).seam);
    expect(c.seam).toBeLessThan(op.at(529).seam);
  });

  it("reads a gap column as its left neighbour, which wins a tie", () => {
    const layers = lipSet();
    layers[0] = cut(layers[0], 480, () => true);
    const op = mouthOpening(mapOf(layers));
    const whole = mouthOpening(lips());
    // Columns 479 and 481 differ (the interior is 16 and 17 rows high).
    const { seam: _a, ...gap } = op.at(480);
    const { seam: _b, ...left } = whole.at(479);
    const { seam: _c, ...right } = whole.at(481);
    expect(gap).toEqual(left);
    expect(gap).not.toEqual(right);
    // Its travel is the curve's own value at 480, not the neighbour's.
    const travel = (o: typeof op, x: number) => o.at(x).seam - o.at(x).Tu;
    expect(Math.abs(travel(op, 480) - travel(whole, 480))).toBeLessThanOrEqual(
      0.05,
    );
    expect(Math.abs(travel(op, 480) - travel(op, 479))).toBeGreaterThan(0.1);
    expect([op.x0, op.x1]).toEqual([470, 529]);
  });

  it("spans several interior runs in one column, first top to last bottom", () => {
    const base = mouthOpening(lips()).at(499);
    const layers = lipSet();
    // Clear one row in the middle of column 499's interior.
    layers[0] = cut(layers[0], 499, (k) => k === 10);
    const c = mouthOpening(mapOf(layers)).at(499);
    expect([c.T, c.Bb, c.H]).toEqual([base.T, base.Bb, base.H]);
  });

  it("reads a column outside the opening as the nearest one", () => {
    const op = mouthOpening(lips());
    expect(op.at(460)).toEqual(op.at(470));
    expect(op.at(540)).toEqual(op.at(529));
  });

  it("reads the skin's overlap and the interior under the line's ink", () => {
    const skin = mouthOpening(lips({ skinOverlap: true })).at(499);
    expect(skin.Bl).toBe(skin.Bb + 1);
    const base = mouthOpening(lips()).at(499);
    const op = mouthOpening(lips({ underLine: true }));
    const c = op.at(499);
    expect(c.T).toBe(c.Tu + 1);
    expect([c.lineH, op.w]).toEqual([3, 3]);
    expect(c.overlap).toBeCloseTo(UPPER_THIN * 3, 9);
    expect(c.H).toBe(base.H + 1);
  });

  it("reads the line at every column of lip_upper, the taper's squash with it", () => {
    const op = mouthOpening(lips());
    const from = END_TAPER_FROM * ((OPENING.x1 - OPENING.x0 + 1) / 2);
    for (const x of COLS) {
      const c = op.at(x);
      const l = op.line(x)!;
      expect([l.bottom, l.top]).toEqual([c.Tu, c.lineTop]);
      if (Math.abs(x - op.centre) <= from) expect(l.squash).toBe(1);
      else {
        expect(l.squash).toBeLessThan(1);
        // The ramp ends at the line's box edge, past the hooks.
        expect(l.squash).toBeGreaterThan(END_TAPER);
      }
    }
    // A hook: its own ink span, rows 590..596, and the flick's squash.
    for (const x of [464, 469, 530, 535]) {
      expect(op.line(x)).toEqual({
        bottom: 500 - 596,
        top: 500 - 590,
        squash: FLICK_SQUASH,
      });
    }
    for (const x of [450, 463, 536]) expect(op.line(x)).toBeUndefined();
    // Without hooks the box edge is the opening's end: the full taper there.
    const bare = mouthOpening(lips({ noHooks: true }));
    expect(bare.line(470)!.squash).toBeCloseTo(END_TAPER, 9);
    expect(bare.line(529)!.squash).toBeCloseTo(END_TAPER, 9);
    expect(bare.line(469)).toBeUndefined();
  });

  it("pins the travel to zero at the end columns whatever the wall under the line", () => {
    const wall = mouthOpening(lips({ grownInner: true }));
    expect([wall.x0, wall.x1]).toEqual([469, 530]);
    for (const x of [469, 530]) {
      const c = wall.at(x);
      expect(c.Tu).toBeLessThan(c.T);
      expect(c.seam - c.Tu).toBeCloseTo(0, 9);
      // The interior's closed point sits under the still wall's ink.
      expect(c.seam + c.overlap).toBeLessThanOrEqual(c.lineTop);
    }
    const under = mouthOpening(lips({ underLine: true }));
    for (const x of [470, 529]) {
      expect(under.at(x).seam - under.at(x).Tu).toBeCloseTo(0, 9);
    }
  });

  it("caps the closed line's sag at a share of the opening's width", () => {
    const W = OPENING.x1 - OPENING.x0 + 1;
    // How far the closed line's centre sits below its ends' mean.
    const sag = (op: ReturnType<typeof mouthOpening>) =>
      (op.at(op.x0).seam + op.at(op.x1).seam) / 2 - op.at(op.centre).seam;
    const deep = mouthOpening(lips({ depth: 2.5 }));
    // The cap is the parabola's depth at its vertex, half way between the end
    // columns: half a column short of this even opening's centre column.
    const t = (deep.centre - deep.x0) / (deep.x1 - deep.x0);
    expect(sag(deep)).toBeCloseTo(CLOSED_SAG_MAX * W * 4 * t * (1 - t), 9);
    for (const x of [470, 529]) {
      expect(deep.at(x).seam - deep.at(x).Tu).toBeCloseTo(0, 9);
    }
    // Under the cap the share sets the sag.
    const shallow = mouthOpening(lips({ depth: 0.4 }));
    expect(sag(shallow)).toBeLessThan(CLOSED_SAG_MAX * W);
    const c = shallow.at(shallow.centre);
    expect(Math.abs(c.seam - (c.T - UPPER_SHARE * c.H))).toBeLessThan(1);
  });

  it("closes a line drawn with a V at the centre onto a smooth curve", () => {
    // How far a curve over the opening's columns strays from its
    // least-squares parabola, px. The columns are symmetric about u = 0, so
    // the odd term fits apart.
    const offParabola = (ys: number[]) => {
      const us = COLS.map((x) => x - 499.5);
      const sum = (f: (u: number, i: number) => number) =>
        us.reduce((s, u, i) => s + f(u, i), 0);
      const [s2, s4] = [sum((u) => u ** 2), sum((u) => u ** 4)];
      const y0 = sum((_, i) => ys[i]);
      const y2 = sum((u, i) => u ** 2 * ys[i]);
      const det = us.length * s4 - s2 * s2;
      const a = (y0 * s4 - y2 * s2) / det;
      const b = sum((u, i) => u * ys[i]) / s2;
      const c = (us.length * y2 - s2 * y0) / det;
      return Math.max(
        ...us.map((u, i) => Math.abs(a + b * u + c * u * u - ys[i])),
      );
    };
    // The line's bottom drawn 12 rows lower at the centre than at the ends,
    // the stroke thickening there or moving whole.
    for (const vStroke of [false, true]) {
      const op = mouthOpening(lips({ vLine: 12, vStroke }));
      const drawn = COLS.map((x) => op.at(x).Tu);
      const seam = COLS.map((x) => op.at(x).seam);
      // The drawn V strays over 2 px, and a travel that is itself a parabola
      // would close it as it is; the seam keeps only the integer-row
      // staircase.
      expect(offParabola(drawn)).toBeGreaterThan(2);
      expect(offParabola(seam)).toBeLessThan(1);
      // Drawn 10 rows deep, past the cap: it closes at the cap, the V's
      // offset from its average counted in, flatter than drawn.
      const sag = (ys: number[]) =>
        (ys[0] + ys[ys.length - 1]) / 2 - ys[op.centre - op.x0];
      const t = (op.centre - op.x0) / (op.x1 - op.x0);
      expect(sag(drawn)).toBeCloseTo(10, 9);
      expect(sag(seam)).toBeCloseTo(
        CLOSED_SAG_MAX * COLS.length * 4 * t * (1 - t),
        9,
      );
      // Its ends are still the drawn line's.
      expect(seam[0] - drawn[0]).toBeCloseTo(0, 9);
      expect(seam[seam.length - 1] - drawn[drawn.length - 1]).toBeCloseTo(0, 9);
    }
  });

  it("refuses an interior with no opaque pixel", () => {
    const layers = lipSet();
    layers[0] = { ...layers[0], rowRuns: layers[0].rowRuns!.map(() => []) };
    expect(() => mouthOpening(mapOf(layers))).toThrow(LayerGeometryError);
    expect(() => mouthOpening(mapOf(layers))).toThrow(/mouth_inner/);
  });
});

describe("mouth.ts: the fold", () => {
  // The last: a 6-row wall under a 1-row stroke, where the taper takes more
  // off the wall's closed height than the stroke tucks up.
  for (const o of [
    {},
    { underLine: true },
    { thinLine: true, grownInner: true },
    { vLine: 12 },
    { vLine: 12, vStroke: true },
  ] as LipOptions[]) {
    const label = JSON.stringify(o);
    it(`lands every part on the seam at v 0 ${label}`, () => {
      const op = mouthOpening(lips(o));
      const upper = mouthFold("lip_upper", op);
      const lower = mouthFold("lip_lower", op);
      const inner = mouthFold("mouth_inner", op);
      for (const x of COLS) {
        const c = op.at(x);
        // Before the taper's ramp; past it the closed line's bottom rises
        // toward its centre row.
        if (op.line(x)!.squash === 1)
          expect(c.Tu + upper(x, c.Tu, 0)[1]).toBeCloseTo(c.seam, 9);
        expect(c.Bl + lower(x, c.Bl, 0)[1]).toBeCloseTo(c.seam + c.overlap, 9);
        const top = c.T + inner(x, c.T, 0)[1];
        const bottom = c.Bb + inner(x, c.Bb, 0)[1];
        // Shut the interior has no height, on the skin's top edge.
        expect(top).toBeCloseTo(c.seam + c.overlap, 9);
        expect(bottom).toBeCloseTo(c.seam + c.overlap, 9);
        expect(c.seam + c.overlap).toBeLessThanOrEqual(c.seam + c.lineH + 1e-9);
      }
      // The skin's top inside the line's closed ink at every column of the
      // opening, its walls and the taper's ramp included.
      for (let x = op.x0; x <= op.x1; x++) {
        const c = op.at(x);
        const skin = c.Bl + lower(x, c.Bl, 0)[1];
        expect(skin).toBeGreaterThanOrEqual(c.Tu + upper(x, c.Tu, 0)[1] - 1e-9);
        expect(skin).toBeLessThanOrEqual(
          c.lineTop + upper(x, c.lineTop, 0)[1] + 1e-9,
        );
      }
    });
  }

  it("gives the line no travel at a wall end column and folds the rest under it", () => {
    const op = mouthOpening(lips({ grownInner: true }));
    const upper = mouthFold("lip_upper", op);
    const lower = mouthFold("lip_lower", op);
    const inner = mouthFold("mouth_inner", op);
    for (const x of [469, 530]) {
      const c = op.at(x);
      const { squash } = op.line(x)!;
      for (const v of [0, 0.3, 0.7, 1]) {
        // The bottom edge moves by the closed taper alone, toward the
        // thinned line's centre row.
        expect(upper(x, c.Tu, v)[1]).toBeCloseTo(
          ((1 - v) * (1 - squash) * UPPER_THIN * c.lineH) / 2,
          9,
        );
      }
      // The skin lands under the line (the landing contract, not stillness).
      expect(c.Bl + lower(x, c.Bl, 0)[1]).toBeCloseTo(c.seam + c.overlap, 9);
      expect(c.T + inner(x, c.T, 0)[1]).toBeCloseTo(c.seam + c.overlap, 9);
      expect(c.Bb + inner(x, c.Bb, 0)[1]).toBeCloseTo(c.seam + c.overlap, 9);
      expect(c.T + inner(x, c.T, 0.05)[1]).toBeLessThanOrEqual(c.lineTop);
    }
  });

  it("is the art as drawn at v 1 but for the thin", () => {
    for (const o of [{}, { underLine: true }] as LipOptions[]) {
      const op = mouthOpening(lips(o));
      const [upper, lower, inner] = (
        ["lip_upper", "lip_lower", "mouth_inner"] as const
      ).map((r) => mouthFold(r, op));
      for (const x of COLS) {
        const { T, Tu } = op.at(x);
        for (const y of [T, Tu, Tu - 2]) {
          const thin = -(1 - UPPER_THIN) * Math.max(0, y - Tu);
          // The interior: zero at and below the line's bottom, the thin above
          // it (its top on `underLine`, up inside the line's ink).
          expect(inner(x, y, 1)[0]).toBe(0);
          expect(inner(x, y, 1)[1]).toBeCloseTo(thin, 9);
          expect(lower(x, y, 1)[0]).toBe(0);
          expect(lower(x, y, 1)[1]).toBeCloseTo(0, 9);
          // The line's column is squashed toward its bottom as a whole.
          expect(upper(x, y, 1)[0]).toBe(0);
          expect(upper(x, y, 1)[1]).toBeCloseTo(
            -(1 - UPPER_THIN) * (y - Tu),
            9,
          );
        }
      }
    }
  });

  it("thins the stack above the line's bottom at every key", () => {
    const op = mouthOpening(lips());
    const upper = mouthFold("lip_upper", op);
    for (const x of COLS) {
      const c = op.at(x);
      expect(upper(x, c.Tu, 1)[1]).toBeCloseTo(0, 9);
      expect(upper(x, c.lineTop, 1)[1]).toBeCloseTo(
        -(1 - UPPER_THIN) * c.lineH,
        9,
      );
      // Where the closed key does not taper, the line keeps the thinned
      // height at every key.
      if (op.line(x)!.squash < 1) continue;
      for (const v of [0, 0.5]) {
        const height =
          c.lineTop + upper(x, c.lineTop, v)[1] - (c.Tu + upper(x, c.Tu, v)[1]);
        expect(height).toBeCloseTo(UPPER_THIN * c.lineH, 9);
      }
    }
    // The interior tucked up inside the line's ink comes down with it.
    const under = mouthOpening(lips({ underLine: true }));
    const inner = mouthFold("mouth_inner", under);
    const line = mouthFold("lip_upper", under);
    for (const x of COLS) {
      const c = under.at(x);
      const top = c.T + inner(x, c.T, 1)[1];
      expect(top - c.Tu).toBeCloseTo(UPPER_THIN * (c.T - c.Tu), 9);
      expect(top).toBeLessThan(c.lineTop + line(x, c.lineTop, 1)[1]);
    }
  });

  it("shapes the closed line: on the seam inside the taper, tapered at the box edge", () => {
    const op = mouthOpening(lips());
    const upper = mouthFold("lip_upper", op);
    const from = END_TAPER_FROM * ((OPENING.x1 - OPENING.x0 + 1) / 2);
    for (const x of COLS) {
      if (Math.abs(x - op.centre) > from) continue;
      const c = op.at(x);
      expect(c.Tu + upper(x, c.Tu, 0)[1]).toBeCloseTo(c.seam, 9);
    }
    // Without hooks the line's box edge is the opening's end column, where
    // the travel is pinned to zero.
    const bare = mouthOpening(lips({ noHooks: true }));
    const shut = mouthFold("lip_upper", bare);
    for (const x of [470, 529]) {
      const c = bare.at(x);
      const bottom = c.Tu + shut(x, c.Tu, 0)[1];
      const top = c.lineTop + shut(x, c.lineTop, 0)[1];
      expect(top - bottom).toBeCloseTo(END_TAPER * UPPER_THIN * c.lineH, 9);
      expect((top + bottom) / 2).toBeCloseTo(
        c.Tu + (UPPER_THIN * c.lineH) / 2,
        9,
      );
    }
  });

  for (const o of [
    {},
    { skinOverlap: true },
    { underLine: true },
  ] as LipOptions[]) {
    it(`keeps the interior between the lips at v 0.5 ${JSON.stringify(o)}`, () => {
      const op = mouthOpening(lips(o));
      const upper = mouthFold("lip_upper", op);
      const lower = mouthFold("lip_lower", op);
      const inner = mouthFold("mouth_inner", op);
      for (const x of COLS) {
        const c = op.at(x);
        const top = c.T + inner(x, c.T, 0.5)[1];
        const bottom = c.Bb + inner(x, c.Bb, 0.5)[1];
        const lineBottom = c.Tu + upper(x, c.Tu, 0.5)[1];
        const lineTop = c.lineTop + upper(x, c.lineTop, 0.5)[1];
        const skinTop = c.Bl + lower(x, c.Bl, 0.5)[1];
        // The top rides w'(1 - v) above the line's bottom, plus the thinned
        // tuck on `underLine`, under its ink (past the taper's start the
        // line's bottom rises toward its centre row, so only under its ink).
        if (op.line(x)!.squash === 1)
          expect(top - lineBottom).toBeCloseTo(
            0.5 * c.overlap + 0.5 * UPPER_THIN * (c.T - c.Tu),
            9,
          );
        expect(top).toBeLessThan(lineTop);
        expect(skinTop - bottom).toBeCloseTo(o.skinOverlap ? 0.5 : 0, 9);
        expect(top - bottom).toBeCloseTo(
          (c.H - (1 - UPPER_THIN) * (c.T - c.Tu)) / 2,
          9,
        );
      }
    });
  }

  it("scales the interior's height by v, never inverted", () => {
    for (const o of [{}, { thinLine: true }] as LipOptions[]) {
      const op = mouthOpening(lips(o));
      const inner = mouthFold("mouth_inner", op);
      for (const x of COLS) {
        const c = op.at(x);
        for (const v of [0, 0.01, 0.3, 1]) {
          const height =
            c.T + inner(x, c.T, v)[1] - (c.Bb + inner(x, c.Bb, v)[1]);
          expect(height).toBeCloseTo(v * c.H, 9);
        }
      }
    }
    const thin = mouthOpening(lips({ thinLine: true }));
    expect(thin.at(499).overlap).toBeCloseTo(UPPER_THIN, 9);
  });

  it("leaves the lower hook still, shapes the line's flick, reads the nearest column for the interior", () => {
    const op = mouthOpening(lips());
    const upper = mouthFold("lip_upper", op);
    const lower = mouthFold("lip_lower", op);
    const inner = mouthFold("mouth_inner", op);
    for (const v of [0, 0.3, 0.7, 1]) {
      expect(lower(466, -98, v)).toEqual([0, 0]);
      expect(inner(466, op.at(470).T, v)).toEqual(inner(470, op.at(470).T, v));
    }
    // The hooks' ink spans rows 590..596: model y −96 (bottom) to −90 (top).
    const [bottom, top] = [-96, -90];
    // Each hook column with its opening's end boundary, x0 or x1 + 1.
    for (const [x, end] of [
      [466, 470],
      [533, 530],
    ]) {
      // At 1 the thin alone: the top comes down, the bottom stays, no pull.
      const [b1, t1] = [upper(x, bottom, 1), upper(x, top, 1)];
      for (const p of [b1, t1]) expect(p[0]).toBeCloseTo(0, 9);
      expect(b1[1]).toBeCloseTo(0, 9);
      expect(t1[1]).toBeCloseTo(-(1 - UPPER_THIN) * 6, 9);
      // At 0 pulled toward the corner and squashed about its thinned centre
      // row; no travel.
      const [b0, t0] = [upper(x, bottom, 0), upper(x, top, 0)];
      for (const p of [b0, t0])
        expect(p[0]).toBeCloseTo((1 - FLICK_PULL) * (end - x), 9);
      expect(top + t0[1] - (bottom + b0[1])).toBeCloseTo(
        FLICK_SQUASH * UPPER_THIN * 6,
        9,
      );
      expect((top + t0[1] + bottom + b0[1]) / 2).toBeCloseTo(
        bottom + UPPER_THIN * 3,
        9,
      );
    }
    // The line's box margin past its last column moves with the last hook
    // column it shares a cell with.
    const margin = mouthOpening(lips({ grown: true }));
    const grownFold = mouthFold("lip_upper", margin);
    expect(margin.line(536)).toBeUndefined();
    expect(grownFold(536, top, 0)[1]).toBeCloseTo(grownFold(535, top, 0)[1], 9);
  });

  it("rides the teeth on the line and the tongue on the interior's bottom, rigid per column", () => {
    const op = mouthOpening(lips());
    const [upper, inner, teeth, tongue] = (
      ["lip_upper", "mouth_inner", "mouth_teeth", "mouth_tongue"] as const
    ).map((r) => mouthFold(r, op));
    for (const x of COLS) {
      const c = op.at(x);
      for (const v of [0, 0.3, 0.7, 1]) {
        // The line's travel alone at its bottom edge: lip_upper's own move
        // there wherever the closed key does not taper it.
        expect(teeth(x, c.Tu, v)[1]).toBeCloseTo((c.seam - c.Tu) * (1 - v), 9);
        if (op.line(x)!.squash === 1)
          expect(teeth(x, c.Tu, v)[1]).toBeCloseTo(upper(x, c.Tu, v)[1], 9);
        // Rigid below the line's bottom: one number down the column.
        for (const y of [c.Tu - 1, c.Tu - 5, c.Bb])
          expect(teeth(x, y, v)).toEqual(teeth(x, c.Tu, v));
        // The interior's bottom edge's travel, at any row.
        expect(tongue(x, c.Bb, v)[1]).toBeCloseTo(inner(x, c.Bb, v)[1], 9);
        expect(tongue(x, c.Tu - 3, v)).toEqual(tongue(x, c.Bb, v));
        expect(teeth(x, c.Tu, v)[0]).toBe(0);
        expect(tongue(x, c.Bb, v)[0]).toBe(0);
      }
      // At 1 nothing moves at or below the line's bottom; above it the
      // stack's thin, which the tongue never reaches.
      for (const y of [c.Tu, c.Tu - 2, c.Bb]) {
        expect(teeth(x, y, 1)[1]).toBeCloseTo(0, 9);
        expect(tongue(x, y, 1)[1]).toBeCloseTo(0, 9);
      }
      expect(teeth(x, c.Tu + 2, 1)[1]).toBeCloseTo(-(1 - UPPER_THIN) * 2, 9);
    }
    // Off the opening, the nearest column.
    for (const v of [0, 0.5, 1]) {
      const [a, b] = [op.at(470), op.at(529)];
      expect(teeth(466, a.Tu + 1, v)).toEqual(teeth(470, a.Tu + 1, v));
      expect(teeth(533, b.Tu + 1, v)).toEqual(teeth(529, b.Tu + 1, v));
      expect(tongue(466, a.Bb, v)).toEqual(tongue(470, a.Bb, v));
      expect(tongue(533, b.Bb, v)).toEqual(tongue(529, b.Bb, v));
    }
    // The teeth from the interior's top, up inside the line's ink: their top
    // lands where the interior's does at 1, and rides the line's bottom by
    // that thinned height at every key.
    const under = mouthOpening(lips({ underLine: true, inside: true }));
    const [line, cavity, top] = (
      ["lip_upper", "mouth_inner", "mouth_teeth"] as const
    ).map((r) => mouthFold(r, under));
    for (const x of COLS) {
      const c = under.at(x);
      expect(c.T).toBe(c.Tu + 1);
      expect(c.T + top(x, c.T, 1)[1]).toBeCloseTo(
        c.T + cavity(x, c.T, 1)[1],
        9,
      );
      if (under.line(x)!.squash < 1) continue;
      for (const v of [0, 0.5])
        expect(
          c.T + top(x, c.T, v)[1] - (c.Tu + line(x, c.Tu, v)[1]),
        ).toBeCloseTo(UPPER_THIN * (c.T - c.Tu), 9);
    }
  });
});

describe("drivers.ts: the shared mouth frame", () => {
  const box = { x0: -30, x1: 30, y0: -10, y1: 8 };
  const mesh = gridMesh(6, 2);
  it("defaults to the part's own box, as the legacy mouth had it", () => {
    // The corner (x1, row 0) at Form 1 and at full open, from the formulas.
    const corner = 6;
    const form = mouthForm(mesh, box).keyforms.find((f) => f.value === 1)!;
    expect(form.offsets[2 * corner] * bw(box)).toBeCloseTo(0.05 * 30, 3);
    expect(form.offsets[2 * corner + 1] * bh(box)).toBeCloseTo(
      0.3 * bh(box) * (1 - 0.3),
      3,
    );
    const widen = mouthWiden(mesh, box).keyforms.find((f) => f.value === 1)!;
    expect(widen.offsets[2 * corner] * bw(box)).toBeCloseTo(
      (AMPLITUDE.mouthOpenWidth - 1) * 30,
      3,
    );
    expect(mouthForm(mesh, box)).toEqual(
      mouthForm(mesh, box, mouthFrameOf(box)),
    );
    expect(mouthWiden(mesh, box)).toEqual(
      mouthWiden(mesh, box, mouthFrameOf(box)),
    );
  });

  it("moves a vertex at the same x the same, whatever the box", () => {
    const frame = { c: 5, half: 35, amp: 4 };
    const other = { x0: -10, x1: 40, y0: -20, y1: 10 };
    const offsets = (b: typeof box, m: typeof mesh, make: typeof mouthForm) => {
      const i = meshPoints(m, b).findIndex(([x]) => Math.abs(x - 10) < 1e-3);
      const k = make(m, b, frame).keyforms.find((f) => f.value === 1)!.offsets;
      return [k[2 * i] * bw(b), k[2 * i + 1] * bh(b)];
    };
    for (const make of [mouthForm, mouthWiden]) {
      const a = offsets(box, mesh, make);
      const b = offsets(other, gridMesh(5, 2), make);
      expect(a[0]).toBeCloseTo(b[0], 2);
      expect(a[1]).toBeCloseTo(b[1], 2);
    }
  });
});

describe("mouth.ts: knots and meshes", () => {
  const map = lips();
  const rig = buildMouthRig(map);

  it("cuts shared integer knots over the union, with the opening's boundaries", () => {
    const k = rig.knots.map((x) => x + 500);
    expect(k[0]).toBe(464);
    expect(k[k.length - 1]).toBe(536);
    expect(k).toContain(470);
    expect(k).toContain(529);
    expect(k).toContain(530);
    k.forEach((c, i) => {
      expect(Number.isInteger(c)).toBe(true);
      if (i > 0) {
        expect(c - k[i - 1]).toBeGreaterThan(0);
        // A width one past a multiple of the pitch leaves a last cell of 5.
        expect(c - k[i - 1]).toBeLessThanOrEqual(MOUTH_KNOT_PX + 1);
      }
    });
    expect(rig.union).toEqual(
      unionBoxes(LIP_ROLES.map((r) => boxOfLayer(map.get(r)!))),
    );
  });

  it("keeps the union's edges and the opening's boundaries as knots", () => {
    const op = rig.opening;
    // Boundaries 1 px inside the edges, and a width one past a multiple of 4.
    for (const union of [
      { x0: -31, x1: 31, y0: 0, y1: 1 },
      { x0: -36, x1: 37, y0: 0, y1: 1 },
      // The last grid knot is 28, so 30 sits next to the edge 31.
      { x0: -36, x1: 31, y0: 0, y1: 1 },
    ]) {
      const k = mouthKnots(union, op);
      for (const x of [union.x0, union.x1, -30, 29, 30]) expect(k).toContain(x);
      k.forEach((x, i) => {
        if (i > 0) expect(x - k[i - 1]).toBeLessThanOrEqual(MOUTH_KNOT_PX + 1);
      });
    }
    // A one-column opening: the second boundary keeps the first.
    const one = { ...op, x0: 500, x1: 500 };
    for (const x0 of [-3, -4]) {
      // At −4 the first boundary, 0, is already a grid knot.
      const k = mouthKnots({ x0, x1: 10, y0: 0, y1: 1 }, one);
      for (const x of [x0, 0, 1, 10]) expect(k).toContain(x);
    }
    const grown = buildMouthRig(lips({ grown: true }));
    expect(grown.knots[0]).toBe(grown.union.x0);
    expect(grown.knots[grown.knots.length - 1]).toBe(grown.union.x1);
    expect(grown.knots).toContain(-30);
    expect(grown.knots).toContain(29);
    expect(grown.knots).toContain(30);
  });

  it("samples the pinned ends through the warp", () => {
    for (const o of [{}, { grownInner: true }] as LipOptions[]) {
      const set = lips(o);
      const r = buildMouthRig(set);
      const { x0, x1 } = r.opening;
      const pinned = [x0 - 500, x1 - 500, x1 + 1 - 500];
      for (const role of ["lip_upper", "lip_lower"] as const) {
        const box = boxOfLayer(set.get(role)!);
        const { mesh, xs } = mouthMesh(box, r.knots);
        const warp = mouthFoldWarp(role, mesh, xs, box, r.opening);
        const at = (j: number): [number, number] => {
          const o = warp.keyforms[0].offsets;
          return [o[2 * j] * bw(box), o[2 * j + 1] * bh(box)];
        };
        const fold = mouthFold(role, r.opening);
        const y = meshPoints(mesh, box)[0][1];
        xs.forEach((x, j) => {
          const col = x + 500;
          // The knots on x1 and x1 + 1 both sample the last column.
          const c = col === x1 + 1 ? x1 : col;
          expect(at(j)[0]).toBeCloseTo(fold(c, y, 0)[0], 2);
          expect(at(j)[1]).toBeCloseTo(fold(c, y, 0)[1], 2);
          if (role === "lip_lower" && (col < x0 || col > x1 + 1))
            expect(at(j)[1]).toBeCloseTo(0, 9);
        });
        // The travel is pinned at the end columns, so the line's ends there
        // move by the taper and the thin alone.
        for (const c of [x0, x1])
          expect(r.opening.at(c).seam - r.opening.at(c).Tu).toBeCloseTo(0, 9);
        expect(xs).toEqual(
          expect.arrayContaining(
            pinned.filter((k) => k > box.x0 && k < box.x1),
          ),
        );
      }
    }
  });

  it("mouthRestLanding is the warp's field at the pixel centres, and mouthRestShift its dy", () => {
    // The bust's own lip set: the rendered field, through the render oracle.
    const { layers, options } = character({ lips: true });
    const model = generateIkiFromLayerSet(layers, CANVAS, options);
    const set = mapOf(layers);
    const shift = mouthRestLanding(set);
    const scalar = mouthRestShift(set);
    for (const role of ["lip_upper", "lip_lower"] as const) {
      const box = boxOfLayer(set.get(role)!);
      const land = oracle.landerFor(model, role);
      let inside = 0;
      for (let c = 455; c < 545; c++) {
        for (let row = 585; row < 625; row++) {
          const [x, y] = [c + 0.5 - 500, 500 - row - 0.5];
          if (x < box.x0 || x > box.x1 || y < box.y0 || y > box.y1) {
            expect(shift(role, c, row)).toBeUndefined();
            continue;
          }
          inside++;
          // Within the mesh's own rounding: its vertices are stored to 1e-5
          // of the part (7e-4 px across this box), the cell is cut on the
          // knots themselves. The x carries the flick's pull.
          const [dx, dy] = shift(role, c, row)!;
          expect(scalar(role, c, row)).toBe(dy);
          const at = land(x, y);
          expect(dx).toBeCloseTo(at.x - x, 2);
          expect(dy).toBeCloseTo(at.y - y, 2);
        }
      }
      expect(inside).toBe(bw(box) * bh(box));
    }
    // The line's bottom edge at the centre column lands on the seam: read at
    // the centre's knot (x 0) and y = Tu, the fractional pixel centred there.
    const opening = buildMouthRig(set).opening;
    const { centre } = opening;
    const c = opening.at(centre);
    expect(
      Math.abs(
        shift("lip_upper", centre - 0.5, 500 - c.Tu - 0.5)![1] -
          (c.seam - c.Tu),
      ),
    ).toBeLessThan(1e-3);

    // The lower lip's fold carries integer-row steps that no per-column rule
    // reproduces: the mesh interpolates across them, over a pixel off. The
    // upper lip's smooth travel keeps it within one, though its thin and
    // taper pivot on the line's integer-row reads too.
    const gapOf = (role: "lip_upper" | "lip_lower") => {
      const fold = mouthFold(role, opening);
      return Math.max(
        ...COLS.map((col) => {
          // The pixel just above the line's bottom, or just below the skin's
          // top: inside the part's ink.
          const { Tu, Bl } = opening.at(col);
          const y = role === "lip_upper" ? Tu + 0.5 : Bl - 0.5;
          return Math.abs(
            shift(role, col, 500 - y - 0.5)![1] - fold(col, y, 0)[1],
          );
        }),
      );
    };
    expect(gapOf("lip_lower")).toBeGreaterThan(1);
    expect(gapOf("lip_upper")).toBeLessThan(1);
    // The flick's pull is in the x: a hook's pixel moves toward the corner.
    expect(shift("lip_upper", 466, 591)![0]).toBeGreaterThan(0.5);
    expect(shift("lip_upper", 533, 591)![0]).toBeLessThan(-0.5);
  });

  it("meshes each part on the knots inside its box", () => {
    for (const role of LIP_ROLES) {
      const box = boxOfLayer(map.get(role)!);
      const { mesh, xs } = mouthMesh(box, rig.knots);
      expect(xs).toEqual([
        box.x0,
        ...rig.knots.filter((x) => x > box.x0 && x < box.x1),
        box.x1,
      ]);
      const rows = cellsFor(bh(box), MOUTH_KNOT_PX, 2, 40);
      expect(mesh.vertices.length / 2).toBe(xs.length * (rows + 1));
      const pts = meshPoints(mesh, box);
      xs.forEach((x, i) => expect(pts[i][0]).toBeCloseTo(x, 3));
    }
  });

  it("maps a knot to one column by one rule", () => {
    const op = rig.opening;
    expect(columnOfKnot(29, op)).toBe(529);
    expect(columnOfKnot(30, op)).toBe(529);
    expect(columnOfKnot(-30, op)).toBe(470);
    // Outside the opening every part reads the knot's own column; the fold
    // decides what moves there.
    expect(columnOfKnot(-34, op)).toBe(466);
    expect(columnOfKnot(32, op)).toBe(532);
  });

  it("samples the same column on every part for one knot", () => {
    for (const role of LIP_ROLES) {
      const box = boxOfLayer(map.get(role)!);
      const { mesh, xs } = mouthMesh(box, rig.knots);
      const warp = mouthFoldWarp(role, mesh, xs, box, rig.opening);
      const n = xs.length;
      const j = xs.indexOf(-20);
      expect(j).toBeGreaterThanOrEqual(0);
      const i = n + j;
      const y = meshPoints(mesh, box)[i][1];
      const dy = warp.keyforms[0].offsets[2 * i + 1] * bh(box);
      const fold = mouthFold(role, rig.opening);
      expect(dy).toBeCloseTo(fold(480, y, 0)[1], 1);
      expect(Math.abs(dy - fold(479, y, 0)[1])).toBeGreaterThan(0.1);
    }
  });

  it("anchors the lip set at the seam and the legacy mouth at its centre", () => {
    const a = mouthAnchor(map);
    expect(a.at.y).toBeCloseTo(rig.opening.at(500).seam, 9);
    expect(a.at.x).toBeCloseTo(0, 9);
    expect(a.box).toEqual(rig.union);

    const legacy = mapOf(character().layers);
    const mouth = boxOfLayer(legacy.get("mouth")!);
    const open = boxOfLayer(legacy.get("mouth_open")!);
    const b = mouthAnchor(legacy);
    expect(b.at.y).toBe(cy(mouth));
    expect(b.box).toEqual(unionBoxes([mouth, open]));
    legacy.delete("mouth_open");
    expect(mouthAnchor(legacy).box).toEqual(mouth);
  });
});

describe("the lip set on the bust", () => {
  const { layers, options } = character({ lips: true });
  const model = generateIkiFromLayerSet(layers, CANVAS, options);
  const byRole = mapOf(layers);
  const rig = buildMouthRig(byRole);
  const part = (id: string) => model.parts.find((p) => p.id === id)!;
  const boxOf = (role: string) => boxOfLayer(byRole.get(role)!);
  /** A part's rest vertices, model space. */
  const rest = (role: string) => meshPoints(part(role).mesh!, boxOf(role));
  const landed = (role: string, params: oracle.ParamValues) => {
    const v = oracle.landVertices(model, role, params);
    return rest(role).map((_, i): [number, number] => [v[2 * i], v[2 * i + 1]]);
  };
  /** The vertices of `role` on the knot column at model x 0 (canvas 500),
   *  top to bottom, as indices. */
  const column = (role: string) => {
    const pts = rest(role);
    return pts
      .flatMap((p, i) => (Math.abs(p[0]) < 1e-6 ? [i] : []))
      .sort((a, b) => pts[b][1] - pts[a][1]);
  };
  const col = rig.opening.at(rig.opening.centre);
  const legacyModel = generateIkiFromLayerSet(
    character().layers,
    CANVAS,
    character().options,
  );
  /** Within 1e-2 px. */
  const near = (a: number, b: number) =>
    expect(Math.abs(a - b)).toBeLessThan(1e-2);

  it("replaces mouth and mouth_open with the three parts, back to front", () => {
    const expected = legacyModel.parts.flatMap((p) =>
      p.id === "mouth" ? [...LIP_ROLES] : p.id === "mouth_open" ? [] : [p.id],
    );
    expect(model.parts.map((p) => p.id)).toEqual(expected);
    expect(() => parseIkiModel(model)).not.toThrow();
  });

  it("puts all three on mouthWarp, each its own role's part", () => {
    for (const role of LIP_ROLES) {
      expect(part(role).deformer).toBe("mouthWarp");
      expect(partIdsOfRole(role)).toEqual([role]);
    }
  });

  it("declares MouthOpen and MouthForm and keeps the mouth expressions", () => {
    const ids = model.parameters.map((p) => p.id);
    expect(ids).toContain(P.MouthOpen);
    expect(ids).toContain(P.MouthForm);
    const terms = (m: typeof model, id: string) =>
      m.expressions!.find((e) => e.id === id)!.parameters;
    for (const id of ["laugh", "surprised"]) {
      expect(terms(model, id)).toEqual(terms(legacyModel, id));
      expect(terms(model, id).map((t) => t.parameter)).toContain(P.MouthOpen);
    }
  });

  it("leaves the fold at 1 the thin alone, and the stack there the art thinned at its drawn width", () => {
    const op = rig.opening;
    /** A vertex's thin at its knot's column: the line's whole column toward
     *  its bottom (the box's margin past the last hook reads the hook), the
     *  interior's rows above `Tu`, the skin none. */
    const thinOf = (role: string, x: number, y: number) => {
      const col = Math.round(x + 500);
      if (role === "lip_lower") return 0;
      if (role === "mouth_inner") {
        const { Tu } = op.at(col);
        return -(1 - UPPER_THIN) * Math.max(0, y - Tu);
      }
      const line =
        op.line(col === op.x1 + 1 ? op.x1 : col) ?? op.line(col - 1)!;
      return -(1 - UPPER_THIN) * (y - line.bottom);
    };
    for (const role of LIP_ROLES) {
      const fold = part(role).warps!.find(
        (w) =>
          w.parameter === P.MouthOpen &&
          w.keyforms[0].offsets.some((o) => o !== 0),
      )!;
      expect(fold.keyforms[1].value).toBe(1);
      const box = boxOf(role);
      const one = fold.keyforms[1].offsets;
      const at = landed(role, { [P.MouthOpen]: 1 });
      let moved = 0;
      rest(role).forEach(([x, y], i) => {
        const thin = thinOf(role, x, y);
        if (thin !== 0) moved++;
        expect(one[2 * i]).toBe(0);
        near(one[2 * i + 1] * bh(box), thin);
        near(at[i][0], x);
        near(at[i][1], y + thin);
      });
      // The line's rows off its bottom, the interior's top row where it
      // stands above a lower column's `Tu`; never the skin.
      if (role === "lip_lower") expect(moved).toBe(0);
      else expect(moved).toBeGreaterThan(0);
    }
  });

  it("folds shut onto the seam on the opening's centre column", () => {
    const inner = column("mouth_inner");
    const shut = landed("mouth_inner", { [P.MouthOpen]: 0 });
    const r = rest("mouth_inner");
    expect(r[inner[0]][1]).toBeCloseTo(col.T, 6);
    expect(r[inner[inner.length - 1]][1]).toBeCloseTo(col.Bb, 6);
    near(shut[inner[0]][1], col.seam + col.overlap);
    near(shut[inner[inner.length - 1]][1], col.seam + col.overlap);
    const upper = landed("lip_upper", { [P.MouthOpen]: 0 });
    const lower = landed("lip_lower", { [P.MouthOpen]: 0 });
    expect(column("lip_upper").length).toBeGreaterThan(1);
    expect(column("lip_lower").length).toBeGreaterThan(1);
    for (const i of column("lip_upper")) {
      const [x, y] = rest("lip_upper")[i];
      near(upper[i][0], x);
      // The column thinned toward the line's bottom, then carried by the
      // travel (no taper at the centre).
      near(
        upper[i][1] - y,
        col.seam - col.Tu - (1 - UPPER_THIN) * (y - col.Tu),
      );
    }
    for (const i of column("lip_lower")) {
      near(lower[i][0], rest("lip_lower")[i][0]);
      near(
        lower[i][1] - rest("lip_lower")[i][1],
        col.seam + col.overlap - col.Bl,
      );
    }
  });

  it("keeps the skin's top on the interior's bottom half way open", () => {
    const params = { [P.MouthOpen]: 0.5 };
    const skin = landed("lip_lower", params);
    const r = rest("lip_lower");
    const idx = column("lip_lower");
    const j = idx.findIndex((i, k) => k > 0 && r[i][1] <= col.Bl);
    const [a, b] = [idx[j - 1], idx[j]];
    const t = (r[a][1] - col.Bl) / (r[a][1] - r[b][1]);
    const skinTop = skin[a][1] + t * (skin[b][1] - skin[a][1]);
    const inner = landed("mouth_inner", params);
    const bottom = column("mouth_inner").slice(-1)[0];
    expect(Math.abs(skinTop - inner[bottom][1])).toBeLessThan(0.1);
  });

  it("moves the three parts alike under MouthForm", () => {
    for (const form of [-1, 1]) {
      const deltas = LIP_ROLES.flatMap((role) => {
        const a = landed(role, { [P.MouthOpen]: 1, [P.MouthForm]: form });
        const b = landed(role, { [P.MouthOpen]: 1 });
        return column(role).map((i) => [a[i][0] - b[i][0], a[i][1] - b[i][1]]);
      });
      expect(Math.abs(deltas[0][1])).toBeGreaterThan(0.1);
      for (const d of deltas) {
        near(d[0], deltas[0][0]);
        near(d[1], deltas[0][1]);
      }
    }
  });

  it("meshes the interior on a column every few pixels", () => {
    const xs = new Set(rest("mouth_inner").map((p) => p[0]));
    expect(xs.size).toBeGreaterThanOrEqual(
      Math.ceil((OPENING.x1 - OPENING.x0 + 1) / MOUTH_KNOT_PX),
    );
  });
});

describe("the lip set's inside parts on the bust", () => {
  const { layers, options } = character({ lips: "inside" });
  const model = generateIkiFromLayerSet(layers, CANVAS, options);
  const byRole = mapOf(layers);
  const rig = buildMouthRig(byRole);
  const op = rig.opening;
  const part = (id: string) => model.parts.find((p) => p.id === id)!;
  const boxOf = (role: string) => boxOfLayer(byRole.get(role)!);
  const INSIDE = ["mouth_tongue", "mouth_teeth"] as const;
  /** A part's warp on `parameter` whose `value` keyform moves something, in
   *  px per vertex. */
  const keyform = (role: string, parameter: string, value: number) => {
    const w = part(role).warps!.find(
      (w) =>
        w.parameter === parameter &&
        w.keyforms.some((k) => k.offsets.some((o) => o !== 0)),
    )!;
    const box = boxOf(role);
    const o = w.keyforms.find((k) => k.value === value)!.offsets;
    return meshPoints(part(role).mesh!, box).map((_, i): [number, number] => [
      o[2 * i] * bw(box),
      o[2 * i + 1] * bh(box),
    ]);
  };

  it("draws the tongue and the teeth between the interior and the skin, clipped to the interior", () => {
    const ids = model.parts.map((p) => p.id);
    const at = ids.indexOf("mouth_inner");
    expect(ids.slice(at, at + 5)).toEqual([
      "mouth_inner",
      "mouth_tongue",
      "mouth_teeth",
      "lip_lower",
      "lip_upper",
    ]);
    for (const role of INSIDE) {
      expect(part(role).deformer).toBe("mouthWarp");
      expect(part(role).clip).toEqual({ masks: ["mouth_inner"] });
      expect(partIdsOfRole(role)).toEqual([role]);
    }
    expect(part("mouth_inner").clip).toBeUndefined();
    expect(rig.union).toEqual(
      unionBoxes(LIP_ROLES.map((r) => boxOfLayer(byRole.get(r)!))),
    );
    expect(() => parseIkiModel(model)).not.toThrow();
  });

  it("meshes them on the knots and moves them with the interior under MouthForm, the teeth's bottom edge held on a smile", () => {
    const innerPts = meshPoints(
      part("mouth_inner").mesh!,
      boxOf("mouth_inner"),
    );
    // The bend at the mouth's centre, which every part takes whole.
    const drop = -0.3 * rig.frame.amp;
    for (const role of INSIDE) {
      const { mesh, xs } = mouthMesh(boxOf(role), rig.knots);
      expect(part(role).mesh).toEqual(mesh);
      const pts = meshPoints(part(role).mesh!, boxOf(role));
      for (const form of [-1, 1]) {
        const mine = keyform(role, P.MouthForm, form);
        const theirs = keyform("mouth_inner", P.MouthForm, form);
        let shared = 0;
        const shares = new Set<number>();
        pts.forEach(([x, y], i) => {
          const j = innerPts.findIndex(([ix]) => Math.abs(ix - x) < 1e-3);
          if (j < 0) return;
          shared++;
          expect(Math.abs(mine[i][0] - theirs[j][0])).toBeLessThan(1e-2);
          // The fixture's teeth: two rows under the opening's top.
          const col = Math.min(
            OPENING.x1,
            Math.max(OPENING.x0, columnOfKnot(xs[i % xs.length], op)),
          );
          const bottom = 500 - (topRow(col) + 2);
          const share =
            role === "mouth_teeth" && form === 1
              ? Math.min(1, Math.max(0, (y - bottom) / 2))
              : 1;
          shares.add(share);
          const dy = drop * form + share * (theirs[j][1] - drop * form);
          expect(Math.abs(mine[i][1] - dy)).toBeLessThan(1e-2);
        });
        expect(shared).toBeGreaterThan(0);
        // Smiling, the teeth's top goes with the line and their bottom holds.
        if (role === "mouth_teeth" && form === 1) {
          expect(shares).toContain(0);
          expect(shares).toContain(1);
        } else expect([...shares]).toEqual([1]);
      }
    }
    // In px, at the teeth's first column: on a smile the bottom vertex only
    // drops with the centre while the top one rises; on a frown they move as
    // one.
    const cols = mouthMesh(boxOf("mouth_teeth"), rig.knots).xs.length;
    const smile = keyform("mouth_teeth", P.MouthForm, 1);
    const frown = keyform("mouth_teeth", P.MouthForm, -1);
    const [top, bottom] = [0, smile.length - cols];
    expect(smile[bottom][1]).toBeCloseTo(drop, 2);
    expect(smile[top][1]).toBeGreaterThan(smile[bottom][1] + 1);
    expect(frown[top][1]).toBeCloseTo(frown[bottom][1], 6);
  });

  it("reads the teeth's share off their own paint: a column without any as its left neighbour, a layer without runs as its crop", () => {
    const layer = byRole.get("mouth_teeth")!;
    // One knot per call: the knot at model x samples canvas column x + 500.
    const share = (l: LayerInput, col: number, y: number) =>
      teethLift(l, [col - 500], op)([col - 500, y], 0);
    // Two rows of paint under the opening's top: rows 592..594 at the centre
    // (model y -92..-94), 594..596 at the ends.
    expect([-92, -93, -94, -96].map((y) => share(layer, 500, y))).toEqual([
      1, 0.5, 0, 0,
    ]);
    expect([-92, -94, -95, -96].map((y) => share(layer, 470, y))).toEqual([
      1, 1, 0.5, 0,
    ]);
    // The paint steps down a row from column 514 to 515.
    expect(share(layer, 514, -94)).toBe(0);
    expect(share(layer, 515, -94)).toBe(0.5);
    expect(
      share(
        cut(layer, 515, () => true),
        515,
        -94,
      ),
    ).toBe(0);
    const { rowRuns: _runs, ...bare } = layer;
    expect([-92, -94, -96].map((y) => share(bare, 500, y))).toEqual([
      1, 0.5, 0,
    ]);
  });

  it("leaves MouthOpen at 1 the thin alone and closes each column by one travel", () => {
    for (const role of INSIDE) {
      const { xs } = mouthMesh(boxOf(role), rig.knots);
      const pts = meshPoints(part(role).mesh!, boxOf(role));
      const one = keyform(role, P.MouthOpen, 1);
      const zero = keyform(role, P.MouthOpen, 0);
      const box = boxOf(role);
      let moved = 0;
      pts.forEach(([, y], i) => {
        const c = op.at(columnOfKnot(xs[i % xs.length], op));
        const thin = -(1 - UPPER_THIN) * Math.max(0, y - c.Tu);
        expect(one[i][0]).toBe(0);
        expect(Math.abs(one[i][1] - thin)).toBeLessThan(1e-2);
        if (thin !== 0) {
          moved++;
          // Only the teeth's top row stands above a lower column's line.
          expect(role).toBe("mouth_teeth");
          expect(y).toBeCloseTo(box.y1, 6);
        }
        const travel =
          role === "mouth_teeth" ? c.seam - c.Tu : c.seam + c.overlap - c.Bb;
        expect(zero[i][0]).toBe(0);
        expect(Math.abs(zero[i][1] - one[i][1] - travel)).toBeLessThan(1e-2);
      });
      if (role === "mouth_teeth") expect(moved).toBeGreaterThan(0);
      else expect(moved).toBe(0);
    }
  });
});

describe("the lip set on the bust: what the mouth shows composited", () => {
  const { layers, options } = character({ lips: true });
  type Tri = { rest: [number, number][]; at: [number, number][] };

  /** The interior's weight in the final colour at a model point: its alpha
   *  after the skin and the line over it, each bilinearly filtered. */
  function compositor(lipOpts: LipOptions) {
    const byRole = lips(lipOpts);
    const model = generateIkiFromLayerSet(
      layers.map((l) => byRole.get(l.role) ?? l),
      CANVAS,
      options,
    );
    const trisOf = (role: string, v: number): Tri[] => {
      const mesh = model.parts.find((p) => p.id === role)!.mesh!;
      const rest = meshPoints(mesh, boxOfLayer(byRole.get(role)!));
      const l = oracle.landVertices(model, role, { [P.MouthOpen]: v });
      const at = rest.map((_, i): [number, number] => [l[2 * i], l[2 * i + 1]]);
      return Array.from({ length: mesh.indices.length / 3 }, (_, t) => {
        const ix = mesh.indices.slice(3 * t, 3 * t + 3);
        return { rest: ix.map((i) => rest[i]), at: ix.map((i) => at[i]) };
      });
    };
    /** Linear filtering of the crop's alpha, texel centres at +0.5. */
    const alpha = (role: string, [x, y]: [number, number]): number => {
      const l = byRole.get(role)!;
      const px = x + 500 - l.bbox.x - 0.5;
      const py = 500 - y - l.bbox.y - 0.5;
      const [i, j] = [Math.floor(px), Math.floor(py)];
      const texel = (ti: number, tj: number): number => {
        const c = l.bbox.x + Math.min(l.bbox.w - 1, Math.max(0, ti));
        const runs = l.rowRuns![Math.min(l.bbox.h - 1, Math.max(0, tj))];
        for (let k = 0; k < runs.length; k += 2)
          if (c >= runs[k] && c < runs[k + 1]) return 1;
        return 0;
      };
      const [fx, fy] = [px - i, py - j];
      return (
        texel(i, j) * (1 - fx) * (1 - fy) +
        texel(i + 1, j) * fx * (1 - fy) +
        texel(i, j + 1) * (1 - fx) * fy +
        texel(i + 1, j + 1) * fx * fy
      );
    };
    const bary = (p: [number, number], a: [number, number][]) => {
      const d =
        (a[1][1] - a[2][1]) * (a[0][0] - a[2][0]) +
        (a[2][0] - a[1][0]) * (a[0][1] - a[2][1]);
      if (Math.abs(d) < 0.05) return undefined;
      const w0 =
        ((a[1][1] - a[2][1]) * (p[0] - a[2][0]) +
          (a[2][0] - a[1][0]) * (p[1] - a[2][1])) /
        d;
      const w1 =
        ((a[2][1] - a[0][1]) * (p[0] - a[2][0]) +
          (a[0][0] - a[2][0]) * (p[1] - a[2][1])) /
        d;
      const w = [w0, w1, 1 - w0 - w1];
      return w.every((x) => x >= -1e-9) ? w : undefined;
    };
    const drawn = (role: string, tris: Tri[], p: [number, number]) =>
      Math.max(
        0,
        ...tris.map((t) => {
          const w = bary(p, t.at);
          if (w === undefined) return 0;
          return alpha(role, [
            w[0] * t.rest[0][0] + w[1] * t.rest[1][0] + w[2] * t.rest[2][0],
            w[0] * t.rest[0][1] + w[1] * t.rest[1][1] + w[2] * t.rest[2][1],
          ]);
        }),
      );
    const opening = mouthOpening(byRole);
    const upper = mouthFold("lip_upper", opening);
    /** Every sample (0.25 px grid, off the knots' lines) whose interior weight exceeds `eps`, with
     *  its column's landed line top. */
    return (v: number, eps: number) => {
      const [tIn, tLo, tUp] = [
        trisOf("mouth_inner", v),
        trisOf("lip_lower", v),
        trisOf("lip_upper", v),
      ];
      const out: { at: [number, number]; weight: number; lineTop: number }[] =
        [];
      for (let x = -33.07; x <= 33; x += 0.25)
        for (let y = -112.05; y <= -85; y += 0.25) {
          const p: [number, number] = [x, y];
          const a = drawn("mouth_inner", tIn, p);
          if (a === 0) continue;
          const weight =
            a *
            (1 - drawn("lip_lower", tLo, p)) *
            (1 - drawn("lip_upper", tUp, p));
          if (weight <= eps) continue;
          const col = Math.min(
            opening.x1,
            Math.max(opening.x0, Math.floor(x + 500)),
          );
          const c = opening.at(col);
          out.push({
            at: p,
            weight,
            lineTop: c.lineTop + upper(col, c.lineTop, v)[1],
          });
        }
      return out;
    };
  }

  // A drawn edge steps a row between columns and the knots interpolate it
  // linearly: up to a row, and a texel of filtering, off the line's top.
  const SLACK = 1.5;
  for (const o of [
    { grown: true },
    { grown: true, thinLine: true },
    { grown: true, underLine: true },
    { grown: true, grownInner: true },
  ] as LipOptions[]) {
    const label = JSON.stringify(o);
    const shows = compositor(o);

    it(`shows no interior when shut ${label}`, () => {
      expect(shows(0, 0.01)).toEqual([]);
    });

    it(`keeps the interior under the line's thinned top, nearly shut to open ${label}`, () => {
      for (const v of [0.02, 0.05, 0.1, 0.5, 1]) {
        for (const s of shows(v, 0.25)) {
          expect(s.at[1]).toBeLessThanOrEqual(s.lineTop + SLACK);
        }
      }
    });
  }
});

describe("the anchor", () => {
  it("reads the legacy mouth's centre and box, the lip set's seam and union", () => {
    const legacy = character();
    const map = mapOf(legacy.layers);
    const mouth = boxOfLayer(map.get("mouth")!);
    const frame = buildHeadFrame(legacy.layers, legacy.options);
    expect(frame.mouthY).toBe(cy(mouth));
    // Rows 590..611, centre 600.5; model y = 500 − 600.5.
    expect(frame.mouthY).toBe(-100.5);
    const ctx = solveContext(frame, map, legacy.options, true);
    expect(ctx.mouthBox).toEqual(
      unionBoxes([mouth, boxOfLayer(map.get("mouth_open")!)]),
    );

    const lipped = character({ lips: true });
    const lmap = mapOf(lipped.layers);
    const lframe = buildHeadFrame(lipped.layers, lipped.options);
    expect(lframe.mouthY).toBeCloseTo(
      mouthOpening(lmap).at(mouthOpening(lmap).centre).seam,
      9,
    );
    const lctx = solveContext(lframe, lmap, lipped.options, true);
    expect(lctx.mouthBox).toEqual(
      unionBoxes(LIP_ROLES.map((r) => boxOfLayer(lmap.get(r)!))),
    );

    // Without a measured jaw stroke the chin is an estimate off the mouth:
    // the two sets differ in it only through `mouthY`. The formula is
    // `head.ts`'s: mouthY − 0.55 · (eyeY − mouthY).
    const chin = (layers: LayerInput[], mouthY: number) => {
      const m = mapOf(layers);
      const eyeY =
        (cy(boxOfLayer(m.get("iris_L")!)) + cy(boxOfLayer(m.get("iris_R")!))) /
        2;
      return mouthY - 0.55 * (eyeY - mouthY);
    };
    expect(frame.chinY).toBeCloseTo(chin(legacy.layers, frame.mouthY), 9);
    expect(lframe.chinY).toBeCloseTo(chin(lipped.layers, lframe.mouthY), 9);
    expect(lframe.chinY).not.toBeCloseTo(frame.chinY, 1);
  });
});

describe("refusals", () => {
  const files = ["face.png", "eye_L.png", "eye_R.png"];
  const lipFiles = ["mouth_inner.png", "lip_lower.png", "lip_upper.png"];
  const without = (role: string) =>
    character({ lips: true }).layers.filter((l) => l.role !== role);
  const gen = (layers: LayerInput[]) =>
    generateIkiFromLayerSet(layers, CANVAS, character().options);

  it("refuses a partial lip set", () => {
    expect(() => parseLayerRoles([...files, ...lipFiles.slice(0, 2)])).toThrow(
      /lip_upper/,
    );
    expect(() => gen(without("lip_lower"))).toThrow(/lip_lower/);
  });

  it("refuses a lip set mixed with mouth or mouth_open", () => {
    for (const role of ["mouth", "mouth_open"]) {
      const extra = character().layers.find((l) => l.role === role)!;
      expect(() =>
        parseLayerRoles([...files, ...lipFiles, `${role}.png`]),
      ).toThrow(new RegExp(`cannot be mixed with ${role}\\b`));
      expect(() => gen([...character({ lips: true }).layers, extra])).toThrow(
        new RegExp(`cannot be mixed with ${role}\\b`),
      );
    }
  });

  it("refuses no mouth at all", () => {
    const re = /missing required role mouth \(or the lip set/;
    expect(() => parseLayerRoles(files)).toThrow(re);
    expect(() =>
      gen(character().layers.filter((l) => !l.role.startsWith("mouth"))),
    ).toThrow(re);
  });

  it("asks a lip layer for its rowRuns", () => {
    const layers = [
      ...character({ lips: true }).layers.filter(
        (l) => !(LIP_ROLES as readonly string[]).includes(l.role),
      ),
      ...lipSet({ noRuns: true }),
    ];
    expect(() => gen(layers)).toThrow(/rowRuns/);
  });

  it("refuses an inside part without the whole lip set", () => {
    const re =
      /mouth_teeth needs the lip set mouth_inner, lip_lower, lip_upper \(it is cut from the interior and clipped to it\)/;
    const legacy = character().layers;
    const teeth = character({ lips: "inside" }).layers.find(
      (l) => l.role === "mouth_teeth",
    )!;
    // Beside mouth and mouth_open, and alone.
    expect(() =>
      parseLayerRoles([
        ...files,
        "mouth.png",
        "mouth_open.png",
        "mouth_teeth.png",
      ]),
    ).toThrow(re);
    expect(() => gen([...legacy, teeth])).toThrow(re);
    expect(() => parseLayerRoles([...files, "mouth_teeth.png"])).toThrow(re);
    expect(() =>
      gen([...legacy.filter((l) => !l.role.startsWith("mouth")), teeth]),
    ).toThrow(re);
    // A partial set with one is still partial.
    expect(() =>
      parseLayerRoles([...files, ...lipFiles.slice(0, 2), "mouth_tongue.png"]),
    ).toThrow(/the lip set is partial: missing lip_upper/);
  });

  it("accepts the three lip roles, with or without the inside parts", () => {
    expect(parseLayerRoles([...files, ...lipFiles])).toHaveLength(6);
    expect(
      parseLayerRoles([
        ...files,
        ...lipFiles,
        "mouth_tongue.png",
        "mouth_teeth.png",
      ]),
    ).toHaveLength(8);
  });
});

describe("closedMouth: the lip set shut on a drawn line", () => {
  const ROLES = [...LIP_ROLES, ...LIP_INSIDE_ROLES];
  const set = lips({ inside: true });
  const op = mouthOpening(set);
  /** The closed line's smooth centre at a column, model y, rebuilt off the
   *  seam: the parabola is the seam less the column's offset from its
   *  smoothed bottom (`Tu` averaged over 3 columns each side), and the centre
   *  is half the thinned stroke above it. */
  const centreOf = (x: number) => {
    const near = COLS.filter((c) => Math.abs(c - x) <= 3);
    const smooth = near.reduce((s, c) => s + op.at(c).Tu, 0) / near.length;
    const c = op.at(x);
    return c.seam - c.Tu + smooth + (UPPER_THIN * op.w) / 2;
  };
  /** A drawn line `down(x)` canvas px below the closed centre, a point at
   *  the centre of every column of `from..to`. */
  const lineOf = (
    down: (x: number) => number,
    from = op.x0,
    to = op.x1,
  ): [number, number][] =>
    Array.from({ length: to - from + 1 }, (_, i) => [
      from + i + 0.5,
      500 - centreOf(from + i) + down(from + i),
    ]);
  /** A tilt and a bump: 4 px down at the left end to 0.7 px up at the
   *  right, and 2 px more down at the centre. */
  const down = (x: number) =>
    4 - 0.08 * (x - op.x0) + 2 * Math.sin((Math.PI * (x - op.x0)) / 59);
  /** The shift (canvas px, down) split off `down` itself over `lo..hi`. */
  const split = (col: number, lo = op.x0, hi = op.x1) => {
    const x = Math.min(hi, Math.max(lo, col));
    const straight = down(lo) + ((down(hi) - down(lo)) * (x - lo)) / (hi - lo);
    return { straight, curve: down(x) - straight };
  };
  /** Each vertex's column and rest y on a role's mesh, and its warp. */
  const warpOf = (
    role: (typeof ROLES)[number],
    cm?: { line: [number, number][] },
  ) => {
    const rig = buildMouthRig(set, cm);
    const box = boxOfLayer(set.get(role)!);
    const { mesh, xs } = mouthMesh(box, rig.knots);
    return {
      box,
      warp: mouthFoldWarp(role, mesh, xs, box, rig.opening, rig.shift),
      at: meshPoints(mesh, box).map(
        ([, y], i) => [columnOfKnot(xs[i % xs.length], op), y] as const,
      ),
    };
  };

  it("keeps the corners still over MouthOpen 0-0.3 and eases the curvature out by 0.3", () => {
    expect(CLOSED_MOUTH_EASE).toEqual([
      [0, 1],
      [0.1, 0.45],
      [0.2, 0.12],
      [0.3, 0],
      [1, 0],
    ]);
  });

  it("splits the drawn line less the closed centre into its chord and its curvature, past the span the nearest end's", () => {
    const [lo, hi] = [475, 525];
    const shift = closedMouthShift(op, lineOf(down, lo, hi), 1000);
    for (let col = op.x0 - 4; col <= op.x1 + 4; col++) {
      const e = split(col, lo, hi);
      // Model y is up: a line drawn lower shifts by a negative dy.
      expect(shift.straight(col)).toBeCloseTo(-e.straight, 9);
      expect(shift.curve(col)).toBeCloseTo(-e.curve, 9);
    }
    expect(shift.curve(lo)).toBeCloseTo(0, 9);
    expect(shift.curve(hi)).toBeCloseTo(0, 9);
    const r = shift.report;
    expect(r.span).toEqual([lo + 0.5, hi + 0.5]);
    expect(r.straight[0]).toBeCloseTo(down(lo), 9);
    expect(r.straight[1]).toBeCloseTo(down(hi), 9);
    expect(r.curvature).toBeCloseTo(
      Math.max(
        ...COLS.filter((c) => c >= lo && c <= hi).map((c) =>
          Math.abs(split(c, lo, hi).curve),
        ),
      ),
      9,
    );
    // A line wider than the opening is read over the opening.
    const wide = closedMouthShift(
      op,
      [
        [400, 600],
        [600, 600],
      ],
      1000,
    );
    expect(wide.report.span).toEqual([op.x0 + 0.5, op.x1 + 0.5]);
  });

  it("reads the line at a column's centre, x + 0.5", () => {
    // Two points, a px down per px across: read half a pixel off, every
    // column would be half a pixel off.
    const y0 = 590;
    const shift = closedMouthShift(
      op,
      [
        [op.x0 + 0.5, y0],
        [op.x1 + 0.5, y0 + (op.x1 - op.x0)],
      ],
      1000,
    );
    for (const c of COLS) {
      expect(shift.straight(c) + shift.curve(c)).toBeCloseTo(
        500 - (y0 + (c - op.x0)) - centreOf(c),
        9,
      );
    }
  });

  it("leaves stops 0 and 1 as they are for a line laid on the closed centre", () => {
    const line = lineOf(() => 0);
    for (const role of ROLES) {
      const without = warpOf(role).warp;
      const withLine = warpOf(role, { line }).warp;
      expect(without.keyforms.map((k) => k.value)).toEqual([0, 1]);
      for (const [j, v] of [
        [0, 0],
        [1, 1],
      ]) {
        const k = withLine.keyforms.find((f) => f.value === v)!;
        k.offsets.forEach((o, i) =>
          expect(Math.abs(o - without.keyforms[j].offsets[i])).toBeLessThan(
            1e-6,
          ),
        );
      }
    }
  });

  it("adds the straight part at every stop and the stop's share of the curvature, the flick taking the nearest end's", () => {
    const line = lineOf(down);
    for (const role of ROLES) {
      const fold = mouthFold(role, op);
      const { box, warp, at } = warpOf(role, { line });
      expect(warp.parameter).toBe(P.MouthOpen);
      expect(warp.keyforms.map((k) => k.value)).toEqual([0, 0.1, 0.2, 0.3, 1]);
      warp.keyforms.forEach((k, s) => {
        const share = CLOSED_MOUTH_EASE[s][1];
        at.forEach(([col, y], i) => {
          const e = split(col);
          const [dx, dy] = fold(col, y, k.value);
          expect(k.offsets[2 * i] * bw(box)).toBeCloseTo(dx, 2);
          expect(k.offsets[2 * i + 1] * bh(box)).toBeCloseTo(
            dy - e.straight - share * e.curve,
            2,
          );
          // Past the opening (the hooks, the line's flick): the end's shift.
          if (col < op.x0 || col > op.x1)
            expect(k.offsets[2 * i + 1] * bh(box)).toBeCloseTo(
              dy - down(col < op.x0 ? op.x0 : op.x1),
              2,
            );
        });
      });
    }
  });

  it("holds the corners: at the line's end columns the added shift is the same at every stop", () => {
    const line = lineOf(down);
    for (const role of ROLES) {
      const fold = mouthFold(role, op);
      const { box, warp, at } = warpOf(role, { line });
      let ends = 0;
      at.forEach(([col, y], i) => {
        if (col !== op.x0 && col !== op.x1) return;
        ends++;
        const added = warp.keyforms.map(
          (k) => k.offsets[2 * i + 1] * bh(box) - fold(col, y, k.value)[1],
        );
        for (const a of added) expect(a).toBeCloseTo(added[0], 2);
        expect(added[0]).toBeCloseTo(-down(col), 2);
      });
      expect(ends).toBeGreaterThan(0);
    }
  });

  // The end column hangs two rows below its three neighbours: 1.5 px under
  // their four-column mean.
  const drooping = (points: (x0: number, x1: number) => [number, number][]) => {
    const layers = lips({ grownInner: true });
    const { x0, x1 } = mouthOpening(layers);
    return { layers, x0, x1, line: points(x0, x1) };
  };
  const smile =
    (rise: number, short = 0) =>
    (x0: number, x1: number): [number, number][] => [
      [x0 + 0.5 + short, 594],
      [500, 594 + rise],
      [x1 + 0.5, 594],
    ];

  it("lifts a drooping stroke on a drawn smile without squeezing the tip", () => {
    for (const rise of [16, 0, -8]) {
      const { layers, x0, x1, line } = drooping(smile(rise));
      const { knots, opening, shift } = buildMouthRig(layers, { line });
      const box = boxOfLayer(layers.get("lip_upper")!);
      const { mesh, xs } = mouthMesh(box, knots);
      const warp = mouthFoldWarp("lip_upper", mesh, xs, box, opening, shift);
      const fold = mouthFold("lip_upper", opening);
      const points = meshPoints(mesh, box);
      for (const [edge, col] of [
        [x0, x0],
        [x1 + 1, x1],
      ]) {
        const i = xs.indexOf(edge - opening.canvasW / 2);
        expect(i).toBeGreaterThanOrEqual(0);
        for (const k of warp.keyforms) {
          // Every row gets the same lift.
          const lift = rise > 0 && k.value < 1 ? 1.5 : 0;
          for (let j = i; j < points.length; j += xs.length) {
            const [dx, dy] = fold(col, points[j][1], k.value);
            expect(k.offsets[2 * j] * bw(box)).toBeCloseTo(dx, 2);
            expect(k.offsets[2 * j + 1] * bh(box)).toBeCloseTo(
              dy + shift!.straight(col) + lift,
              2,
            );
          }
        }
      }
    }
  });

  it("lifts both tips of a symmetric smile alike, by at most a knot past the opening", () => {
    const { layers, x0, x1, line } = drooping((a, b) => [
      [a + 0.5, 594],
      [(a + b + 1) / 2, 594 + 16],
      [b + 0.5, 594],
    ]);
    const { shift } = buildMouthRig(layers, { line });
    const slope = 16 / ((x1 - x0) / 2);
    for (const d of [-4, -2, 0, 2, 4, 9])
      expect(shift!.tip(x0 - d)).toBeCloseTo(shift!.tip(x1 + 1 + d), 8);
    expect(shift!.tip(x0 + 4)).toBe(0);
    expect(shift!.tip(x0)).toBeCloseTo(1.5, 8);
    expect(shift!.tip(x0 - 4)).toBeCloseTo(1.5 + 4 * slope, 8);
    expect(shift!.tip(x0 - 9)).toBe(shift!.tip(x0 - 4));
  });

  it("keeps a tip's lift on a guide a faint end stops short, fading it past a knot", () => {
    const leftTip = (short: number) => {
      const { layers, x0, line } = drooping(smile(16, short));
      return buildMouthRig(layers, { line }).shift!.tip(x0);
    };
    for (const short of [0, 1, 4]) expect(leftTip(short)).toBeCloseTo(1.5, 8);
    expect(leftTip(6)).toBeCloseTo(0.75, 8);
    expect(leftTip(8)).toBe(0);
  });

  it("reads mouthRestLanding off the shifted keyform at 0", () => {
    const { layers, options } = character({ lips: true });
    const bust = mapOf(layers);
    // A straight line only: the field is then linear in x between the end
    // columns, which the mesh reproduces exactly.
    const tilt = (x: number) => 3 + 0.05 * (x - op.x0);
    const closedMouth = { line: lineOf(tilt) };
    const model = generateIkiFromLayerSet(layers, CANVAS, {
      ...options,
      closedMouth,
    });
    const plain = mouthRestLanding(bust);
    const shift = mouthRestLanding(bust, closedMouth);
    for (const role of ["lip_upper", "lip_lower"] as const) {
      const box = boxOfLayer(bust.get(role)!);
      const land = oracle.landerFor(model, role);
      let checked = 0;
      for (let c = 455; c < 545; c++) {
        for (let row = 585; row < 625; row++) {
          const [x, y] = [c + 0.5 - 500, 500 - row - 0.5];
          if (x < box.x0 || x > box.x1 || y < box.y0 || y > box.y1) continue;
          const [dx, dy] = shift(role, c, row)!;
          const to = land(x, y);
          expect(dx).toBeCloseTo(to.x - x, 2);
          expect(dy).toBeCloseTo(to.y - y, 2);
          // The pixel centre between two knots of the line's span: the
          // shift there is the line's, read at the centre.
          if (c >= op.x0 && c < op.x1) {
            checked++;
            const [px, py] = plain(role, c, row)!;
            expect(dx).toBeCloseTo(px, 9);
            expect(dy - py).toBeCloseTo(-tilt(c + 0.5), 2);
          }
        }
      }
      expect(checked).toBeGreaterThan(0);
    }
  });

  it("frowns a shut mouth to one depth, whatever line it shuts on, and leaves every other mouth alone", () => {
    const { layers, options } = character({ lips: "inside" });
    const { frame } = buildMouthRig(mapOf(layers));
    const mid = (op.x0 + op.x1) / 2;
    // Canvas px, down: the corners `up` over the middle.
    const arc = (up: number) =>
      lineOf(() => 0).map(([x], _i, all): [number, number] => {
        const u = (x - 0.5 - mid) / ((op.x1 - op.x0) / 2);
        return [x, all[all.length >> 1][1] - up * u * u];
      });
    for (const up of [6, 0, -4]) {
      const m = generateIkiFromLayerSet(layers, CANVAS, {
        ...options,
        closedMouth: { line: arc(up) },
      });
      const inner = m.parts.find((p) => p.id === "mouth_inner")!;
      const pts = meshPoints(
        inner.mesh!,
        boxOfLayer(mapOf(layers).get("mouth_inner")!),
      );
      /** How far the shut line's ends lie under its middle, of the width a
       *  full frown is measured over. */
      const drop = (params: oracle.ParamValues) => {
        const v = oracle.landVertices(m, "mouth_inner", params);
        const xs = pts.map(([x]) => x);
        const at = (x: number) => {
          const i = xs.reduce(
            (b, q, k) => (Math.abs(q - x) < Math.abs(xs[b] - x) ? k : b),
            0,
          );
          return [xs[i], v[2 * i + 1]];
        };
        const [left, right] = [at(Math.min(...xs)), at(Math.max(...xs))];
        const u = (right[0] - left[0]) / 2 / frame.half;
        const middle = at((left[0] + right[0]) / 2)[1];
        return (middle - (left[1] + right[1]) / 2) / (2 * frame.half) / (u * u);
      };
      // Within the lift of a drooping tip and the frown's own narrowing.
      expect(Math.abs(drop({ [P.MouthForm]: -1 }) - FROWN_DROP)).toBeLessThan(
        0.03,
      );
      // The bend is on that one corner of the lattice: open, at rest and in a
      // smile the part's own warps are all there is.
      const bare = structuredClone(m);
      for (const p of bare.parts)
        if (/^(mouth|lip)_/.test(p.id)) delete p.warp2d;
      for (const params of [
        {},
        { [P.MouthForm]: 1 },
        { [P.MouthOpen]: 1, [P.MouthForm]: -1 },
      ]) {
        for (const role of ROLES) {
          expect(oracle.landVertices(m, role, params)).toEqual(
            oracle.landVertices(bare, role, params),
          );
        }
      }
    }
  });

  it("does not let a narrow opening's smile run a frown away", () => {
    const { layers } = character({ lips: "inside" });
    const mouth = buildMouthRig(mapOf(layers));
    const { opening, frame } = mouth;
    const depthOf = (width: number) => {
      const mid = (opening.x0 + opening.x1) / 2;
      return frownDepth({
        ...mouth,
        opening: Object.assign(Object.create(opening), {
          x0: mid - width / 2,
          x1: mid + width / 2 - 1,
          centre: mid,
          // The ends stand 5 px over the middle, however wide.
          closedCentre: (x: number) => (Math.abs(x - mid) > width / 4 ? 5 : 0),
        }),
      });
    };
    const full = 2 * frame.half;
    expect(depthOf(full) - depthOf(full * 0.3)).toBeLessThan(0);
    expect(depthOf(full * 0.3)).toBeCloseTo(depthOf(full * 0.85), 9);
    expect(depthOf(full * 0.3) - depthOf(full)).toBeLessThan(2);
  });

  it("changes only the five lip parts' MouthOpen warps and frown on the bust, and the mouth grid as far as they reach, and reports the shift", () => {
    const { layers, options } = character({ lips: "inside" });
    const reports: ClosedMouthReport[] = [];
    const rig = (line?: [number, number][]) =>
      generateIkiFromLayerSet(layers, CANVAS, {
        ...options,
        ...(line !== undefined ? { closedMouth: { line } } : {}),
        onClosedMouthApplied: (r) => reports.push(r),
      });
    const line = lineOf(down);
    const shifted = rig(line);
    const plain = rig();
    // Once, for the model with the line.
    expect(reports).toEqual([
      closedMouthShift(mouthOpening(mapOf(layers)), line, 1000).report,
    ]);
    expect(reports[0].straight[0]).toBeCloseTo(4, 9);
    expect(reports[0].curvature).toBeGreaterThan(1.5);
    const strip = (m: typeof plain, grid = false) => ({
      ...m,
      parts: m.parts.map((p) =>
        (ROLES as readonly string[]).includes(p.id)
          ? {
              ...p,
              warps: p.warps!.filter((w) => w.parameter !== P.MouthOpen),
              // The frown is sized to the shut line it bends.
              warp2d: undefined,
            }
          : p,
      ),
      deformers: grid
        ? m.deformers!.filter((d) => d.id !== "mouthWarp")
        : m.deformers,
    });
    // A line on the closed centre moves nothing past the lips' boxes.
    expect(strip(rig(lineOf(() => 0)))).toEqual(strip(plain));
    // This one holds the open mouth's left end 4 px down, past the union's
    // bottom: the grid's lattice grows to cover it (the parts' reach), or
    // the engine would clamp the lips there.
    expect(strip(shifted, true)).toEqual(strip(plain, true));
    expect(strip(shifted)).not.toEqual(strip(plain));
    for (const role of ROLES) {
      const fold = (m: typeof plain) =>
        m.parts
          .find((p) => p.id === role)!
          .warps!.find((w) => w.parameter === P.MouthOpen)!;
      expect(fold(shifted).keyforms.map((k) => k.value)).toEqual([
        0, 0.1, 0.2, 0.3, 1,
      ]);
      expect(fold(plain).keyforms.map((k) => k.value)).toEqual([0, 1]);
    }
  });

  describe("refusals", () => {
    const { layers, options } = character({ lips: true });
    const gen = (closedMouth: unknown, l = layers) =>
      generateIkiFromLayerSet(l, CANVAS, {
        ...options,
        closedMouth: closedMouth as { line: [number, number][] },
      });
    const refuses = (closedMouth: unknown, re: RegExp, l = layers) => {
      expect(() => gen(closedMouth, l)).toThrow(ClosedMouthError);
      expect(() => gen(closedMouth, l)).toThrow(re);
    };
    const ok: [number, number][] = [
      [470, 600],
      [529, 600],
    ];

    it("refuses a malformed closedMouth, each message starting with its field's path", () => {
      refuses(5, /^closedMouth must be a plain object/);
      refuses([ok], /^closedMouth must be a plain object/);
      refuses({ line: ok, ink: "x" }, /^closedMouth\.ink is not one of line/);
      refuses({}, /^closedMouth\.line must be an array of at least 2/);
      refuses(
        { line: [[480, 600]] },
        /^closedMouth\.line must be an array of at least 2/,
      );
      refuses(
        { line: [ok[0], [490]] },
        /^closedMouth\.line\[1\] must be \[x, y\]/,
      );
      refuses(
        { line: [ok[0], [490, NaN]] },
        /^closedMouth\.line\[1\] must be \[x, y\]/,
      );
      refuses(
        { line: [ok[0], [490, "600"]] },
        /^closedMouth\.line\[1\] must be \[x, y\]/,
      );
      refuses(
        { line: [ok[0], [1001, 600]] },
        /^closedMouth\.line\[1\] \[1001, 600\] is off the 1000 x 1000 canvas/,
      );
      refuses(
        { line: [[-1, 600], ok[1]] },
        /^closedMouth\.line\[0\] .* is off/,
      );
      refuses(
        { line: [ok[0], [470, 601]] },
        /^closedMouth\.line\[1\]\[0\] 470 must be greater than closedMouth\.line\[0\]\[0\] 470/,
      );
    });

    it("refuses a closedMouth without the lip set", () => {
      refuses(
        { line: ok },
        /^closedMouth needs the lip set mouth_inner, lip_lower, lip_upper/,
        character().layers,
      );
    });

    it("refuses a line over less than half of the opening's columns", () => {
      // The opening is 470..529: 60 columns.
      refuses(
        {
          line: [
            [470, 600],
            [499, 600],
          ],
        },
        /^closedMouth\.line spans canvas x 470\.\.499, over the centres of 29 of the opening's 60 columns \(470\.\.529\)/,
      );
      refuses(
        {
          line: [
            [300, 600],
            [469.5, 600],
          ],
        },
        /over the centres of 0 of the opening's 60/,
      );
      expect(() =>
        gen({
          line: [
            [469.5, 600],
            [499.5, 600],
          ],
        }),
      ).not.toThrow();
      expect(() => gen({ line: ok })).not.toThrow();
    });

    it("refuses a line further from the closed line than the lip set is tall", () => {
      const bust = mapOf(layers);
      const tall = bh(
        unionBoxes(LIP_ROLES.map((r) => boxOfLayer(bust.get(r)!))),
      );
      expect(() => gen({ line: lineOf(() => tall - 1) })).not.toThrow();
      expect(() => gen({ line: lineOf(() => -(tall - 1)) })).not.toThrow();
      refuses(
        { line: lineOf(() => tall + 1) },
        new RegExp(
          `^closedMouth\\.line lies ${tall + 1}\\.0 px from the lip set's closed line at canvas x 470\\.5, more than the set's ${tall} px height`,
        ),
      );
      // A bump in the middle alone is enough.
      refuses(
        { line: lineOf((x) => (x === 500 ? -(tall + 1) : 0)) },
        /^closedMouth\.line lies .* at canvas x 500\.5/,
      );
      // Given y up.
      refuses(
        {
          line: lineOf(() => 0).map(([x, y]): [number, number] => [
            x,
            1000 - y,
          ]),
        },
        /^closedMouth\.line lies/,
      );
    });
  });
});
