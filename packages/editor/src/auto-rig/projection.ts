/**
 * The head's turn as a projected rotation (the plan's `turn.angle`): the
 * angle the head turns to at ParamAngleX 30, instead of the profile's
 * parallax. The head is a sphere measured off the layers (`measureHead`),
 * with the hair a dome on it. A row of either, seen from the front, moves as
 * the rotation carries it: what faces the viewer travels most, the far side
 * narrows toward the outline and the near side opens. The hair's own outline
 * holds over the crown and hardly comes out on the near side, so the back
 * hair's paint beside the bangs is what that side shows: it must be painted
 * there.
 *
 * The same head nods as a rotation too (`nod.angle`, `projectedNod`).
 *
 * The turn's lengths are at a full turn, along it (+ = the side the face turns
 * toward), and the fields scale them by the parameter; the nod's are up, at the
 * ParamAngleY they are asked for.
 */

import { angleArc } from "./grid";
import type { TurnModel } from "./fields";
import { outerEdge, type HeadFrame } from "./head";
import { clamp, cx, DEG, smoothstep, type Box } from "./layout";

/** The rotation's proportions, read off drawings of two corpus characters
 *  (Stella, bob) turned, laid over their fronts: one set for every character,
 *  the sizes they multiply measured off each. The nod's, from `pivot` on, are
 *  off drawings and clips of nodding heads, then judged on the corpus. */
const SHAPE = {
  /** How far out each surface lies, over the head's radius. */
  nose: 1.25,
  mouth: 0.92,
  /** How much of the nose's lead the skin under it takes. */
  noseSkin: 0.6,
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
  /** How far the hair's outline goes back beside the cheeks, over R·sin: it
   *  hangs from behind the head's axis, so the side the face turns to goes in
   *  and the other comes out a little. */
  edgeFar: 0.35,
  edgeNear: 0.1,
  /** The near ear's outer edge travels this share of its root's way: the ear
   *  comes round with the side of the head. */
  earNear: 0.7,
  /** Fraction of the face's lateral travel at the top of a neck one
   *  eye-to-chin distance high. Shorter necks lean through the same angle. */
  neck: 0.36,
  /** How much of its motion a lock loses hanging 0.9 hh below the chin. */
  lockHang: 0.45,
  /** The row the head nods about, hh under the eyes: the ears'. */
  pivot: 0.31,
  /** How much of the tip a rotation has (`HeadNod.tip`) the head takes. All
   *  of it, the eyes rock from side to side as a head looks around below the
   *  level. */
  tip: 0.45,
  /** Looking up goes this share of the angle looking down does. */
  up: 0.88,
  /** How far forward the nose and the mouth stand on a nod: less than on a
   *  turn, or looking down the nose lands on the mouth and both on the chin. */
  noseNod: 1.08,
  mouthNod: 0.88,
  /** How much of the way back to the axis the face's side outline falls
   *  looking down. Looking up it is the head's own side, which holds; looking
   *  down that leaves a narrow wedge, so the cheeks come some way too. */
  cheekDown: 0.55,
  /** How much of an eye's and a brow's slant away from the viewer a nod
   *  shows, tilting it: more reads as a frown. */
  slant: 0.4,
  /** On a short dome start holding the bangs earlier, or those widening
   *  over a bare temple fold. Looking up, too steep a curve folds the crown. */
  crownDown: 0.4,
  crownUp: 1.5,
  /** How far behind the head's axis the hair at the nape hangs, over the
   *  head's radius: it rises as the face goes down. */
  nape: 0.25,
} as const;

/** The most the projection turns, degrees: past it the far side has no width
 *  left to draw. */
export const ANGLE_MAX = 45;
/** The most the bangs turn over the head's own angle: past it the forehead
 *  under them shears off the eyes' rows, which keep the head's. */
const FOLLOW_MAX = 1.2;
/** The turn the profile's feature tilts are sized for, degrees. */
const TILT_ANGLE = 28;
/** Where a hair row's near side leaves the circle, over its radius.
 *  Stop following the steep tangent before it pulls a temple lock wide. */
const NEAR_FROM = -0.6;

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
  /** The drawn lower outline, when the face ends at the jaw. */
  jaw?: HeadFrame["jaw"];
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
  back(x: number, y: number, s: number): number;
  /** Vertical travel shared by the front and back of the crown on a turn. */
  roll(x: number, y: number, s: number): number;
  /** A side lock hanging beside the face, `x0` its centre. */
  lock(x: number, x0: number, y: number, s: number): number;
}

