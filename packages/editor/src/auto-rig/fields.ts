/**
 * The head's motion as one displacement field per family, read off the
 * profile (`profile.ts`). A turn is parallax: the plate translates,
 * each feature leads it by its own amount (and the eyes foreshorten about
 * their own centres), the front hair rides it, the back hair follows it a
 * little, and the base of the neck stays on the torso. A nod curves the jaw
 * and eyes by depth. The change in eye spacing and the narrowing of
 * the mouth grow with the square of the turn through the front view.
 */

import type { IkiMesh } from "@ikijs/format";
import { angleArc } from "./grid";
import type { Family } from "./roles";
import {
  clamp,
  cx,
  cy,
  DEG,
  meshPoints,
  smoothstep,
  triangleAt,
  type Box,
} from "./layout";
import { outerEdge, runReach, type Crown, type HeadFrame } from "./head";
import { NOD, TURN } from "./profile";
import {
  PROJECTED_EAR_NEAR,
  PROJECTED_NECK,
  type HeadNod,
  type Projection,
} from "./projection";

export type Field = (
  x: number,
  y: number,
  ax: number,
  ay: number,
) => [number, number];

type Side = { far: number; near: number };
type Nod = { up: number; down: number };

/** Everything the fields need, in px (turn amounts along the turn at ±30). */
export interface TurnModel {
  frame: HeadFrame;
  /** The plate's translation, and the chin's lead over it. */
  face: number;
  chinLead: number;
  /** The plate's width at full turn, eye/cheek rows and jaw. */
  widthUpper: number;
  widthJaw: number;
  eye: Side;
  /** Each eye's width at full turn (far, near). */
  eyeScale: Side;
  brow: Side;
  /** Each brow's width at full turn (far, near). */
  browScale: Side;
  nose: number;
  mouth: number;
  mouthWidth: number;
  /** Solved turn as a share of the profile's, for feature tilts. */
  tilt: number;
  hairFront: number;
  /** The front hair over the far eye: at least as far as that eye's outer
   *  corner goes, so the lock over it keeps it no deeper than drawn. */
  hairFar: number;
  /** The front hair's outer edge — the head's outline where it draws it. */
  hairOuter: number;
  hairBack: number;
  /** The front hair's share of its ride over the back hair's turn that its
   *  top row keeps (the plan's `hair.crown`). */
  hairCrown: number;
  /** The share of the crown surface's turn above the eyes (the plan's
   *  `hair.surface`); 0 leaves the hair's turn as it is without a surface. */
  hairSurface: number;
  /** The ellipse the front hair's outline draws, where it draws one. */
  crown?: Crown;
  /** The turn as a projected rotation (the plan's `turn.angle`), where it is
   *  raised: the plate and the hair move by it instead of by the plate's
   *  widths and the hair's numbers above; the features' numbers are its. */
  projection?: Projection;
  /** The nod as a projected rotation (the plan's `nod.angle`), where it is
   *  raised: every part of the head nods by it instead of by the profile. */
  nod?: HeadNod;
  /** The back hair's mesh vertex rows, model y, top to bottom. */
  hairBackRows?: number[];
  /** The hair layers' width at full turn, about the axis (the silhouette). */
  shellScale: number;
  /** The far ear's outer edge's share of the plate's slide. */
  earFar: number;
  /** The far ear's width at full turn, about its outer edge. */
  earFarScale: number;
  /** Landmarks: each eye white's, lash's, brow's and side lock's box, the
   *  nose's landmark and bridge top, the mouth anchor (`mouth.ts`): the closed
   *  drawing's centre, or the lip set's seam. */
  boxes: Partial<
    Record<
      | "eye_L"
      | "eye_R"
      | "iris_L"
      | "iris_R"
      | "brow_L"
      | "brow_R"
      | "hair_side_L"
      | "hair_side_R"
      | "lash_L"
      | "lash_R",
      Box
    >
  >;
  noseAt?: { x: number; y: number };
  noseTopY?: number;
  mouthAt: { x: number; y: number };
  /** The front hair's top edge, model y. */
  hairTop: number;
  /** The front hair's mesh grid. The render interpolates linearly between
   *  its vertices, so its outer edge's ride is bounded per vertex row. */
  hairFrontGrid?: HairFrontGrid;
}

/** The front hair's mesh grid, model coords: its vertex columns left to
 *  right (even columns plus those where its follow bends), and its vertex
 *  rows top to bottom (even rows, plus those the cap's ramp needs). */
export interface HairFrontGrid {
  xs: number[];
  ys: number[];
}

/** The nose's tip swings to the far side about its bridge top by this much
 *  at a full turn: it stands further proud than its bridge. */
export const NOSE_TILT_DEG = 6;

/** Screen-down hh at ±30 → model dy (y up), px. */
function nodDy(v: Nod, ay: number, hh: number): number {
  const up = Math.max(0, ay) / 30;
  const down = Math.max(0, -ay) / 30;
  return -(up * v.up + down * v.down) * hh;
}

/** Rotate (px, py) about (ox, oy) by `a` radians, CCW; the displacement. */
function spin(
  x: number,
  y: number,
  ox: number,
  oy: number,
  a: number,
): [number, number] {
  if (a === 0) return [0, 0];
  const px = x - ox;
  const py = y - oy;
  return [
    px * Math.cos(a) - py * Math.sin(a) - px,
    px * Math.sin(a) + py * Math.cos(a) - py,
  ];
}

/**
 * The head's own plate: a translation, the chin leading it, its width as
 * the profile and the fit give it — and, above the eyes and the ears, its far
 * side held back where the front hair over its outline turns less than it
 * does (`foreheadHold`), so the forehead never comes out from under the
 * bangs. (A projected turn moves the forehead with them itself.)
 */
export function faceField(m: TurnModel): Field {
  const plate = plateField(m);
  if (m.projection !== undefined) return plate;
  const floor = foreheadFloor(m);
  // Built on the first point above the floor: the turn solve reads the plate
  // on the eyes' rows and below, where it holds nothing.
  let hold: ForeheadHold | null | undefined;
  return (x, y, ax, ay) => {
    const d = plate(x, y, ax, ay);
    if (ax === 0 || y <= floor) return d;
    if (hold === undefined) hold = foreheadHold(m, floor) ?? null;
    if (hold === null) return d;
    const s = Math.sign(ax);
    return [d[0] - (s * Math.abs(ax) * hold(x, y, s)) / 30, d[1]];
  };
}

/** The plate without its forehead's hold. */
function plateField(m: TurnModel): Field {
  const f = m.frame;
  return (x, y, ax, ay) => {
    const s = Math.sign(ax);
    const a = Math.abs(ax) / 30;
    // Spread the turn over the lower cheek so it does not hinge at the lip.
    const chin = smoothstep(f.cheekY, f.chinY, y);
    const width =
      m.widthUpper +
      (m.widthJaw - m.widthUpper) * smoothstep(f.cheekY, f.jawY, y);
    // Without hair the plate is the silhouette, and the silhouette's own
    // width change is its.
    const shell = f.hairShell ? 0 : m.shellScale - 1;
    const dx =
      m.projection === undefined
        ? s * a * (m.face + m.chinLead * chin) +
          a * (width - 1 + shell) * (x - f.axisX)
        : s * a * m.projection.skin(x, y, s) + a * shell * (x - f.axisX);
    // The forehead follows both coordinates of the bangs. If only x
    // follows, the falling far arc uncovers a strip of skin at the crown.
    const roll = m.projection?.shape.bangs ? a * m.projection.roll(x, y, s) : 0;
    if (m.nod !== undefined) return [dx, roll + m.nod.skin(x, y, ay)];
    // Ease flat at the temples so the ears stay with their roots without
    // shearing the rim. Blend the weight with its square on the way up
    // to keep the lag at the ears and some taper near the chin.
    const side = smoothstep(0, f.headMax, Math.abs(x - f.axisX));
    const lag = ay > 0 ? NOD.cheekLag.up * ((1 + side) / 2) : NOD.cheekLag.down;
    return [dx, roll + centreNod(f, y, ay) - (ay / 30) * f.hh * lag * side];
  };
}

function centreNod(f: HeadFrame, y: number, ay: number): number {
  const t = clamp((f.face.y1 - y) / Math.max(1, f.face.y1 - f.chinY), 0, 1);
  const top = nodDy(NOD.faceTop, ay, f.hh);
  return top + (nodDy(NOD.chin, ay, f.hh) - top) * t;
}

/** The head island's cell size, px: its mesh's columns and rows lie about
 *  this far apart. */
export function faceCellPx(frame: HeadFrame): number {
  return Math.min(FACE_CELL_PX, (2 * frame.wMax) / 14);
}
export const FACE_CELL_PX = 28;

/** Over how much of a gap between the front hair's edge and the plate's
 *  outline outside it, hh, the forehead's hold fades out: where the plate
 *  shows past the hair at rest its outline is the head's, and turns whole. */
const FOREHEAD_FADE = 0.04;

/** How far the far side of the plate is held back at a full turn toward s,
 *  px, at (x, y). */
type ForeheadHold = (x: number, y: number, s: number) => number;

/** The row the forehead's hold ends at, model y: the eyes' top, or the ears'
 *  where they start higher. From there down the plate turns whole — the far
 *  eye's room, the ears' roots and the features are read against it there. */
function foreheadFloor(m: TurnModel): number {
  const f = m.frame;
  const eyes = [m.boxes.eye_L, m.boxes.eye_R].filter(
    (e): e is Box => e !== undefined,
  );
  const eyeTop = eyes.length > 0 ? Math.max(...eyes.map((e) => e.y1)) : f.eyeY;
  const earTops = ([-1, 1] as const).map((s) => f.earOn(s)?.top ?? -Infinity);
  return Math.max(eyeTop, ...earTops.map((top) => top + 2));
}

/**
 * The forehead under the front hair: on a pixel row above `floor` where the
 * front hair's outer edge lies at or outside the plate's outline, the outline
 * on the far side lands no further out at a full turn than that edge does,
 * less a pixel of the cover it has at rest — the hair holds the head's
 * outline (`hairOuter`), the plate slides under it, and a cover thinner than
 * the difference would let the forehead out past the bangs. Where the plate
 * already shows past the hair at rest the hold fades out over FOREHEAD_FADE
 * hh of that gap. `undefined` without the face's and the front hair's runs,
 * or where no row asks for a hold.
 *
 * The render interpolates linearly over the head island's cells, whose rows
 * are not level from column to column. So a row's hold reaches the rows
 * within a cell of it whole, and fades evenly to nothing two cells further
 * on — rows that ask for nothing themselves are held too — and it is whole
 * from a cell inside that row's outline out; from there in it eases to
 * nothing over the span out from the eyes' outer corner, where the front
 * hair's own follow starts to ease, or over two cells, or twice the hold,
 * where that is wider, so the eased span keeps half its width — but never
 * from across the axis: a row whose outline lies within a cell of the axis
 * holds nothing, and one too near it for that span holds half of what span
 * it has, less than it asks for. A point takes the largest hold the rows
 * around it give, less toward `floor`: none there, all of it two cells above.
 */
