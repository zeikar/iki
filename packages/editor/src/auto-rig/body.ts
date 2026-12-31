/**
 * The body warp: one root warp grid over the whole body. It turns the upper
 * body on BodyAngleX/Y/Z, follows the head's turn (AngleX) and tilt (AngleZ)
 * a little, and breathes, with everything under the hips planted (standing on
 * the feet instead, under the plan's `legs.sway`: `legs.ts`). The head
 * and the shoulders hang from it as matrix deformers, each riding the cell
 * that holds its pivot rigidly (the engine's `warpRigidFrame`).
 *
 * Every warp offsets a lattice point by its row line's weight times one field
 * (the keyform table in `buildBodyWarp`). The row lines run in three bands,
 * top to bottom:
 * - band A, weight 1, from P (`BODY_GRID_PAD`) above the highest of the
 *   body's top and the pivots down to `yFull`: CHEST_DROP under the chin, or
 *   P above the lowest pivot if that is lower. A neck painted on the torso
 *   also bends toward the head above all the pivots;
 * - the ramp, weight smoothstep(a, yFull, y), down to the hips' line a
 *   (`hipLine`), weight 0, so the waist bends smoothly into the legs;
 * - one weight-0 cell from a to P under the lower of a and the body's bottom.
 * On a body too short for that, `yFull` is the midpoint of a and the lowest
 * pivot: both bands shrink to the gap between them, and a stays the zero line.
 *
 * Each pivot's cell is all weight 1. Every pivot lies strictly above `yFull`,
 * and the engine binds a point that sits on a row line into the cell below
 * that line, so the cell holding a pivot has its four corners in band A. The
 * cell then moves by one affine map, and a matrix child rides it rigidly: the
 * head and the shoulders turn with the upper body and are never sheared by
 * the ramp. A projected turn (the plan's `body.angle`) curves inside band A,
 * so there each pivot has a block of its own that moves as one
 * (`torsoLattice`).
 *
 * Every line and pivot is on the 0.01 grid, as the written model is, so the
 * bands need the lowest pivot only 0.02 above the hips, room for `yFull`
 * between them; less is art the rig cannot build on (`LayerGeometryError`),
 * as is a ramp too short to carry the motion without folding (`refuseFold`).
 */

import {
  StandardParameter as P,
  type IkiGridWarp,
  type IkiMesh,
  type IkiWarpDeformer,
} from "@ikijs/format";
import {
  bh,
  boxOfLayer,
  bw,
  cellsFor,
  clamp,
  columnMesh,
  cx,
  cy,
  DEG,
  roundTo,
  smoothstep,
  type Box,
} from "./layout";
import { Z_STOPS } from "./drivers";
import { X_STOPS } from "./grid";
import { AMPLITUDE, BODY, ROLL_DEG } from "./profile";
import { LEGS, standingLegs, type HipPose, type Legs } from "./legs";
import { TORSO_FOLLOW, torsoShare, type TorsoTurn } from "./torso";
import { LayerGeometryError, type LayerInput } from "./types";

type Point = { x: number; y: number };

export const BODY_WARP_ID = "bodyWarp";
/** P: how far the lattice reaches past the body and every pivot, px. Our
 *  own value. */
export const BODY_GRID_PAD = 6;
/** Band A reaches this far under the chin, hh: the chest moves as one. Our
 *  own value. */
export const CHEST_DROP = 0.8;
/** The body crop's rows the leg split is looked for in, as fractions of its
 *  height, top to bottom. Our own values. */
const HIP_BAND = [0.35, 0.75] as const;
/** A run is a leg when it is at least this share of the crop's width (and a
 *  gap between two is a split when it opens downward). Our own value. */
const LEG_MIN = 0.1;
/** A leg split's gap that closes within this share of the crop's height from
 *  its bottom is the feet together, not a hole (a crop the canvas cuts has no
 *  feet). Our own value. */
const FOOT_REACH = 0.1;
/** A gap that closes and opens again within this share of the crop's height
 *  below is touching knees: one split. Our own value. */
const KNEE_REACH = 0.05;
/** With no leg split and no cut, the hips lie this share of the body's
 *  height under its top. Our own value. */
export const HIP_FRACTION = 0.5;
/** The body mesh's rows are at most this tall, px. Our own value. */
export const BODY_MESH_PX = 48;
/** A cell of a projected turn's lattice is at most this wide and tall, px: the
 *  chest's curve strays by about half a px inside one. Our own value. */
const TORSO_CELL_PX = 48;
/** A projected turn's rows keep this far from a pivot's block, px. Our own
 *  value. */
const BLOCK_GAP_PX = 12;
/** A projected turn keeps each lattice cell at least this share of its width
 *  at rest, held to an angle that does, by steps of HOLD_STEP degrees. Our own
 *  values. */
const LEAST_WIDTH = 0.2;
const HOLD_STEP = 0.5;
/** The legs' sway is held, by steps of SWAY_STEP, where a cell would come to
 *  less than SWAY_MARGIN of its rest area: what the engine's fold report calls
 *  a collapse. */
