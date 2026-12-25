/**
 * Everything a part does besides the head turn: the blink fold, gaze, brows,
 * mouth, hair sway, and the hang of hair and the neck's stillness under a
 * roll. Each is a per-vertex warp in the part's own ±0.5 space or a binding,
 * applied before the part's turn grid, so the turn carries it. Amplitudes are
 * the profile's (`profile.ts`).
 */

import {
  StandardParameter as P,
  type IkiBinding,
  type IkiGrid2DWarp,
  type IkiMesh,
  type IkiWarp,
} from "@ikijs/format";
import {
  bh,
  bw,
  clamp,
  columnRuns,
  cx,
  cy,
  DEG,
  fitQuadratic,
  meshPoints,
  roundTo,
  smoothstep,
  type Box,
} from "./layout";
import { AMPLITUDE, ROLL_DEG } from "./profile";
import { type LayerInput } from "./types";

/** Hair sway parameters' range: a physics output, in degrees of swing. */
export const SWAY_RANGE = 20;
/** The sway grows down the layer as (distance from its top)^SWAY_CURVE. */
const SWAY_CURVE = 1.4;
/** Long hair gives back all of a roll by hanging once it is this far below
 *  the chin, in head units, the share easing in from none at the chin. At
 *  1 hh the wide back hair of a picture import (2.5 face widths) collapsed
 *  a cell at the stress corner (ratio 0.09); as a share of the layer's own
 *  length, 0.35 at its end, the same hair swung as one sheet, an end
 *  rising about 100 px behind the shoulder. */
const HAIR_HANG_REACH = 2;
/** The share of a roll a side lock gives back by hanging from its root. */
const LOCK_HANG = 0.45;
/** Roll stops for the hang and the neck: the profile's roll (`ROLL_DEG`),
 *  which the linear blend between 0 and ±30 carries within about a pixel. */
export const Z_STOPS = [-30, 0, 30];

type Vec = [number, number];

/** A warp whose keyform at each value is the model-space displacement `f`
 *  gives each vertex (`i` its index), stored in the part's local units. */
export function localWarp(
  parameter: string,
  mesh: IkiMesh,
  box: Box,
  values: number[],
  f: (p: Vec, value: number, i: number) => Vec,
): IkiWarp {
  const pts = meshPoints(mesh, box);
  const w = bw(box);
  const h = bh(box);
  return {
    parameter,
    keyforms: values.map((value) => ({
      value,
      offsets: pts.flatMap((p, i) => {
        const [dx, dy] = f(p, value, i);
        return [roundTo(dx / w, 1e-4), roundTo(dy / h, 1e-4)];
      }),
    })),
  };
}

/** The roll AngleZ `v` gives a head that rolls `deg` at ±30, radians,
 *  CCW-positive (AngleZ is clockwise-positive, Live2D's). */
export const rollOf = (v: number, deg = ROLL_DEG): number =>
  (-v / 30) * deg * DEG;

/** How far past its own box, per side, a part's vertices can travel under
 *  its warps (each at its extremes, summed) and its translate bindings —
 *  the margin its turn grid must cover, or the engine clamps it flat. A
 *  two-parameter warp of `bends` counts with the warp on its own first
 *  parameter, corner by corner, since the two never reach further than there. */
export interface Reach {
  left: number;
  right: number;
  bottom: number;
  top: number;
}

export function motionReach(
  warps: IkiWarp[] | undefined,
  mesh: IkiMesh | undefined,
  box: Box,
  extra: Vec = [0, 0],
  bends: IkiGrid2DWarp[] = [],
): Reach {
  const out: Reach = {
    left: extra[0],
    right: extra[0],
    bottom: extra[1],
    top: extra[1],
  };
  if (mesh === undefined) return out;
  const pts = meshPoints(mesh, box);
  for (const warp of warps ?? []) {
    const corners = bends
      .filter((bend) => bend.parameter === warp.parameter)
      .flatMap(({ valuesX, keyforms2d }) =>
        keyforms2d.map(({ offsets }, k) => {
          const at = valuesX[k % valuesX.length];
          const own = warp.keyforms.find((f) => f.value === at)!.offsets;
          return offsets.map((v, i) => v + own[i]);
        }),
      );
    let l = 0;
    let r = 0;
    let b = 0;
    let t = 0;
    for (const offsets of [
      ...warp.keyforms.map((k) => k.offsets),
      ...corners,
    ]) {
      pts.forEach(([x, y], i) => {
        const px = x + offsets[2 * i] * bw(box);
        const py = y + offsets[2 * i + 1] * bh(box);
        l = Math.max(l, box.x0 - px);
        r = Math.max(r, px - box.x1);
        b = Math.max(b, box.y0 - py);
        t = Math.max(t, py - box.y1);
      });
    }
    out.left += l;
    out.right += r;
    out.bottom += b;
    out.top += t;
  }
  return out;
}

