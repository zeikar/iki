/**
 * The arms. Each `arm_L` / `arm_R` layer is one drawing of the whole arm,
 * hanging, its shoulder at the top. It becomes three parts on two nested
 * matrix deformers hung from the body warp:
 * - the upper arm (the role's own id) on `armDeformer_X`, which turns about
 *   the shoulder, the deltoid cap's centre;
 * - the forearm (`forearm_X`) on `forearmDeformer_X`, a child of the arm's,
 *   which turns about the elbow;
 * - the elbow cap (`elbow_X`), also on `forearmDeformer_X`, drawn behind the
 *   upper arm.
 * The shoulder pivot rides an all-weight-1 cell of the body warp (`body.ts`),
 * so the arm breathes and turns with the chest rigidly, never sheared.
 *
 * All three parts are cut from the one crop: they share its box, transform
 * and texture rect. The upper arm is the band above the seam, the elbow
 * pivot's row; the forearm is the band below it. Iki has no glue between
 * meshes, and two bands hinged at a seam open a wedge as wide as the arm on a
 * bend. The cap fills it: a half-disc fan centred on the elbow pivot turns
 * about its own centre, so it rotates into itself and keeps the joint covered
 * at any bend.
 *
 * Behind the upper arm, the cap shows only where the forearm's bend uncovers
 * it, so it must lie inside the paint at rest, or its edge would show past
 * the arm's. Its boundary is therefore the arm's own contour, not a circle:
 * `armGeometry` walks each of the fan's 13 rays out from the elbow to the
 * contour (`capRays`). A ring at the boundary, `CAP_RIM` wide, takes the UVs
 * of the seam row's edge cross-section swept round the arc, so the exposed
 * wedge carries the painted line, fading out in the antialias column as the
 * painted edge does; the fan inside it is the crop's own pixels.
 *
 * Draw order: hair_back < body < elbow_L, forearm_L, arm_L, elbow_R,
 * forearm_R, arm_R < face … < hair_front. The upper arm draws over the
 * forearm, which draws over the cap. On the inside of a bend the bands
 * overlap, and the forearm's seam-row cut stays under the upper arm there, so
 * the overlap shows the upper arm's bottom edge at the elbow row instead of
 * the cut rotated up the sleeve.
 *
 * A drawn arm (`drawnArms`, `checkDrawnArms`) is the other reading: a picture
 * that drew the arm away from the body gives its shoulder, and the layer is
 * one rigid meshless part `arm_X` on `armDeformer_X` alone. It has no elbow to
 * read off a hanging drawing, so no `forearm_X`, `elbow_X` or ParamElbowX, and
 * no pose or bent forearm (each needs an elbow).
 *
 * Signs: ParamArmX + raises the arm outward on either side, in degrees 1:1.
 * A rotation is CCW-positive, so an arm whose shoulder lies right of the
 * body's axis (+x, the character's left) turns CCW for +, and one at −x turns
 * CW. ParamElbowX + bends the forearm toward the body, the opposite turn to
 * the shoulder's +: it turns CW on the +x side, CCW on the −x side.
 */

import {
  StandardParameter as P,
  type IkiDeformerBinding,
  type IkiMatrixDeformer,
  type IkiMesh,
  type IkiOcclusion,
  type IkiPart,
} from "@ikijs/format";
import { BODY_WARP_ID } from "./body";
import { bh, boxOfLayer, bw, cx, cy, roundTo } from "./layout";
import { checkedKeys } from "./solve";
import {
  DrawnArmError,
  LayerGeometryError,
  type DrawnArms,
  type LayerInput,
} from "./types";

type Point = { x: number; y: number };

export type ArmRole = "arm_L" | "arm_R";

/** The elbow lies this share of the way from the shoulder's row down to the
 *  arm's last painted row (an arm drawn with its hand). Our own value. */
export const ELBOW_AT = 0.42;
/** The rows the upper arm's width is read on, as fractions of the crop's
 *  height, top to bottom: under the deltoid cap, above the elbow. Our own
 *  values. */