const SWAY_STEP = 0.1;
const SWAY_MARGIN = 0.1;
/** BodyAngleX/Y/Z stops: each motion is linear either side of rest, so the
 *  extremes and rest carry it exactly. A projected turn's middle strays by
 *  under a px between them, its outer edges by up to 4 at 15°. */
export const BODY_STOPS = [-10, 0, 10];
/** The parameters the upper body turns by. */
const TURNS: string[] = [P.BodyAngleX, P.AngleX];
/** At any pose, each body warp cell's corner triangle keeps at least this
 *  share of its rest area. Our own value. */
const FOLD_MARGIN = 0.01;

/** A row's gaps `[from, to)`: the spaces between its runs, and the exterior
 *  either side (±Infinity). */
function gapsOf(runs: number[]): [number, number][] {
  const gaps: [number, number][] = [];
  let from = -Infinity;
  for (let i = 0; i < runs.length; i += 2) {
    gaps.push([from, runs[i]]);
    from = runs[i + 1];
  }
  gaps.push([from, Infinity]);
  return gaps;
}

/** Whether the gaps of row `k` between `from` and `to` are a leg split:
 *  followed down row by row (the next row's gaps that overlap the open ones),
 *  they reach the crop's last row or the exterior, or close in the crop's last
 *  `FOOT_REACH` (feet together, unless the canvas cuts the crop), or close and
 *  open again within `KNEE_REACH` (touching knees) and that gap is a split in
 *  turn. Any other closure, a hole or a notch open upward, is not.
 */
function opensDown(
  { bbox, canvasH }: LayerInput,
  rowRuns: number[][],
  k: number,
  from: number,
  to: number,
): boolean {
  const overlapping = (j: number, open: [number, number][]) =>
    gapsOf(rowRuns[j]).filter(([a, b]) =>
      open.some(([oa, ob]) => a < ob && oa < b),
    );
  const feet = bbox.y + bbox.h < canvasH ? (1 - FOOT_REACH) * bbox.h : Infinity;
  let open = gapsOf(rowRuns[k]).filter(([a, b]) => a >= from && b <= to);
  for (let j = k + 1; j < rowRuns.length; j++) {
    const next = overlapping(j, open);
    if (next.some(([a, b]) => a === -Infinity || b === Infinity)) return true;
    if (next.length > 0) {
      open = next;
      continue;
    }
    if (j >= feet) return true;
    // Closed at row j: look for the gap that opens again under it.
    let m = j + 1;
    let reopened: [number, number][] = [];
    for (; m < rowRuns.length && m <= j + KNEE_REACH * bbox.h; m++) {
      reopened = overlapping(m, open);
      if (reopened.length > 0) break;
    }
    if (reopened.length === 0) return false;
    open = reopened;
    j = m;
  }
  return true;
}

/**
 * The leg split, model y: the top edge of the first crop row in `HIP_BAND`
 * holding two or more runs (`rowRuns`) each at least `LEG_MIN` of the crop's
 * width, with a gap between two neighbouring ones that is a split
 * (`opensDown`): it opens downward, with the feet together and the touching
 * knees allowed for; a hole or a notch open upward, as beside a hoodie's
 * drawstrings, is no split between legs. `undefined` without one.
 */
export function legSplit(layer: LayerInput): number | undefined {
  const { bbox, canvasH, rowRuns } = layer;
  // Model y of the crop's top edge; crop row k's top edge is `top − k`.
  const top = canvasH / 2 - bbox.y;
  if (rowRuns !== undefined) {
    const legMin = LEG_MIN * bbox.w;
    const last = Math.floor(HIP_BAND[1] * bbox.h);
    for (let k = Math.ceil(HIP_BAND[0] * bbox.h); k <= last; k++) {
      const runs = rowRuns[k];
      let legEnd: number | undefined;
      for (let i = 0; i < runs.length; i += 2) {
        if (runs[i + 1] - runs[i] < legMin) continue;
        if (
          legEnd !== undefined &&
          opensDown(layer, rowRuns, k, legEnd, runs[i])
        ) {
          return roundTo(top - k, 0.01);
        }
        legEnd = runs[i + 1];
      }
    }
  }
  return undefined;
}

/**
 * The hips' line a, model y: the body warp's weight-0 line, which nothing
 * under moves. The first rule that applies:
 * 1. the leg split (`legSplit`);
 * 2. the cut: a crop reaching the canvas's last row (a waist-cut bust) is
 *    planted at its bottom edge;
 * 3. `HIP_FRACTION` of the body's height under its top.
 */
export function hipLine(layer: LayerInput): number {
  const split = legSplit(layer);
  if (split !== undefined) return split;
  const { bbox, canvasH } = layer;
  const top = canvasH / 2 - bbox.y;
  if (bbox.y + bbox.h === canvasH) return roundTo(top - bbox.h, 0.01);
  return roundTo(top - HIP_FRACTION * bbox.h, 0.01);
}

