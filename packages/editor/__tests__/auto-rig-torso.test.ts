import { describe, expect, it } from "vitest";
import {
  StandardParameter as P,
  type IkiModel,
  type IkiWarpDeformer,
} from "@ikijs/format";
import { checkFolds } from "@ikijs/engine";
import {
  generateIkiFromLayerSet,
  type LayerInput,
  type RigPlanReport,
} from "@ikijs/editor";
import { BODY_WARP_ID } from "../src/auto-rig/body";
import { buildHeadFrame } from "../src/auto-rig/head";
import { DEG } from "../src/auto-rig/layout";
import { projectTorso, TORSO_FOLLOW } from "../src/auto-rig/torso";
import type { GenerateOptions } from "../src/auto-rig/types";
import { CANVAS, character } from "./helpers/character";
import { CROTCH_ROW, fullBody } from "./helpers/full-body";
import * as oracle from "./helpers/render-oracle";

type Set = {
  layers: LayerInput[];
  options: GenerateOptions;
  canvas: { width: number; height: number };
};

/** The set rigged with the torso's angle (none: no `body` in the plan), and
 *  what the rig says it built with. */
function rigged({ layers, options, canvas }: Set, angle?: number) {
  let report: RigPlanReport | undefined;
  const model = generateIkiFromLayerSet(layers, canvas, {
    ...options,
    rigPlan: {
      ...options.rigPlan,
      ...(angle === undefined ? {} : { body: { angle } }),
    },
    onRigPlanResolved: (r) => {
      report = r;
    },
  });
  return { model, report: report! };
}

const bust: Set = { ...character(), canvas: CANVAS };
const full: Set = fullBody({ arms: true });
const frame = buildHeadFrame(full.layers, {});
const { hh, axisX } = frame;
/** The chest's full depth starts here. */
const chestY = frame.chinY - 1.8 * hh;

/** How far the body's paint at (x, y) goes sideways at `pose`. */
const travel = (m: IkiModel, x: number, y: number, pose: oracle.ParamValues) =>
  oracle.landerFor(m, "body", pose)(x, y).x -
  oracle.landerFor(m, "body")(x, y).x;

/** A matrix deformer's world rotation at `pose`, degrees. */
function roll(m: IkiModel, id: string, pose: oracle.ParamValues): number {
  const w = oracle.deformerWorld(m, id, pose);
  return Math.atan2(w[1], w[0]) / DEG;
}