function foreheadHold(m: TurnModel, floor: number): ForeheadHold | undefined {
  const f = m.frame;
  const top = f.face.y1;
  const count = Math.floor(top - floor);
  if (
    count <= 0 ||
    f.faceRuns(top - 0.5) === undefined ||
    f.hairRuns("hair_front", top - 0.5) === undefined
  ) {
    return undefined;
  }
  const plate = plateField(m);
  const front = hairFrontField(m);
  const surfaced = hairSurface(m) !== undefined;
  const { inner } = hairFrontBends(f, m.boxes);
  const cell = faceCellPx(f);
  const fade = FOREHEAD_FADE * f.hh;
  const sides = [-1, 1] as const;
  // Per side and pixel row under the plate's top: the hold the row asks for
  // (0: none), where it is whole from, as an offset from the axis, and the
  // span it eases over inside that.
  // With the surface raised the plate does not roll and the bangs' edge does:
  // the edge lands off its row, so each side's landed edges (x by height, the
  // rows above the plate's top too) are read where the row's height falls.
  const landed = sides.map((side) => {
    if (!surfaced) return [];
    const rows = Array.from({ length: count }, (_, i) => top - i - 0.5);
    for (let y = top + 0.5; y < m.hairTop; y += 1) rows.push(y);
    const out: [number, number][] = [];
    for (const y of rows) {
      const runs = f.hairRuns("hair_front", y);
      const hair = runs && outerEdge(runs, f.axisX, side);
      if (hair === undefined) continue;
      const at = hair - side * 0.5;
      const [dx, dy] = front(at, y, 30 * side, 0);
      out.push([y + dy, at + dx]);
    }
    return out.sort((p, q) => p[0] - q[0]);
  });
  const edgeAt = (k: number, y: number) => {
    const pts = landed[k];
    if (y <= pts[0][0]) return pts[0][1];
    for (let j = 1; j < pts.length; j++) {
      if (y <= pts[j][0]) {
        const t = (y - pts[j - 1][0]) / (pts[j][0] - pts[j - 1][0]);
        return pts[j - 1][1] + t * (pts[j][1] - pts[j - 1][1]);
      }
    }
    return pts[pts.length - 1][1];
  };
  const hold = sides.map(() => new Float64Array(count));
  const whole = sides.map(() => new Float64Array(count));
  const span = sides.map(() => new Float64Array(count));
  let any = false;
  for (let i = 0; i < count; i++) {
    const y = top - i - 0.5;
    const faceRuns = f.faceRuns(y)!;
    const hairRuns = f.hairRuns("hair_front", y)!;
    sides.forEach((side, k) => {
      const edge = outerEdge(faceRuns, f.axisX, side);
      const hair = outerEdge(hairRuns, f.axisX, side);
      if (edge === undefined || hair === undefined) return;
      const end = side * (edge - f.axisX) - cell;
      if (end <= 0) return;
      const cover = side * (hair - edge);
      const room = Math.max(0, cover);
      const goes = side * plate(edge - side * 0.5, y, 30 * side, 0)[0];
      const held = surfaced
        ? side * (edgeAt(k, y) - (hair - side * 0.5))
        : side * front(hair - side * 0.5, y, 30 * side, 0)[0];
      const need =
        clamp(1 + cover / fade, 0, 1) *
        Math.max(0, goes - held - room + Math.min(1, room));
      if (need <= 0) return;
      const over = Math.min(end, Math.max(2 * cell, end - inner, 2 * need));
      hold[k][i] = Math.min(need, over / 2);
      whole[k][i] = end;
      span[k][i] = over;
      any = true;
    });
  }
  if (!any) return undefined;
  const reach = Math.ceil(cell);
  return (x, y, s) => {
    const u = s * (x - f.axisX);
    if (s === 0 || u <= 0 || y <= floor) return 0;
    const k = s < 0 ? 0 : 1;
    const i = clamp(Math.floor(top - y), 0, count - 1);
    let h = 0;
    const j1 = Math.min(count - 1, i + 3 * reach);
    for (let j = Math.max(0, i - 3 * reach); j <= j1; j++) {
      if (hold[k][j] === 0) continue;
      const near = clamp((3 * reach - Math.abs(i - j)) / (2 * reach), 0, 1);
      const across = clamp((u - (whole[k][j] - span[k][j])) / span[k][j], 0, 1);
      h = Math.max(h, hold[k][j] * near * across);
    }
    return h * clamp((y - floor) / (2 * cell), 0, 1);
  };
}

/**
 * The ears, painted on the plate or on layers of their own (`mesh` is the
 * plate's either way): on the head, but behind the face, so they lag
 * its slide, and nod with it (under `nod.angle` their outer edges less than
 * their roots). The far one's outer edge lags most (at the
 * plan's `turn.farEar` of 0 it holds, and the head slides over the ear), and
 * the ear narrows about it (to `earFarScale` of its width at a full turn,
 * where the head leaves it room): its root follows the head a little, under
 * the cheek, but never further than the head moves on the line
 * under the ear — so where the head leaves less room, it narrows less — and
 * its tucked strip no further than the head over it, so it stays covered. The
 * turn solve keeps the head moving at least as far on that line as the
 * ear's outer edge (`farEarCovered`), so the ear never widens. The near
 * one's root — what lies inside the head's own outline, tucked under it —
 * moves as the head moves it there, and the ear eases evenly out to its own
 * lag at its widest reach: it widens a little rather than sliding out from
 * under the head, so its tucked strip never shows. `asNear` moves the ear as
 * the near one on a turn either way (`turnWarps`' `leadOf`).
 */
export function earField(
  m: TurnModel,
  mesh: IkiMesh,
  headStart: number,
  asNear = false,
): Field {
  const f = m.frame;
  const face = faceField(m);
  const rest = m.projection && meshPoints(mesh, f.face);
  return (x, y, ax, ay) => {
    const s = Math.sign(ax);
    const a = Math.abs(ax) / 30;
    const d = Math.abs(x - f.axisX);
    const ear = f.earOn(x < f.axisX ? -1 : 1);
    // An ear layer that reaches past the plate nowhere is all root: it goes
    // with the skin over it.
    if (ear === undefined) return face(x, y, ax, ay);
    const attach = ear.attachAt(y);
    const span = Math.max(1, ear.outer - attach);
    let dy = face(x, y, 0, ay)[1];
    if (m.nod !== undefined) {
      // The ear goes with the head's outline at its root, its outer edge less,
      // as the near one does on a turn.
      const root = f.axisX + Math.sign(x - f.axisX) * attach;
      const out = clamp((d - attach) / span, 0, 1);
      dy = m.nod.skin(root, y, ay) * (1 - 0.4 * out);
    }
    const far = !asNear && sideOf(m, x, s) === "far";
    if (far && m.projection !== undefined) {
      // The ear turns out of sight behind the cheek, as deep under it as the
      // head's own side goes, or as far back out as the plan asks.
      const under = (m.projection.cos - 1) * ear.outer;
      const root = earRoot(m, face, y, s);
      return [s * a * (under + m.earFar * (root - under)), dy];
    }
    if (far) {
      const rim = m.earFar * m.face;
      // How much further than the rim the root goes at a full turn: as far
      // as the ear's narrowing takes it, but no further than the head there
      // — and where the head moves less than the rim, not at all: the ear
      // never widens.
      const root = earRoot(m, face, y, s);
      const lead = Math.max(
        0,
        Math.min((1 - m.earFarScale) * span, root - rim),
      );
      let along = rim + (lead * (ear.outer - d)) / span;
      // The tucked strip, inside that line, no further than the head over
      // it: the narrowing's slope can outrun a head narrowing less there
      // (and should the head not cover the rim, this still keeps it).
      if (d < attach) along = Math.min(along, s * face(x, y, 30 * s, 0)[0]);
      return [s * a * along, dy];
    }
    if (d <= attach) {
      // The projected cheek bends between mesh columns. Its tucked strip
      // follows the triangle drawn over it, including at a coarse resolution.
      const weights =
        ax && rest && triangleAt(rest, mesh.indices, x, y, headStart);
      const dx = weights
        ? weights.reduce(
            (sum, [i, w]) => sum + w * face(...rest![i], ax, 0)[0],
            0,
          )
        : face(x, y, ax, 0)[0];
      return [dx, dy];
    }
    const root = face(f.axisX + Math.sign(x - f.axisX) * attach, y, ax, 0)[0];
    const rim =
      m.projection === undefined
        ? s * a * TURN.earNear * m.face
        : PROJECTED_EAR_NEAR * root;
    const t = Math.min(1, (d - attach) / span);
    return [root + (rim - root) * t, dy];
  };
}

/** The head's motion along a full turn toward s on the line under the ears
 *  at model y (the plate's `face` field), px. */
function earRoot(m: TurnModel, face: Field, y: number, s: number): number {
  const f = m.frame;
  return (
    s *
    face(f.axisX + s * f.earOn(s < 0 ? -1 : 1)!.attachAt(y), y, 30 * s, 0)[0]
  );
}

/**
 * Whether the head covers the far ear's slide: on every row of the ear
 * islands (the band and the 2 px they run past it either way), the head
 * moves at least as far along a full turn, either way, on the line under the
 * ear as the far ear's outer edge does (`earFar` of the plate's slide).
 * True without ear islands.
 */
export function farEarCovered(m: TurnModel): boolean {
  // A projected turn takes the far ear in under the cheek.
  if (m.projection !== undefined) return true;
  const face = faceField(m);
  const rim = m.earFar * m.face;
  for (const s of [-1, 1] as const) {
    const ear = m.frame.earOn(s);
    if (ear === undefined) continue;
    const y0 = ear.bottom - 2;
    const y1 = ear.top + 2;
    const n = Math.max(1, Math.ceil(y1 - y0));
    for (let i = 0; i <= n; i++) {
      if (earRoot(m, face, y0 + ((y1 - y0) * i) / n, s) < rim) return false;
    }
  }
  return true;
}

/** How far the chin slides at a full turn, px. */
export function chinSlide(m: TurnModel): number {
  const f = m.frame;
  return Math.abs(faceField(m)(f.axisX, f.chinY, 30, 0)[0]);
}

/** How far the shade under the chin may slide across the neck, as a share of
 *  the neck's half-width: its outline stays put, and the drawing between them
 *  keeps more than half its width. */
const NECK_SHADE_MAX = 0.45;
/** How far down from the chin's cut the shade still slides whole, as a share
 *  of the neck below it. */
const NECK_SHADE_FULL = 0.2;