export interface BodyLattice {
  /** Column lines, model x, left to right. */
  xs: number[];
  /** Row lines, model y, top to bottom. */
  ys: number[];
  /** Each row line's weight. */
  weights: number[];
  /** Band A's lowest line, model y. */
  yFull: number;
  /** Only rows above this line can bend with the jaw. */
  neckBase: number;
}

/**
 * The body warp's rest lattice: its row lines and their weights as the
 * header sets them out, its columns even over the body and every pivot, P to
 * spare. `chin` and `pivots` are the pivots of the matrix deformers that hang
 * from the warp, `anchor` the hips' line (`hipLine`), which comes through as
 * the zero-weight line unchanged. It reaches as far as `worn`, the parts worn
 * on the body, come to: the engine pins what leaves it.
 */
export function bodyLattice(
  body: LayerInput,
  chin: Point,
  hh: number,
  pivots: Point[],
  anchor: number,
  neckOnBody = false,
  worn: Box[] = [],
): BodyLattice {
  const b = boxOfLayer(body);
  // Lines are worked out in whole hundredths, the grid the model is written
  // on, so every gap is exact. Each value is snapped by the same `roundTo`
  // the written pivots go through: a bare Math.round(v·100) disagrees with
  // it on some x.xx5 inputs, which could put a written pivot on `yFull`.
  const g = (v: number) => Math.round(roundTo(v, 0.01) * 100);
  const pad = BODY_GRID_PAD * 100;
  const all = [chin, ...pivots];
  const a = g(anchor);
  const p = Math.min(...all.map((q) => g(q.y)));
  if (p - a < 2) {
    throw new LayerGeometryError(
      `auto-rig: layer "${body.fileName}": its hips (y ${anchor}) leave no row line strictly between them and the lowest of the head's and shoulders' pivots (y ${p / 100}), so the body warp cannot plant the legs below the pivots`,
    );
  }
  let full = Math.min(g(chin.y - CHEST_DROP * hh), p - pad);
  if (full - a < pad) {
    // A short body: the midpoint of the hips and the lowest pivot, a whole
    // hundredth clear of each.
    full = Math.min(Math.max(Math.round((a + p) / 2), a + 1), p - 1);
  }
  const abovePivots = Math.max(...all.map((q) => g(q.y))) + pad;
  // Outward onto the grid, or a rounded line would cut into a part's room.
  const least = (vs: number[]) => Math.floor(Math.min(...vs) * 100);
  const most = (vs: number[]) => Math.ceil(Math.max(...vs) * 100);
  const top = Math.max(g(b.y1) + pad, abovePivots, most(worn.map((w) => w.y1)));
  const bottom = Math.min(
    Math.min(a, g(b.y0)) - pad,
    least(worn.map((w) => w.y0)),
  );

  // Lines `from` down to `to` in `cells` even rows, snapped to the grid, the
  // count lowered until the spacing is at least one hundredth: snapped, the
  // lines then still strictly decrease.
  const split = (from: number, to: number, cells: number): number[] => {
    const n = Math.max(1, Math.min(cells, from - to));
    const out = [from];
    for (let i = 1; i < n; i++) {
      out.push(Math.round(from - ((from - to) * i) / n));
    }
    out.push(to);
    return out;
  };
  // A shear in a pivot's own cell would rotate the head or an arm. Give
  // the hidden neck its own rows, keeping the top of the paint on a line.
  const base = neckOnBody && g(b.y1) > abovePivots + pad ? abovePivots : top;
  const bandA = split(base, full, cellsFor((base - full) / 100, 96, 1, 8));
  if (top > base) bandA.unshift(top, ...split(g(b.y1), base, 4).slice(0, -1));
  const ramp = split(full, a, cellsFor((full - a) / 100, 96, 2, 8));
  const rows = [...bandA, ...ramp.slice(1, -1)];
  const ys = [...rows.map((y) => y / 100), anchor, bottom / 100];
  const weights = [...rows.map((y) => smoothstep(a, full, y)), 0, 0];

  const x0 = Math.min(
    Math.min(b.x0, ...all.map((q) => q.x)) - BODY_GRID_PAD,
    least(worn.map((w) => w.x0)) / 100,
  );
  const x1 = Math.max(
    Math.max(b.x1, ...all.map((q) => q.x)) + BODY_GRID_PAD,
    most(worn.map((w) => w.x1)) / 100,
  );
  const cols = cellsFor(x1 - x0, 96, 2, 8);
  const xs: number[] = [];
  for (let c = 0; c <= cols; c++) {
    xs.push(roundTo(x0 + ((x1 - x0) * c) / cols, 0.01));
  }
  return { xs, ys, weights, yFull: full / 100, neckBase: base / 100 };
}

/** A block of the lattice that holds one or more pivots and moves as one. */
interface PivotCell {
  x: [number, number];
  y: [number, number];
}