const CAP_ROWS = [0.1, 0.3] as const;
/** The elbow cap's fan segments over its half-turn: even, so a ray runs
 *  straight up (the top ray's index is half of `CAP_SEGMENTS`). Our own
 *  value. */
export const CAP_SEGMENTS = 12;
/** How far inside the arm's contour the cap's edge keeps, px: the contour's
 *  antialias column, a texel of the engine's LINEAR filtering, and one spare.
 *  The two seam-end rays (0 and π) keep none, so the cap meets the bands'
 *  corners at a bend, and the inset grows to full over the next two
 *  (`capInset`). Our own value. */
export const CAP_INSET = 3;
/** Ray i's inset of `CAP_SEGMENTS + 1`: 0 at the seam ends, `CAP_INSET` from
 *  the second ray in. */
export const capInset = (i: number) =>
  Math.round(CAP_INSET * Math.min(1, Math.min(i, CAP_SEGMENTS - i) / 2));
/** The cap's rim ring's width, as a share of the cap radius: the painted line
 *  and a little skin inside it. Our own value. */
export const CAP_RIM = 0.25;
/** ParamArmX, degrees, picked by eye on street: 32° out is where the sleeve
 *  still covers the shoulder (past 30 its dome lifts off the shoulder line and
 *  bare skin shows), −8 across is where the arm rests against the hip. Our own
 *  values; the span 40 puts 0, half the max, the max and the min on the
 *  playground's slider steps ((max − min) / 100 = 0.4). */
export const ARM_RANGE = [-8, 32] as const;
/** ParamElbowX, degrees, picked by eye on street: 90° toward the body lays the
 *  forearm across the belly, −10 is a natural small outward bend. Our own
 *  values; the span 100 makes step 1, so 0, 45, 90 and −10 sit on steps. */
export const ELBOW_RANGE = [-10, 90] as const;
/** ParamArmX of a drawn arm, degrees, picked by eye on 2026-12-13 from stills
 *  of a demo picture (one hand raised in a wave, one on the chest) at -16..32:
 *  at +12 a thin second line begins to show along the top of either shoulder
 *  (the body's own outline beside the arm's), from +16 it is plain and the
 *  arm on the chest lifts clear of the torso, and at -12 to -16 that hand
 *  climbs to the collar; neither shoulder opened a gap or a step anywhere.
 *  Our own values; the span 24 puts 0 and both ends on the playground's
 *  slider steps ((max - min) / 100 = 0.24). */
export const DRAWN_ARM_RANGE = [-12, 12] as const;
/** Each arm's shoulder and elbow parameters. */
export const ARM_PARAMS: Record<ArmRole, { arm: string; elbow: string }> = {
  arm_L: { arm: P.ArmLeft, elbow: P.ElbowLeft },
  arm_R: { arm: P.ArmRight, elbow: P.ElbowRight },
};
/** Each arm's forearm and elbow cap part ids (the upper arm keeps the role's)
 *  and its two deformer ids. */
export const ARM_IDS: Record<
  ArmRole,
  { forearm: string; cap: string; armDeformer: string; forearmDeformer: string }
> = {
  arm_L: {
    forearm: "forearm_L",
    cap: "elbow_L",
    armDeformer: "armDeformer_L",
    forearmDeformer: "forearmDeformer_L",
  },
  arm_R: {
    forearm: "forearm_R",
    cap: "elbow_R",
    armDeformer: "armDeformer_R",
    forearmDeformer: "forearmDeformer_R",
  },
};

export interface ArmGeometry {
  /** The shoulder pivot, model space: the deltoid cap's centre. */
  shoulder: Point;
  /** r_u: the upper arm's half-width under the cap, px. */
  shoulderRadius: number;
  /** The elbow pivot, model space. Its y is the seam the two meshes meet on. */
  elbow: Point;
  /** The elbow cap's largest radius, px. */
  capRadius: number;
  /** The cap's radius on each of its `CAP_SEGMENTS + 1` rays, from the elbow
   *  at angles 0..π, px: the walk out to the contour, less `capInset`, at
   *  most `capRadius`. */
  capRays: number[];
  /** The seam row's widest run, crop columns [start, end). */
  seamRun: [number, number];
  /** +1 for a shoulder right of the body's axis (+ turns CCW), −1 left of it
   *  (+ turns CW). */
  side: 1 | -1;
}