/**
 * A projected turn carries each hidden row sideways as a whole. Parallax
 * moves the shade inside the neck's outline. On a nod the chin simply
 * covers or uncovers the paint.
 */
export function neckField(m: TurnModel): Field {
  const f = m.frame;
  const nk = f.neck;
  if (nk === undefined) return () => [0, 0];
  if (m.projection) {
    const lean = (PROJECTED_NECK * m.face) / f.hh;
    return (_, y, ax) => [Math.max(0, y - nk.topY) * lean * (ax / 30), 0];
  }
  const face = faceField(m);
  const full = chinSlide(m);
  // By row only: from a little under the chin up it slides whole, fading to
  // nothing at the neck's base — the jaw's V and the neck's rows under it
  // make narrow cells, which a weight changing across them would fold.
  const bottom = f.face.y0;
  const tip = f.cutAt(f.axisX);
  // A cut can run right to the crop's bottom. With only a sliver of
  // shaded neck left, a full sideways slide folds it over its pinned base.
  const room = Math.min(NECK_SHADE_MAX * nk.waist, Math.max(0, tip - bottom));
  const share = Math.min(1, room / Math.max(1e-6, full));
  const top = tip - NECK_SHADE_FULL * (tip - bottom);
  return (x, y, ax) => {
    const wy = Math.min(
      1,
      Math.max(0, (y - bottom) / Math.max(1, top - bottom)),
    );
    const wx = Math.max(0, 1 - Math.abs(x - f.axisX) / nk.waist);
    return [share * face(f.axisX, f.chinY, ax, 0)[0] * wx * wy, 0];
  };
}

function sideOf(m: TurnModel, x: number, s: number): "far" | "near" {
  return s * (x - m.frame.axisX) > 0 ? "far" : "near";
}

/** The outer corner sits further back than the inner one. On a diagonal
 *  the far eye falls further behind, the near one less. Measure both the
 *  eye and its brow from the eye centre so they keep their separation. */
function eyeLag(m: TurnModel, xe: number, x: number, ax: number, ay: number) {
  const f = m.frame;
  const radius = Math.max(1, f.headMax);
  const u = clamp((x - f.axisX) / radius, -1, 1);
  const centre = clamp((xe - f.axisX) / radius, -1, 1);
  const turn = (ax / 30) * Math.min(1, m.tilt);
  return (
    (ay / 30) *
    f.hh *
    (NOD.eyeCurve * (u * u - centre * centre) + NOD.eyeTurnLag * turn * u)
  );
}

function eyeField(m: TurnModel, box: Box): Field {
  const xe = cx(box);
  const ye = cy(box);
  const hh = m.frame.hh;
  const left = sideOf(m, xe, -1);
  const right = sideOf(m, xe, 1);
  return (x, y, ax, ay) => {
    const dx = angleArc(
      -m.eye[left] + (m.eyeScale[left] - 1) * (x - xe),
      m.eye[right] + (m.eyeScale[right] - 1) * (x - xe),
      ax,
    );
    if (m.nod !== undefined) {
      const at = m.nod.point(ye, m.nod.depth(xe, x), ay);
      return [dx, at + (m.nod.eyeHeight(ay) - 1) * (y - ye)];
    }
    const up = Math.max(0, ay) / 30;
    const down = Math.max(0, -ay) / 30;
    const squash =
      up * (NOD.eyeHeight.up - 1) + down * (NOD.eyeHeight.down - 1);
    return [
      dx,
      nodDy(NOD.eye, ay, hh) - eyeLag(m, xe, x, ax, ay) + squash * (y - ye),
    ];
  };
}

/** Keep the mark centred on the skin. The cheek's steep fall back towards
 *  the jaw would stretch it across the near cheek and stand the far one on
 *  end. Give it the eye's foreshortening and the local slant of a feature. */
export function blushField(m: TurnModel, box: Box): Field {
  const face = faceField(m);
  const { nod } = m;
  if (!nod) return face;
  const x0 = cx(box);
  const y0 = cy(box);
  return (x, y, ax, ay) => {
    const [dx, dy] = face(x0, y0, ax, ay);
    const scale = m.eyeScale[sideOf(m, x0, ax)];
    const tilt =
      nod.point(y, nod.depth(x0, x), ay) - nod.point(y0, nod.depth(x0, x0), ay);
    return [dx + (Math.abs(ax) / 30) * (scale - 1) * (x - x0), dy + tilt];
  };
}

function browField(m: TurnModel, box: Box, eye: Box): Field {
  const xe = cx(eye);
  const xb = cx(box);
  const left = sideOf(m, xb, -1);
  const right = sideOf(m, xb, 1);
  return (x, y, ax, ay) => [
    angleArc(
      -m.brow[left] + (m.browScale[left] - 1) * (x - xb),
      m.brow[right] + (m.browScale[right] - 1) * (x - xb),
      ax,
    ),
    m.nod?.point(y, m.nod.depth(xb, x), ay) ??
      nodDy(NOD.brow, ay, m.frame.hh) - eyeLag(m, xe, x, ax, ay),
  ];
}

function noseField(m: TurnModel): Field {
  const at = m.noseAt!;
  const top = m.noseTopY ?? at.y;
  return (x, y, ax, ay) => {
    const s = Math.sign(ax);
    const a = Math.abs(ax) / 30;
    // The tip swings toward the far side: a CCW turn of a point below the
    // bridge top moves it toward +x.
    const [tx, ty] = spin(
      x,
      y,
      at.x,
      top,
      s * a * m.tilt * NOSE_TILT_DEG * DEG,
    );
    const nod =
      m.nod?.point(y, m.nod.nose, ay) ?? nodDy(NOD.nose, ay, m.frame.hh);
    return [s * a * m.nose + tx, nod + ty];
  };
}

function mouthField(m: TurnModel): Field {
  const c = m.mouthAt;
  return (x, y, ax, ay) => {
    const s = Math.sign(ax);
    const a = Math.abs(ax) / 30;
    // Narrower about its centre, then the far corner up: a CCW turn lifts
    // the +x corner, which is the far one turning toward +x.
    const wx = c.x + (x - c.x) * (1 + a * a * (m.mouthWidth - 1));
    const [tx, ty] = spin(
      wx,
      y,
      c.x,
      c.y,
      s * a * m.tilt * TURN.mouthTiltDeg * DEG,
    );
    const nod =
      m.nod?.point(y, m.nod.mouth, ay) ?? nodDy(NOD.mouth, ay, m.frame.hh);
    return [s * a * m.mouth + wx - x + tx, nod + ty];
  };
}

/** Lift over the shell's nod at −30, px. The nape turns up as the face tips
 *  down. Below the chin the ends hang from it, so a long lock keeps its length.
 *  Hair the canvas's bottom edge cuts off has no end in view to keep: there the
 *  lift eases down to the shell's drop, which it cancels at that edge, so the
 *  cut holds still on the frame instead of rising off it and baring the ground. */
function napeLift(f: HeadFrame, y: number): number {
  const lift = NOD.hairBack.down * f.hh * smoothstep(f.cheekY, f.chinY, y);
  const bottom = -f.canvasH / 2;
  if (!f.backHairCut) return 2 * lift;
  // A chin on the bottom edge leaves no band to ease over: only the edge's
  // own row takes the shell's drop alone.
  const ease =
    f.chinY > bottom ? smoothstep(bottom, f.chinY, y) : y > bottom ? 1 : 0;
  return lift * (1 + ease);
}

/** The depth of the bangs on a downward nod. Project the arc from the
 *  crown to the painted fringe onto the screen. The parting comes round
 *  with the strands, leaving little change in length near their tips. */
function hairNod(m: TurnModel, role: "hair_front" | "hair_back") {
  const f = m.frame;
  const eyes = [m.boxes.eye_L, m.boxes.eye_R].filter(
    (e): e is Box => e !== undefined,
  );
  const { inner, left, right } = hairFrontBends(f, m.boxes);
  const eyeY =
    eyes.length > 0
      ? eyes.reduce((t, e) => t + cy(e), 0) / eyes.length
      : f.eyeY;
  const eyeH =
    eyes.length > 0
      ? eyes.reduce((t, e) => t + (e.y1 - e.y0), 0) / eyes.length
      : 1;
  // The top of the eye drops a little further as the eye foreshortens.
  const lashDrop = NOD.eye.down * f.hh + ((1 - NOD.eyeHeight.down) * eyeH) / 2;
  const eyeCentre = Math.min(
    inner,
    ...eyes.map((e) => Math.abs(cx(e) - f.axisX)),
  );
  // The parting rolls fully between the inner corners of the eyes.
  const bridge = Math.min(
    inner,
    Math.max(1, ...eyes.map((e) => Math.max(f.axisX - e.x1, e.x0 - f.axisX))),
  );
  const span = gradeSpan(m);
  const fringe = fringeRow(m, span.end);
  // Only start the arc above the bangs when a continuous patch of back
  // hair covers the parting. Otherwise the bangs draw the outline.
  const runs = f.hairRuns("hair_back", m.hairTop - 0.5);
  const backed = runs && runReach(runs, f.axisX, 1);
  const top =
    backed && Math.min(backed.inward, backed.outward) >= bridge
      ? Math.max(m.hairTop, m.hairBackRows?.[0] ?? m.hairTop)
      : m.hairTop;
  const rows = role === "hair_back" ? m.hairBackRows : m.hairFrontGrid?.ys;
  const step = rows ? Math.min(top - fringe, rows[0] - rows[1]) : 0;
  const lead = lashDrop - NOD.hairBack.down * f.hh;
  const project = (y: number) => {
    const h = clamp((y - fringe) / (top - fringe), 0, 1);
    return lead * Math.sqrt(1 - h * h);
  };
  // A column can draw the silhouette well below the top of the crop.
  // Continue the first cell's slope through its transparent vertices so
  // interpolation leaves that painted edge on the shell.
  const slope = step > 0 ? project(top - step) / step : 0;
  const measured = f.hairRuns(role, top) !== undefined;
  // A pixel column's top edge: the first row down from the top that the back
  // hair (or the front hair's own paint) covers above the fringe, if any.
  const tops = new Map<number, number | undefined>();
  const columnTop = (px: number) => {
    if (tops.has(px)) return tops.get(px);
    let edge: number | undefined;
    for (let e = top; e > fringe; e--) {
      const back = f.hairRuns("hair_back", e - 0.5);
      const own = role === "hair_front" ? f.hairRuns(role, e - 0.5)! : [];
      if ((back && paints(back, px)) || paints(own, px)) {
        edge = e;
        break;
      }
    }
    tops.set(px, edge);
    return edge;
  };
  // A bare bangs vertex moves the cells beside it, so it takes the edge of the
  // nearest painted column in them: the paint's last column then stays on
  // the shell. Anywhere else a point reads its own column. With no paint the
  // arc is nil.
  const xs = role === "hair_front" ? m.hairFrontGrid?.xs : undefined;
  // Mesh vertices are rounded against the crop's width.
  const tol = xs ? (xs.at(-1)! - xs[0]) * 1e-5 : 0;
  const half = f.canvasW / 2;
  const column = (x: number) => Math.floor(x + half) - half;
  const edges = new Map<number, number | undefined>();
  const cellEdge = (x: number) => {
    if (edges.has(x)) return edges.get(x);
    let edge = columnTop(column(x));
    const c =
      edge === undefined
        ? (xs?.findIndex((v) => Math.abs(v - x) <= tol) ?? -1)
        : -1;
    let near = Infinity;
    for (const n of c < 0 ? [] : [c - 1, c + 1]) {
      if (n < 0 || n >= xs!.length) continue;
      const dir = Math.sign(xs![n] - x);
      for (
        let px = column(x);
        Math.abs(px - x) < Math.min(near, Math.abs(xs![n] - x));
        px += dir
      ) {
        const e = columnTop(px);
        if (e === undefined) continue;
        near = Math.abs(px - x);
        edge = e;
        break;
      }
    }
    edges.set(x, edge);
    return edge;
  };
  const arc = (x: number, y: number) => {
    if (m.hairTop <= fringe || step <= 0) return 0;
    if (!measured) return role === "hair_front" ? project(y) : 0;
    const edge = cellEdge(x);
    if (edge === undefined) return 0;
    return Math.min(project(y), slope * Math.max(-step, edge - y));
  };
  return {
    inner,
    left,
    right,
    eyeY,
    eyeH,
    eyeCentre,
    bridge,
    lashDrop,
    span,
    fringe,
    arc,
    lead,
  };
}