const within = ([a, b]: [number, number], v: number) => v >= a && v <= b;

/** The spans `BODY_GRID_PAD` either side of each of `at`, those closer than
 *  BLOCK_GAP_PX joined, ascending. */
function blockSpans(at: number[]): [number, number][] {
  const out: [number, number][] = [];
  for (const v of at.map((v) => roundTo(v, 0.01)).sort((p, q) => p - q)) {
    const [a, b] = [v - BODY_GRID_PAD, v + BODY_GRID_PAD];
    const last = out[out.length - 1];
    if (last !== undefined && a - last[1] < BLOCK_GAP_PX) last[1] = b;
    else out.push([a, b]);
  }
  return out.map(([a, b]) => [roundTo(a, 0.01), roundTo(b, 0.01)]);
}

/** The lines `fixed`, ascending, each gap split evenly into cells at most
 *  TORSO_CELL_PX. */
function linesThrough(fixed: number[]): number[] {
  const at = [...new Set(fixed.map((v) => roundTo(v, 0.01)))];
  at.sort((p, q) => p - q);
  const out = [at[0]];
  for (let i = 1; i < at.length; i++) {
    const n = Math.ceil((at[i] - at[i - 1]) / TORSO_CELL_PX);
    for (let k = 1; k < n; k++)
      out.push(roundTo(at[i - 1] + ((at[i] - at[i - 1]) * k) / n, 0.01));
    out.push(at[i]);
  }
  return out;
}

/**
 * The lattice a projected turn bends on: the body's own bounds and bands, its
 * cells finer, since the turn is curved across the chest and down it. Each
 * pivot gets a small block of its own, whose lines all travel as its centre:
 * the head and the arms ride their cells rigidly, and a cell the chest's curve
 * sheared would tip them. No line but a drawn neck's rows lies closer than
 * BLOCK_GAP_PX to a block: over a thinner cell the block and the line travel
 * too far apart for a roll on top.
 */
function torsoLattice(
  { xs, ys, yFull, neckBase }: BodyLattice,
  anchor: number,
  { neckY, hipsY }: TorsoTurn,
  pivots: Point[],
): { lattice: BodyLattice; cells: PivotCell[] } {
  const across = blockSpans(pivots.map((q) => q.x));
  const down = blockSpans(pivots.map((q) => q.y));
  // A pivot's rows stay in band A, where the whole of each motion is.
  if (down[0][0] - yFull < BLOCK_GAP_PX) down[0][0] = yFull;
  const [top, bottom] = [ys[0], ys[ys.length - 1]];
  const highest = down[down.length - 1];
  if (top - highest[1] < BLOCK_GAP_PX) highest[1] = top;
  const [left, right] = [xs[0], xs[xs.length - 1]];
  const outer = across[across.length - 1];
  if (across[0][0] - left < BLOCK_GAP_PX) across[0][0] = left;
  if (right - outer[1] < BLOCK_GAP_PX) outer[1] = right;
  const cells = across.flatMap((x) =>
    down.flatMap((y) =>
      pivots.some((q) => within(x, q.x) && within(y, q.y)) ? [{ x, y }] : [],
    ),
  );
  // Nothing moves under both lines, so one cell does there.
  const still = roundTo(Math.max(bottom, Math.min(anchor, hipsY)), 0.01);
  // The rows a neck drawn on the body bends by come as they are.
  const neck = ys.filter((y) => y > neckBase);
  const rows = [still, anchor, yFull, top, ...down.flat(), ...neck];
  for (const y of [neckBase, neckY])
    if (rows.every((r) => Math.abs(r - y) >= BLOCK_GAP_PX)) rows.push(y);
  const lattice = {
    xs: linesThrough([left, ...across.flat(), right]),
    ys: [...linesThrough(rows).reverse(), ...(still > bottom ? [bottom] : [])],
    yFull,
    neckBase,
  };
  const weights = lattice.ys.map((y) => smoothstep(anchor, yFull, y));
  return { lattice: { ...lattice, weights }, cells };
}

/** `lattice` with the lines standing legs bend at, and no row under them but
 *  its bottom, where nothing moves. */
function legLattice(
  lattice: BodyLattice,
  anchor: number,
  legs: Legs,
): BodyLattice {
  const { yFull } = lattice;
  const xs = [...new Set([...lattice.xs, ...legs.columns])];
  const own = legs.rows.map((y) => roundTo(y, 0.01));
  const bottom = lattice.ys[lattice.ys.length - 1];
  const kept = lattice.ys.filter(
    (y) =>
      y >= yFull ||
      (y > own[own.length - 1] && own.every((o) => Math.abs(o - y) >= 1)),
  );
  const ys = [...kept, ...own, bottom].sort((p, q) => q - p);
  return {
    ...lattice,
    xs: xs.sort((p, q) => p - q),
    ys,
    weights: ys.map((y) => smoothstep(anchor, yFull, y)),
  };
}