/**
 * An end's pivot, read off the widest opaque run of each crop row
 * (`rowRuns`; a row without one, or a layer without runs, reads as the crop):
 * the radius is half the median width over the `CAP_ROWS` rows counted from
 * `end` (the top, or the bottom for a crop drawn the other way up), and the
 * pivot lies that radius in from the end's first painted row, at the run
 * centre of the row it lands in. `point` is on the 0.01 grid, as the written
 * model is. `row` is the pivot's crop row, fractional, counted from the top.
 */
export function endPivot(
  layer: LayerInput,
  end: "top" | "bottom",
): { point: Point; radius: number; row: number } {
  const { bbox, canvasW, canvasH, rowRuns } = layer;
  // Crop row k's widest run, canvas columns [start, end).
  const span = runSpan(layer);
  // Row k counted from the named end, as a crop row.
  const from = (k: number) => (end === "top" ? k : bbox.h - 1 - k);
  const painted =
    rowRuns?.flatMap((runs, k) => (runs.length > 0 ? [k] : [])) ?? [];
  const firstK =
    end === "top" ? (painted[0] ?? 0) : (painted.at(-1) ?? bbox.h - 1);

  const lo = Math.ceil(CAP_ROWS[0] * bbox.h);
  // At least one row, on a crop too short for the band to hold one.
  const hi = Math.max(lo, Math.floor(CAP_ROWS[1] * bbox.h));
  const widths: number[] = [];
  for (let k = lo; k <= hi; k++) {
    const [s, e] = span(from(k));
    widths.push(e - s);
  }
  widths.sort((p, q) => p - q);
  const radius = widths[widths.length >> 1] / 2;

  // The pivot's row, fractional: the radius in from the first painted row.
  const ks = end === "top" ? firstK + radius : firstK - radius;
  const [s, e] = span(Math.round(ks));
  return {
    point: {
      x: roundTo((s + e) / 2 - canvasW / 2, 0.01),
      y: roundTo(canvasH / 2 - (bbox.y + ks + 0.5), 0.01),
    },
    radius,
    row: ks,
  };
}

/** Crop row k's widest run, canvas columns [start, end); the crop's columns
 *  for a row without one. */
function runSpan(layer: LayerInput): (k: number) => [number, number] {
  const { bbox, rowRuns } = layer;
  return (k) => {
    const runs = rowRuns?.[k] ?? [];
    if (runs.length === 0) return [bbox.x, bbox.x + bbox.w];
    let [s, e] = [runs[0], runs[1]];
    for (let i = 2; i < runs.length; i += 2) {
      if (runs[i + 1] - runs[i] > e - s) [s, e] = [runs[i], runs[i + 1]];
    }
    return [s, e];
  };
}

/**
 * The arm's pivots, read off the widest opaque run of each crop row
 * (`rowRuns`); a row without one, or a layer without runs, reads as the
 * crop:
 * - the shoulder pivot and r_u are `endPivot(layer, "top")`: r_u is half the
 *   median width over the `CAP_ROWS` rows, the pivot lies r_u under the first
 *   painted row's centre, at the run centre of the row it lands in;
 * - the elbow is the centre of the row `ELBOW_AT` of the way from there to
 *   the last painted row, at its run centre;
 * - the cap radius is half the elbow's run + 1 px, kept inside the crop;
 * - each cap ray walks 1 px at a time from the elbow until it leaves the
 *   widest run of the crop row it is in (strictly inside: `start < x < end`,
 *   on canvas columns, the row the floor of the canvas y), then stops
 *   `capInset(i)` short of that exit (none on the two seam-end rays, 2 px on
 *   the next, `CAP_INSET` on the rest), and at `capRadius`.
 * Pivots are on the 0.01 grid, as the written model is. `bodyAxisX` is the
 * body's axis, model x: the shoulder's side of it sets the sign. An arm too
 * short for its width to put the elbow under the shoulder would rig
 * inverted, so it throws `LayerGeometryError`.
 */