function hairBackField(m: TurnModel): Field {
  const f = m.frame;
  const surface = hairSurface(m);
  const { inner, bridge, eyeY, eyeH, fringe, arc, lead } = hairNod(
    m,
    "hair_back",
  );
  const rows = m.hairBackRows;
  // Blend between vertex rows so the root takes the arc and the cell
  // across the eyes keeps the shell's nod.
  const end = rows?.filter((y) => y >= eyeY).at(-1) ?? eyeY;
  // The arc comes off between those rows. A row dropping further than the
  // band is tall would pass the row under it and turn the mesh inside out (a
  // short fringe leaves a band of one row or none), so the band is at least
  // twice the arc's drop: the parting keeps its roll, spread over more rows.
  const start = Math.max(
    rows?.find((y) => y <= Math.max(fringe, m.hairTop - eyeH)) ?? end,
    end + 2 * lead,
  );
  const parting = (x: number, y: number) => {
    const u = Math.abs(x - f.axisX);
    if (u >= inner || y <= end) return 0;
    return (
      arc(x, y) * (1 - smoothstep(bridge, inner, u)) * smoothstep(end, start, y)
    );
  };
  return (x, y, ax, ay) => {
    const s = Math.sign(ax);
    const a = Math.abs(ax) / 30;
    const turned = m.projection?.back(x, y, s) ?? m.hairBack;
    const dx = s * a * turned + a * (m.shellScale - 1) * (x - f.axisX);
    const dy =
      m.nod?.back(x, y, ay) ??
      nodDy(NOD.hairBack, ay, f.hh) +
        (ay < 0 ? (ay / 30) * (parting(x, y) - napeLift(f, y)) : 0);
    if (m.projection) return [dx, dy + a * m.projection.roll(x, y, s)];
    return surface === undefined ? [dx, dy] : surface.roll(x, y, dx, dy, ax);
  };
}

/**
 * Where the front hair's follow bends, as offsets from the axis: it rides the
 * face whole out to the eyes' outer corners (`inner`), then eases evenly to
 * the outline's own follow at the outline on each side (`left`, `right`) —
 * spread over all of that width, since on the far side the lock is squeezed
 * by as much as the face out-turns the outline. The hair's mesh has columns
 * here, so it carries the bends exactly.
 */
export function hairFrontBends(
  frame: HeadFrame,
  boxes: TurnModel["boxes"],
): { inner: number; left: number; right: number } {
  const f = frame;
  const eyes = [boxes.eye_L, boxes.eye_R].filter(
    (e): e is Box => e !== undefined,
  );
  const inner = Math.max(
    1,
    Math.min(
      f.paintedHalfAt(f.eyeY),
      ...eyes.map((e) => Math.max(f.axisX - e.x0, e.x1 - f.axisX)),
    ),
  );
  return {
    inner,
    left: Math.max(inner + 1, f.axisX - f.shellLeft),
    right: Math.max(inner + 1, f.shellRight - f.axisX),
  };
}

/** The share of the front hair's turn that goes to the back hair's own turn
 *  on a row at model y `y`: 1 on the hair's top row `top`, 0 on the end row
 *  `end` and every row under it, even between. A span with no length (`end`
 *  at or above `top`) is ungraded. */
export function hairGradeWeight(top: number, end: number, y: number): number {
  if (end >= top) return 0;
  return Math.min(1, Math.max(0, (y - end) / (top - end)));
}

/** The crown grade's rows, model y: the hair's top, its end row (the lowest
 *  vertex row at or above the higher eye's top and the irises' top, the hair's
 *  last row where it ends higher; none above them leaves the turn ungraded),
 *  and the mesh's rounding of a row. The mesh stores each row's coordinate
 *  rounded to 1e-5 of its height, so the y a vertex row is called with can
 *  lie that far off the row it is: a row takes its own weight, not a hair's
 *  breadth of a neighbour's. */
function gradeSpan(m: TurnModel): { top: number; end: number; tol: number } {
  const eyes = [m.boxes.eye_L, m.boxes.eye_R].filter(
    (e): e is Box => e !== undefined,
  );
  // The higher eye's own top (the grade's blend averages the two).
  const highEyeTop =
    eyes.length > 0 ? Math.max(...eyes.map((e) => e.y1)) : m.frame.eyeY + 0.5;
  const irisTop = Math.max(
    ...[m.boxes.iris_L, m.boxes.iris_R].map((b) => b?.y1 ?? -Infinity),
  );
  return {
    top: m.hairTop,
    end:
      m.hairFrontGrid?.ys
        .filter((y) => y >= Math.max(highEyeTop, irisTop))
        .at(-1) ?? m.hairTop,
    tol: m.hairFrontGrid
      ? (m.hairFrontGrid.ys[0] - m.hairFrontGrid.ys.at(-1)!) * 1e-5
      : 0,
  };
}

/** The hair's crown as one surface: the ellipse the front hair's outline
 *  draws (`Crown`), a weight that grows from the start row up to the hair's
 *  top, the front hair's depth on it, and the roll that turns both hair
 *  layers about it. */
interface Surface {
  /** The surface's share at rest model y: 0 at and below the start row. */
  weight: (y: number) => number;
  /** The front hair's depth at rest (x, y): 1 on the axis at the centre row,
   *  0 on and outside the ellipse. */
  depth: (x: number, y: number) => number;
  /** Where the roll puts a hair point at rest (x, y) that today's turn
   *  displaces by (dx, dy), as the displacement from (x, y). */
  roll: (
    x: number,
    y: number,
    dx: number,
    dy: number,
    ax: number,
  ) => [number, number];
}

/**
 * The surface, where the plan raises it and it has something to turn: a
 * crown, and a start row under the front hair's top. The start row is the
 * lowest back-hair vertex row at or above the grade's end row (that end row
 * itself with none, or without a back hair), so every vertex at or below it,
 * of either mesh, keeps its keyform.
 */
function hairSurface(m: TurnModel): Surface | undefined {
  const crown = m.crown;
  if (m.hairSurface <= 0 || crown === undefined || m.projection !== undefined)
    return undefined;
  const { top, end, tol } = gradeSpan(m);
  const below = (m.hairBackRows ?? []).filter((y) => y >= end - tol);
  const start = below.length > 0 ? Math.min(...below) : end;
  if (start >= top - tol) return undefined;
  const { axisX } = m.frame;
  const { rx, ry } = crown;
  const weight = (y: number) =>
    y - start <= tol ? 0 : m.hairSurface * smoothstep(start, top, y);
  return {
    weight,
    depth: (x, y) => {
      const h = Math.max(0, y - crown.cy);
      return clamp(1 - ((x - axisX) / rx) ** 2 - (h / ry) ** 2, 0, 1);
    },
    roll: (x, y, dx, dy, ax) => {
      const w = weight(y);
      if (w === 0 || ax === 0) return [dx, dy];
      // About the crown's centre, carried by the back hair's turn, by the
      // rotation that maps the ellipse onto itself: a point at its apex
      // travels rx × sin(angle) along the turn.
      const angle = (ax / 30) * w * ((m.hairFront - m.hairBack) / rx);
      const sin = Math.sin(angle);
      const cos = Math.cos(angle);
      const ox = axisX + (ax / 30) * m.hairBack;
      const px = x + dx - ox;
      const py = y + dy - crown.cy;
      // Under the centre row the point turns as one on it.
      const up = Math.max(0, py);
      return [
        ox + px * cos + (rx / ry) * up * sin - x,
        crown.cy + (-ry / rx) * px * sin + up * cos + (py - up) - y,
      ];
    },
  };
}

/** Whether turning the crown also moves its points vertically. */
export function hairSurfaced(m: TurnModel): boolean {
  return m.projection !== undefined || hairSurface(m) !== undefined;
}

/**
 * The front hair: over the face its bangs and the inner parts of its side
 * locks ride the face (and over the far eye, as far as that eye's corner
 * goes); out at the head's outline its outer edge follows only as far as
 * `hairOuter`, never less than the back hair's own turn — the outline is
 * the head's shell, and turns as it does —
 * the lock easing between. On a row where the back hair paints behind that
 * edge at every turn and nod angle, the edge rides further, up to the face's
 * follow, and on its cap less — the cap's blend easing out over the rows
 * below it to the eyes' top — so that the turn never carries the edge
 * further outside the back hair painted behind it than the nod alone does
 * (`outerRide`). Its crown, above the face plate's top, turns as the cap's
 * top row (the first vertex row at or below the plate's top) does at its
 * column, and then the whole of it, crown and cap, is graded: on the turn
 * each row blends once more toward the back hair's own turn, by
 * `1 − hairCrown` (the plan's `hair.crown`) times `hairGradeWeight` of its height, 1 on the hair's top
 * row and 0 on the end row (the lowest vertex row at or above the higher eye's
 * top and the irises' top) and every row under it. The hair's top keeps
 * `hairCrown` of its ride over the back hair's turn, the bangs from the eyes
 * down keep the whole of it, and the ride eases evenly between, so the front
 * hair does not slide as one sheet with the face. A blend toward the back
 * hair's motion moves an edge toward a point that lies in every interval, so
 * the cap's bound holds. On a downward nod the parting and fringe follow
 * the arc of the head. The outer locks keep the forehead's nod.
 */