/**
 * The body part's mesh, in its ±0.5 space, row 0 on top. The engine moves
 * mesh vertices and a triangle interpolates between them, so a triangle
 * across the hips' line would drag the pixels under it along: the mesh's row
 * lines are every lattice row line inside the box (`rows`, top to bottom;
 * the hips' line and `yFull` among them) plus the box's top and bottom, each
 * gap split evenly into rows at most BODY_MESH_PX tall. Every field is linear
 * in x, so the columns are even; a projected turn and a knee are not, and
 * their lattice's columns (`lattice`, left to right) are the mesh's.
 */
export function bodyMesh(b: Box, rows: number[], lattice?: number[]): IkiMesh {
  const lines = [b.y1, ...rows.filter((y) => y > b.y0 && y < b.y1), b.y0];
  const ys = [lines[0]];
  for (let i = 1; i < lines.length; i++) {
    const [from, to] = [lines[i - 1], lines[i]];
    const n = Math.ceil((from - to) / BODY_MESH_PX);
    for (let k = 1; k < n; k++) ys.push(from - ((from - to) * k) / n);
    ys.push(to);
  }
  if (lattice !== undefined) {
    const inside = lattice.filter((x) => x > b.x0 && x < b.x1);
    return columnMesh(b, { xs: [b.x0, ...inside, b.x1], ys });
  }
  const cols = cellsFor(bw(b), BODY_MESH_PX, 2, 16);
  const vertices: number[] = [];
  const uvs: number[] = [];
  for (const y of ys) {
    const vy = roundTo((y - cy(b)) / bh(b), 1e-5);
    for (let c = 0; c <= cols; c++) {
      const vx = roundTo(c / cols - 0.5, 1e-5);
      vertices.push(vx, vy);
      uvs.push(roundTo(vx + 0.5, 1e-5), roundTo(0.5 - vy, 1e-5));
    }
  }
  const indices: number[] = [];
  for (let r = 0; r + 1 < ys.length; r++) {
    for (let c = 0; c < cols; c++) {
      const tl = r * (cols + 1) + c;
      const tr = tl + 1;
      const bl = tl + cols + 1;
      const br = bl + 1;
      indices.push(bl, br, tl, tl, br, tr);
    }
  }
  return { vertices, uvs, indices };
}

/**
 * The root body warp and the body part's mesh on its lattice. Its `warps`,
 * in this order, each offset lattice point p = (x, y) by its line's weight w
 * times (at the + extreme; − mirrors the shift and the angle, the narrowing
 * holds):
 * - BodyAngleX ±10: x by bodySlide·hh − bodyNarrow·(x − cx(body));
 * - BodyAngleY ±10: y by bodyBow·hh (+ rises, − bows);
 * - BodyAngleZ ±10: the rotation about H = (cx(body), a) by −bodyRoll;
 * - AngleX ±30 (the follow): BodyAngleX's field at bodyFollowX of it;
 * - AngleZ ±30 (the follow): the rotation about H by −β, β = `followRoll`;
 *   both follows also bend the top of a neck drawn behind the jaw;
 * - Breath 1: y by breath·hh (the shoulders' breath).
 * BodyAngleZ and AngleZ are clockwise-positive (Live2D's) and a rotation is
 * CCW-positive, hence the minus. Rest keyforms are zero, and offsets are
 * rounded to 0.01 px, which keeps the roll the engine reads back off a cell
 * within 0.02° of its design value.
 *
 * With `torso` (the plan's `body.angle`) the first and the fourth are its
 * turn instead (`torso.ts`), on a finer lattice: by its angle on BodyAngleX,
 * by `TORSO_FOLLOW` of it on AngleX; `angle` is the one built, held where the
 * lattice would lose too much of a cell's width (LEAST_WIDTH) or fold. Held to
 * nothing, it is the slide. The angle, not the travel, fades toward
 * the hips, by a share of its own (`torsoShare`): the turn moves nothing up or
 * down, so a body the picture cuts need not be planted at the cut.
 *
 * With `sway` (the plan's `legs.sway`) the first five also move the hips over
 * the feet (`legs.ts`); the one returned is the one built, held where a cell
 * would fold, 0 on a body that draws no legs apart.
 */