export function armGeometry(layer: LayerInput, bodyAxisX: number): ArmGeometry {
  const { bbox, canvasW, canvasH, rowRuns } = layer;
  const b = boxOfLayer(layer);
  const span = runSpan(layer);
  const centreX = (k: number) => {
    const [s, e] = span(k);
    return (s + e) / 2 - canvasW / 2;
  };
  // Model y of crop row k's centre; k may be fractional.
  const rowY = (k: number) => canvasH / 2 - (bbox.y + k + 0.5);

  const painted =
    rowRuns?.flatMap((runs, k) => (runs.length > 0 ? [k] : [])) ?? [];
  const last = painted.at(-1) ?? bbox.h - 1;

  const { point: shoulder, radius: ru, row: ks } = endPivot(layer, "top");
  const ke = Math.round(ks + ELBOW_AT * (last - ks));
  if (ke <= ks) {
    throw new LayerGeometryError(
      `auto-rig: layer "${layer.fileName}": the arm is too short for its width to place a shoulder above an elbow (draw the arm hanging, shoulder at the top)`,
    );
  }
  const elbow = { x: roundTo(centreX(ke), 0.01), y: roundTo(rowY(ke), 0.01) };
  const [s, e] = span(ke);
  const capRadius = Math.min(
    (e - s) / 2 + 1,
    elbow.x - b.x0,
    b.x1 - elbow.x,
    b.y1 - elbow.y,
  );
  const inside = (x: number, y: number) => {
    const k = Math.floor(y) - bbox.y;
    if (k < 0 || k >= bbox.h) return false;
    const [rs, re] = span(k);
    return rs < x && x < re;
  };
  const capRays = Array.from({ length: CAP_SEGMENTS + 1 }, (_, i) => {
    const a = (Math.PI * i) / CAP_SEGMENTS;
    let t = 1;
    // Past capRadius + CAP_INSET the radius is capped whatever the contour
    // does, so the walk stops there.
    while (
      t <= capRadius + CAP_INSET &&
      inside(
        elbow.x + canvasW / 2 + t * Math.cos(a),
        canvasH / 2 - elbow.y - t * Math.sin(a),
      )
    ) {
      t++;
    }
    return Math.min(capRadius, Math.max(1, t - capInset(i)));
  });
  return {
    shoulder,
    shoulderRadius: ru,
    elbow,
    capRadius,
    capRays,
    seamRun: [s - bbox.x, e - bbox.x],
    side: shoulder.x > bodyAxisX ? 1 : -1,
  };
}

/** A mesh from part-local ±0.5 vertices, its UVs following them
 *  (u = x + 0.5, v = 0.5 − y). */
function meshOf(vertices: number[], indices: number[]): IkiMesh {
  const uvs = vertices.map((v, i) =>
    roundTo(i % 2 === 0 ? v + 0.5 : 0.5 - v, 1e-5),
  );
  return { vertices, uvs, indices };
}

/** A full-width band from `top` down to `bottom`, part-local, split as
 *  `gridMesh` splits a cell. */
export const bandMesh = (top: number, bottom: number): IkiMesh =>
  meshOf([-0.5, top, 0.5, top, -0.5, bottom, 0.5, bottom], [2, 3, 0, 0, 3, 1]);

/**
 * The arm's three parts over its crop's box: the elbow cap, the forearm and
 * the upper arm, at `order`, `order + 1` and `order + 2`. The upper arm is the
 * band from the crop's top to the seam, on `armDeformer_X`; the forearm is
 * the band from the seam to the crop's bottom; the cap, on
 * `forearmDeformer_X`, is a fan from the elbow pivot over the arm's contour
 * above the seam (`capRays`) and a ring round it that sweeps the seam row's
 * edge cross-section (the right edge's on the right half, the left's on the
 * left; the top vertex is there twice, once for each). The ring's outer
 * vertex takes the column just past the run, the inner one `CAP_RIM` of the
 * cap radius inward, both at the seam's row, kept inside the crop. Their
 * texture rect is the host's, as every part's is: all take the crop's
 * (`partIdsOfRole`). With a `poseSwitch` (the arm has a pose forearm,
 * `forearm-pose.ts`), the cap fades out on it, 1 to 0: it turns under the
 * upper arm, where the pose forearm's own elbow end covers the joint once
 * raised. The generator gives the forearm its keyforms on the switch.
 */