function hairFrontField(m: TurnModel): Field {
  const f = m.frame;
  // The rows the far eye's own lead reaches: its box, easing out over one
  // eye height above and below (the lock bends there, not over its length).
  const nod = hairNod(m, "hair_front");
  const { inner, left, right, eyeY, eyeH, eyeCentre, fringe, arc, span } = nod;
  const radius = Math.max(inner, (f.face.x1 - f.face.x0) / 2);
  const arcWeight = (x: number, y: number) => {
    const u = Math.abs(x - f.axisX);
    const tip = 1 - smoothstep(eyeCentre, inner, u);
    const crown = 1 - smoothstep(inner, radius, u);
    return tip + (crown - tip) * smoothstep(eyeY, fringe + eyeH, y);
  };
  const { top: gradeTop, end: gradeEnd, tol: rowTol } = span;
  const surface = hairSurface(m);
  const gradeAt = (y: number) =>
    hairGradeWeight(
      gradeTop,
      gradeEnd,
      Math.abs(y - gradeEnd) <= rowTol
        ? gradeEnd
        : Math.abs(y - gradeTop) <= rowTol
          ? gradeTop
          : y,
    );
  const dyAt = (x: number, y: number, ay: number) => {
    const ry = nodDy(NOD.hairFront, ay, f.hh);
    const by = nodDy(NOD.hairFrontTop, ay, f.hh);
    // The sides follow the shell at the crown and the forehead below.
    const share =
      ay < 0 ? Math.min(crownBlend(m, y), 1 - gradeAt(y)) : crownBlend(m, y);
    let dy = by + share * (ry - by);
    if (ay < 0 && gradeTop > fringe) {
      const weight = arcWeight(x, y);
      if (weight > 0) dy += weight * (by + (ay / 30) * arc(x, y) - dy);
    }
    return dy;
  };
  const projection = m.projection;
  if (projection !== undefined) {
    return (x, y, ax, ay) => {
      const s = Math.sign(ax);
      const a = Math.abs(ax) / 30;
      return [
        s * a * projection.front(x, y, s) +
          a * (m.shellScale - 1) * (x - f.axisX),
        (m.nod?.front(x, y, ay) ?? dyAt(x, y, ay)) +
          a * projection.roll(x, y, s),
      ];
    };
  }
  // The cap's top row: the first vertex row at or below the plate's top,
  // which every crown row turns as.
  const capTop = m.hairFrontGrid?.ys.find((y) => y <= f.face.y1) ?? f.face.y1;
  // Turning toward s: from the near side's follow to the far eye's across
  // the face (on the eye's rows) ...
  const coreAt = (x: number, y: number, s: number) => {
    const u = s * (x - f.axisX);
    const across = Math.min(1, Math.max(0, (u + inner) / (2 * inner)));
    const band = 1 - smoothstep(eyeH / 2, 1.5 * eyeH, Math.abs(y - eyeY));
    return m.hairFront + (m.hairFar - m.hairFront) * across * band;
  };
  // ... then out to the outline's.
  const followAt = (x: number, y: number, s: number) => {
    const core = coreAt(x, y, s);
    const out = Math.min(
      1,
      Math.max(
        0,
        (Math.abs(x - f.axisX) - inner) /
          ((x < f.axisX ? left : right) - inner),
      ),
    );
    return core + (m.hairOuter - core) * out;
  };
  // The cap: the rows above the eyes and off the far eye's band, its blend
  // easing out down to the eyes' top, where the far eye's lead is whole.
  const ride = outerRide(m, nod, coreAt, followAt, arcWeight);
  const followOf = (x: number, y: number, s: number) =>
    followAt(x, y, s) + (ride === undefined ? 0 : ride.lift(x, y, s));
  // The back hair's own motion, as a drift against the turn (negative: it
  // follows the head).
  const drift = -m.hairBack;
  // On the cap the follow gives up its local cut, then blends toward the
  // back hair's own motion (a follow of −drift).
  const boundOf = (x: number, y: number, s: number) => {
    if (ride === undefined) return followOf(x, y, s);
    const b = ride.blend(x, y, s);
    return (1 - b) * (followOf(x, y, s) + ride.cut(x, y, s)) - b * drift;
  };
  return (x, y, ax, ay) => {
    const s = Math.sign(ax);
    const a = Math.abs(ax) / 30;
    const bound = boundOf(x, Math.min(y, capTop), s);
    const toBack = (1 - m.hairCrown) * gradeAt(y);
    // The ride's share over the back hair's turn: the grade's, blended toward
    // the dome's depth by the surface's weight.
    const w = surface?.weight(y) ?? 0;
    const ride =
      w === 0 ? undefined : (1 - w) * (1 - toBack) + w * surface!.depth(x, y);
    const dx =
      ride === undefined
        ? s * a * (bound + (m.hairBack - bound) * toBack) +
          a * (m.shellScale - 1) * (x - f.axisX)
        : s * a * (m.hairBack + (bound - m.hairBack) * ride) +
          a * (m.shellScale - 1) * (x - f.axisX);
    const dy = dyAt(x, y, ay);
    return surface === undefined ? [dx, dy] : surface.roll(x, y, dx, dy, ax);
  };
}

/** How far down a side lock blends from the bangs' motion to the face's,
 *  hh, from where it leaves the bangs: long enough that the lock leans over
 *  it rather than kinking at the bangs' edge, short enough that most of its
 *  length moves as the face beside it. */
const SIDE_ROOT_BLEND = 0.2;

/**
 * A side lock's root band: `rootEnd`, model y, the first pixel row's top,
 * going down from the lock's top, on which any of its opaque runs lies
 * outside the front hair's — where it first shows under the bangs (its
 * bottom if it never does); without both layers' runs, a quarter of the way
 * down its box. `weight(y)` is the face's share of its motion at model y:
 * none at and above `rootEnd`, all of it at and below `end`.
 */
export function sideRootBlend(
  f: HeadFrame,
  role: "hair_side_L" | "hair_side_R",
  box: Box,
  projected = false,
): { rootEnd: number; end: number; weight: (y: number) => number } {
  let rootEnd = box.y1 - (box.y1 - box.y0) / 4;
  if (
    f.hairRuns(role, box.y1 - 0.5) !== undefined &&
    f.hairRuns("hair_front", box.y1 - 0.5) !== undefined
  ) {
    const shows = (y: number) => {
      const lock = f.hairRuns(role, y)!;
      const front = f.hairRuns("hair_front", y)!;
      for (let k = 0; k < lock.length; k += 2) {
        for (let px = lock[k]; px < lock[k + 1]; px++) {
          if (!paints(front, px)) return true;
        }
      }
      return false;
    };
    const rows = Array.from(
      { length: Math.round(box.y1 - box.y0) },
      (_, i) => i,
    );
    const i = rows.findIndex((i) => shows(box.y1 - i - 0.5));
    rootEnd = i < 0 ? box.y0 : box.y1 - i;
  }
  // Turning a wide root round the dome moves its edges much further apart
  // than the hanging lock's. Give that shear room to die out on a diagonal.
  const length = Math.max(
    SIDE_ROOT_BLEND * f.hh,
    projected ? box.x1 - box.x0 : 0,
  );
  const end = rootEnd - length;
  return { rootEnd, end, weight: (y) => smoothstep(rootEnd, end, y) };
}

/**
 * The front side locks: a shear in y from the bangs' motion at the root to
 * the face's below it. The hidden root takes the bangs' motion. Looking
 * down, the two meshes sample the crown's arc at different intervals, so
 * the root reads the triangle it sits under. Past `sideRootBlend`'s band
 * the lock moves as the face it hangs beside does, so its width changes only
 * as the face's does. Holding the outline across x instead — the bangs'
 * follow at the head's outline easing to the face's inside it — squeezed
 * the far lock to about 0.6 of its width at ±30 and widened the near one
 * (AUTO-RIG.md, the held outline). The weight depends on y alone, so the
 * blend adds no distortion of its own: through the root and the band a row's
 * width follows the bangs' own follow across the lock's columns — on the
 * tests' side-lock fixture a row just under `rootEnd` turns about 14 px of
 * 70 narrower (far side) or wider (near side) at ±30 — fading out with the
 * weight over the band; below the band the width holds.
 */
function hairSideField(m: TurnModel): Field {
  const front = hairFrontField(m);
  const plate = faceField(m);
  // Use the centreline nod across the lock. Following the cheek's lag
  // compresses the short blend under the bangs until it folds.
  const projection = m.projection;
  const beside =
    (box?: Box): Field =>
    (x, y, ax, ay) => {
      const s = Math.sign(ax);
      return [
        projection === undefined || box === undefined
          ? plate(x, y, ax, 0)[0]
          : (ax / 30) * projection.lock(x, cx(box), y, s),
        m.nod === undefined
          ? centreNod(m.frame, y, ay)
          : // Halfway between each column's own nod, which its root under the
            // bangs has, and the lock's as one piece.
            m.nod.lock(box === undefined ? x : (x + cx(box)) / 2, y, ay),
      ];
    };
  const locks = (["hair_side_L", "hair_side_R"] as const).flatMap((role) => {
    const box = m.boxes[role];
    return box === undefined
      ? []
      : [
          {
            box,
            ...sideRootBlend(m.frame, role, box, projection !== undefined),
          },
        ];
  });
  return (x, y, ax, ay) => {
    const lock = locks.find((l) => x >= l.box.x0 && x <= l.box.x1);
    if (lock === undefined) return beside()(x, y, ax, ay);
    const t = lock.weight(y);
    const face = beside(lock.box);
    if (t === 1) return face(x, y, ax, ay);
    const [fx, dy] = front(x, y, ax, ay);
    const fy =
      (ay < 0 || m.nod !== undefined) && m.hairFrontGrid
        ? onFrontGrid(
            m.hairFrontGrid,
            x,
            y,
            (u, v) => front(u, v, ax, ay)[1],
            m.nod && m.frame.axisX,
          )
        : dy;
    if (t === 0) return [fx, fy];
    const [gx, gy] = face(x, y, ax, ay);
    return [fx * (1 - t) + gx * t, fy * (1 - t) + gy * t];
  };
}

/** The share of the bangs' own nod at model y, the rest the cap top's: all
 *  of it up to the face plate's top, none at the hair's top. */
function crownBlend(m: TurnModel, y: number): number {
  const top = m.frame.face.y1;
  return 1 - smoothstep(top, Math.max(top + 1, m.hairTop), y);
}

/** Where model y falls among the vertex rows `ys` (top to bottom), as the
 *  render interpolates between them: the row above it, `r`, and its share `t`
 *  of the way to the next. With `snap`, a vertex — whose y the mesh rounds to
 *  1e-5 of its box — reads its own row alone. */