export function buildBodyWarp(
  set: BodySet & { torso?: TorsoTurn; sway?: number; worn?: Box[] },
): {
  deformer: IkiWarpDeformer;
  mesh: IkiMesh;
  angle: number;
  sway: number;
} {
  const { body, chin, hh, pivots, neckSlide, torso } = set;
  const b = boxOfLayer(body);
  const anchor = hipLine(body);
  const split = legSplit(body);
  const lattice = bodyLattice(
    body,
    chin,
    hh,
    pivots,
    anchor,
    neckSlide !== undefined,
    set.worn,
  );
  const fine = torso && torsoLattice(lattice, anchor, torso, [chin, ...pivots]);
  const rig = (angle: number, sway: number) => {
    const turn =
      torso !== undefined && fine !== undefined && angle > 0
        ? { torso, angle, cells: fine.cells }
        : undefined;
    const lines = turn && fine ? fine.lattice : lattice;
    const legs =
      split !== undefined && sway > 0
        ? standingLegs({
            sway,
            body,
            split,
            full: lattice.yFull,
            chin,
            xs: lines.xs,
          })
        : undefined;
    const { xs, ys, ...rest } = legs ? legLattice(lines, anchor, legs) : lines;
    return {
      deformer: bodyDeformer(set, anchor, { xs, ys, ...rest }, turn, legs),
      mesh: () => bodyMesh(b, ys, turn || legs ? xs : undefined),
    };
  };
  const holds = (angle: number, sway: number) => {
    const { deformer } = rig(angle, sway);
    return (
      (angle === 0 || keepsWidth(deformer)) &&
      foldIn(deformer, sway > 0 ? SWAY_MARGIN : FOLD_MARGIN) === undefined
    );
  };
  const angle = heldAt(torso?.angle ?? 0, HOLD_STEP, (v) => holds(v, 0));
  const sway = heldAt(
    split === undefined ? 0 : (set.sway ?? 0),
    SWAY_STEP,
    (v) => holds(angle, v),
  );
  const { deformer, mesh } = rig(angle, sway);
  if (angle === 0 && sway === 0)
    refuseFold(body, deformer, anchor, [chin, ...pivots]);
  return { deformer, mesh: mesh(), angle, sway };
}

/** The largest value that holds, from `asked` down by `step`; 0 when none
 *  does. */
function heldAt(
  asked: number,
  step: number,
  holds: (v: number) => boolean,
): number {
  for (let v = asked; v > 0; v = roundTo(v - step, 0.01))
    if (holds(v)) return v;
  return 0;
}

/** What the body warp is built on. */
interface BodySet {
  body: LayerInput;
  chin: Point;
  hh: number;
  pivots: Point[];
  /** Sideways travel over a neck one hh high, from its base (0) to top (1). */
  neckSlide?: (rise: number) => number;
}

/** The body warp on `lattice` (`buildBodyWarp`), its turn the profile's slide,
 *  or `projected`: the torso's by `angle`, each of `cells` moving as one. With
 *  `legs` the hips move under it. */
function bodyDeformer(
  { body, hh, pivots, neckSlide }: BodySet,
  anchor: number,
  { xs, ys, weights, yFull, neckBase }: BodyLattice,
  projected?: { torso: TorsoTurn; angle: number; cells: PivotCell[] },
  legs?: Legs,
): IkiWarpDeformer {
  const b = boxOfLayer(body);
  // The far corner can peek out on a turn with the chin raised. Bend
  // toward the plate's slide and the head's own roll, easing in from
  // zero slope at the join. A whole row moves together to keep its width.
  const height = b.y1 - neckBase;
  const reach = Math.min(hh, height);
  const rise = (y: number) =>
    y <= neckBase ? 0 : Math.min(1, (y - neckBase) / height);
  const hx = cx(b);
  // The upper body's field at the extreme's share t (−1, 0 or 1).
  const turn = (x: number, t: number) =>
    t * BODY.slide * hh - Math.abs(t) * BODY.narrow * (x - hx);
  const roll = (x: number, y: number, deg: number): [number, number] => {
    const c = Math.cos(deg * DEG) - 1;
    const s = Math.sin(deg * DEG);
    const [dx, dy] = [x - hx, y - anchor];
    return [c * dx - s * dy, s * dx + c * dy];
  };
  const warp = (
    parameter: string,
    values: number[],
    field: (x: number, y: number, t: number) => [number, number],
    hips?: (legs: Legs, t: number) => HipPose,
    shares = weights,
  ): IkiGridWarp => {
    const extreme = Math.max(...values.map(Math.abs));
    return {
      parameter,
      keyforms: values.map((value) => ({
        value,
        offsets: ys.flatMap((y, r) =>
          xs.flatMap((x) => {
            const t = value / extreme;
            const [dx, dy] = field(x, y, t);
            const [lx, ly] =
              legs && hips ? legs.travel(x, y, hips(legs, t)) : [0, 0];
            return [
              roundTo(shares[r] * dx + lx, 0.01),
              roundTo(shares[r] * dy + ly, 0.01),
            ];
          }),
        ),
      })),
    };
  };
  const neckBend = (y: number, t: number) =>
    t * reach * ((neckSlide?.(rise(y)) ?? 0) / hh);
  const turned = (l: Legs, t: number) => l.turn(t, false);
  const followed = (l: Legs, t: number) => l.turn(t, true);
  const slides = () => [
    warp(P.BodyAngleX, BODY_STOPS, (x, _y, t) => [turn(x, t), 0], turned),
    warp(
      P.AngleX,
      X_STOPS,
      (x, y, t) => [BODY.followX * turn(x, t) + neckBend(y, t), 0],
      followed,
    ),
  ];
  const turns = ({ torso, angle, cells }: NonNullable<typeof projected>) => {
    const mid = ([a, b]: [number, number]) => (a + b) / 2;
    // Past a shoulder the body goes with it, or the arm's edge parts from the
    // body's under it.
    const sides = pivots.map((p) => p.x - torso.axisX);
    const [left, right] = [
      Math.max(-Infinity, ...sides.filter((x) => x < 0)),
      Math.min(Infinity, ...sides.filter((x) => x > 0)),
    ];
    const travel = (x: number, y: number, deg: number) => {
      const on = cells.find((c) => within(c.x, x) && within(c.y, y));
      const [px, py] = on ? [mid(on.x), mid(on.y)] : [x, y];
      return torso.travel(
        clamp(px - torso.axisX, left, right),
        py,
        on ? deg : deg * (legs?.turnShare(y) ?? torsoShare(torso, yFull, y)),
      );
    };
    const whole = ys.map(() => 1);
    return [
      warp(
        P.BodyAngleX,
        BODY_STOPS,
        (x, y, t) => [travel(x, y, t * angle), 0],
        turned,
        whole,
      ),
      warp(
        P.AngleX,
        X_STOPS,
        (x, y, t) => [
          travel(x, y, t * TORSO_FOLLOW * angle) + neckBend(y, t),
          0,
        ],
        followed,
        whole,
      ),
    ];
  };
  const [bodyTurn, follow] = projected ? turns(projected) : slides();
  return {
    kind: "warp",
    id: BODY_WARP_ID,
    grid: {
      cols: xs.length - 1,
      rows: ys.length - 1,
      points: ys.flatMap((y) => xs.flatMap((x) => [x, y])),
    },
    warps: [
      bodyTurn,
      warp(
        P.BodyAngleY,
        BODY_STOPS,
        (_x, _y, t) => [0, t * BODY.bow * hh],
        (l, t) => l.bow(t),
      ),
      warp(
        P.BodyAngleZ,
        BODY_STOPS,
        (x, y, t) => roll(x, y, -t * BODY.rollDeg),
        (l, t) => l.lean(t, false),
      ),
      follow,
      warp(
        P.AngleZ,
        Z_STOPS,
        (x, y, t) => {
          const [dx, dy] = roll(x, y, -t * BODY.followRoll);
          const bend = reach * rise(y) ** 2;
          return [dx + bend * Math.sin(t * headOwnRoll(true) * DEG), dy];
        },
        (l, t) => l.lean(t, true),
      ),
      warp(P.Breath, [0, 1], (_x, _y, t) => [0, t * AMPLITUDE.breathBody * hh]),
    ],
  };
}