// --- eyes ---------------------------------------------------------------------

/** How far a shut eye's line sags at its middle below its ends, over the
 *  eye's width: the lids meet along the lower lid's curve. Less reads as a
 *  ruled line; more, with the lash mirrored onto it, as a grin. */
const BLINK_SAG = 0.16;
/** The drawn lash's thickness as the eye closes, of its drawn one, at each
 *  eye-open value (linear between): most of it until the eye is a tenth
 *  open, then down to nothing shut (`SHUT_BY`), where a shut lash
 *  (`shutLashFades`) is what shows. Thinner sooner, and a nearly shut eye's
 *  lash reads pale over a sliver of iris; anything left of it shut would lie
 *  on the closed line under a smiling eye's arch. */
const LASH_KEEP: readonly [open: number, keep: number][] = [
  [0, 0],
  [0.1, 0.6],
  [0.25, 0.85],
  [1, 1],
];
/** The closed lash is the drawn lash's body mirrored about its own middle,
 *  this much of its thickness: a drawn shut eye's lash hangs down. */
const CLOSED_LASH_KEEP = 0.95;
/** How many opacity bindings on the eye-open parameter bring a shut lash
 *  in: it shows at (1 - open)^n, so with 6 it is under a fifth until the eye
 *  is a quarter open. Fewer, and it ghosts over a half-shut eye. */
const SHUT_LASH_FADE = 6;
/** The closed lash's mesh: a column every this many px, CLOSED_LASH_ROWS
 *  rows from the body's top to its bottom, CLOSED_LASH_SPARE px past each. */
const CLOSED_LASH_STEP = 6;
const CLOSED_LASH_ROWS = 4;
const CLOSED_LASH_SPARE = 2;

/** How far a smiling shut eye's line arches, over the eye's width: its ends
 *  this far under its middle. The closed line's sag, turned over. */
const SMILE_ARCH = 0.16;

/** The line a smiling eye shuts on, model y at model x: an arch whose middle
 *  is `travel` of the eye's height down, where the closed line's ends are,
 *  and whose ends are SMILE_ARCH of the eye's width lower (never under the
 *  eye's bottom). */
export function smileLine(eye: Box, travel: number): (x: number) => number {
  const c = cx(eye);
  const half = bw(eye) / 2;
  return (x) => {
    const u = Math.max(-1.15, Math.min(1.15, (x - c) / half));
    return Math.max(
      eye.y0,
      eye.y1 - travel * bh(eye) - SMILE_ARCH * bw(eye) * u * u,
    );
  };
}

/** The line a shut eye closes on, model y at model x: its ends `travel` of
 *  the eye's height down from its top, its middle BLINK_SAG of the eye's
 *  width lower, though never under the eye's bottom (a long, low eye would
 *  otherwise shut below its own lower lid). Past the eye's ends it rises a
 *  little further and holds. */
export function closedLine(eye: Box, travel: number): (x: number) => number {
  const c = cx(eye);
  const half = bw(eye) / 2;
  return (x) => {
    const u = Math.max(-1.15, Math.min(1.15, (x - c) / half));
    return Math.max(
      eye.y0,
      eye.y1 - travel * bh(eye) - BLINK_SAG * bw(eye) * (1 - u * u),
    );
  };
}

/** The lower lid holds still until the eye is this far shut, then comes up to
 *  the closed line: a drawn half-lidded eye is the upper lid coming down, and
 *  a lower lid that rose with it cut the bottom off the iris. */
const LOWER_LID_FROM = 0.5;
/** By this eye-open value the white above the lash's middle has gone in under
 *  the lash. A cut's white can hold bits of the lid crease up there; the lash
 *  keeps its thickness as it comes down while the white shrinks, so they came
 *  out above it with the iris showing through. */
const WHITE_TUCKED_BY = 0.9;
/** What those rows keep of their height: under the lash still, and not so flat
 *  that a half-shut eye reads as a fold. */
const WHITE_TUCK_KEEPS = 0.25;

/** The eye white folds shut onto the closed line, the upper lid coming
 *  `travel` of the eye's height down at its ends; as its clip region closes,
 *  the iris is cut away rather than squashed. Shut, it has no height at all:
 *  any band left open shows a strip of iris under the lash. The rows under
 *  the line are the lower lid's (`LOWER_LID_FROM`); the ones over `lashMid`,
 *  the upper lash's middle where the eye has one, tuck in under it
 *  (`WHITE_TUCKED_BY`). A lower lash (`box`, drawn over the iris) folds onto
 *  the same line of its `eye`, so it moves with the white's rows and closes
 *  into the seam under the upper lash. */