function gridRow(
  ys: number[],
  y: number,
  snap = false,
): { r: number; t: number } {
  const n = ys.length;
  const yc = clamp(y, ys[n - 1], ys[0]);
  let r = 0;
  while (r < n - 2 && ys[r + 1] >= yc) r++;
  let v = r + (ys[r] - yc) / (ys[r] - ys[r + 1]);
  if (snap && Math.abs(v - Math.round(v)) < 1e-3) v = Math.round(v);
  r = Math.min(n - 2, Math.floor(v));
  return { r, t: v - r };
}

/** Where model x falls among the vertex columns `xs` (left to right): the
 *  cell's left column, `c`, and its share `t` of the way across it. */
function gridCol(xs: number[], x: number): { c: number; t: number } {
  let c = 0;
  while (c < xs.length - 2 && xs[c + 1] < x) c++;
  return { c, t: clamp((x - xs[c]) / (xs[c + 1] - xs[c]), 0, 1) };
}

/** Interpolate a value on the bangs' mesh. `columnMesh` splits each
 *  cell along its top-left to bottom-right diagonal, and `mirrorSplit` those
 *  left of `mirrored` along the other. */
function onFrontGrid(
  { xs, ys }: HairFrontGrid,
  x: number,
  y: number,
  at: (x: number, y: number) => number,
  mirrored = -Infinity,
): number {
  const { c, t } = gridCol(xs, x);
  const { r, t: v } = gridRow(ys, y);
  const flip = (xs[c] + xs[c + 1]) / 2 < mirrored;
  const [near, far, u] = flip ? [c + 1, c, 1 - t] : [c, c + 1, t];
  const corner = u > v ? at(xs[far], ys[r]) : at(xs[near], ys[r + 1]);
  return (
    (1 - Math.max(u, v)) * at(xs[near], ys[r]) +
    Math.min(u, v) * at(xs[far], ys[r + 1]) +
    Math.abs(u - v) * corner
  );
}

/** The pixel rows, [first, end), indexed from the hair's top `ys[0]`, that
 *  overlap the cells either side of vertex row r — none at or past `limit`. */
function rowWindow(ys: number[], r: number, limit: number): [number, number] {
  const n = ys.length;
  return [
    Math.max(0, Math.floor(ys[0] - ys[Math.max(0, r - 1)])),
    Math.min(limit, Math.ceil(ys[0] - ys[Math.min(n - 1, r + 1)])),
  ];
}

/** The median bottom edge of the fringe between the eye centres. Following
 *  the crop would put it at the ends of the side strands. Stop at the eye
 *  row so strands crossing the face cannot take the fringe below it.
 *  The last mesh row above the edge carries the full nod through the tip.
 *  Without a painted edge use the turn's end row. */
function fringeRow(m: TurnModel, end: number): number {
  const { eye_L: l, eye_R: r } = m.boxes;
  const grid = m.hairFrontGrid;
  if (!l || !r || !grid) return end;
  const x0 = Math.min(cx(l), cx(r));
  const width = Math.round(Math.abs(cx(l) - cx(r)));
  const bottom = new Float64Array(width).fill(NaN);
  const top = m.hairTop;
  const rows = Math.floor(top - m.frame.eyeY);
  for (let k = 0; k < rows; k++) {
    const runs = m.frame.hairRuns("hair_front", top - k - 0.5);
    if (!runs) return end;
    for (let i = 0; i < runs.length; i += 2) {
      const from = Math.max(0, Math.round(runs[i] - x0));
      const to = Math.max(0, Math.round(runs[i + 1] - x0));
      bottom.fill(top - k - 1, from, to);
    }
  }
  const tips = bottom.filter(Number.isFinite).sort();
  if (tips.length === 0) return end;
  const tip = Math.max(end, tips[Math.floor(tips.length / 2)]);
  return grid.ys.filter((y) => y >= tip).at(-1) ?? end;
}

/** Whether `runs` (model x boundaries) paint the pixel column starting at
 *  model x `px`. */
function paints(runs: number[], px: number): boolean {
  for (let k = 0; k < runs.length; k += 2) {
    if (runs[k] <= px && px + 1 <= runs[k + 1]) return true;
  }
  return false;
}

type Follow = (x: number, y: number, s: number) => number;

/** The front hair's outer edge against the back hair behind it, on the
 *  turn (see `outerRide`). */
interface OuterRide {
  /** How much further than `followAt` the edge rides. */
  lift: Follow;
  /** On the cap, the follow a row gives up out toward its edge (≤ 0). */
  cut: Follow;
  /** On the cap and the rows under it down to the eyes' top, the share of
   *  the follow at a point that blends toward the back hair's own motion. */
  blend: Follow;
}

/** A bound edge of the cap, as a vertex row bounds it: its side, its own
 *  column, the column the render reads the row at for it, and how far its
 *  back hair's run reaches past it and inside it, the least over the nod. */
interface CapEdge {
  side: -1 | 1;
  x: number;
  at: number;
  outward: number;
  inward: number;
}

/**
 * The front hair's outer edge against the back hair painted behind it, at
 * (x, y) turning toward s; `undefined` unless both hair layers carry runs.
 *
 * On a pixel row, take the back hair's run holding the front's outermost
 * pixel on a side, on each back row the row passes over on the nod, read at
 * the edge's rest column: `c_in` the least it reaches inside the edge,
 * `c_out` the least past it (both 0 where the back hair is transparent there
 * on any of them, or where the edge rises above the back hair's top looking
 * up). Both layers take the shell's width term, and the back hair moves
 * with the turn by `hairBack` (`drift` is that, against the turn, so it is
 * negative); above the chin both roll rigidly with the
 * head, so the roll changes nothing between them.
 *
 * `lift`: how much further than `followAt` the edge rides where the back
 * hair stays behind it. On the far side the edge goes out, and stays over
 * that run's outer end while its follow is at most shellScale·c_out − drift;
 * on the near side it comes in, and the strip it leaves is that run while
 * its follow is at most shellScale·c_in − drift. The full turn binds both,
 * and the face's follow caps them. The render interpolates linearly between
 * the mesh's vertices, so each vertex row takes the smallest allowance among
 * the pixel rows within one row interval either side, and the innermost of
 * their edges: its ride is what the allowance leaves over today's follow
 * there, ramped from 0 at the eyes' outer corners (`inner`) to 1 at that
 * edge, and 1 beyond — a linear interpolation of that concave ramp never
 * exceeds it. A vertex row whose edges nothing covers rides nothing more:
 * today's hold.
 *
 * `cut` and `blend`: on its cap — the cells whose two vertex rows both lie
 * at or above `capLimit`, above the eyes and off the far eye's band, from
 * the plate's top down (a crown row turns as the cap's top row and binds
 * nothing of its own; the cap's pixel rows above that row lie in its
 * window, and are read off both vertex rows that render them, the crown
 * row's read on the cap's top row's motion) — the turn puts the edge no
 * further outside the back hair than the nod alone puts it. A cap row and side is bound where the back
 * hair at rest paints the pixel just inside the edge; elsewhere the front
 * draws the outline itself, and nothing bounds it. A bound edge moves
 * against the back hair by its follow + drift, so its follow must lie in
 * [−shellScale·c_back − drift, shellScale·c_fwd − drift]: c_fwd the reach
 * the way it moves against
 * the back hair (c_out turning toward its side, c_in away), c_back the
 * other. Where a reach is 0 the nod alone already shows the edge outside, so
 * the turn may add nothing; the back hair's own motion, a follow of −drift,
 * lies in every interval. The render reads a vertex row for a point between
 * rows at one column of the point's cell (its TL→BR split): at or toward −x
 * of the point on the row above, toward +x on the row below — inside the
 * edge on the row above and outside it on the row below on the +x side, the
 * reverse on −x — so each vertex row holds each bound edge in its window
 * where the render reads it there.
 *
 * On a cap row at or below the plate's top, where today's follow exceeds an
 * interval's upper end, the row first gives up a local cut: growing cell by
 * cell from the axis's cell out to the first vertex column at or past the
 * outermost bound edge in its window, constant beyond, each cell taking a
 * share proportional to a quarter of its width at a full turn (of its rest
 * width where the turn widens it), scaled to the least that meets every
 * bound edge and never past that quarter: no cell narrows below 3/4 of
 * today's width. Then the row blends toward the back hair's motion column by
 * column: at the two vertex columns the render reads each bound edge in its
 * window between, by the least share that brings that edge inside its
 * interval there — and `spreadBlend` spreads it: out
 * from the axis no column blends less than the one inside it, and in toward
 * the axis the blend falls as fast as each cell can take, so the bangs over
 * the face keep riding it while the cap's held edges hold. Going up, no cap
 * row blends less than the one under it, column by column. Under a cap row
 * at or below the plate's top the
 * blend falls, column by column, no faster than evenly in distance, to
 * nothing at the first vertex row at or below the
 * eyes' top (`eyeTop`, where the far eye's lead is whole; stepped up a row
 * at a time while it lies under the irises' top, `irisTop`, so no painted
 * iris row takes any of the ramp, and no further than the row under the
 * cap's last; `hairFrontGrid` adds rows, inside its box, between the cap's
 * limit and the irises' top up to three where it had fewer and the span can
 * take them in cells of 4 px or more; a span thinner than
 * that keeps the rows it has, so the ramp there is as short as they allow), so a
 * strand leans
 * across those rows instead of bending in one; a cap row with no bound edge
 * of its own ramps too. What falls is the cap row's whole ease at that
 * column — the share of the way from today's hold to the back hair's motion
 * that its cut and its blend give up together — and a row under it takes
 * that share, less with distance, as a blend (its own cut, if it has one,
 * counting toward it): a cap row that meets its bound by its cut alone
 * still leans the rows under it, rather than handing the cut back in one. That vertex row and those under it keep today's
 * motion, where the far eye's lock and the turn solve's far-iris bound
 * (`strand.y`) read it; the pixel rows between that row and the one above
 * take a fading share of the row above's blend — its blend times their
 * distance from that row over one row interval — so they leave today's
 * motion by at most the row above's change times the slab over one row
 * interval. The ramp is even in the blend, not in the motion: a row's own
 * follow still rises toward the eyes. Raising a blend only moves an edge
 * toward the back hair's motion, which lies in every interval, so the bound
 * holds unchanged. The cut and the blend are linear between vertex columns,
 * so the render carries them.
 *
 * So at every angle of the turn, the nod and the roll the cap's edge goes no
 * further outside the back hair than the nod alone puts it. From the first
 * vertex row at or below the eyes' top (or the row above, past a shallow
 * eye) down the front hair keeps the follow's motion, so the lock over the
 * far eye still goes as far as that eye's corner and the turn solve's
 * far-iris bound is untouched (the grade `hairFrontField` adds ends on the
 * row above them, moves nothing under it, and above it only toward the back
 * hair's motion, which lies in every interval); and the sway
 * springs, which swing each layer by its own height, are bounded by nothing.
 */