export function armParts(
  role: ArmRole,
  layer: LayerInput,
  g: ArmGeometry,
  order: number,
  poseSwitch?: string,
): [IkiPart, IkiPart, IkiPart] {
  const b = boxOfLayer(layer);
  const lx = (x: number) => roundTo((x - cx(b)) / bw(b), 1e-5);
  const ly = (y: number) => roundTo((y - cy(b)) / bh(b), 1e-5);
  const seam = ly(g.elbow.y);

  // The cap's vertices: the elbow, the fan's arc at the ring's inner radius,
  // then the ring's inner and outer arcs, whose top ray (π/2) is there twice.
  const rays = g.capRays.length;
  const top = (rays - 1) / 2;
  const at = (i: number, r: number) => {
    const a = (Math.PI * i) / (rays - 1);
    return [lx(g.elbow.x + r * Math.cos(a)), ly(g.elbow.y + r * Math.sin(a))];
  };
  const width = (i: number) =>
    Math.min(CAP_RIM * g.capRadius, g.capRays[i] / 2);
  const ringRays = Array.from({ length: rays }, (_, i) => i);
  ringRays.splice(top, 0, top);
  const vertices = [lx(g.elbow.x), seam];
  for (let i = 0; i < rays; i++) {
    vertices.push(...at(i, g.capRays[i] - width(i)));
  }
  const ringInner = vertices.length / 2;
  for (const i of ringRays) vertices.push(...at(i, g.capRays[i] - width(i)));
  const ringOuter = vertices.length / 2;
  for (const i of ringRays) vertices.push(...at(i, g.capRays[i]));

  const { uvs } = meshOf(vertices, []);
  // The seam row's edge cross-section, in u: the centre of the column just
  // past the run, which the crop may not hold when the run fills it.
  const col = (c: number) =>
    roundTo(Math.min(Math.max(c + 0.5, 0.5), bw(b) - 0.5) / bw(b), 1e-5);
  const v = roundTo(0.5 - seam, 1e-5);
  ringRays.forEach((i, j) => {
    // The first copy of the top ray is on the right, the second on the left.
    const right = j <= top;
    const outer = right ? g.seamRun[1] : g.seamRun[0] - 1;
    const step = right ? -width(i) : width(i);
    uvs[(ringInner + j) * 2] = col(outer + step);
    uvs[(ringInner + j) * 2 + 1] = v;
    uvs[(ringOuter + j) * 2] = col(outer);
    uvs[(ringOuter + j) * 2 + 1] = v;
  });

  const fan: number[] = [];
  for (let i = 0; i < rays - 1; i++) fan.push(0, 1 + i, 2 + i);
  const ring: number[] = [];
  for (let j = 0; j < ringRays.length - 1; j++) {
    // The top ray's two copies are not a segment.
    if (j === top) continue;
    const [p, q] = [ringInner + j, ringOuter + j];
    ring.push(p, q, q + 1, p, q + 1, p + 1);
  }

  const part = (
    id: string,
    deformer: string,
    z: number,
    mesh: IkiMesh,
    swaps = false,
  ): IkiPart => ({
    id,
    color: [1, 1, 1, 1],
    width: bw(b),
    height: bh(b),
    transform: { x: cx(b), y: cy(b) },
    order: z,
    deformer,
    mesh,
    ...(swaps && poseSwitch !== undefined
      ? {
          bindings: [
            {
              parameter: poseSwitch,
              channel: "opacity" as const,
              from: 1,
              to: 0,
            },
          ],
        }
      : {}),
  });
  const ids = ARM_IDS[role];
  return [
    part(
      ids.cap,
      ids.forearmDeformer,
      order,
      {
        vertices,
        uvs,
        indices: [...fan, ...ring],
      },
      true,
    ),
    part(ids.forearm, ids.forearmDeformer, order + 1, bandMesh(seam, -0.5)),
    part(role, ids.armDeformer, order + 2, bandMesh(0.5, seam)),
  ];
}