export function blinkFold(
  param: string,
  mesh: IkiMesh,
  box: Box,
  travel: number,
  eye: Box = box,
  lashMid?: (x: number) => number,
): IkiWarp {
  const line = closedLine(eye, travel);
  const stops = [
    0,
    LOWER_LID_FROM,
    ...(lashMid === undefined ? [] : [WHITE_TUCKED_BY]),
    1,
  ];
  return localWarp(param, mesh, box, stops, ([x, y], v) => {
    if (v === 1) return [0, 0];
    const shut = line(x);
    if (y <= shut) {
      return [0, (1 - Math.min(1, v / LOWER_LID_FROM)) * (shut - y)];
    }
    const mid = Math.max(shut, lashMid?.(x) ?? y);
    const tucked = y > mid ? mid + WHITE_TUCK_KEEPS * (y - mid) : y;
    return [0, shut + v * (tucked - shut) - y];
  });
}

/** A lash's drawn body, in model space. */
export interface LashShape {
  /** The body's [top, bottom] at model x, or null where the lash has no
   *  paint in that column. */
  body(x: number): [number, number] | null;
  /** The body's middle at model x, carried level past its ends. */
  mid(x: number): number;
  /** The first and last model columns that hold paint. */
  x0: number;
  x1: number;
}

/**
 * The lash's body per column, off its `rowRuns`: the thickest run of its
 * paint, so a lid crease drawn apart above the lash, in the same layer, is
 * not the lash; a median over as many columns to each side as the lash is
 * thick (fewer toward an end) drops the flicks, which are thinner. Its
 * middle is the mean of 9 columns. A lash measured without runs is its box.
 */
export function lashShape(layer: LayerInput, b: Box): LashShape {
  // The crop's columns, the first at b.x0: a canvas of odd width puts that
  // on a half px, so nothing here is rounded to a whole model x.
  const left = b.x0;
  const n = layer.bbox.w;
  const runs: ([number, number] | null)[] = Array.from(
    { length: n },
    () => null,
  );
  if (layer.rowRuns === undefined) {
    runs.fill([b.y1, b.y0]);
  } else {
    for (const [col, list] of columnRuns(layer)) {
      const [top, bottom] = list.reduce((best, run) =>
        run[1] - run[0] > best[1] - best[0] ? run : best,
      );
      runs[col - layer.bbox.x] = [b.y1 - top, b.y1 - bottom];
    }
  }
  // A layer of soft paint alone has runs for no column: its box stands in.
  if (!runs.some((r) => r !== null)) runs.fill([b.y1, b.y0]);
  const painted = runs.flatMap((r, k) => (r === null ? [] : [k]));
  const near = (k: number) =>
    painted.reduce((best, q) =>
      Math.abs(q - k) < Math.abs(best - k) ? q : best,
    );
  const at = (x: number) => Math.max(0, Math.min(n - 1, Math.floor(x - left)));
  const thick = painted.map((k) => runs[k]![0] - runs[k]![1]);
  thick.sort((p, q) => p - q);
  const wide = Math.round(thick[thick.length >> 1]);
  const median = (k: number, i: 0 | 1) => {
    const v: number[] = [];
    // Even on both sides and inside this piece of paint, so a sloping end
    // keeps its slope and its point.
    let reach = 0;
    while (reach < wide && runs[k - reach - 1] && runs[k + reach + 1]) reach++;
    reach = Math.max(2, reach);
    for (let d = -reach; d <= reach; d++) {
      const r = runs[k + d];
      if (r) v.push(r[i]);
    }
    v.sort((p, q) => p - q);
    return v[Math.floor(v.length / 2)];
  };
  const body = (x: number): [number, number] | null =>
    runs[at(x)] === null ? null : [median(at(x), 0), median(at(x), 1)];
  return {
    body,
    mid: (x) => {
      let sum = 0;
      for (let d = -4; d <= 4; d++) {
        const k = near(Math.max(0, Math.min(n - 1, at(x) + d)));
        sum += (median(k, 0) + median(k, 1)) / 2;
      }
      return sum / 9;
    },
    x0: left + painted[0],
    x1: left + painted[painted.length - 1] + 1,
  };
}

/** The upper lash comes down onto the closed line, straightened along its
 *  own middle so that it lies on the line whatever arch it was drawn with,
 *  and thins to nothing as it lands (LASH_KEEP): shut, a shut lash is what
 *  shows (`closedLash`, `smileLashFold`). */