/** The near ear's outer edge as a share of its root's travel on a turn. */
export const PROJECTED_EAR_NEAR = SHAPE.earNear;
/** How far a neck the body paints leans after the plate, over its travel. */
export const PROJECTED_NECK = SHAPE.neck;

const DOME_MIN = 1.3;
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
  // A crop through the bangs gives a lower bound on skull height. Treating
  // a short fringe as the whole dome pinches its corners on a diagonal.
  const ry = Math.max(DOME_MIN * radius, top - eyeY);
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
    jaw: frame.jaw,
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
 * On the near side let the edge slide in over the back hair, limiting the
 * stretch to `1 + 0.6 sin`. The far end goes back by `far` px, as
 * the hair's outline does (`edge`).
 */
function rotateRow(
  u: number,
  r: number,
  w: number,
  sin: number,
  cos: number,
  far: number,
): number {
  const t = u / r;
  const end = Math.max(1.02, w / r);
  if (sin === 0) return 0;
  if (t >= end) return -far;
  const farEnd = end - far / r;
  const at = (v: number) => cos * v + sin * Math.sqrt(1 - v * v);
  const slope = (v: number) => cos - (sin * v) / Math.sqrt(1 - v * v);
  if (t < NEAR_FROM) {
    const start = at(NEAR_FROM);
    const steep = Math.min(1 + 0.6 * sin, (start + end) / (NEAR_FROM + end));
    const v = Math.max(t, -end);
    return r * (start + steep * (v - NEAR_FROM) - v);
  }
  // The tangent's height over the paint's end falls as it touches further out.
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (at(mid) + slope(mid) * (end - mid) > farEnd) lo = mid;
    else hi = mid;
  }
  const landed =
    t <= lo ? at(t) : at(lo) + ((farEnd - at(lo)) * (t - lo)) / (end - lo);
  return r * (landed - t);
}

/** The measured dome by rows: how high a row lies on it, how round it is there,
 *  how far out the hair reaches and where the bangs hold. */
function hairRows(shape: HeadShape) {
  const { axisX, eyeY, dome } = shape;
  // At a cut top the last painted row says little about the curvature.
  const fit = smoothstep(DOME_MIN, 1.75, dome.ry / shape.radius);
  const height = (y: number) => clamp((y - eyeY) / dome.ry, 0, 1);
  const round = (y: number) => Math.sqrt(Math.max(0.01, 1 - height(y) ** 2));
  const width = (y: number) => dome.rx * round(y);
  // Half a row of hair, out to its own outline on that side: the row holds
  // there, wherever the drawing strays from the dome.
  const reach = (x: number, y: number) => {
    const w = width(y);
    return (
      w +
      fit * (clamp(shape.outline(x < axisX ? -1 : 1, y), 0.8 * w, 1.03 * w) - w)
    );
  };
  // Where a row of the bangs holds: over the crown they draw the outline, lower
  // down the dome does.
  const held = (x: number, y: number) =>
    width(y) + (reach(x, y) - width(y)) * smoothstep(0.1, 0.5, height(y));
  const cap = (y: number) => fit * smoothstep(0.3, 0.8, height(y));
  return { height, round, reach, held, fit, cap };
}

/** A flat-bottomed plate has no projecting tip to round. */
function jawTaper(shape: HeadShape, eyeWidth: number): number {
  return 1 - smoothstep(0.5, 1, shape.half(shape.chinY) / eyeWidth);
}

/** Ease into the cheek independently towards the rim and the pivot.
 *  A hard corner where the two fades meet puts a ridge across the jaw. */