/** A rotate binding mapping the parameter's range onto [from, to]: it gives
 *  sign · value degrees, so 0 rests. */
export const rotateBinding = (
  parameter: string,
  range: readonly [number, number],
  sign: number,
): IkiDeformerBinding => ({
  parameter,
  channel: "rotate",
  from: sign * range[0],
  to: sign * range[1],
});

/**
 * The arm's two matrix deformers: `armDeformer_X`, hung from the body warp
 * at the shoulder, and `forearmDeformer_X`, hung from it at the elbow. Each
 * turns on its parameter: the shoulder's, declared over `ARM_RANGE`, by
 * side × the value in degrees; the elbow's, declared over `ELBOW_RANGE`, by
 * −side × the value.
 */
export function armDeformers(
  role: ArmRole,
  g: ArmGeometry,
): [IkiMatrixDeformer, IkiMatrixDeformer] {
  const ids = ARM_IDS[role];
  const params = ARM_PARAMS[role];
  return [
    {
      id: ids.armDeformer,
      parent: BODY_WARP_ID,
      pivot: { ...g.shoulder },
      bindings: [rotateBinding(params.arm, ARM_RANGE, g.side)],
    },
    {
      id: ids.forearmDeformer,
      parent: ids.armDeformer,
      pivot: { ...g.elbow },
      bindings: [rotateBinding(params.elbow, ELBOW_RANGE, -g.side)],
    },
  ];
}

/** A drawn arm's shoulder pivot, model space, and its side (as
 *  `ArmGeometry.side`). */
export interface DrawnArmGeometry {
  shoulder: Point;
  side: 1 | -1;
}

/**
 * The drawn arms `drawnArms` asks for, by role, each the shoulder's pixel
 * [column, row]. Throws `DrawnArmError`, its message starting at the field's
 * path, on an input that is not a plain object of `L` / `R` sides each holding
 * only a `shoulder` of two finite numbers, a pixel off the canvas, a side
 * without its `arm_X` layer, a shoulder outside that layer's `bbox`, or a pose
 * or bent forearm on the side (each needs an elbow, which a drawn arm has not).
 * Absent or `{}` asks for none.
 */
export function checkDrawnArms(
  v: unknown,
  byRole: Map<string, LayerInput>,
  canvas: { width: number; height: number },
): Map<ArmRole, [number, number]> {
  const out = new Map<ArmRole, [number, number]>();
  checkedKeys("drawnArms", v, ["L", "R"], DrawnArmError);
  const input = (v ?? {}) as DrawnArms;
  for (const side of ["L", "R"] as const) {
    const arm = input[side];
    if (arm === undefined) continue;
    const at = `drawnArms.${side}`;
    checkedKeys(at, arm, ["shoulder"], DrawnArmError);
    const p: unknown = arm.shoulder;
    if (
      !Array.isArray(p) ||
      p.length !== 2 ||
      !Number.isFinite(p[0]) ||
      !Number.isFinite(p[1])
    ) {
      throw new DrawnArmError(
        `${at}.shoulder must be [column, row], two finite numbers`,
      );
    }
    const [x, y] = p as [number, number];
    if (x < 0 || x >= canvas.width || y < 0 || y >= canvas.height) {
      throw new DrawnArmError(
        `${at}.shoulder [${x}, ${y}] is off the ${canvas.width} x ${canvas.height} canvas`,
      );
    }
    const role = `arm_${side}` as ArmRole;
    const layer = byRole.get(role);
    if (layer === undefined) {
      throw new DrawnArmError(`${at} needs an ${role} layer in the set`);
    }
    const { bbox } = layer;
    if (
      x < bbox.x ||
      x >= bbox.x + bbox.w ||
      y < bbox.y ||
      y >= bbox.y + bbox.h
    ) {
      throw new DrawnArmError(
        `${at}.shoulder [${x}, ${y}] is outside the ${role} layer's box (x ${bbox.x}..${bbox.x + bbox.w - 1}, y ${bbox.y}..${bbox.y + bbox.h - 1})`,
      );
    }
    if (byRole.has(`forearm_pose_${side}`)) {
      throw new DrawnArmError(
        `${at} cannot have a forearm_pose_${side} layer: a pose forearm hangs from the elbow of a hanging arm, and a drawn arm has none`,
      );
    }
    if (byRole.has(`forearm_bent_${side}`)) {
      throw new DrawnArmError(
        `${at} cannot have a forearm_bent_${side} layer: a bent forearm shows as the elbow of a hanging arm bends, and a drawn arm has none`,
      );
    }
    out.set(role, [x, y]);
  }
  return out;
}