export function lashFold(
  param: string,
  mesh: IkiMesh,
  lash: Box,
  eye: Box,
  travel: number,
  shape: LashShape,
): IkiWarp {
  const line = closedLine(eye, travel);
  const keep = new Map(LASH_KEEP);
  const stops = LASH_KEEP.map(([open]) => open);
  return localWarp(param, mesh, lash, stops, ([x, y], v) => {
    if (v === 1) return [0, 0];
    const mid = shape.mid(x);
    return [0, mid + (1 - v) * (line(x) - mid) + keep.get(v)! * (y - mid) - y];
  });
}

/** The smiling lash, the other shut lash: the lash as drawn, come down whole
 *  onto the smile line with no thinning and no mirror, since a laughing eye
 *  is the lash's own arch, its flicks up. Like the closed lash it shows only
 *  as the eye shuts (`shutLashFades`). Shut it lies on the arch at any smile;
 *  `smileBend` takes it back to the shared shut line (the closed line at
 *  smile 0) at smile 0. */
export function smileLashFold(
  param: string,
  mesh: IkiMesh,
  lash: Box,
  eye: Box,
  travel: number,
  shape: LashShape,
): IkiWarp {
  const line = smileLine(eye, travel);
  return localWarp(param, mesh, lash, [0, 1], ([x], v) =>
    v === 1 ? [0, 0] : [0, line(x) - shape.mid(x)],
  );
}

/** How far the arch lies above the closed line at model x: the lift a smile
 *  gives the shut line. Positive across the eye's middle, negative toward its
 *  corners (|u| > 1/sqrt 2), where the arch's ends dip below the closed line's.
 *  It is of the two clamped lines, so it is read per vertex and never from a
 *  closed form. */
const smileLift = (eye: Box, travel: number): ((x: number) => number) => {
  const arch = smileLine(eye, travel);
  const closed = closedLine(eye, travel);
  return (x) => arch(x) - closed(x);
};

/**
 * What lets an eye's parts shut onto one line that bends with EyeSmile: at
 * eye-open `o` and smile `s` the line they come down on lies (1 - o) s lift
 * over where the 1D warps have it. Those already take each part to the closed
 * line at open 0, so this is a `warp2d` on (eye-open, smile) whose only
 * non-zero corner is the interaction: the lift at (open 0, smile 1) for the
 * white, the lower lash, the drawn lash and the closed lash, which then lie on
 * the arch (the closed lash's body straddling it), and, for the smiling lash,
 * whose 1D warp already goes to the arch, the lift taken back at (open 0,
 * smile 0). `shutsOn` is what the part's own 1D warp shuts it onto: the closed
 * line, which the smile then lifts, or the arch, which a smile 0 lowers.
 * Every other corner is an exact zero, so smile 0 and an open eye are the
 * part's 1D warps alone. Offsets are y only, at each vertex's rest x.
 *
 * The white and the lower lash (`lowerLid`) hold a lower lid, which stays until
 * `LOWER_LID_FROM`: carried down with the arch's ends, it hung out under the
 * eye half way through a smiling blink. So theirs has a stop there too, and a
 * second non-zero keyform at it (smile 1), where the rows under the line close
 * up between it and the eye's bottom.
 */
export function smileBend(
  eyeOpen: string,
  eyeSmile: string,
  mesh: IkiMesh,
  box: Box,
  eye: Box,
  travel: number,
  shutsOn: "closed" | "arch",
  lowerLid = false,
): IkiGrid2DWarp {
  const lift = smileLift(eye, travel);
  const line = closedLine(eye, travel);
  const h = bh(box);
  const sign = shutsOn === "closed" ? 1 : -1;
  const pts = meshPoints(mesh, box);
  /** The offsets at `open` and `smile`, + up. */
  const at = (open: number, smile: number) => {
    const moves = open < 1 && smile === (shutsOn === "closed" ? 1 : 0);
    return pts.flatMap(([x, y]) => {
      if (!moves) return [0, 0];
      let dy = sign * (1 - open) * lift(x);
      if (open > 0) {
        // On a shallow eye the line itself lies on the eye's bottom.
        const over = y - eye.y0;
        dy *= over > 0 ? Math.min(1, over / (line(x) - eye.y0)) : 0;
      }
      return [0, roundTo(dy / h, 1e-4)];
    });
  };
  const opens = lowerLid ? [0, LOWER_LID_FROM, 1] : [0, 1];
  return {
    parameter: eyeOpen,
    parameterY: eyeSmile,
    valuesX: opens,
    valuesY: [0, 1],
    keyforms2d: [0, 1].flatMap((smile) =>
      opens.map((open) => ({ offsets: at(open, smile) })),
    ),
  };
}

