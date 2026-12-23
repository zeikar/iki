/**
 * The head's turn as a projected rotation (the plan's `turn.angle`): the
 * angle the head turns to at ParamAngleX 30, instead of the profile's
 * parallax. The head is a sphere measured off the layers (`measureHead`),
 * with the hair a dome on it. A row of either, seen from the front, moves as
 * the rotation carries it: what faces the viewer travels most, the far side
 * narrows toward the outline and the near side opens. The hair's own outline
 * holds, so the back hair's paint beside the bangs is what the near side
 * shows: it must be painted there.
 *
 * Every length here is at a full turn, along it (+ = the side the face turns
 * toward); the fields scale it by the parameter.
 */

import type { TurnModel } from "./fields";
import { outerEdge, type HeadFrame } from "./head";
import { clamp, cx, DEG, smoothstep, type Box } from "./layout";

/** The rotation's proportions, read off drawings of two corpus characters
 *  (Stella, bob) turned, laid over their fronts: one set for every character,
 *  the sizes they multiply measured off each. */
const SHAPE = {
  /** How far out each surface lies, over the head's radius. */
  nose: 1.25,
  /** How much of the nose's lead the skin under it takes. */
  noseSkin: 0.5,
  front: 1.06,
  /** The face is flatter than the head: the radius its eyes narrow round. */
  eyes: 1.35,
  /** How far forward of the axis a row of the face stands, over the head's
   *  radius: both its outlines travel by it. The cheeks', the chin's, and the
   *  height over the chin, over hh, the one fades into the other. */
  cheek: 0.4,
  chin: 0.8,
  jawFade: 0.19,
  /** How much of the cheeks' travel the far outline loses level with the
   *  eyes, where it is more the head's own, which holds. */
  farHold: 0.4,
  /** How much more a row's near half travels than its far half. */
  lean: 1.4,
  /** The back hair's travel over the bangs', up to the crown, where the two
   *  meet and travel alike. */
  shell: 0.35,
  /** The near ear's outer edge travels this share of its root's way: the ear
   *  comes round with the side of the head. */
  earNear: 0.7,
  /** A neck the body paints follows the plate this much: it holds under the
   *  turning head. */
  neck: 0.1,
  /** The far lock's width at a full turn, and how much of its motion a lock
   *  loses hanging 0.9 hh below the chin. */
  lockFar: 0.85,
  lockHang: 0.45,
} as const;

/** The most the projection turns, degrees: past it the far side has no width
 *  left to draw. */
export const ANGLE_MAX = 45;
/** The most the bangs turn over the head's own angle: past it the forehead
 *  under them shears off the eyes' rows, which keep the head's. */
const FOLLOW_MAX = 1.2;
/** The turn the profile's feature tilts are sized for, degrees. */
const TILT_ANGLE = 28;
/** Where a hair row's near side leaves the circle, over its radius: past it
 *  the circle runs off steeper than a mesh can follow. */
const NEAR_FROM = -0.8;

/** The least an eye or a brow narrows to, over its width at rest. */
const WIDTH_MIN = 0.2;

/** The head the projection turns, measured at rest, px. */
export interface HeadShape {
  axisX: number;
  /** The rows it is read against: the eyes', the chin's, and their span. */
  eyeY: number;
  chinY: number;
  hh: number;
  /** The head's radius: the face plate's half-width above the eyes, where
   *  the skull is widest, its ears left out. */
  radius: number;
  /** The plate's half-width on row y, evened out. */
  half(y: number): number;
  /** Whether hair hangs over the forehead. */
  bangs: boolean;
  /** The hair's dome over the eye row: its half-width there and its height. */
  dome: { rx: number; ry: number };
  /** How far the hair's own outline lies from the axis on `side`, row y. */
  outline(side: -1 | 1, y: number): number;
}

/** The head turned by an angle: each surface's travel at a full turn toward
 *  `s`, from its rest point (x, y). */
export interface Projection {
  shape: HeadShape;
  /** The bangs' angle over the head's, as far as it can go. */
  follow: number;
  sin: number;
  cos: number;
  /** The nose's own travel, before the plan's leads scale it. */
  nose: number;
  skin(x: number, y: number, s: number): number;
  front(x: number, y: number, s: number): number;
  /** The back hair opens and narrows alike, whichever way the head turns. */
  back(x: number, y: number): number;
  /** A side lock hanging beside the face, `x0` its centre. */
  lock(x: number, x0: number, y: number, s: number): number;
}

/** The near ear's outer edge's share of its root's motion. */
export const PROJECTED_EAR_NEAR = SHAPE.earNear;
/** How far a neck the body paints leans after the plate, over its travel. */
export const PROJECTED_NECK = SHAPE.neck;

const HAIR = ["hair_front", "hair_back"] as const;

