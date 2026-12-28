import { describe, expect, it } from "vitest";
import { StandardParameter as P, type IkiModel } from "@ikijs/format";
import { checkFolds } from "@ikijs/engine";
import {
  generateIkiFromLayerSet,
  type LayerInput,
  type RigPlan,
  type RigPlanReport,
} from "@ikijs/editor";
import { BODY_WARP_ID } from "../src/auto-rig/body";
import { buildHeadFrame } from "../src/auto-rig/head";
import type { GenerateOptions } from "../src/auto-rig/types";
import { CANVAS, character } from "./helpers/character";
import {
  BODY_BOX,
  CROTCH_ROW,
  FEET_ROW,
  fullBody,
  LEG_RUNS,
} from "./helpers/full-body";
import * as oracle from "./helpers/render-oracle";

type Set = {
  layers: LayerInput[];
  options: GenerateOptions;
  canvas: { width: number; height: number };
};

function rigged({ layers, options, canvas }: Set, plan?: RigPlan) {
  let report: RigPlanReport | undefined;
  const model = generateIkiFromLayerSet(layers, canvas, {
    ...options,
    rigPlan: { ...options.rigPlan, ...plan },
    onRigPlanResolved: (r) => {
      report = r;
    },
  });
  return { model, report: report! };
}

/** The set with its body's rows drawn by `runs`, from the canvas row. */
function drawn(set: Set, runs: (row: number) => number[]): Set {
  const layers = set.layers.map((l) =>
    l.role === "body"
      ? { ...l, rowRuns: l.rowRuns!.map((_, k) => runs(l.bbox.y + k)) }
      : l,
  );
  return { ...set, layers };
}

const bust: Set = { ...character(), canvas: CANVAS };
const full: Set = fullBody({ arms: true });
const { axisX, chinY } = buildHeadFrame(full.layers, {});
/** Model x of a canvas column, and y of a canvas row. */
const colX = (c: number) => c - full.canvas.width / 2;
const rowY = (r: number) => full.canvas.height / 2 - r;
const soles = FEET_ROW + 1;
/** The figure's height, from the soles to the chin: what its motion is a share
 *  of. */
const height = chinY - rowY(soles);
/** The knees' and the ankles' rows: 0.6 and 0.1 of the inseam. */
const kneeRow = soles - 0.6 * (soles - CROTCH_ROW);
const ankleRow = soles - 0.1 * (soles - CROTCH_ROW);
/** A leg's middle column, the viewer's left one first. */
const legs = [
  (LEG_RUNS[0] + LEG_RUNS[1]) / 2,
  (LEG_RUNS[2] + LEG_RUNS[3]) / 2,
].map(colX);

/** How far the body's paint at (x, y) goes at `pose`. */
function travel(m: IkiModel, x: number, y: number, pose: oracle.ParamValues) {
  const [a, b] = [{}, pose].map((p) => oracle.landerFor(m, "body", p)(x, y));
  return { x: b.x - a.x, y: b.y - a.y };
}