describe("body.angle: the projected torso", () => {
  const { model, report } = rigged(full, 10);

  it("rigs the same model at 0 as without it", () => {
    for (const set of [bust, full])
      expect(rigged(set, 0).model).toEqual(rigged(set).model);
  });

  it("carries the middle of the chest past its sides, narrowing the far half", () => {
    expect(report.effective["body.angle"]).toBe(10);
    expect(report.clamped).toEqual([]);
    for (const t of [-1, 1]) {
      const pose = { [P.BodyAngleX]: 10 * t };
      const at = (x: number) => t * travel(model, axisX + t * x, chestY, pose);
      const [near, middle, far] = [at(-195), at(0), at(195)];
      expect(195 + far - middle).toBeLessThan(195 - 10);
      expect(195 + middle - near).toBeGreaterThan(195 + 10);
      // The shoulders' side only draws in.
      expect(Math.abs(far)).toBeLessThan(middle / 2);
    }
  });

  it("reads the chest's width off the outline, arms and all, and its depth off that", () => {
    const layer = (role: string) => full.layers.find((l) => l.role === role)!;
    const torso = projectTorso({
      angle: 10,
      body: layer("body"),
      arms: { left: layer("arm_R"), right: layer("arm_L") },
      shoulders: {},
      axisX,
      chinY: frame.chinY,
      hh,
      legsY: undefined,
    });
    // The arms' outer edges lie 300.5 px from the axis.
    const half = 0.91 * 300.5;
    const depth = (0.95 * (half + 1.5 * hh)) / 2;
    const sin = Math.sin(10 * DEG);
    expect(torso.travel(0, chestY, 10)).toBeCloseTo(depth * sin, 0);
    expect(torso.travel(0, frame.chinY, 10)).toBeCloseTo(
      (0.15 / 0.95) * depth * sin,
      0,
    );
    // A shoulder is level with the spine: it only draws in.
    expect(torso.travel(half, chestY, 10)).toBeCloseTo(
      half * (Math.cos(10 * DEG) - 1),
      0,
    );
    expect(torso.hipsY).toBe(frame.chinY - 6 * hh);
  });

  it("takes each side's width off its own arm, or its drawn shoulder", () => {
    // How far the middle goes, over a body whose shoulders' half-width is
    // `half`, by the share of the turn the row takes.
    const middle = (m: IkiModel) =>
      travel(m, axisX, frame.chinY - 0.75 * hh, { [P.BodyAngleX]: 10 });
    const wide = middle(model);
    // An arm 100 px further out on one side only: its own side reads it.
    const one = fullBody({ arms: true });
    const arm = one.layers.find((l) => l.role === "arm_L")!;
    arm.bbox = { ...arm.bbox, x: arm.bbox.x + 100 };
    arm.rowRuns = arm.rowRuns!.map((r) => r.map((c) => c + 100));
    // Half of a rise in the width, a quarter in the depth's mean.
    const depth = (half: number) => half + 1.5 * hh;
    const [level, out] = [0.91 * 300.5, 0.91 * 350.5];
    expect(middle(rigged(one, 10).model) / wide).toBeCloseTo(
      depth(out) / depth(level),
      2,
    );
    // A drawn arm's shoulder is the joint itself, 201 and 250 px out.
    const drawn = rigged(
      {
        ...full,
        options: {
          ...full.options,
          drawnArms: {
            L: { shoulder: [701, 850] },
            R: { shoulder: [250, 850] },
          },
        },
      },
      10,
    );
    expect(middle(drawn.model) / wide).toBeCloseTo(
      depth((200.5 + 250.5) / 2) / depth(level),
      1,
    );
  });

  it("carries the body past a shoulder with the arm over it", () => {
    // The arms 80 px further in, over the torso's sides.
    const set = fullBody({ arms: true });
    for (const [role, by] of [
      ["arm_L", -80],
      ["arm_R", 80],
    ] as const) {
      const arm = set.layers.find((l) => l.role === role)!;
      arm.bbox = { ...arm.bbox, x: arm.bbox.x + by };
      arm.rowRuns = arm.rowRuns!.map((r) => r.map((c) => c + by));
    }
    const { model } = rigged(set, 10);
    const pose = { [P.BodyAngleX]: 10, [P.AngleX]: 30 };
    for (const [id, side] of [
      ["armDeformer_L", 1],
      ["armDeformer_R", -1],
    ] as const) {
      const arm = model.deformers!.find((d) => d.id === id)!;
      if (arm.kind === "warp") throw new Error("the arm is a warp");
      const carried = oracle.deformerWorld(model, id, pose)[4];
      expect(Math.abs(arm.pivot.x - axisX)).toBeLessThan(180);
      const at = travel(model, axisX + side * 199, arm.pivot.y, pose);
      expect(Math.abs(at - carried), id).toBeLessThan(0.05);
    }
  });

  it("follows the head by its share of the angle", () => {
    const whole = travel(model, axisX, chestY, { [P.BodyAngleX]: 10 });
    const follow = travel(model, axisX, chestY, { [P.AngleX]: 30 });
    expect(follow / whole).toBeCloseTo(TORSO_FOLLOW, 1);
  });

  it("carries the head and the arms level, and keeps the head near the spine", () => {
    for (const pose of [
      { [P.BodyAngleX]: 10 },
      { [P.BodyAngleX]: -10 },
      { [P.AngleX]: 30 },
      { [P.BodyAngleX]: 10, [P.AngleX]: 30 },
    ])
      for (const id of ["headDeformer", "armDeformer_L", "armDeformer_R"])
        expect(Math.abs(roll(model, id, pose)), id).toBeLessThan(0.01);
    const pose = { [P.BodyAngleX]: 10 };
    const w = oracle.deformerWorld(model, "headDeformer", pose);
    const chest = travel(model, axisX, chestY, pose);
    expect(w[4]).toBeGreaterThan(0);
    expect(w[4]).toBeLessThan(chest / 3);
  });

  it("eases out to nothing at the legs, and past the edge of a picture that has none", () => {
    const split = full.canvas.height / 2 - CROTCH_ROW;
    const pose = { [P.BodyAngleX]: 10 };
    for (const y of [split, split - 200])
      expect(Math.abs(travel(model, axisX - 100, y, pose))).toBeLessThan(0.01);
    expect(travel(model, axisX, split + 150, pose)).toBeGreaterThan(1);
    const cut = rigged(bust, 10).model;
    const x = buildHeadFrame(bust.layers, {}).axisX;
    const edge = -CANVAS.height / 2 + 1;
    expect(travel(cut, x, edge, pose)).toBeGreaterThan(10);
  });

  it("folds nothing at its widest range", () => {
    for (const set of [bust, full]) {
      const { model } = rigged(set, 15);
      const bad = checkFolds(model).targets.filter(
        (t) => t.kind !== "ok" && [BODY_WARP_ID, "body"].includes(t.target.id),
      );
      expect(bad).toEqual([]);
    }
  });

  it("holds the angle, never refuses a body the slide rigs, wherever the arms hang", () => {
    for (const drop of [0, 60, 100])
      for (const lower of [0, 4, 12, 13, 14, 30]) {
        const set = fullBody({ arms: true });
        for (const [role, by] of [
          ["arm_L", drop + lower],
          ["arm_R", drop],
        ] as const) {
          const arm = set.layers.find((l) => l.role === role)!;
          arm.bbox = { ...arm.bbox, y: arm.bbox.y + by };
        }
        const { model, report } = rigged(set, 15);
        const held = report.effective["body.angle"];
        expect(held, `${drop} ${lower}`).toBeGreaterThan(8);
        if (held < 15)
          expect(report.clamped).toContainEqual({
            field: "body.angle",
            bound: held,
          });
        // What it is held for: every cell keeps a fifth of its width.
        const { grid, warps } = model.deformers!.find(
          (d) => d.id === BODY_WARP_ID,
        ) as IkiWarpDeformer;
        const at = (id: string) =>
          warps!.find((w) => w.parameter === id)!.keyforms[2].offsets;
        const [turn, follow] = [at(P.BodyAngleX), at(P.AngleX)];
        for (let i = 2; i < grid.points.length; i += 2) {
          const rest = grid.points[i] - grid.points[i - 2];
          if (rest < 0) continue;
          const d = (o: number[]) => o[i] - o[i - 2];
          expect(rest + d(turn) + d(follow)).toBeGreaterThanOrEqual(0.2 * rest);
        }
      }
  });

  it("turns whole where a shoulder lies just inside the body's edge", () => {
    const held = [-0.5, 0.5, 1.5, 11.5].map((inset) => {
      // A sleeve 201 px wide, its shoulder `inset` px inside the torso's edge.
      const set = fullBody({ arms: true });
      const arm = set.layers.find((l) => l.role === "arm_L")!;
      const w = arm.bbox.w + 101;
      const shift = (by: number) => {
        arm.bbox = { ...arm.bbox, x: arm.bbox.x + by, w };
        arm.cropW = w;
        arm.rowRuns = arm.rowRuns!.map(() => [arm.bbox.x, arm.bbox.x + w]);
      };
      const pivot = () => {
        const { model } = rigged(set, undefined);
        const d = model.deformers!.find((d) => d.id === "armDeformer_L")!;
        if (d.kind === "warp") throw new Error("the arm is a warp");
        return d.pivot.x;
      };
      const body = set.layers.find((l) => l.role === "body")!;
      const edge = body.bbox.x + body.bbox.w - CANVAS.width / 2;
      shift(0);
      shift(edge - inset - pivot());
      expect(pivot()).toBeCloseTo(edge - inset, 2);
      return rigged(set, 15).report.effective["body.angle"];
    });
    expect(held).toEqual([15, 15, 15, 15]);
  });

  it("bends a neck drawn on the body as the slide does", () => {
    const { layers, options } = character();
    const face = layers.find((l) => l.role === "face")!;
    delete face.rowHalfWidths;
    const body = layers.find((l) => l.role === "body")!;
    body.bbox.y = face.bbox.y + face.bbox.h - 60;
    body.bbox.h = body.cropH = CANVAS.height - body.bbox.y;
    const set = { layers, options, canvas: CANVAS };
    const head = buildHeadFrame(layers, {});
    const pose = { [P.AngleZ]: 30 };
    const [slide, turn] = [undefined, 10].map((a) => rigged(set, a).model);
    for (const up of [15, 30, 45, 59])
      expect(
        Math.abs(
          travel(turn, head.axisX, head.chinY + up, pose) -
            travel(slide, head.axisX, head.chinY + up, pose),
        ),
      ).toBeLessThan(0.1);
  });

  it("holds the angle where the far side of a narrow chest would fold", () => {
    const slim = fullBody();
    const body = slim.layers.find((l) => l.role === "body")!;
    // 150 px across, under a head 401 px of torso went with.
    body.bbox = { ...body.bbox, x: body.bbox.x + 125, w: 151 };
    body.cropW = 151;
    body.rowRuns = body.rowRuns!.map((runs) =>
      runs.length === 2 ? [425, 576] : [430, 490, 511, 571],
    );
    const { model, report } = rigged(slim, 15);
    const held = report.effective["body.angle"];
    expect(held).toBeGreaterThan(0);
    expect(held).toBeLessThan(15);
    expect(report.clamped).toContainEqual({ field: "body.angle", bound: held });
    // The far edge of the chest keeps its order with both turns whole.
    const pose = { [P.BodyAngleX]: 10, [P.AngleX]: 30 };
    const at = oracle.landerFor(model, "body", pose);
    expect(at(axisX + 72, chestY).x).toBeGreaterThan(at(axisX + 50, chestY).x);
  });

  it("is reported clamped at 0 without a body", () => {
    const { report } = rigged(
      { ...bust, layers: bust.layers.filter((l) => l.role !== "body") },
      10,
    );
    expect(report.effective["body.angle"]).toBe(0);
    expect(report.clamped).toContainEqual({ field: "body.angle", bound: 0 });
  });

  it("gives each pivot a block of cells that moves as one", () => {
    const warp = model.deformers!.find(
      (d) => d.id === BODY_WARP_ID,
    ) as IkiWarpDeformer;
    const { points } = warp.grid;
    const turn = warp.warps!.find((w) => w.parameter === P.BodyAngleX)!;
    const { offsets } = turn.keyforms.find((k) => k.value === 10)!;
    for (const id of ["headDeformer", "armDeformer_L", "armDeformer_R"]) {
      const d = model.deformers!.find((d) => d.id === id)!;
      if (d.kind === "warp") throw new Error(`${id} is a warp`);
      const at = new Map<string, number>();
      for (let i = 0; i < points.length; i += 2)
        if (
          Math.abs(points[i] - d.pivot.x) < 6.01 &&
          Math.abs(points[i + 1] - d.pivot.y) < 6.01
        )
          at.set(`${points[i]},${points[i + 1]}`, offsets[i]);
      expect(at.size, id).toBeGreaterThanOrEqual(4);
      expect(new Set(at.values()).size, id).toBe(1);
    }
  });
});