/** The hair's outer edge on `side`, row y, px from the axis: 0 where neither
 *  layer paints past it, `undefined` without either layer's runs. */
function hairEdge(f: HeadFrame, side: -1 | 1, y: number): number | undefined {
  let edge: number | undefined;
  for (const role of HAIR) {
    const runs = f.hairRuns(role, y);
    if (runs === undefined) continue;
    const x = outerEdge(runs, f.axisX, side);
    edge = Math.max(edge ?? 0, x === undefined ? 0 : side * (x - f.axisX));
  }
  return edge;
}

/** `v` over ±n rows: the least of them, then averaged, so a stray tip does
 *  not push the outline out and it bends no faster than the mesh carries. */
function lowerEnvelope(v: number[], n: number): number[] {
  const at = (a: number[], i: number) => a[clamp(i, 0, a.length - 1)];
  const low = v.map((_, i) => {
    let least = Infinity;
    for (let j = -n; j <= n; j++) least = Math.min(least, at(v, i + j));
    return least;
  });
  const weights = Array.from(
    { length: 2 * n + 1 },
    (_, k) => 1 + Math.cos((Math.PI * (k - n)) / (n + 1)),
  );
  const total = weights.reduce((s, w) => s + w, 0);
  return low.map(
    (_, i) =>
      weights.reduce((s, w, k) => s + w * at(low, i + k - n), 0) / total,
  );
}

/**
 * The head's shape off the layers. The dome's top is the hair's on the axis
 * and its widest row the eyes'; the half-width between is the least-squares
 * fit to the hair's outline over the brows. Without the hair's pixel rows it
 * is the held silhouette's.
 */
export function measureHead(
  frame: HeadFrame,
  hairTop: number,
  bangs: boolean,
): HeadShape {
  const { axisX, eyeY, chinY, hh } = frame;
  const radius = frame.headHalfAt(eyeY + 0.35 * hh);
  let top = Math.max(hairTop, eyeY + hh / 2);
  const covers = (y: number) =>
    HAIR.some((role) => {
      const runs = frame.hairRuns(role, y) ?? [];
      for (let k = 0; k < runs.length; k += 2) {
        if (runs[k] <= axisX && axisX < runs[k + 1]) return true;
      }
      return false;
    });
  const canvasTop = frame.canvasH / 2;
  for (let y = canvasTop - 0.5; y > eyeY + hh / 2; y--) {
    if (covers(y)) {
      top = y + 0.5;
      break;
    }
  }
  const ry = top - eyeY;
  let along = 0;
  let square = 0;
  for (let y = top - 4.5; y > eyeY + 0.45 * hh; y--) {
    const left = hairEdge(frame, -1, y);
    const right = hairEdge(frame, 1, y);
    if (!left || !right) continue;
    const k = Math.sqrt(1 - ((y - eyeY) / ry) ** 2);
    along += (k * (left + right)) / 2;
    square += k * k;
  }
  const held = (frame.shellRight - frame.shellLeft) / 2;
  const rx = Math.max(radius, square > 0 ? along / square : held);

  const half = (y: number) => {
    let sum = 0;
    for (let k = -4; k <= 4; k++) sum += frame.headHalfAt(y + 0.02 * k * hh);
    return sum / 9;
  };
  const reach = Math.max(1, Math.round(0.055 * hh));
  const outlines = ([-1, 1] as const).map((side) => {
    if (hairEdge(frame, side, eyeY) === undefined) return undefined;
    const rows = Array.from(
      { length: frame.canvasH },
      (_, i) => hairEdge(frame, side, canvasTop - i - 0.5) ?? 0,
    );
    return lowerEnvelope(rows, reach);
  });
  return {
    axisX,
    eyeY,
    chinY,
    hh,
    radius,
    half,
    bangs,
    dome: { rx, ry },
    outline(side, y) {
      const rows = outlines[side < 0 ? 0 : 1];
      if (rows === undefined) return rx;
      const i = clamp(canvasTop - y - 0.5, 0, rows.length - 1);
      const k = Math.min(rows.length - 2, Math.floor(i));
      return rows[k] + (rows[k + 1] - rows[k]) * (i - k);
    },
  };
}

/**
 * How far a point `u` along the turn from the axis travels when its row, a
 * circle of radius `r` seen from the front, is rotated. The row's paint
 * reaches `w` either side. On the far side the circle turns out of sight
 * before its paint ends, so from the point where the line of sight to that
 * end grazes it the row runs straight there and holds: what would pass behind
 * is squeezed against the outline instead, and no cell loses all its width.
 * On the near side the row is drawn out toward its held outline, no further
 * than the turn's sine.
 */
