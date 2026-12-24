/**
 * The standing legs (the plan's `legs.sway`): the hips move over planted feet.
 * On BodyAngleX they shift the way the chest turns and turn after it, on
 * BodyAngleZ they shift and tilt against the lean, the weight on one leg and
 * the other's knee let in, and on BodyAngleY −10 they sink, the knees going out.
 * Everything over the hips goes with them; the legs lean from the ankles.
 *
 * Lengths are model px, y up; angles are degrees, counter-clockwise.
 */

import { clamp, DEG, roundTo, smoothstep } from "./layout";
import type { LayerInput } from "./types";

/** Our own values, picked by eye on a full-body figure in motion. Lengths are
 *  shares of the figure's height from the soles to the chin, so a short body
 *  under a big head moves by its own size; the shifts are those at a sway
 *  of 1. */
const LEGS = {
  /** The hip joints lie this far over the leg split. */
  hip: 0.036,
  /** The knees and the ankles: these shares of the way from the soles up to
   *  the leg split. */
  knee: 0.6,
  ankle: 0.1,
  turnShift: 0.026,
  /** The hips' share of the chest's angle, under `body.angle`. */
  turnShare: 0.6,
  leanShift: 0.036,
  leanTilt: 3,
  /** The chest's roll over the hips on top of the profile's: without it the
   *  hips' shift would carry the head against the lean. */
  leanRoll: 3.5,
  leanKnee: 0.019,
  sink: 0.029,
  sinkKnee: 0.013,
  /** BodyAngleY +10: the legs are straight already, so they hardly rise. */
  rise: 0.002,
  /** AngleX ±30 and AngleZ ±30 take these shares of the shifts. */
  followX: 0.35,
  followZ: 0.2,
  /** The knees' own shifts blend over the gap between them, and over this
   *  width at least (wider with a sway over 1): over a narrower one a knee let
   *  in would fold it. */
  between: 0.029,
};

/** A knee's column with one of the lattice's own this near outside it takes that
 *  one, px: a roll would turn the thin cells between over. Never one inside it,
 *  which would leave the knees too little to blend over. */
const SNAP_PX = 12;

/** Where the hips go: their shift and tilt, the chest's roll over them, and
 *  each knee's own shift, the viewer's left one first. */
export interface HipPose {
  x?: number;
  y?: number;
  tilt?: number;
  roll?: number;
  knees?: [number, number];
}

export interface Legs {
  /** The lines the motion bends at: rows, model y, top to bottom, and the
   *  columns the knees' own shifts blend between, model x. */
  rows: number[];
  columns: number[];
  /** The share of the chest's turn a row takes. */
  turnShare(y: number): number;
  /** The hips at a share t (−1 to 1) of each motion's extreme; `follow` is
   *  the head's, on AngleX or AngleZ. */
  turn(t: number, follow: boolean): HipPose;
  lean(t: number, follow: boolean): HipPose;
  bow(t: number): HipPose;
  /** How far a point goes with them. */
  travel(x: number, y: number, pose: HipPose): [number, number];
}

/** The gap between the knees on the row `y`, model x: of the row's gaps the one
 *  nearest `axisX`, since a coat's tail beside a leg leaves one too; no width at
 *  the axis itself on a row without one, the knees touching. */
function kneeGap(
  { bbox, canvasW, canvasH, rowRuns }: LayerInput,
  y: number,
  axisX: number,
): { middle: number; width: number } {
  const row = clamp(Math.floor(canvasH / 2 - y) - bbox.y, 0, bbox.h - 1);
  const edges = (rowRuns?.[row] ?? []).map((x) => x - canvasW / 2).slice(1, -1);
  const gaps = edges.flatMap((x, i) =>
    i % 2 ? [] : [{ middle: (x + edges[i + 1]) / 2, width: edges[i + 1] - x }],
  );
  const off = (g: { middle: number }) => Math.abs(g.middle - axisX);
  return gaps.sort((p, q) => off(p) - off(q))[0] ?? { middle: axisX, width: 0 };
}