function jawWeight(across: number, up: number): number {
  return smoothstep(1, 0.6, across) * smoothstep(1 - SHAPE.pivot, 0.3, up);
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
  const { height, round, reach, held, fit, cap } = hairRows(shape);
  // The bangs lie on the head's sphere, the hair's outline out past it.
  const hairRadius = (y: number) =>
    radius *
    SHAPE.front *
    (0.75 + 0.25 * fit) *
    round(y) *
    ((1 - 0.25 * sin ** 4) * (1 - 0.5 * height(y) ** 4));
  // A head cut to the most it turns still takes the bangs whole, whatever the
  // division rounds to.
  const bangs = Math.min(follow, FOLLOW_MAX, Math.max(1, ANGLE_MAX / angle));
  const sinHair = Math.sin(turnBy(bangs));
  const cosHair = Math.cos(turnBy(bangs));
  const hangs = (y: number) => 1 - smoothstep(chinY, chinY - 1.3 * hh, y);
  // How far the hair's outline goes back: not at the head's round top, all of
  // it from the cheeks to the chin, and less and less below. Coming in within
  // 0.7 hh over the eyes, it dented straight hair at the temple. Hair lying
  // close to the head has only so far to go in: past the head's own side the
  // bangs' far side would turn over.
  const room = Math.max(0, dome.rx - SHAPE.front * radius);
  const most = Math.min(radius * sin, (0.5 * cos * room) / SHAPE.edgeFar);
  const edge = (y: number) =>
    most * (1 - smoothstep(eyeY - 0.6 * hh, eyeY + 1.1 * hh, y)) * hangs(y);
  // Both layers can draw the very same hair at the top. Roll that strip
  // together along the dome. Holding the tip still would shear the parting
  // between a stationary crown and the moving fringe.
  const turn = sinHair / (1 + sinHair ** 2);
  const sweep = (x: number, y: number) =>
    0.5 *
    radius *
    turn *
    smoothstep(0.35, 1, height(y)) *
    smoothstep(1, 0.35, Math.abs(x - axisX) / dome.rx);
  const crown = (x: number, y: number, below: number) => {
    const w = held(x, y);
    const u = clamp((x - axisX) / w, -1, 1);
    // Only the inside passes under the outline. The slope of this
    // profile stays bounded at both temples, even on a narrow row.
    const a = turn * Math.sqrt(1 - height(y) ** 2);
    const slide = (a * w * (1 - u * u)) / (1 + u * u);
    return below + cap(y) * (sweep(x, y) + slide - below);
  };
  const front = (x: number, y: number, s: number) => {
    const dx = rotateRow(
      s * (x - axisX),
      hairRadius(y) * (1 - 0.3 * smoothstep(eyeY, chinY - 0.5 * hh, y)),
      held(x, y),
      sinHair,
      cosHair,
      SHAPE.edgeFar * edge(y),
    );
    return crown(x, y, dx);
  };
  // The face's roundness, one curve for all its rows: the middle of the eye
  // row lies on the head's sphere, its outlines where the cheeks stand.
  const wide = Math.max(1, shape.half(eyeY));
  const taper = jawTaper(shape, wide);
  const chinLead = (SHAPE.chin - SHAPE.cheek) * taper;
  const falls = (u: number) => {
    const d = Math.min(1, u / wide);
    return (1 - SHAPE.cheek) * radius * sin * d ** 2 * (1 + (1 - d) / 3);
  };
  const skin = (x: number, y: number, s: number) => {
    // Start both outlines at the row's depth. Between them the skin
    // goes further, by the same curve across all rows.
    const w = Math.max(1, shape.half(y));
    const u = s * (x - axisX);
    const t = clamp(u / w, -1, 1);
    const up = Math.max(0, y - chinY) / hh;
    const forward = SHAPE.cheek + chinLead * Math.exp(-up / SHAPE.jawFade);
    // Level with the eyes the near half goes further than the far one.
    const lean = 0.5 * SHAPE.lean * sin * sin * smoothstep(0.3, 0.7, up);
    // A tilted crown can end in a very narrow row. Holding its far edge
    // back by a full temple's travel would turn that row inside out.
    const holds =
      SHAPE.farHold *
      SHAPE.cheek *
      Math.min(1, w / wide) *
      smoothstep(0.5, 1.15, up) *
      Math.max(0, t) ** 2;
    // No row's middle goes further than the head's sphere carries it: on a jaw
    // as wide low down as the cheeks the curve is shallower.
    const most = radius * (1 - forward) * sin;
    const rise = Math.min(1, most / Math.max(1e-9, falls(w)));
    let own =
      radius * (forward - holds) * sin +
      rise * (falls(w) - falls(Math.min(w, Math.abs(u)))) -
      lean * w * t * (1 - t * t);
    if (shape.jaw && up < 1 - SHAPE.pivot) {
      // A shallow jaw crosses rows of very different widths. Give both
      // edges of the ink the same lead at x, from the chin to the cheek.
      const across = Math.abs(u) / wide;
      const depth = SHAPE.cheek + chinLead * smoothstep(1, 0, across);
      own += taper * jawWeight(across, up) * (radius * sin * depth - own);
    }
    // Over the eyes the forehead goes with the bangs over it, so what they
    // cover at rest they cover through the turn.
    const under = shape.bangs ? fit * smoothstep(eyeY, eyeY + 0.45 * hh, y) : 0;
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
    roll: (x, y, s) => {
      // Follow the arc at the midpoint of the sweep. The parting comes
      // down a little, with the near side rising and the far side falling.
      const dx = sweep(x, y);
      const slope = (s * (x - axisX) + dx / 2) / dome.rx;
      return -cap(y) * dx * slope * Math.min(1.4, dome.ry / dome.rx);
    },
    back: (x, y, s) => {
      const t = clamp(Math.abs(x - axisX) / reach(x, y), 0, 1);
      const share =
        SHAPE.shell + (1 - SHAPE.shell) * smoothstep(0.55, 0.97, height(y));
      const side = s * (x - axisX) > 0 ? SHAPE.edgeFar : SHAPE.edgeNear;
      const dx =
        hairRadius(y) * sin * share * hangs(y) * (1 - t * t) ** 2 -
        side * edge(y) * smoothstep(0.4, 1, t);
      return crown(x, y, dx);
    },
    lock: (x, x0, y, s) => {
      const hang = 1 - SHAPE.lockHang * smoothstep(chinY, chinY - 0.9 * hh, y);
      const far = s * (x0 - axisX) > 0;
      return front(x0, y, s) * hang + (far ? (cos - 1) * s * (x - x0) : 0);
    },
  };
}