/** How far a full slant (EyeForm) brings the upper lid's lowered end down, of
 *  its way to the closed line: the inner end for a glare (-1), the outer for a
 *  sad eye (+1). Less for the outer: the lash is thick there, and its wing hung
 *  off the eye beyond it. */
const LID_GLARE = 0.9;
const LID_DROOP = 0.6;
/** Where along the eye's half-width an end of the lid is read: inside the
 *  corner, whose lash tapers. */
const LID_END = 0.85;
/** The most a slant takes of a column's height over the closed line. */
const SLANT_ROWS = 0.85;

/** The upper lash's drop at model x under a full slant, model units, at most
 *  0: straight from none at the end that stays to the most at the end that
 *  comes down, so the lash keeps the arch it was drawn with. Pulling each
 *  column its own share of the way to the closed line bent it into an S. */
export function lidSlant(
  eye: Box,
  travel: number,
  shape: LashShape,
  /** The inner end's side: -1 where it lies at smaller x (the character's
   *  left eye), +1 at larger. */
  inner: 1 | -1,
): (x: number, form: 1 | -1) => number {
  const line = closedLine(eye, travel);
  const c = cx(eye);
  const half = bw(eye) / 2;
  const most = (side: 1 | -1, share: number) => {
    const end = c + side * LID_END * half;
    return share * Math.max(0, shape.mid(end) - line(end));
  };
  const outer = inner === 1 ? -1 : 1;
  const glare = most(inner, LID_GLARE);
  const droop = most(outer, LID_DROOP);
  return (x, form) => {
    const [side, drop] = form < 0 ? [inner, glare] : [outer, droop];
    const u = Math.max(-1.15, Math.min(1.15, (x - c) / half));
    return -drop * Math.max(0, (1 + side * u) / 2);
  };
}

/**
 * An eye part's slant with EyeForm: a lattice on (eye-open, form) with stops
 * [0, 1] x [-1, 0, 1], non-zero only at open 1 and form -1 or +1, so a shut eye
 * and form 0 are the part's other warps alone and the lids still meet on one
 * line. A lash moves whole (`rows` left out); the white and the lower lash
 * move by their rows, all of the drop at the lash's middle and above, none at
 * the closed line and under it, which is the lower lid's. Toward the eye's
 * corner, where the lash tapers onto that line, they stop short of it
 * (`SLANT_ROWS`), or the rows would turn over.
 */
export function slantBend(
  eyeOpen: string,
  eyeForm: string,
  mesh: IkiMesh,
  box: Box,
  slant: (x: number, form: 1 | -1) => number,
  rows?: { line: (x: number) => number; lashMid: (x: number) => number },
): IkiGrid2DWarp {
  const h = bh(box);
  const pts = meshPoints(mesh, box);
  const zeros = () => pts.flatMap(() => [0, 0]);
  const at = (form: 1 | -1) =>
    pts.flatMap(([x, y]) => {
      let dy = slant(x, form);
      if (rows !== undefined) {
        const shut = rows.line(x);
        const span = rows.lashMid(x) - shut;
        const share = Math.max(0, Math.min(1, (y - shut) / span));
        dy = span > 0 ? share * Math.max(dy, -SLANT_ROWS * span) : 0;
      }
      return [0, roundTo(dy / h, 1e-4)];
    });
  return {
    parameter: eyeOpen,
    parameterY: eyeForm,
    valuesX: [0, 1],
    valuesY: [-1, 0, 1],
    keyforms2d: [zeros(), at(-1), zeros(), zeros(), zeros(), at(1)].map(
      (offsets) => ({ offsets }),
    ),
  };
}

/** What shows of a lid crease on a shut eye: the fold opens out as the lid
 *  comes down, and a drawn shut eye keeps a faint line of it. */
export const CREASE_SHUT = 0.5;

/** A lid crease comes down with the upper lash and turns from the open lid's
 *  arch to the shut lid's curve with it. Straightened as the lash is
 *  (`lashFold`), it lies shut as far over the closed line all along as it lay
 *  over the lash at the median of its columns: each column keeping its own
 *  distance left the inner end standing off the shut lash, since a drawn
 *  crease ends above the lash's tip. What is straightened is a quadratic
 *  through its line, which reads on into the soft ends a crease fades out in:
 *  those have no runs, and held level they came out as hooks. */