function outerRide(
  m: TurnModel,
  nod: ReturnType<typeof hairNod>,
  coreAt: Follow,
  followAt: Follow,
  arcWeight: (x: number, y: number) => number,
): OuterRide | undefined {
  const f = m.frame;
  const grid = m.hairFrontGrid;
  const back = m.hairBackRows;
  if (grid === undefined || back === undefined) return undefined;
  const { xs, ys } = grid;
  const { inner, eyeY, eyeH, lashDrop } = nod;
  const capLimit = eyeY + 1.5 * eyeH;
  const eyeTop = eyeY + eyeH / 2;
  const irisTop = Math.max(
    ...[m.boxes.iris_L, m.boxes.iris_R].map((b) => b?.y1 ?? -Infinity),
  );
  const top = ys[0];
  // Both layers must carry runs: `hairRuns` answers undefined on every row
  // of a layer without them, so any row tells.
  if (
    f.hairRuns("hair_front", top) === undefined ||
    f.hairRuns("hair_back", top) === undefined
  ) {
    return undefined;
  }
  const drift = -m.hairBack;
  const sides = [-1, 1] as const;
  const n = ys.length;
  const count = Math.round(top - ys[n - 1]);
  // The cap's last vertex row (0: no cap), and its pixel rows: those whose
  // centres lie on or above that row.
  let last = 0;
  while (last + 1 < n && ys[last + 1] >= capLimit) last++;
  const capRows =
    last === 0 ? 0 : Math.min(count, Math.floor(top - ys[last] - 0.5) + 1);
  // The painted fringe reaches the lashes, the outer locks the forehead.
  // A parting that rolls down with them only reduces their relative travel.
  const below = (NOD.hairFront.down - NOD.hairBack.down) * f.hh;
  const extra = Math.max(0, lashDrop - NOD.hairFront.down * f.hh);
  const lifts = back.map((y) => napeLift(f, y));
  const raised = back.map((y, r) => y + lifts[r]);
  const above = (NOD.hairBack.up - NOD.hairFront.up) * f.hh;
  const j0 = Math.floor(-above);
  const backRows = Array.from(
    { length: Math.ceil(count + below + extra + Math.max(0, ...lifts)) - j0 },
    (_, j) => f.hairRuns("hair_back", top - (j + j0) - 0.5)!,
  );
  // Per pixel row of the front hair's crop and side (−x, +x): the edge's
  // offset from the axis (NaN without one there), its back hair's least
  // reaches past it and inside it, and on the cap whether it is bound.
  const offset = sides.map(() => new Float64Array(count).fill(NaN));
  const reachOut = sides.map(() => new Float64Array(count));
  const reachIn = sides.map(() => new Float64Array(count));
  const bound = sides.map(() => new Uint8Array(count));
  for (let i = 0; i < count; i++) {
    const y = top - i - 0.5;
    const front = f.hairRuns("hair_front", y)!;
    sides.forEach((side, k) => {
      const edge = outerEdge(front, f.axisX, side);
      if (edge === undefined) return;
      // The least reach over every back row the row's span overlaps at some
      // nod: a turn and a nod add.
      let outward = Infinity;
      let inward = Infinity;
      // The arc's share increases upward in each triangle. Read the top
      // of the pixel to bound its drop without holding back the cheeks.
      const weight = onFrontGrid(grid, edge, top - i, arcWeight);
      const end = i + 1 + below + extra * weight;
      // Invert the back mesh at the bottom of the front pixel's travel.
      const { r, t } = gridRow(raised, top - end);
      const stop = Math.ceil(end + lifts[r] + t * (lifts[r + 1] - lifts[r]));
      for (let j = Math.floor(i - above); j < stop; j++) {
        const c = runReach(backRows[j - j0], edge, side);
        outward = Math.min(outward, c.outward);
        inward = Math.min(inward, c.inward);
      }
      offset[k][i] = side * (edge - f.axisX);
      reachOut[k][i] = outward;
      reachIn[k][i] = inward;
      // A crown row (above the plate's top) binds nothing: it turns as the
      // cap's top row, and where the back hair above and beside it is
      // thinner than its slide it draws the head's top outline itself.
      if (
        i < capRows &&
        y <= f.face.y1 &&
        runReach(backRows[i - j0], edge, side).inward > 0
      )
        bound[k][i] = 1;
    });
  }
  // Per vertex row and side: the innermost edge in its window, and the ride
  // turning toward −x and toward +x.
  const end = new Float64Array(n * 2);
  const lift = new Float64Array(n * 4);
  for (let r = 0; r < n; r++) {
    const [i0, i1] = rowWindow(ys, r, count);
    sides.forEach((side, k) => {
      let d = Infinity;
      let outward = Infinity;
      let inward = Infinity;
      for (let i = i0; i < i1; i++) {
        if (Number.isNaN(offset[k][i])) continue;
        d = Math.min(d, offset[k][i]);
        outward = Math.min(outward, reachOut[k][i]);
        inward = Math.min(inward, reachIn[k][i]);
      }
      end[r * 2 + k] = d;
      if (d === Infinity || d <= inner) return;
      const x = f.axisX + side * d;
      sides.forEach((s, j) => {
        const allow = Math.min(
          coreAt(x, ys[r], s),
          m.shellScale * (s === side ? outward : inward) - drift,
        );
        lift[(r * 2 + k) * 2 + j] = Math.max(0, allow - followAt(x, ys[r], s));
      });
    });
  }
  const rowRide = (r: number, k: number, j: number, d: number) => {
    const v = lift[(r * 2 + k) * 2 + j];
    return v === 0
      ? 0
      : v * Math.min(1, (d - inner) / (end[r * 2 + k] - inner));
  };
  const liftAt: Follow = (x, y, s) => {
    const d = Math.abs(x - f.axisX);
    if (s === 0 || d <= inner) return 0;
    const k = x < f.axisX ? 0 : 1;
    const j = s < 0 ? 0 : 1;
    // Between vertex rows, as the render interpolates; a vertex reads its
    // own row's ride alone.
    const { r, t } = gridRow(ys, y, true);
    return rowRide(r, k, j, d) * (1 - t) + rowRide(r + 1, k, j, d) * t;
  };

  // --- the cap ---
  const nc = xs.length;
  /** Linear between vertex columns, as the render reads a row's values. */
  const along = (v: ArrayLike<number>, x: number) => {
    const { c, t } = gridCol(xs, x);
    return v[c] + (v[c + 1] - v[c]) * t;
  };
  /** Where the render reads vertex row r for the point (x, y), within x's
   *  cell: at or toward −x of x in the cell under r, toward +x in the cell
   *  above it; undefined where r has no weight there. */
  const readAt = (r: number, x: number, y: number): number | undefined => {
    const { c, t: fx } = gridCol(xs, x);
    const dx = xs[c + 1] - xs[c];
    if (r + 1 < n && y <= ys[r] && y >= ys[r + 1]) {
      const fy = (ys[r] - y) / (ys[r] - ys[r + 1]);
      if (fy >= 1) return undefined;
      return fx <= fy ? xs[c] : xs[c] + ((fx - fy) / (1 - fy)) * dx;
    }
    if (r > 0 && y > ys[r] && y < ys[r - 1]) {
      const fy = (ys[r - 1] - y) / (ys[r - 1] - ys[r]);
      return fx <= fy ? xs[c] + (fx / fy) * dx : xs[c + 1];
    }
    return undefined;
  };
  // Turning toward s a bound edge moves against the back hair toward s: out
  // past its run on the side it turns toward, in on the other. Its reach
  // that way, and the other.
  const ahead = (e: CapEdge, s: number) =>
    s === e.side ? e.outward : e.inward;
  const behind = (e: CapEdge, s: number) =>
    s === e.side ? e.inward : e.outward;
  /**
   * The local cut on vertex row r turning toward s, on `side` (its bound
   * edges `mine`; `today` the row's follow at each vertex column): each
   * cell's quarter of its width at a full turn (of its rest width where the
   * turn widens it), summed cell by cell from the axis's cell out to the
   * first vertex column at or past the outermost of those edges, constant
   * beyond, and scaled to the least that brings every edge to its interval's
   * upper end, never past that quarter. Per vertex column; 0 on the other
   * side.
   */
  const capCut = (
    r: number,
    s: number,
    side: -1 | 1,
    today: number[],
    mine: CapEdge[],
  ): Float64Array => {
    const reach = Math.max(...mine.map((e) => side * (e.x - f.axisX)));
    const quarter = new Float64Array(nc);
    const cols = xs
      .map((_, c) => c)
      .filter((c) => (xs[c] < f.axisX ? -1 : 1) === side);
    if (side < 0) cols.reverse();
    let total = 0;
    let x0 = f.axisX;
    let d0 = s * followAt(f.axisX, ys[r], s);
    let open = true;
    for (const c of cols) {
      if (open) {
        const d = (m.shellScale - 1) * (xs[c] - f.axisX) + s * today[c];
        const rest = side * (xs[c] - x0);
        const full = rest + side * (d - d0);
        total += Math.max(0, Math.min(full, rest)) / 4;
        x0 = xs[c];
        d0 = d;
        open = side * (xs[c] - f.axisX) < reach;
      }
      quarter[c] = total;
    }
    let scale = 0;
    for (const e of mine) {
      const need = along(today, e.at) - (m.shellScale * ahead(e, s) - drift);
      if (need <= 0) continue;
      const q = along(quarter, e.at);
      scale = Math.max(scale, q > 0 ? need / q : 1);
    }
    scale = Math.min(1, scale);
    return quarter.map((q) => scale * q);
  };
  // Per vertex row, direction and vertex column: the cut, and the blend.
  const cuts = new Float64Array(n * 2 * nc);
  const blend = new Float64Array(n * 2 * nc);
  // Per vertex row and direction: the motion against the back hair at each
  // vertex column before the blend.
  const motion: (number[] | undefined)[] = new Array(n * 2);
  // The same before the cut: today's hold against the back hair.
  const held: (number[] | undefined)[] = new Array(n * 2);
  // The vertex columns from the axis out on each side (one at the axis
  // starts both), as the blend spreads along them.
  const outward = sides.map((side) => {
    const cols = xs
      .map((_, c) => c)
      .filter((c) => side * (xs[c] - f.axisX) >= 0);
    return side < 0 ? cols.reverse() : cols;
  });
  const wr = ys.map((y) => crownBlend(m, y));
  for (let r = 0; r <= last && capRows > 0; r++) {
    // A crown row turns as the cap's top row, whose window reaches the
    // crown's lowest pixel rows (`hairFrontField`).
    if (wr[r] < 1) continue;
    // The bound edges in the row's window, each where the render reads the
    // row for it. On the cap's top row, a bound pixel row above it (between
    // the plate's top and the row) is also read off the crown row above,
    // which turns as this row does: at the column the render reads that row
    // for it, on this row's motion.
    const edges: CapEdge[] = [];
    const copied = r > 0 && wr[r - 1] < 1;
    const [i0, i1] = rowWindow(ys, r, capRows);
    for (let i = i0; i < i1; i++) {
      const y = top - i - 0.5;
      sides.forEach((side, k) => {
        if (bound[k][i] === 0) return;
        const x = f.axisX + side * offset[k][i];
        for (const at of [
          readAt(r, x, y),
          copied && y > ys[r] ? readAt(r - 1, x, y) : undefined,
        ]) {
          if (at === undefined) continue;
          edges.push({
            side,
            x,
            at,
            outward: reachOut[k][i],
            inward: reachIn[k][i],
          });
        }
      });
    }
    if (edges.length === 0) continue;
    sides.forEach((s, j) => {
      // Today's follow at each vertex column, and after the cut.
      const today = xs.map((x) => followAt(x, ys[r], s) + liftAt(x, ys[r], s));
      const after = today.slice();
      for (const side of sides) {
        const mine = edges.filter((e) => e.side === side);
        if (mine.length === 0) continue;
        const cut = capCut(r, s, side, today, mine);
        for (let c = 0; c < nc; c++) after[c] -= cut[c];
      }
      // Each bound edge's interval holds at both vertex columns the render
      // reads it between, so it holds between them: the least blend there
      // that brings the motion inside it.
      const b = blend.subarray((r * 2 + j) * nc, (r * 2 + j + 1) * nc);
      for (const e of edges) {
        const hi = m.shellScale * ahead(e, s);
        const lo = -m.shellScale * behind(e, s);
        const { c, t } = gridCol(xs, e.at);
        for (const [cc, weight] of [
          [c, 1 - t],
          [c + 1, t],
        ]) {
          if (weight <= 0) continue;
          const rel = after[cc] + drift;
          if (rel > hi) b[cc] = Math.max(b[cc], 1 - hi / rel);
          else if (rel < lo) b[cc] = Math.max(b[cc], 1 - lo / rel);
        }
      }
      motion[r * 2 + j] = after.map((v) => v + drift);
      held[r * 2 + j] = today.map((v) => v + drift);
      for (let c = 0; c < nc; c++)
        cuts[(r * 2 + j) * nc + c] = after[c] - today[c];
    });
  }
  const at = (r: number, j: number, c: number) => (r * 2 + j) * nc + c;
  // The first vertex row under the cap at or below the eyes' top (n: none):
  // it and the rows under it keep today's motion.
  let zero = last + 1;
  while (zero < n && ys[zero] > eyeTop) zero++;
  // A shallow eye can put that row under the irises' top: step back up to the
  // row at or above the centre of the irises' top pixel row (a row below the
  // zero row is untouched), so the ramp never reaches a painted iris row; it
  // goes no further up than the row under the cap's last, where it is only the
  // cap's.
  while (zero > last + 1 && zero < n && ys[zero] < irisTop - 0.5) zero--;
  // Under a cap row at or below the plate's top the blend falls no faster
  // than evenly in distance, column by column, to nothing at `zero`: a strand
  // leans across those rows instead of bending in one.
  // Where it ends, y: `zero`'s row, or — hair that ends above the eyes' top
  // has none — the row it would sit on, the eyes' top stepped back to the
  // irises' top pixel row's centre, kept under the mesh's last row. With every
  // row on the cap there is nothing to ramp over.
  const endY =
    zero < n
      ? ys[zero]
      : Math.min(Math.max(eyeTop, irisTop - 0.5), ys[n - 1] - 1);
  // Every other row's motion against the back hair: today's. And for every
  // row, today's own, before any cut.
  for (let r = 0; r < n; r++) {
    sides.forEach((s, j) => {
      motion[r * 2 + j] ??= xs.map(
        (x) => followAt(x, ys[r], s) + liftAt(x, ys[r], s) + drift,
      );
      held[r * 2 + j] ??= motion[r * 2 + j];
    });
  }
  // Column by column: going up, no cap row blends less than the one under
  // it; then the ramp; then each row's blend spreads
  // along it (`spreadBlend`). Each only raises a blend, so the passes settle,
  // and the last one leaves every row spread.
  for (let pass = 0; pass < 8; pass++) {
    const was = blend.slice();
    for (let j = 0; j < 2; j++) {
      for (let r = n - 2; r >= 0; r--) {
        if (r > last && wr[r] >= 1) continue;
        for (let c = 0; c < nc; c++)
          blend[at(r, j, c)] = Math.max(
            blend[at(r, j, c)],
            blend[at(r + 1, j, c)],
          );
      }
    }
    for (let j = 0; j < 2 && last < n - 1; j++) {
      for (let r = 1; r < zero; r++) {
        for (let q = 0; q < r && q <= last; q++) {
          if (wr[q] < 1) continue;
          const k = (ys[r] - endY) / (ys[q] - endY);
          const [mq, hq] = [motion[q * 2 + j]!, held[q * 2 + j]!];
          const [mr, hr] = [motion[r * 2 + j]!, held[r * 2 + j]!];
          for (let c = 0; c < nc; c++) {
            // The share of the way from today's hold to the back hair's
            // motion that row q gives up here, by its cut and its blend
            // together (its blend alone where today's hold is no further
            // along than the back hair) ...
            const bq = blend[at(q, j, c)];
            const ease =
              hq[c] > 0 ? clamp(1 - ((1 - bq) * mq[c]) / hq[c], 0, 1) : bq;
            // ... and the blend that brings row r's own share, its cut
            // included, up to k of it.
            const want = ease * k;
            const br =
              mr[c] > 0 && hr[c] > 0 ? 1 - ((1 - want) * hr[c]) / mr[c] : want;
            blend[at(r, j, c)] = Math.max(blend[at(r, j, c)], br);
          }
        }
      }
    }
    for (let r = 0; r < n; r++) {
      sides.forEach((s, j) =>
        spreadBlend(
          blend.subarray(at(r, j, 0), at(r, j, nc)),
          motion[r * 2 + j]!,
          xs,
          outward,
          s,
        ),
      );
    }
    if (blend.every((v, i) => v === was[i])) break;
  }
  const cutRow = (r: number, j: number, x: number) =>
    r > last ? 0 : along(cuts.subarray(at(r, j, 0), at(r, j, nc)), x);
  return {
    lift: liftAt,
    // Between vertex rows, as the render interpolates; a vertex reads its own
    // row's alone.
    cut: (x, y, s) => {
      if (s === 0) return 0;
      const j = s < 0 ? 0 : 1;
      const { r, t } = gridRow(ys, y, true);
      return cutRow(r, j, x) * (1 - t) + cutRow(r + 1, j, x) * t;
    },
    blend: (x, y, s) => {
      if (s === 0) return 0;
      const j = s < 0 ? 0 : 1;
      const { r, t } = gridRow(ys, y, true);
      const row = (q: number) =>
        along(blend.subarray(at(q, j, 0), at(q, j, nc)), x);
      return row(r) * (1 - t) + row(r + 1) * t;
    },
  };
}