/** How far forward a sphere of radius `r` stands, `u` from its axis. */
const depthAt = (r: number, u: number) =>
  Math.sqrt(Math.max(0.05, 1 - (u / r) ** 2)) * r;

/** The travel of a feature lying on the head's sphere, its centre `u` along
 *  the turn from the axis, and its width there over its width at rest. */
function onSphere(p: Projection, u: number): { at: number; scale: number } {
  const r = p.shape.radius;
  return {
    at: u * p.cos + depthAt(r, u) * p.sin - u,
    // The near eye comes round to face the viewer, no wider than drawn.
    scale: Math.min(1, p.cos - (u / depthAt(SHAPE.eyes * r, u)) * p.sin),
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
    const far = lands(axisX + s * half(y));
    const edge = beyond === s ? far : lands(axisX - s * half(y));
    const middle = lands(at.x);
    const gap = far - middle;
    if (gap <= 0 || edge === middle) return own;
    const share = clamp(
      (edge - (s * (x - axisX) + own)) / (edge - middle),
      0,
      1,
    );
    return own + Math.min(SHAPE.noseSkin * lead * near, 0.125 * gap) * share;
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
    mouth: k.mouth ?? lead(SHAPE.mouth * radius * p.sin),
    mouthWidth: p.cos,
    tilt: p.sin / Math.sin(TILT_ANGLE * DEG),
  };
}

/** The head nodded by an angle: how far up each surface goes at ParamAngleY
 *  `ay`, px, from its rest point (x, y). */
export interface HeadNod {
  /** A point standing `z` px forward of the head's axis. */
  point(y: number, z: number, ay: number): number;
  /** How far forward a feature centred on `x0` stands at x, px. */
  depth(x0: number, x: number): number;
  /** The same for the nose and the mouth. */
  nose: number;
  mouth: number;
  /** An eye's height over its height at rest. */
  eyeHeight(ay: number): number;
  skin(x: number, y: number, ay: number): number;
  front(x: number, y: number, ay: number): number;
  back(x: number, y: number, ay: number): number;
  /** A side lock, going as the bangs it hangs from, less toward its end. */
  lock(x: number, y: number, ay: number): number;
  /** How far up a point besides goes where the head is turned too, at rest at
   *  (x0, y) and landed by that turn at x: 0 on a level turn or a straight nod. */
  tip(x0: number, x: number, y: number, ax: number, ay: number): number;
  /** How much of the tip a point takes. Hair takes none at the head's outline,
   *  which a turned ball keeps round; the forehead eases into the hair's share
   *  over the eyes. */
  tipFront(x: number, y: number): number;
  /** Sideways displacement at a diagonal beyond that of either axis. */
  cross(y: number, dx: number, ax: number, ay: number): number;
  tipBack(x: number, y: number): number;
  tipSkin(x: number, y: number): number;
}

/**
 * The nod as a projected rotation (the plan's `nod.angle`): the head goes
 * down by `angle` degrees at ParamAngleY −30, and up by SHAPE.up of it at 30,
 * about the ears' row. The face stands furthest forward down its middle and
 * falls back toward the axis at its sides, by one curve across for every row.
 * Looking up its outline holds by the ears and goes with the jaw as that
 * narrows, so the jaw opens but keeps its taper; looking down the cheeks come part
 * of the chin's way. The hair falls back by the same curve; its top outline
 * holds, and what lies under it opens or closes toward it.
 */