/** Whether every lattice cell keeps LEAST_WIDTH of its width with the body's
 *  turn and its follow of the head's both whole, either way. */
function keepsWidth({ grid, warps = [] }: IkiWarpDeformer): boolean {
  const { cols, points } = grid;
  const turns = warps.filter((w) => TURNS.includes(w.parameter));
  return [0, 2].every((k) =>
    points.every((x, i) => {
      // The y's, and each row's first point.
      if (i % 2 === 1 || (i / 2) % (cols + 1) === 0) return true;
      const rest = x - points[i - 2];
      const by = turns.map(({ keyforms }) => {
        const { offsets } = keyforms[k];
        return offsets[i] - offsets[i - 2];
      });
      return by.reduce((sum, d) => sum + d, rest) >= LEAST_WIDTH * rest;
    }),
  );
}

/** Refuses a body its own motion would fold (`LayerGeometryError`). */
function refuseFold(
  body: LayerInput,
  d: IkiWarpDeformer,
  anchor: number,
  pivots: Point[],
): void {
  const fold = foldIn(d);
  if (fold === undefined) return;
  const lowest = roundTo(Math.min(...pivots.map((v) => v.y)), 0.01);
  const pose = (d.warps ?? [])
    .map((w, i) => `${w.parameter} ${w.keyforms[fold.stops[i]].value}`)
    .join(", ");
  const { x, y } = fold;
  throw new LayerGeometryError(
    `auto-rig: layer "${body.fileName}": the body is too short between its hips (y ${anchor}) and the lowest of the head's and shoulders' pivots (y ${lowest}) for its motion: its body warp's cell from x ${x[0]} to ${x[1]}, y ${y[0]} to ${y[1]}, would fold at or near ${pose}`,
  );
}

/**
 * The first lattice cell that folds at some pose, with each warp's stop index
 * there; `undefined` when none does. At every pose each cell must stay a convex quad turned as at rest: the
 * triangle at each of its corners, that corner and its two neighbours, keeps
 * `margin` of its rest area. The cell's bilinear map then folds nowhere,
 * and no body mesh triangle turns over, even one across a column line: every
 * field is affine in x along a row line (up to the 0.01 rounding), so the
 * band between two row lines is one bilinear map. A projected turn's and a
 * knee's are not, so there the mesh has the lattice's columns and no triangle
 * crosses one.
 *
 * The warps sum, so each combination of the six warps' stops is a pose to
 * check, 3⁵ · 2 of them. Between stops each warp moves linearly, which makes
 * a triangle's doubled area quadratic in each warp's share t of the span it
 * is in: it lies C·t(1 − t) under the stops' blend, C the cross product of
 * that span's moves of the triangle's two edges. Each warp's largest C / 4
 * comes off the least area at the stops.
 */