function rotateRow(
  u: number,
  r: number,
  w: number,
  sin: number,
  cos: number,
): number {
  const t = u / r;
  const end = Math.max(1.02, w / r);
  if (sin === 0 || t >= end) return 0;
  const at = (v: number) => cos * v + sin * Math.sqrt(1 - v * v);
  const slope = (v: number) => cos - (sin * v) / Math.sqrt(1 - v * v);
  if (t < NEAR_FROM) {
    const start = at(NEAR_FROM);
    const steep = Math.min(1 + sin, (start + end) / (NEAR_FROM + end));
    const v = Math.max(t, -end);
    return r * (start + steep * (v - NEAR_FROM) - v);
  }
  // The tangent's height over the paint's end falls as it touches further out.
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (at(mid) + slope(mid) * (end - mid) > end) lo = mid;
    else hi = mid;
  }
  const landed =
    t <= lo ? at(t) : at(lo) + ((end - at(lo)) * (t - lo)) / (end - lo);
  return r * (landed - t);
}

/** The head turned by `angle` degrees, the bangs by `follow` times that. */
export function projectHead(
  shape: HeadShape,
  angle: number,
  follow: number,
): Projection {
  const { axisX, eyeY, chinY, hh, radius, dome } = shape;
  const turnBy = (k: number) => clamp(angle * k, 0, ANGLE_MAX) * DEG;
  const sin = Math.sin(turnBy(1));
  const cos = Math.cos(turnBy(1));
  const height = (y: number) => clamp((y - eyeY) / dome.ry, 0, 1);
  const round = (y: number) => Math.sqrt(Math.max(0.01, 1 - height(y) ** 2));
  const width = (y: number) => dome.rx * round(y);
  // Half a row of hair, out to its own outline on that side: the row holds
  // there, wherever the drawing strays from the dome.
  const reach = (x: number, y: number) => {
    const w = width(y);
    return clamp(shape.outline(x < axisX ? -1 : 1, y), 0.8 * w, 1.03 * w);
  };
  // The bangs lie on the head's sphere, the hair's outline out past it.
  const hairRadius = (y: number) => radius * SHAPE.front * round(y);
  // A head cut to the most it turns still takes the bangs whole, whatever the
  // division rounds to.
  const bangs = Math.min(follow, FOLLOW_MAX, Math.max(1, ANGLE_MAX / angle));
  const sinHair = Math.sin(turnBy(bangs));
  const cosHair = Math.cos(turnBy(bangs));
  const front = (x: number, y: number, s: number) =>
    rotateRow(
      s * (x - axisX),
      hairRadius(y),
      // Over the crown the bangs draw the outline; lower down the dome.
      width(y) + (reach(x, y) - width(y)) * smoothstep(0.1, 0.5, height(y)),
      sinHair,
      cosHair,
    );
  // The face's roundness, one curve for all its rows: the middle of the eye
  // row lies on the head's sphere, its outlines where the cheeks stand.
  const wide = Math.max(1, shape.half(eyeY));
  const falls = (u: number) =>
    (1 - SHAPE.cheek) * radius * sin * Math.min(1, u / wide) ** 2;
  const skin = (x: number, y: number, s: number) => {
    // A row of the face stands forward of the head's axis, the chin's most:
    // turned, its outline is as wide as before and goes by what it stands
    // forward, so the jaw line keeps its curve on both sides. What is between
    // the outlines goes further, by one curve for every row: one of each row's
    // own width changes so fast down a shallow jaw that the mesh's cells show
    // on the jaw line.
    const w = Math.max(1, shape.half(y));
    const u = s * (x - axisX);
    const t = clamp(u / w, -1, 1);
    const up = Math.max(0, y - chinY) / hh;
    const forward =
      SHAPE.cheek + (SHAPE.chin - SHAPE.cheek) * Math.exp(-up / SHAPE.jawFade);
    // Level with the eyes the near half goes further than the far one.
    const lean = SHAPE.lean * (1 - cos) * smoothstep(0.3, 0.7, up);
    const holds =
      SHAPE.farHold *
      SHAPE.cheek *
      smoothstep(0.5, 1, up) *
      Math.max(0, t) ** 2;
    // No row's middle goes further than the head's sphere carries it: on a jaw
    // as wide low down as the cheeks the curve is shallower.
    const most = radius * (1 - forward) * sin;
    const rise = Math.min(1, most / Math.max(1e-9, falls(w)));
    const own =
      radius * (forward - holds) * sin +
      rise * (falls(w) - falls(Math.abs(u))) -
      lean * w * t * (1 - t * t);
    // Over the eyes the forehead goes with the bangs over it, so what they
    // cover at rest they cover through the turn.
    const under = shape.bangs ? smoothstep(eyeY, eyeY + 0.45 * hh, y) : 0;
    return under === 0 ? own : own + (front(x, y, s) - own) * under;
  };
  return {
    shape,
    follow: bangs,
    sin,
    cos,
    nose: radius * SHAPE.nose * sin,
    skin,
    front,
    back: (x, y) => {
      const t = clamp(Math.abs(x - axisX) / reach(x, y), 0, 1);
      const share =
        SHAPE.shell + (1 - SHAPE.shell) * smoothstep(0.55, 0.97, height(y));
      const hangs = 1 - smoothstep(chinY, chinY - 1.3 * hh, y);
      return hairRadius(y) * sin * share * hangs * (1 - t * t) ** 2;
    },
    lock: (x, x0, y, s) => {
      const hang = 1 - SHAPE.lockHang * smoothstep(chinY, chinY - 0.9 * hh, y);
      const far = s * (x0 - axisX) > 0;
      return (
        front(x0, y, s) * hang + (far ? (SHAPE.lockFar - 1) * s * (x - x0) : 0)
      );
    },
  };
}