/** A drawn arm's pivot: the shoulder pixel's centre, on the 0.01 grid as the
 *  written model is. `bodyAxisX` sets the side, as for `armGeometry`. */
export function drawnArmGeometry(
  layer: LayerInput,
  shoulderPx: [number, number],
  bodyAxisX: number,
): DrawnArmGeometry {
  const shoulder = {
    x: roundTo(shoulderPx[0] + 0.5 - layer.canvasW / 2, 0.01),
    y: roundTo(layer.canvasH / 2 - (shoulderPx[1] + 0.5), 0.01),
  };
  return { shoulder, side: shoulder.x > bodyAxisX ? 1 : -1 };
}

/** The drawn arm's one part over its crop's box, meshless, on
 *  `armDeformer_X`. Its texture rect is the host's. */
export function drawnArmPart(
  role: ArmRole,
  layer: LayerInput,
  order: number,
): IkiPart {
  const b = boxOfLayer(layer);
  return {
    id: role,
    color: [1, 1, 1, 1],
    width: bw(b),
    height: bh(b),
    transform: { x: cx(b), y: cy(b) },
    order,
    deformer: ARM_IDS[role].armDeformer,
  };
}

/** `armsBehind` as the roles it names, each a hanging arm of the set. */
export function checkArmsBehind(
  v: unknown,
  byRole: Map<string, LayerInput>,
  drawn: ReadonlyMap<ArmRole, unknown>,
): Set<ArmRole> {
  const out = new Set<ArmRole>();
  if (v === undefined) return out;
  if (!Array.isArray(v)) {
    throw new DrawnArmError('armsBehind must be an array of "L" and "R"');
  }
  v.forEach((side: unknown, i) => {
    const at = `armsBehind[${i}]`;
    if (side !== "L" && side !== "R") {
      throw new DrawnArmError(`${at} must be "L" or "R"`);
    }
    const role: ArmRole = `arm_${side}`;
    if (out.has(role)) throw new DrawnArmError(`${at} repeats "${side}"`);
    if (!byRole.has(role)) {
      throw new DrawnArmError(`${at} needs an ${role} layer in the set`);
    }
    if (drawn.has(role)) {
      throw new DrawnArmError(
        `${at} "${side}" is given in drawnArms: a drawn arm is one piece, with no forearm to pass in front of the body`,
      );
    }
    out.add(role);
  });
  return out;
}

/** What hides the upper arm where the body covers it, at every angle. Not a
 *  draw order: the elbow cap must stay under the upper arm and the forearm
 *  over the body. */
export const behindBody = (role: ArmRole): IkiOcclusion => ({
  by: ["body"],
  parameter: ARM_PARAMS[role].arm,
  stops: [{ value: 0, amount: 1 }],
});

/** The drawn arm's `armDeformer_X`: hung from the body warp at the shoulder,
 *  turning by side × ParamArmX in degrees, declared over `DRAWN_ARM_RANGE`. */
export function drawnArmDeformer(
  role: ArmRole,
  g: DrawnArmGeometry,
): IkiMatrixDeformer {
  return {
    id: ARM_IDS[role].armDeformer,
    parent: BODY_WARP_ID,
    pivot: { ...g.shoulder },
    bindings: [rotateBinding(ARM_PARAMS[role].arm, DRAWN_ARM_RANGE, g.side)],
  };
}