function foldIn(
  d: IkiWarpDeformer,
  margin = FOLD_MARGIN,
): { x: number[]; y: number[]; stops: number[] } | undefined {
  const { cols, rows, points } = d.grid;
  const warps = d.warps ?? [];
  const stride = cols + 1;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const tl = r * stride + c;
      const [tr, bl, br] = [tl + 1, tl + stride, tl + stride + 1];
      // Each corner, then its two neighbours counter-clockwise (y up).
      const corners = [
        [bl, br, tl],
        [br, tr, bl],
        [tr, tl, br],
        [tl, bl, tr],
      ];
      for (const [p, q, s] of corners) {
        const fold = leastArea(points, warps, p, q, s);
        if (fold.least >= margin * fold.rest) continue;
        return {
          x: [points[tl * 2], points[tr * 2]],
          y: [points[tl * 2 + 1], points[bl * 2 + 1]],
          stops: fold.stops,
        };
      }
    }
  }
  return undefined;
}

/**
 * The doubled signed area of the triangle on lattice points p, q, s at rest,
 * the least it comes to at any pose (`foldIn`), and each warp's stop
 * index at the combination of stops it is least at.
 */
function leastArea(
  points: number[],
  warps: IkiGridWarp[],
  p: number,
  q: number,
  s: number,
): { rest: number; least: number; stops: number[] } {
  // Each warp's moves of the edges p→q and p→s at each of its stops.
  const moves = warps.map((w) =>
    w.keyforms.map(({ offsets: o }) => [
      o[q * 2] - o[p * 2],
      o[q * 2 + 1] - o[p * 2 + 1],
      o[s * 2] - o[p * 2],
      o[s * 2 + 1] - o[p * 2 + 1],
    ]),
  );
  const cross = (e: number[]) => e[0] * e[3] - e[1] * e[2];
  const edges = [
    points[q * 2] - points[p * 2],
    points[q * 2 + 1] - points[p * 2 + 1],
    points[s * 2] - points[p * 2],
    points[s * 2 + 1] - points[p * 2 + 1],
  ];
  let least = Infinity;
  let stops: number[] = [];
  const at: number[] = [];
  const walk = (w: number, ax: number, ay: number, bx: number, by: number) => {
    if (w === moves.length) {
      const area = ax * by - ay * bx;
      if (area < least) [least, stops] = [area, [...at]];
      return;
    }
    moves[w].forEach(([mx, my, nx, ny], k) => {
      at[w] = k;
      walk(w + 1, ax + mx, ay + my, bx + nx, by + ny);
    });
  };
  walk(0, edges[0], edges[1], edges[2], edges[3]);
  for (const m of moves) {
    let most = 0;
    for (let k = 1; k < m.length; k++) {
      most = Math.max(most, cross(m[k].map((v, i) => v - m[k - 1][i])));
    }
    least -= most / 4;
  }
  return { rest: cross(edges), least, stops };
}

/**
 * The head's own roll at AngleZ ±30, degrees. Its world roll there is
 * `ROLL_DEG`. With a body, the head hangs from the body warp, whose follow
 * rolls the chin's cell by exactly β = `BODY.followRoll` at that extreme (the
 * cell is all weight 1, so it moves as a pure rotation), so the head's own
 * roll is ROLL_DEG − β and the two sum to ROLL_DEG. Under BodyAngleZ alone
 * the head's own roll is 0 and its world roll is the body's. Without a body,
 * β = 0.
 */
export function headOwnRoll(hasBody: boolean): number {
  return hasBody ? ROLL_DEG - BODY.followRoll : ROLL_DEG;
}

/** The chest's and the head's roll at BodyAngleZ ±10, degrees, on hips that
 *  sway over their legs by `sway` (what `buildBodyWarp` rigged). */
export function bodyLean(sway: number): number {
  return BODY.rollDeg + LEGS.leanRoll * sway;
}

/**
 * The head's own breath at Breath 1, hh. The chin's net lift is
 * `breathHead`. With a body, the body warp already lifts the chin's cell
 * (all weight 1) by `breathBody`, so the head's own is
 * breathHead − breathBody, a slight drop. The neck island's
 * (breathBody − breathHead), relative to the head, then lands it at
 * breathBody, with the shoulders. Without a body, it is `breathHead`.
 */
export function headOwnBreath(hasBody: boolean): number {
  return hasBody
    ? AMPLITUDE.breathHead - AMPLITUDE.breathBody
    : AMPLITUDE.breathHead;
}