/** The travel of a feature lying on the head's sphere, its centre `u` along
 *  the turn from the axis, and its width there over its width at rest. */
function onSphere(p: Projection, u: number): { at: number; scale: number } {
  const r = p.shape.radius;
  const depthAt = (r: number) =>
    Math.sqrt(Math.max(0.05, 1 - (u / r) ** 2)) * r;
  return {
    at: u * p.cos + depthAt(r) * p.sin - u,
    // The near eye comes round to face the viewer, no wider than drawn.
    scale: Math.min(1, p.cos - (u / depthAt(SHAPE.eyes * r)) * p.sin),
  };
}

/** What the plan's knobs scale in a projected turn. */
export interface ProjectedKnobs {
  /** The features' lead over the plate, and the nose's own. */
  lead: number;
  noseLead?: number;
  /** The eyes' foreshortening. */
  fore: number;
  /** The nose's and the mouth's shift where one was fitted, px. */
  nose?: number;
  mouth?: number;
}

/** The plate's skin drawn along with the nose standing on it, as far as
 *  `noseSkin` of its lead, so what is painted beside the nose (a glint, its
 *  shade) stays beside it. The outline keeps its own travel, and the skin
 *  between the two is squeezed evenly, so none of it folds. */
function noseSkin(
  p: Projection,
  at: { x: number; y: number } | undefined,
  nose: number,
): Projection["skin"] {
  if (at === undefined) return p.skin;
  const { axisX, hh, half } = p.shape;
  return (x, y, s) => {
    const own = p.skin(x, y, s);
    const lead = Math.max(0, nose - p.skin(at.x, at.y, s));
    const near = 1 - smoothstep(0.1, 0.7, Math.abs(y - at.y) / hh);
    if (lead === 0 || near === 0) return own;
    // Where the point, the nose and the outline either side of them land.
    const lands = (px: number) => s * (px - axisX) + p.skin(px, y, s);
    const beyond = s * (x - at.x) > 0 ? s : -s;
    const edge = lands(axisX + beyond * half(y));
    const middle = lands(at.x);
    const share = clamp((edge - lands(x)) / (edge - middle), 0, 1);
    return own + SHAPE.noseSkin * lead * near * share;
  };
}

/** The turn model with the projection's numbers for the profile's. */
export function projectedTurn(
  m: TurnModel,
  p: Projection,
  k: ProjectedKnobs,
): TurnModel {
  const { axisX, eyeY, radius } = p.shape;
  const face = p.skin(axisX, eyeY, 1);
  const lead = (v: number) => face + k.lead * (v - face);
  const offset = (l: Box | undefined, r: Box | undefined, or: number) => {
    const boxes = [l, r].filter((b): b is Box => b !== undefined);
    return boxes.length === 0
      ? or
      : boxes.reduce((s, b) => s + Math.abs(cx(b) - axisX), 0) / boxes.length;
  };
  const eye = offset(m.boxes.eye_L, m.boxes.eye_R, 0.45 * radius);
  const brow = offset(m.boxes.brow_L, m.boxes.brow_R, eye);
  const pair = (u: number) => {
    const far = onSphere(p, u);
    const near = onSphere(p, -u);
    const scale = (v: number) => Math.max(WIDTH_MIN, 1 + k.fore * (v - 1));
    return {
      shift: { far: lead(far.at), near: lead(near.at) },
      scale: { far: scale(far.scale), near: scale(near.scale) },
    };
  };
  const eyes = pair(eye);
  const brows = pair(brow);
  const own = lead(p.nose);
  const nose = k.nose ?? face + (k.noseLead ?? 1) * (own - face);
  return {
    ...m,
    projection: { ...p, skin: noseSkin(p, m.noseAt, nose) },
    face,
    chinLead: 0,
    eye: eyes.shift,
    eyeScale: eyes.scale,
    brow: brows.shift,
    browScale: brows.scale,
    nose,
    mouth: k.mouth ?? lead(radius * p.sin),
    mouthWidth: p.cos,
    tilt: p.sin / Math.sin(TILT_ANGLE * DEG),
  };
}