/**
 * Spread a cap row's blend `b` (per vertex column, raised in place) from the
 * columns its bound edges need it at, turning toward s; `a` is the row's
 * motion against the back hair at each column before the blend (after the
 * cut), and `outward` the vertex columns from the axis out on each side (a
 * column on the axis starts both).
 *
 * Out from the axis no column blends less than the one inside it: the outline
 * beyond a held edge holds too. In toward the axis the blend falls as fast as
 * each cell allows: it narrows or widens no cell at a full turn by more than
 * a quarter of its rest width beyond what `a` already does, so the bangs
 * over the face keep riding the face and the cap leans between them and its
 * held edges. Where a cell cannot take that, the column inside it blends
 * more, up to as much as the one outside it. With no column on the axis, the
 * cell across it is held to the same allowance: its column that blends less
 * blends more.
 */
function spreadBlend(
  b: Float64Array,
  a: number[],
  xs: number[],
  outward: number[][],
  s: number,
): void {
  /** Raise column ci's blend, the least, so cell (ci, co) — whose width at a
   *  full turn changes by g × (co's motion − ci's) — keeps the allowance. */
  const fit = (ci: number, co: number, g: number) => {
    const quarter = Math.abs(xs[co] - xs[ci]) / 4;
    const today = g * (a[co] - a[ci]);
    const [lo, hi] = [
      Math.min(today, 0) - quarter,
      Math.max(today, 0) + quarter,
    ];
    // Column ci's g × motion, (1 − B) × ga, must lie in [outer − hi,
    // outer − lo]: the blends that put it there.
    const ga = g * a[ci];
    if (ga === 0) return;
    const outer = g * (1 - b[co]) * a[co];
    const [b0, b1] = [1 - (outer - hi) / ga, 1 - (outer - lo) / ga];
    const least = Math.max(b[ci], Math.min(b0, b1));
    if (least <= Math.min(1, Math.max(b0, b1))) b[ci] = least;
    else if (Math.min(b0, b1) > 1) b[ci] = 1;
  };
  for (const cols of outward) {
    for (let i = 1; i < cols.length; i++)
      b[cols[i]] = Math.max(b[cols[i]], b[cols[i - 1]]);
  }
  // The columns either side of the axis, when none lies on it.
  const [left, right] = outward.map((cols) => cols[0]);
  const across = left !== undefined && right !== undefined && left !== right;
  // Twice: a column at or beside the axis may rise on the second.
  for (let pass = 0; pass < 2; pass++) {
    outward.forEach((cols, k) => {
      const g = (k === 0 ? -1 : 1) * s;
      for (let i = cols.length - 1; i > 0; i--) fit(cols[i - 1], cols[i], g);
    });
    if (across) {
      // That cell's width changes by s × (right's motion − left's).
      if (b[left] <= b[right]) fit(left, right, s);
      else fit(right, left, -s);
    }
  }
}

/** The field a family moves by (AngleZ 0: the roll is the head deformer's). */
export function familyField(m: TurnModel, family: Family): Field {
  switch (family) {
    case "face":
      return faceField(m);
    case "eye_L":
    case "eye_R":
      return eyeField(m, m.boxes[family]!);
    case "brow_L":
    case "brow_R":
      return browField(
        m,
        m.boxes[family]!,
        m.boxes[family === "brow_L" ? "eye_L" : "eye_R"]!,
      );
    case "nose":
      return noseField(m);
    case "mouth":
      return mouthField(m);
    case "hair_front":
      return hairFrontField(m);
    case "hair_side":
      return hairSideField(m);
    case "hair_back":
      return hairBackField(m);
    case "ear":
    case "body":
    case "arm":
    case "forearm_bent":
    case "forearm_pose":
      // An ear follows the plate's mesh, which its own field takes
      // (`earField`). The torso and the arms have no turn field: the body
      // warp (`body.ts`) moves them, and the other forearms ride their arm.
      return () => [0, 0];
  }
}