describe("legs.sway: the hips over the feet", () => {
  const { model, report } = rigged(full, { legs: { sway: 1 } });
  const still = rigged(full).model;
  const knees = (pose: oracle.ParamValues) =>
    legs.map((x) => travel(model, x, rowY(kneeRow), pose).x);
  /** The hip joints' line, 0.036 of the height over the split. */
  const hips = (pose: oracle.ParamValues, m = model) =>
    travel(m, axisX, rowY(CROTCH_ROW) + 0.036 * height, pose);

  it("rigs the same model at 0 as without it", () => {
    for (const set of [bust, full])
      expect(rigged(set, { legs: { sway: 0 } }).model).toEqual(
        rigged(set).model,
      );
  });

  it("is reported as asked on a body with legs", () => {
    expect(report.effective["legs.sway"]).toBe(1);
    expect(report.clamped).toEqual([]);
  });

  it("lets long hair fall straight under the head's lean, with the sway or without", () => {
    for (const [set, m] of [
      [full, model],
      [full, still],
      [bust, rigged(bust).model],
    ] as const) {
      const frame = buildHeadFrame(set.layers, {});
      for (const z of [-10, 10]) {
        const lands = oracle.landerFor(m, "hair_back", { [P.BodyAngleZ]: z });
        const [chin, end] = [0, 0.5 * frame.hh].map(
          (down) => lands(frame.axisX - 200, frame.chinY - down).x,
        );
        // Unhung they would lie 9 px apart, or 17 with the sway.
        expect(Math.abs(end - chin), `${z}`).toBeLessThan(1.5);
      }
    }
  });

  it("holds the feet from the ankles down", () => {
    for (const pose of [
      { [P.BodyAngleX]: 10 },
      { [P.BodyAngleY]: 10 },
      { [P.BodyAngleY]: -10 },
      { [P.BodyAngleZ]: 10 },
      { [P.AngleX]: 30 },
      { [P.AngleZ]: -30 },
      { [P.BodyAngleX]: -10, [P.BodyAngleY]: -10, [P.BodyAngleZ]: -10 },
    ])
      for (const x of legs)
        for (const row of [ankleRow + 1, FEET_ROW]) {
          const by = travel(model, x, rowY(row), pose);
          expect(Math.hypot(by.x, by.y)).toBeLessThan(0.02);
        }
  });

  it("shifts the hips with the turn, against the lean, and a share of both with the head", () => {
    // Over the hips a row also turns, leans and bows with the chest, as it
    // does with the legs still.
    const own = (pose: oracle.ParamValues) =>
      hips(pose).x - hips(pose, still).x;
    for (const t of [-1, 1]) {
      expect(own({ [P.BodyAngleX]: 10 * t })).toBeCloseTo(
        t * 0.026 * height,
        0,
      );
      expect(own({ [P.AngleX]: 30 * t })).toBeCloseTo(
        t * 0.35 * 0.026 * height,
        0,
      );
      expect(own({ [P.BodyAngleZ]: 10 * t })).toBeCloseTo(
        -t * 0.036 * height,
        0,
      );
      expect(own({ [P.AngleZ]: 30 * t })).toBeCloseTo(
        -t * 0.2 * 0.036 * height,
        0,
      );
    }
  });

  it("lets one knee in on a lean and both out as the hips sink", () => {
    // Halfway down the thighs' and the shins' own lines a straight leg goes
    // this share of the hips' shift.
    const ride =
      (0.6 - 0.1) / (1 - 0.1 + (0.036 * height) / (soles - CROTCH_ROW));
    const straight = 0.036 * height * ride;
    const [l, r] = knees({ [P.BodyAngleZ]: 10 });
    expect(l).toBeCloseTo(-straight, -0.5);
    // As far as the gap between the knees lets it.
    const letIn = 0.65 * (LEG_RUNS[2] - LEG_RUNS[1]);
    expect(l - r).toBeCloseTo(letIn, 0);
    const [ml, mr] = knees({ [P.BodyAngleZ]: -10 });
    expect(mr).toBeCloseTo(straight, -0.5);
    expect(ml - mr).toBeCloseTo(letIn, 0);
    const [out, other] = knees({ [P.BodyAngleY]: -10 });
    expect(out).toBeCloseTo(-0.013 * height, 0);
    expect(other).toBeCloseTo(0.013 * height, 0);
    const sunk =
      hips({ [P.BodyAngleY]: -10 }).y - hips({ [P.BodyAngleY]: -10 }, still).y;
    expect(sunk).toBeCloseTo(-0.029 * height, 0);
  });

  it("tilts the hips against the lean, and hardly raises them", () => {
    const hipY = rowY(CROTCH_ROW) + 0.036 * height;
    /** How much further the viewer's right hip rises than the left, 200 px
     *  apart, over the legs still. */
    const tilt = (t: number) => {
      const dy = (m: IkiModel, x: number) =>
        travel(m, axisX + x, hipY, { [P.BodyAngleZ]: 10 * t }).y;
      return (
        dy(model, 100) - dy(still, 100) - (dy(model, -100) - dy(still, -100))
      );
    };
    // Leaning to the viewer's right the hips drop on the left, 3° over 200 px.
    expect(tilt(1)).toBeCloseTo(200 * Math.sin((3 * Math.PI) / 180), 0);
    expect(tilt(-1)).toBeCloseTo(-tilt(1), 1);
    const up = { [P.BodyAngleY]: 10 };
    expect(hips(up).y - hips(up, still).y).toBeCloseTo(0.002 * height, 0);
  });

  it("moves a knee as one piece, under a wide skirt as without one", () => {
    const skirt = {
      id: "skirt",
      layer: {
        fileName: "s.png",
        bbox: { x: BODY_BOX.x - 280, y: 1200, w: BODY_BOX.w + 560, h: 400 },
      },
      anchor: "body",
      tie: [BODY_BOX.x + 200, 1210] as [number, number],
      after: "body",
      deformer: "bodyWarp",
    };
    const worn = rigged(
      { ...full, options: { ...full.options, customParts: [skirt] } },
      { legs: { sway: 1 } },
    ).model;
    const out = 0.013 * height;
    for (const m of [model, worn]) {
      const at = (column: number) =>
        travel(m, colX(column), rowY(kneeRow), { [P.BodyAngleY]: -10 }).x;
      for (const column of [330, 405, 470]) {
        expect(at(column)).toBeCloseTo(-out, 0);
        expect(at(1001 - column)).toBeCloseTo(out, 0);
      }
    }
  });

  describe("where the knees part", () => {
    const TORSO = [BODY_BOX.x, BODY_BOX.x + BODY_BOX.w];
    /** The full body on legs drawn by `knees` down to over the ankles and by
     *  `feet` from there; knees that touch do so for 60 px. */
    const standing = (knees: number[], feet: number[], plan?: RigPlan) =>
      rigged(
        drawn(full, (row) =>
          row < CROTCH_ROW
            ? TORSO
            : knees.length === 2 && Math.abs(row - kneeRow) > 30
              ? LEGS
              : row < ankleRow - 40
                ? knees
                : feet,
        ),
        { legs: { sway: 1 }, ...plan },
      );
    const LEGS = [410, 495, 515, 600];
    const TAILS = [300, 390, ...LEGS, 611, 701];

    it.each([
      ["straight legs", LEGS, LEGS],
      ["tails over the ankles", TAILS, LEGS],
      ["a tail down to the ground", TAILS.slice(0, 6), TAILS.slice(0, 6)],
      ["slanting shins", LEGS, [465, 550, 570, 655]],
      ["a foot lifted", LEGS, [515, 600]],
      ["knees that touch", [410, 600], LEGS],
      ["a row with no paint at the ankles", LEGS, []],
      ["legs beside the axis", [360, 445, 465, 550], [360, 445, 465, 550]],
    ])("sends each knee its own way: %s", (_, knees, feet) => {
      const { model, report } = standing(knees, feet);
      expect(report.clamped).toEqual([]);
      const legs = knees === TAILS || knees.length === 6 ? LEGS : knees;
      const [from, to] = [legs[0], legs[legs.length - 1]];
      const at = (c: number) =>
        travel(model, colX(c), rowY(kneeRow), { [P.BodyAngleY]: -10 }).x;
      for (const c of [from + 5, from + 40])
        expect(at(c), `${c}`).toBeCloseTo(-0.013 * height, 0);
      for (const c of [to - 40, to - 5])
        expect(at(c), `${c}`).toBeCloseTo(0.013 * height, 0);
    });

    it("keeps each knee as wide as drawn on a gap of 0.02 of the height", () => {
      const half = Math.round(0.01 * height);
      const legs = [410, 505 - half, 505 + half, 600];
      const { model, report } = standing(legs, legs);
      expect(report.clamped).toEqual([]);
      for (const pose of [
        { [P.BodyAngleY]: -10 },
        { [P.BodyAngleZ]: 10 },
        { [P.BodyAngleZ]: -10 },
      ]) {
        const at = (c: number) => travel(model, colX(c), rowY(kneeRow), pose).x;
        for (const [outer, inner] of [
          [legs[0] + 2, legs[1] - 1],
          [legs[3] - 2, legs[2] + 1],
        ])
          expect(Math.abs(at(inner) - at(outer))).toBeLessThan(0.002 * height);
        // The knee let in stays short of the other one.
        expect(at(legs[2]) - at(legs[1])).toBeGreaterThan(-1.6 * half);
      }
    });

    it("bends the legs where the knees are drawn nearest each other", () => {
      // The knees bulge 0.67 of the way up; without one it is 0.6.
      const drawnRow = Math.round(soles - 0.67 * (soles - CROTCH_ROW));
      const bent = (gapAt: (row: number) => number) => {
        const { model } = rigged(
          drawn(full, (row) => {
            const half = Math.round(gapAt(row) / 2);
            return row < CROTCH_ROW
              ? TORSO
              : [380, 505 - half, 505 + half, 630];
          }),
          { legs: { sway: 1 } },
        );
        const at = (c: number, row: number) =>
          travel(model, colX(c), rowY(row), { [P.BodyAngleY]: -10 }).x;
        return { at, most: Math.abs(at(390, drawnRow)) };
      };
      const bulge = bent((row) => 40 + Math.min(40, Math.abs(row - drawnRow)));
      expect(bulge.most).toBeCloseTo(0.013 * height, 0);
      // The knee's inner edge goes with it, but for the blend's end lying on
      // a column of the lattice a few px out.
      for (const c of [484, 526])
        expect(Math.abs(bulge.at(c, drawnRow))).toBeGreaterThan(
          0.75 * bulge.most,
        );
      const plain = bent((row) => 20 + (row - CROTCH_ROW) / 10);
      expect(Math.abs(plain.at(390, kneeRow))).toBeCloseTo(0.013 * height, 0);
      expect(plain.most).toBeLessThan(bulge.most - 2);
    });

    const touchFrom = Math.round(soles - 0.69 * (soles - CROTCH_ROW));
    const touchTo = Math.round(soles - 0.64 * (soles - CROTCH_ROW));
    it.each([
      ["on the axis", 0, []],
      ["beside it", 60, []],
      ["with a tail beside them", 0, [611, 701]],
      ["with a speck in the gap", 0, [], 2],
    ])(
      "bends knees that touch where they do: legs %s",
      (_, off, tail, speck = 0) => {
        const gap = [495 + off, 515 + off];
        const { model, report } = rigged(
          drawn(full, (row) => {
            if (row < CROTCH_ROW) return TORSO;
            const touch = row >= touchFrom && row <= touchTo;
            const dust =
              speck && row === touchTo + 20 ? [gap[0] + 9, gap[0] + 11] : [];
            const inner = touch ? [] : [gap[0], ...dust, gap[1]];
            return [410 + off, ...inner, 600 + off, ...tail];
          }),
          { legs: { sway: 1 } },
        );
        expect(report.clamped).toEqual([]);
        const out = 0.013 * height;
        const at = (c: number, row: number) =>
          travel(model, colX(c + off), rowY(row), { [P.BodyAngleY]: -10 }).x;
        const middle = (touchFrom + touchTo) / 2;
        for (const c of [415, 450]) expect(at(c, middle)).toBeCloseTo(-out, 0);
        for (const c of [560, 595]) expect(at(c, middle)).toBeCloseTo(out, 0);
      },
    );

    it("lets a knee in by its own share where the gap has room", () => {
      const legs = [380, 465, 545, 630];
      const { model } = standing(legs, legs);
      const [l, r] = [400, 610].map(
        (c) => travel(model, colX(c), rowY(kneeRow), { [P.BodyAngleZ]: 10 }).x,
      );
      expect(l - r).toBeCloseTo(0.019 * height, 0);
    });

    it("builds the recommended sway wherever a narrow gap stands", () => {
      for (const angle of [0, 10])
        for (let off = -36; off <= 36; off += 6) {
          const legs = LEGS.map((c) => c + off);
          const { report } = standing(legs, legs, {
            legs: { sway: 1.2 },
            body: { angle },
          });
          expect(report.clamped, `${angle} ${off}`).toEqual([]);
        }
    });
  });

  it("carries the head and the arms with the hips, and leans the head the way the body leans", () => {
    /** Where a deformer's pivot goes at `pose`, past where it goes with the
     *  legs still. */
    const go = (m: IkiModel, id: string, pose: oracle.ParamValues) => {
      const d = m.deformers!.find((d) => d.id === id)!;
      if (d.kind === "warp") throw new Error(`${id} is a warp`);
      const { x, y } = d.pivot;
      const w = oracle.deformerWorld(m, id, pose);
      return {
        x: w[0] * x + w[2] * y + w[4] - x,
        y: w[1] * x + w[3] * y + w[5] - y,
      };
    };
    const sunk = { [P.BodyAngleY]: -10 };
    for (const id of ["headDeformer", "armDeformer_L", "armDeformer_R"])
      expect(go(model, id, sunk).y - go(still, id, sunk).y).toBeCloseTo(
        -0.029 * height,
        0,
      );
    for (const t of [-1, 1])
      expect(
        t * go(model, "headDeformer", { [P.BodyAngleZ]: 10 * t }).x,
      ).toBeGreaterThan(0.015 * height);
  });

  it("grows with the sway", () => {
    const at = (sway: number) =>
      hips({ [P.BodyAngleY]: -10 }, rigged(full, { legs: { sway } }).model).y;
    const rest = hips({ [P.BodyAngleY]: -10 }, still).y;
    expect(at(0.5) - rest).toBeCloseTo((at(1) - rest) / 2, 0);
  });

  it("turns the hips after the chest under body.angle", () => {
    const both = rigged(full, { legs: { sway: 1 }, body: { angle: 10 } });
    expect(both.report.clamped).toEqual([]);
    // A turn narrows a row: its two halves come closer.
    const narrowed = (m: IkiModel, y: number) => {
      const at = (x: number) =>
        travel(m, axisX + x, y, { [P.BodyAngleX]: 10 }).x;
      return at(-150) - at(150);
    };
    const hipY = rowY(CROTCH_ROW) + 0.036 * height;
    const alone = rigged(full, { body: { angle: 10 } }).model;
    expect(narrowed(both.model, hipY)).toBeGreaterThan(
      narrowed(alone, hipY) + 0.2,
    );
    expect(narrowed(both.model, rowY(ankleRow + 1))).toBeCloseTo(0, 1);
  });

  it("is held where a cell would collapse, the turn whole", () => {
    // At 1.5 the chest's own turn leaves no room in one of the four.
    const sways: number[] = [];
    for (const body of [{ angle: 0 }, { angle: 15 }])
      for (const arms of [false, true]) {
        const { model, report } = rigged(fullBody({ arms }), {
          body,
          legs: { sway: 1.5 },
        });
        const held = report.effective["legs.sway"];
        sways.push(held);
        expect(held).toBeGreaterThanOrEqual(0.8);
        expect(report.clamped).toEqual(
          held < 1.5 ? [{ field: "legs.sway", bound: held }] : [],
        );
        const bad = checkFolds(model).targets.filter(
          (t) =>
            t.kind !== "ok" && [BODY_WARP_ID, "body"].includes(t.target.id),
        );
        expect(bad).toEqual([]);
      }
    expect(Math.min(...sways)).toBeLessThan(1.5);
  });

  it("is reported clamped at 0, the model as without it, where no legs are drawn apart", () => {
    const dress = drawn(full, (row) =>
      row < CROTCH_ROW
        ? [BODY_BOX.x, BODY_BOX.x + BODY_BOX.w]
        : [LEG_RUNS[0], LEG_RUNS[3]],
    );
    for (const set of [bust, dress]) {
      const { model, report } = rigged(set, { legs: { sway: 1 } });
      expect(report.effective["legs.sway"]).toBe(0);
      expect(report.clamped).toContainEqual({ field: "legs.sway", bound: 0 });
      expect(model).toEqual(rigged(set).model);
    }
  });

  it("holds a body the picture cuts at the cut, its knees straight", () => {
    const cut: Set = fullBody({ extend: soles - CANVAS.height });
    expect(cut.canvas.height).toBe(soles);
    const { model, report } = rigged(cut, { legs: { sway: 1 } });
    expect(report.clamped).toEqual([]);
    const y = (row: number) => cut.canvas.height / 2 - row;
    for (const pose of [{ [P.BodyAngleY]: -10 }, { [P.BodyAngleZ]: 10 }]) {
      const [l, r] = legs.map((x) => travel(model, x, y(kneeRow), pose).x);
      expect(l).toBeCloseTo(r, 1);
      for (const x of legs)
        expect(travel(model, x, y(soles - 0.5), pose).y).toBeCloseTo(0, 0);
      // The ankles would be 0.1 of the way up: here the legs still move.
      const low = travel(model, legs[0], y(ankleRow), pose);
      expect(Math.hypot(low.x, low.y)).toBeGreaterThan(1);
    }
  });
});