export function projectedNod(m: TurnModel, angle: number): HeadNod | undefined {
  if (m.projection === undefined || angle <= 0) return undefined;
  const { frame: f } = m;
  const { shape } = m.projection;
  const { axisX, eyeY, chinY, hh, radius, dome, half } = shape;
  const down = angle * DEG;
  const up = down * SHAPE.up;
  const pivotY = eyeY - SHAPE.pivot * hh;
  const share = (ay: number) => Math.abs(ay) / 30;
  const angleAt = (ay: number) => (ay < 0 ? -down : up);
  const point = (y: number, z: number, ay: number) => {
    const a = angleAt(ay);
    return share(ay) * ((y - pivotY) * (Math.cos(a) - 1) + z * Math.sin(a));
  };
  // Lift the features together. Extra lead at the mouth lengthens the
  // space between the lips and the tip just as the jaw opens.
  const extra = (ay: number) => (ay > 0 ? 0.3 * hh : 0);
  const wide = Math.max(1, half(eyeY));
  /** How far back x lies toward a side `w` px out: 0 on the axis, 1 there. */
  const aside = (x: number, w: number) => Math.min(1, Math.abs(x - axisX) / w);
  const { height, held, round, fit, cap } = hairRows(shape);
  // The exposed depth falls to zero at the rim. Below the widest
  // row the hair hangs from it, with the same depth all the way down.
  const depth = (x: number, y: number) => {
    const rim = Math.max(0.95 * dome.rx * round(y), held(x, y));
    return 1 - aside(x, rim) ** 2;
  };
  // The parting already turns along the dome. A full sideways correction
  // on the diagonal would send it back toward the middle of the face.
  const tipHair = (x: number, y: number) => depth(x, y) * (1 - height(y) ** 2);
  const free = (x: number, y: number, ay: number) => {
    const h = height(y);
    const d = depth(x, y);
    const c = cap(y);
    // Lose the last of the depth gently at the rim. A linear falloff
    // pulls opposite sides of a knot apart when the head nods and rolls.
    const inside = d ** (1 + 0.2 * c);
    if (ay > 0) {
      // The top rolls away a little as the fringe comes up to meet it.
      return inside * (1 - h ** SHAPE.crownUp) - 0.1 * c * h * h;
    }
    const low =
      d * (1 - SHAPE.crownDown * h ** 3 - (1 - SHAPE.crownDown) * h ** 10);
    // A high parting (0.87 of the dome) still comes half the way with the
    // fringe. Ease out over the whole arc. Stopping in a thin band at the
    // rim stretches that band and can fold the return stroke.
    const high = inside * (1 - h ** 5);
    return low + c * (high - low);
  };
  const front = (x: number, y: number, ay: number) =>
    share(ay) *
    Math.sin(angleAt(ay)) *
    (radius * SHAPE.front + (ay > 0 ? hh * 0.21 * (1 - height(y)) : 0)) *
    free(x, y, ay);
  /** 1 where the forehead goes as the hair over it. */
  const under = (y: number) => smoothstep(eyeY, eyeY + 0.45 * hh, y);
  const bottom = -f.canvasH / 2;
  /** Hair the canvas's bottom edge cuts off holds still at that edge. */
  const cut = (y: number) =>
    f.backHairCut ? smoothstep(bottom, Math.max(chinY, bottom + 1), y) : 1;
  const arc = shape.jaw;
  const taper = jawTaper(shape, wide);
  const raised = 1 + 0.08 * taper;
  // One plane from the chin towards the pivot keeps a straight stroke
  // straight across mesh cells. Its projected slope is cos(up) - fall·sin(up).
  // Leave at least half the drawn rise, even at the steepest pitch.
  const fall = Math.min(
    (raised * radius) / (pivotY - chinY),
    (Math.cos(up) - 0.5) / Math.sin(up),
  );
  const cheekUp = SHAPE.cheekDown + (1 - SHAPE.cheekDown) * taper;
  const jaw = Math.min(
    1.4,
    (0.09 * hh * wide) /
      (Math.max(1, half(chinY + 0.15 * hh)) * radius * Math.tan(up)),
  );
  const { sin, cos } = m.projection;
  const halfTurn = sin / (1 + cos);
  return {
    point: (y, z, ay) => point(y, z + extra(ay), ay),
    depth: (x0, x) => {
      const u = Math.abs(x0 - axisX);
      const back = u / depthAt(SHAPE.eyes * radius, u);
      const out = Math.sign(x0 - axisX) * (x - x0);
      return depthAt(radius, u) - SHAPE.slant * back * out;
    },
    nose: radius * SHAPE.noseNod,
    mouth: radius * SHAPE.mouthNod,
    // The lids come down over an eye looking down.
    eyeHeight: (ay) =>
      1 + share(ay) * (Math.cos(angleAt(ay)) ** (ay < 0 ? 4 : 1) - 1),
    skin: (x, y, ay) => {
      const v = clamp((y - chinY) / hh, 0, 1);
      const chin = ay < 0 ? 0.68 : raised;
      const middle = chin + (1 - chin) * v;
      const t = aside(x, wide);
      const outline = arc?.height(x) ?? 0.32 * hh * t * t;
      // Let the lower cheeks rise a little further along with the tip.
      const corner = 1 - 0.14 * taper * (1 - smoothstep(0.4, 1, v));
      const side =
        ay < 0
          ? 1 - SHAPE.cheekDown * t * t
          : 1 -
            cheekUp * corner * t * t -
            jaw * taper * (1 - smoothstep(0.1, 0.68, v)) * t * (1 - t);
      const inside =
        smoothstep(0, 0.38, v - (0.9 * outline) / hh) *
        (1 - smoothstep(0.12, 0.84, t));
      let depth = middle * side * radius + 0.72 * extra(ay) * inside * taper;
      if (ay > 0 && arc) {
        const above = v - outline / hh;
        // Let the two sides of the ink share half their lift. Stop
        // following the outline a short way inside, before the mouth.
        const height = v - 0.5 * Math.min(above, 0.1);
        const plane = raised * radius - fall * height * hh;
        // Limit extra lift under a wide cheek to keep cells upright.
        depth +=
          taper *
          jawWeight(t, v) *
          smoothstep(0.38, 0.19, above) *
          Math.min(plane - depth, 0.22 * radius);
      }
      const own = point(y, depth, ay);
      // The forehead eases into the motion of the hair over it, and holds
      // where that does: at the head's top.
      return own + (side * front(x, y, ay) - own) * under(y);
    },
    front,
    back: (x, y, ay) => {
      const crown = smoothstep(0.28, 0.9, height(y));
      const hangs = smoothstep(f.cheekY, chinY, y) * cut(y);
      return (
        crown * front(x, y, ay) -
        share(ay) * hangs * SHAPE.nape * radius * Math.sin(angleAt(ay))
      );
    },
    lock: (x, y, ay) =>
      front(x, y, ay) *
      (1 - SHAPE.lockHang * smoothstep(chinY, chinY - 0.9 * hh, y)),
    // A turn by t followed by a nod by n changes a point's height by
    // −tan(t/2)·sin(n)·(x0 + x) beyond the two motions taken separately.
    // Looking up, turn the eye line about its new centre. Carry less
    // of that tilt to the jaw and the crown so neither corner drops.
    tip: (x0, x, y, ax, ay) => {
      const t = ax / 30;
      const u = x0 + x - 2 * axisX;
      const eye = 1 - smoothstep(0.2 * hh, 0.75 * hh, Math.abs(y - eyeY));
      const raised = 0.3 * u + 0.7 * fit * eye * (u - t * sin * radius);
      return (
        SHAPE.tip *
        t *
        halfTurn *
        angleArc(Math.sin(down) * u, -Math.sin(up) * raised, ay)
      );
    },
    cross: (y, dx, ax, ay) => {
      // A patched grid can have a horizontal offset on a straight nod.
      // That is an authored correction, not part of the head's turn.
      if (ax === 0 || ay === 0) return 0;
      const row = Math.max(chinY, y) - pivotY;
      // Looking up, shorten the sideways swing as the far cheek
      // foreshortens. Otherwise it shears the cells under the far eye.
      const lift = -0.75 * cos * cos * Math.sin(up);
      return (
        dx * angleArc(Math.cos(down) - 1, Math.cos(up) - 1, ay) +
        sin * cos * (ax / 30) * row * angleArc(0.5 * Math.sin(down), lift, ay)
      );
    },
    tipFront: tipHair,
    tipBack: (x, y) => tipHair(x, y) * cut(y),
    tipSkin: (x, y) => 1 + (tipHair(x, y) - 1) * under(y),
  };
}