export function creaseFold(
  param: string,
  mesh: IkiMesh,
  crease: LayerInput,
  box: Box,
  eye: Box,
  travel: number,
  lashMid: (x: number) => number,
): IkiWarp {
  const line = closedLine(eye, travel);
  const own = lashShape(crease, box);
  const drawn: [number, number][] = [];
  for (let x = own.x0 + 0.5; x < own.x1; x++) drawn.push([x, own.mid(x)]);
  const fit = fitQuadratic(drawn);
  const arch = (x: number) => {
    if (fit === undefined) return cy(box);
    const t = x - fit.mean;
    return clamp(fit.a * t * t + fit.b * t + fit.c, box.y0, box.y1);
  };
  const gaps = drawn.map(([x, y]) => y - lashMid(x)).sort((p, q) => p - q);
  const over = gaps[gaps.length >> 1];
  return localWarp(param, mesh, box, [0, 1], ([x], v) =>
    v === 1 ? [0, 0] : [0, line(x) + over - arch(x)],
  );
}

/**
 * A shut lash's opacity bindings: SHUT_LASH_FADE on the eye-open parameter,
 * so it shows at (1 - open)^n, and one on the smile parameter that says
 * which of the two it is: the closed lash is whole at smile 0 and gone at 1
 * (`smiling` false), the smiling lash the reverse. A part's opacity bindings
 * multiply, and the drawn lash carries none, so an open eye is the same at
 * any smile; a shut eye between 0 and 1 shows both lashes, each in part, on
 * one line (`smileBend`).
 */
export function shutLashFades(
  eyeOpen: string,
  eyeSmile: string,
  smiling: boolean,
): IkiBinding[] {
  const fade = (parameter: string, shown: 0 | 1): IkiBinding => ({
    parameter,
    channel: "opacity",
    from: 1 - shown,
    to: shown,
  });
  return [
    ...Array.from({ length: SHUT_LASH_FADE }, () => fade(eyeOpen, 0)),
    fade(eyeSmile, smiling ? 1 : 0),
  ];
}

/**
 * The closed lash: the drawn lash's body mirrored about its own middle,
 * riding down to the closed line with the drawn lash and fading in over the
 * end of the blink (`shutLashFades`). A lash is drawn arched over an open
 * eye, its flicks up; mirrored it is the downward curve of a drawn shut eye.
 * Its mesh is a ribbon over the body alone, sampling the lash's own crop, so
 * no texture is added and nothing but the body is mirrored.
 */
export function closedLash(
  param: string,
  lash: Box,
  eye: Box,
  travel: number,
  shape: LashShape,
): { mesh: IkiMesh; warp: IkiWarp } {
  const line = closedLine(eye, travel);
  const xs: number[] = [];
  for (let x = shape.x0; x < shape.x1; x += CLOSED_LASH_STEP) xs.push(x);
  xs.push(shape.x1);
  const columns = xs.flatMap((x) => {
    const body = shape.body(Math.min(x, shape.x1 - 1));
    return body === null ? [] : [{ x, body }];
  });
  const vertices: number[] = [];
  const uvs: number[] = [];
  for (let r = 0; r <= CLOSED_LASH_ROWS; r++) {
    for (const { x, body } of columns) {
      const top = Math.min(lash.y1, body[0] + CLOSED_LASH_SPARE);
      const bottom = Math.max(lash.y0, body[1] - CLOSED_LASH_SPARE);
      const y = top + (r / CLOSED_LASH_ROWS) * (bottom - top);
      const mid = shape.mid(x);
      vertices.push(
        roundTo((x - cx(lash)) / bw(lash), 1e-5),
        roundTo(
          (mid - CLOSED_LASH_KEEP * (y - mid) - cy(lash)) / bh(lash),
          1e-5,
        ),
      );
      uvs.push(
        roundTo((x - lash.x0) / bw(lash), 1e-5),
        roundTo((lash.y1 - y) / bh(lash), 1e-5),
      );
    }
  }
  const n = columns.length;
  const indices: number[] = [];
  for (let r = 0; r < CLOSED_LASH_ROWS; r++) {
    for (let c = 0; c + 1 < n; c++) {
      const tl = r * n + c;
      const bl = tl + n;
      indices.push(bl, bl + 1, tl, tl, bl + 1, tl + 1);
    }
  }
  const mesh = { vertices, uvs, indices };
  return {
    mesh,
    warp: localWarp(param, mesh, lash, [0, 1], ([x], v) =>
      v === 1 ? [0, 0] : [0, line(x) - shape.mid(x)],
    ),
  };
}

/** Gaze: the iris (and pupil) travel within the white, a fraction of the
 *  iris's own width; a highlight is a reflection and travels half as far. */
export function gazeBindings(irisW: number, share = 1): IkiBinding[] {
  const gx = AMPLITUDE.gazeX * irisW * share;
  const gy = AMPLITUDE.gazeY * irisW * share;
  return [
    {
      parameter: P.EyeballX,
      channel: "translateX",
      from: -round1(gx),
      to: round1(gx),
    },
    {
      parameter: P.EyeballY,
      channel: "translateY",
      from: -round1(gy),
      to: round1(gy),
    },
  ];
}

