/**
 * The torso's turn as a projected rotation (the plan's `body.angle`): the
 * angle the chest turns to at ParamBodyAngleX 10, instead of the profile's
 * slide. The chest stands ahead of the spine by a depth read off its own
 * width, so what lies down its middle (a bow, the buttons) travels further
 * than the outline, the far half narrows and the near half opens; the shoulders, level
 * with the spine, only draw in. The angle eases out toward the hips, and the
 * neck stands close to the spine, so the head hardly moves.
 *
 * Lengths are model px, along the turn (+ = the side the body turns toward).
 */

import { boxOfLayer, clamp, DEG, smoothstep } from "./layout";
import type { LayerInput } from "./types";

/** The torso's proportions. The depths are read off drawings of three
 *  characters turned (Stella, bob, a girl in a cropped jacket), laid over
 *  their fronts: one curve for all, its size off each. `neck`, `hips` and
 *  `follow` are our own values. */
const TORSO = {
  /** The depth of the neck, and of the chest over it, in units of `depth`. */
  neck: 0.15,
  chest: 0.8,
  /** The chest's depth grows from this far under the chin, hh, over this many. */
  from: 0.2,
  over: 1.6,
  /** The shoulder joints: this share of the outline's half-width, sleeves and
   *  all, this far under the chin, hh. */
  joint: 0.91,
  jointAt: 0.9,
  /** A chest is as deep as the mean of its half-width and this many hh. */
  hh: 1.5,
  /** The hips of a body drawn without its legs: this far under the chin, hh. */
  hips: 6,
  /** AngleX ±30: the body follows the head's turn at this share of its own
   *  (0.3 on the profile's slide, too little to see on a rotation). */
  follow: 0.5,
};

/** The body's turn follows the head's at this share of its own. */
export const TORSO_FOLLOW = TORSO.follow;

export interface TorsoTurn {
  /** Degrees asked for at ParamBodyAngleX 10. */
  angle: number;
  /** The line it turns about, model x. */
  axisX: number;
  /** Under this line, model y, the neck's depth gives way to the chest's. */
  neckY: number;
  /** The hips the turn eases out to, model y: under the picture's edge on a
   *  body it cuts. */
  hipsY: number;
  /** How far a point x from the axis on the row y goes when the torso turns by
   *  `deg` there. */
  travel(x: number, y: number, deg: number): number;
}

/** A side's shoulder joint, px from the axis: a drawn arm's own shoulder, or
 *  off the outline of the body and the arm hanging on it. */
function jointReach(
  layers: LayerInput[],
  side: -1 | 1,
  axisX: number,
  y: number,
): number {
  const reach = layers.map((layer) => {
    const { bbox, canvasW, canvasH, rowRuns } = layer;
    const b = boxOfLayer(layer);
    const row = Math.floor(canvasH / 2 - y) - bbox.y;
    const runs = rowRuns?.[clamp(row, 0, bbox.h - 1)];
    if (runs === undefined || runs.length === 0)
      return side * ((side > 0 ? b.x1 : b.x0) - axisX);
    const edge = side > 0 ? Math.max(...runs) : Math.min(...runs);
    return side * (edge - canvasW / 2 - axisX);
  });
  return TORSO.joint * Math.max(...reach);
}

/**
 * The torso turned by `angle`. `arms` are the hanging arms' layers by side and
 * `shoulders` the drawn arms' shoulders, x; `legsY` is where the legs split,
 * where the body draws them.
 */
export function projectTorso({
  angle,
  body,
  arms,
  shoulders,
  axisX,
  chinY,
  hh,
  legsY,
}: {
  angle: number;
  body: LayerInput;
  arms: { left?: LayerInput; right?: LayerInput };
  shoulders: { left?: number; right?: number };
  axisX: number;
  chinY: number;
  hh: number;
  legsY: number | undefined;
}): TorsoTurn {
  const y = chinY - TORSO.jointAt * hh;
  const joint = (side: -1 | 1, key: "left" | "right") => {
    const drawn = shoulders[key];
    if (drawn !== undefined) return Math.abs(drawn - axisX);
    const arm = arms[key];
    return jointReach(arm ? [body, arm] : [body], side, axisX, y);
  };
  const half = (joint(-1, "left") + joint(1, "right")) / 2;
  const depth = (half + TORSO.hh * hh) / 2;
  const depthAt = (y: number) => {
    const s = clamp(((chinY - y) / hh - TORSO.from) / TORSO.over, 0, 1);
    return depth * (TORSO.neck + TORSO.chest * s ** 1.5 * (2.5 - 1.5 * s));
  };
  const travel = (x: number, y: number, deg: number) => {
    const u = x / half;
    return (
      x * (Math.cos(deg * DEG) - 1) +
      depthAt(y) * Math.max(0, 1 - u * u) * Math.sin(deg * DEG)
    );
  };
  return {
    angle,
    axisX,
    neckY: chinY - TORSO.from * hh,
    hipsY: legsY ?? chinY - TORSO.hips * hh,
    travel,
  };
}

/** The share of the turn a row takes: all of it down to `full`, none at the
 *  hips and under them. */
export function torsoShare(turn: TorsoTurn, full: number, y: number): number {
  return smoothstep(turn.hipsY, full, y);
}