/**
 * The legs of a body split at `split` (`legSplit`), its chest whole from
 * `full` up. A body the picture cuts is held at the cut, where its feet would
 * be, and keeps its knees, whose row it does not show, straight.
 */
export function standingLegs({
  sway,
  body,
  split,
  full,
  chin,
  xs,
}: {
  sway: number;
  body: LayerInput;
  split: number;
  full: number;
  chin: { x: number; y: number };
  /** The lattice's columns so far. */
  xs: number[];
}): Legs {
  const { bbox, canvasH } = body;
  const soles = canvasH / 2 - (bbox.y + bbox.h);
  const cut = bbox.y + bbox.h === canvasH;
  const up = (share: number) => soles + share * (split - soles);
  const height = chin.y - soles;
  const hipY = Math.min(split + LEGS.hip * height, (split + full) / 2);
  const kneeY = up(LEGS.knee);
  const ankleY = cut ? soles : up(LEGS.ankle);
  const gap = kneeGap(body, kneeY, chin.x);
  const between = Math.max(
    gap.width,
    LEGS.between * height * Math.max(1, sway),
  );
  const [left, right] = [-1, 1].map((side) => {
    const x = gap.middle + (side * between) / 2;
    const near = xs.find(
      (c) => side * (c - x) >= 0 && side * (c - x) < SNAP_PX,
    );
    return near ?? roundTo(x, 0.01);
  });
  const u = sway * height;
  const knee = cut ? 0 : u;
  /** 1 at `from`, down to 0 at `to`. */
  const down = (y: number, from: number, to: number) =>
    clamp((y - to) / (from - to), 0, 1);
  return {
    rows: [hipY, ...(cut ? [] : [kneeY]), ankleY],
    columns: cut ? [] : [left, right],
    turnShare: (y) => {
      const hips = LEGS.turnShare * Math.min(1, sway);
      return y >= hipY
        ? hips + (1 - hips) * smoothstep(hipY, full, y)
        : hips * down(y, hipY, ankleY);
    },
    turn: (t, follow) => ({
      x: t * LEGS.turnShift * u * (follow ? LEGS.followX : 1),
    }),
    lean: (t, follow) => {
      const k = t * (follow ? LEGS.followZ : 1);
      const letIn = -k * LEGS.leanKnee * knee;
      return {
        x: -k * LEGS.leanShift * u,
        tilt: k * LEGS.leanTilt * sway,
        // The head's own tilt already takes the chest with it.
        roll: follow ? 0 : -k * LEGS.leanRoll * sway,
        knees: t > 0 ? [0, letIn] : [letIn, 0],
      };
    },
    bow: (t) =>
      t > 0
        ? { y: t * LEGS.rise * u }
        : {
            y: t * LEGS.sink * u,
            knees: [t * LEGS.sinkKnee * knee, -t * LEGS.sinkKnee * knee],
          },
    travel: (x, y, { x: dx = 0, y: dy = 0, tilt = 0, roll = 0, knees }) => {
      const ride = down(y, hipY, ankleY);
      const above = smoothstep(hipY, full, y);
      const [px, py] = [x - chin.x, y - hipY];
      // The tilt eases out up the waist and down to the knees.
      const tilted =
        Math.sin(tilt * DEG) * (y >= hipY ? 1 - above : down(y, hipY, kneeY));
      const s = Math.sin(roll * DEG) * above;
      const c = (Math.cos(roll * DEG) - 1) * above;
      let bend = 0;
      if (knees !== undefined) {
        const share = clamp((x - left) / (right - left), 0, 1);
        bend =
          (knees[0] + (knees[1] - knees[0]) * share) *
          (y >= kneeY ? 1 - down(y, hipY, kneeY) : down(y, kneeY, ankleY));
      }
      return [
        dx * ride + bend - tilted * py + c * px - s * py,
        dy * ride + tilted * px + s * px + c * py,
      ];
    },
  };
}