export function gazeReach(irisW: number, share = 1): Vec {
  return [AMPLITUDE.gazeX * irisW * share, AMPLITUDE.gazeY * irisW * share];
}

// --- brows ----------------------------------------------------------------------

/** How far a brow raises and lowers, px. */
export function browReach(hh: number): number {
  return AMPLITUDE.brow * hh;
}

export function browBindings(side: "L" | "R", reach: number): IkiBinding[] {
  const y = side === "L" ? P.BrowLeftY : P.BrowRightY;
  const a = side === "L" ? P.BrowLeftAngle : P.BrowRightAngle;
  return [
    {
      parameter: y,
      channel: "translateY",
      from: -round1(reach),
      to: round1(reach),
    },
    { parameter: a, channel: "rotate", from: -BROW_TILT, to: BROW_TILT },
  ];
}
export const BROW_TILT = 15;

// --- mouth ----------------------------------------------------------------------

/** Where a mouth's Form bend and widen are centred, and how far they reach:
 *  the centre x, the half-width, and the corners' lift. A stack of mouth parts
 *  (the lip set) shares the frame of their union, so every part at the same x
 *  moves the same and the corners stay joined; the default is the part's own
 *  box, as the single closed mouth has always had. */
export interface MouthFrame {
  c: number;
  half: number;
  amp: number;
}

export const mouthFrameOf = (box: Box): MouthFrame => ({
  c: cx(box),
  half: bw(box) / 2,
  amp: 0.3 * bh(box),
});

/** Smile lifts the corners and widens the mouth a little; frown the reverse.
 *  `lift` is the share of a smile's corner lift (the bend's `u²` term) a
 *  vertex takes, 1 everywhere by default: the teeth hold their bottom edge
 *  with it (`teethLift`). The drop at the centre and the frown are not
 *  shared out. */
export function mouthForm(
  mesh: IkiMesh,
  box: Box,
  frame: MouthFrame = mouthFrameOf(box),
  lift: (p: Vec, i: number) => number = () => 1,
): IkiWarp {
  const { c, half, amp: a } = frame;
  return localWarp(P.MouthForm, mesh, box, [-1, 0, 1], (p, v, i) => {
    if (v === 0) return [0, 0];
    const x = p[0];
    const u = (x - c) / half;
    const widen = v > 0 ? 0.05 : 0.03;
    const share = v > 0 ? lift(p, i) : 1;
    return [v * widen * (x - c), v * a * (share * u * u - 0.3)];
  });
}

/** How far under its middle a full frown puts a shut mouth's corners, over
 *  the mouth's width: as far as a full smile lifts them on the corpus (0.19 to
 *  0.22). Under 0.15 it reads as a flat line at a face's size, and past 0.22
 *  the thinned line's tips break up. */
export const FROWN_DROP = 0.2;

/** What a frown lacks on a shut mouth. `mouthForm` bends every line by the
 *  same amount, and a lip set shuts on a line that smiles by itself, so a
 *  frown only straightened it. This adds, on the same bend, the `depth` that
 *  is missing (`frownDepth`), at mouth-open 0 and form -1 alone: the other
 *  three corners are exact zeros, so an open mouth, a smile and rest are the
 *  part's 1D warps alone. */
export function frownBend(
  mesh: IkiMesh,
  box: Box,
  { c, half }: MouthFrame,
  depth: number,
): IkiGrid2DWarp {
  const pts = meshPoints(mesh, box);
  return {
    parameter: P.MouthOpen,
    parameterY: P.MouthForm,
    valuesX: [0, 1],
    valuesY: [-1, 0],
    keyforms2d: [0, 1, 2, 3].map((k) => ({
      offsets: pts.flatMap(([x]) => {
        const u = (x - c) / half;
        return [
          0,
          k === 0 ? roundTo((-depth * (u * u - 0.3)) / bh(box), 1e-4) : 0,
        ];
      }),
    })),
  };
}

/** The open drawing grows out of the closed lips: shut, it is a line along
 *  its own top lip; open, it is as wide as the profile's mouth gets. */
export function mouthOpenGrow(mesh: IkiMesh, box: Box): IkiWarp {
  const c = cx(box);
  return localWarp(P.MouthOpen, mesh, box, [0, 1], ([x, y], v) =>
    v === 1
      ? [(AMPLITUDE.mouthOpenWidth - 1) * (x - c), 0]
      : [0, box.y1 + (y - box.y1) * 0.2 - y],
  );
}

/** The closed lips widen as they open (and fade). */
export function mouthWiden(
  mesh: IkiMesh,
  box: Box,
  frame: MouthFrame = mouthFrameOf(box),
): IkiWarp {
  const c = frame.c;
  return localWarp(P.MouthOpen, mesh, box, [0, 1], ([x], v) => [
    v * (AMPLITUDE.mouthOpenWidth - 1) * (x - c),
    0,
  ]);
}

// --- hair -------------------------------------------------------------------------

/** The root-pinned sway's share of `amp` at model y down a layer over `b`:
 *  none at its top, all of it at its bottom and below. */
function swayAt(b: Box, y: number): number {
  return Math.min(1, Math.max(0, (b.y1 - y) / bh(b))) ** SWAY_CURVE;
}

/** Root-pinned sway: the top of the layer stays, its ends swing `amp` px at
 *  full sway. */
export function hairSway(
  param: string,
  mesh: IkiMesh,
  box: Box,
  amp: number,
): IkiWarp {
  return localWarp(
    param,
    mesh,
    box,
    [-SWAY_RANGE, 0, SWAY_RANGE],
    ([, y], v) => [(v / SWAY_RANGE) * amp * swayAt(box, y), 0],
  );
}

/**
 * Where a lock leaves the bangs it may already be swinging nearly as
 * far as its tip. Spend only the remaining travel over the free length:
 * blending into a fresh root-pinned swing kinks the lock below the join.
 */
export function lockSway(
  param: string,
  mesh: IkiMesh,
  box: Box,
  amp: number,
  attach: { box: Box; rootEnd: number },
): IkiWarp {
  const start = swayAt(attach.box, attach.rootEnd);
  const free = { ...box, y1: attach.rootEnd };
  return localWarp(
    param,
    mesh,
    box,
    [-SWAY_RANGE, 0, SWAY_RANGE],
    ([, y], v) => {
      const share =
        y >= attach.rootEnd
          ? swayAt(attach.box, y)
          : start + (1 - start) * swayAt(free, y);
      return [(v / SWAY_RANGE) * amp * share, 0];
    },
  );
}

/**
 * Hang under a roll: the head rotates `deg` about `pivot` at AngleZ ±30;
 * each vertex is turned back by `weight(y, i)` of that. The head's world roll
 * is `ROLL_DEG`; on a body its own roll is that less the body's roll at the
 * chin (`headOwnRoll`). The neck undoes all of the head's own roll, so it
 * rides the torso; long hair undoes more of the world roll the further it
 * is under the chin (`hairHangWeight`), so it hangs rather than swinging out
 * like a board.
 */
export function tiltHang(
  mesh: IkiMesh,
  box: Box,
  pivot: Vec,
  weight: (y: number, i: number) => number,
  deg = ROLL_DEG,
): IkiWarp {
  return localWarp(P.AngleZ, mesh, box, Z_STOPS, ([x, y], v, i) => {
    const g = weight(y, i);
    if (g === 0 || v === 0) return [0, 0];
    const a = -g * rollOf(v, deg);
    const px = x - pivot[0];
    const py = y - pivot[1];
    return [
      pivot[0] + px * Math.cos(a) - py * Math.sin(a) - x,
      pivot[1] + px * Math.sin(a) + py * Math.cos(a) - y,
    ];
  });
}

/** Long hair's hang weight, by height alone: none at and above the pivot (the
 *  chin), all of the roll from `HAIR_HANG_REACH` head units below it down, so
 *  hair lying on the shoulders rides the torso and a fringe rolls with the
 *  head. Every hair layer reads the same weight at a row, whatever its own
 *  length, so the front and the back hair hang together. */
export function hairHangWeight(
  pivotY: number,
  hh: number,
): (y: number) => number {
  return (y) => smoothstep(pivotY, pivotY - HAIR_HANG_REACH * hh, y);
}

/** A side lock's hang weight, for a `tiltHang` about the lock's root (where
 *  it leaves the bangs) rather than the head's pivot: none on the root the
 *  bangs hide, LOCK_HANG past the root band (`free`, the face's share of its
 *  motion, `sideRootBlend`). The weight rises where the lever arm is the
 *  band's own height, so no lock folds, however short. Hung about the
 *  head's pivot from the chin down, as the long hair is, a lock ending just
 *  past the chin folded its tip at ±30, and one eased over a head height
 *  below the chin instead rolled with the head like a board (3 px of hang at
 *  the tip of a lock reaching the collar). */
export function lockHangWeight(
  free: (y: number) => number,
): (y: number) => number {
  return (y) => LOCK_HANG * free(y);
}

const round1 = (v: number) => roundTo(v, 0.1);
