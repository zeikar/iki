/**
 * The head's frame of reference, read off the layers: where its turn axis
 * runs, its eye row and chin (and so the profile's head unit), the face
 * plate's painted rows, the neck the face layer carries and the jaw line that
 * separates the two, and the silhouette the measured head draws.
 */

import { boxOfLayer, clamp, cx, cy, fitQuadratic, type Box } from "./layout";
import { mouthAnchor } from "./mouth";
import type { HeadEdges, LayerInput } from "./types";

export interface Neck {
  /** Where the jaw's outline meets the neck's sides, model y. */
  topY: number;
  /** The neck's half-width there. */
  half: number;
  /** The widest the neck gets below that (a flare into the collar). */
  span: number;
  /** Its narrowest, between the two: where its outline runs. */
  waist: number;
  /** Under a measured jaw stroke, given the chin's slide: how far from the
   *  axis the cut draws the end of the chin's shade band (see JAW_SHADE). */
  bandEnd?: number;
}

/** An ear on the plate's side: a band of rows where the outline juts out past
 *  the head's own and back in, or a layer of its own reaches out past it. */
export interface Ear {
  /** The band's top and bottom rows, model y. */
  top: number;
  bottom: number;
  /** The head's own half-width on row `y` of the band, under the ear. */
  attachAt(y: number): number;
  /** The ear's widest half-width. */
  outer: number;
  /** Where the head island of a face drawn without a neck ends on row `y`
   *  of the band, as a half-width: `attachAt` and `EAR_EDGE`. (With a neck
   *  the cut's low filter over three columns carries it about as far.) */
  edgeAt(y: number): number;
  /** True on a layer of its own (`ear_*`). */
  layered: boolean;
}

/** How far outside the line under an ear the head island runs, px. That line
 *  is straight between the rows just outside the ear, and a cheek's drawn
 *  outline bows a little off it: with this the outline stays whole on the
 *  head when the head slides over the ear, and what the head carries past it
 *  is a few px of the ear's root. */
export const EAR_EDGE = 3;

export interface HeadFrame {
  canvasW: number;
  canvasH: number;
  face: Box;
  /** The head's vertical centre line, model x: the face plate's centre, an
   *  ear painted on one side only left out. */
  axisX: number;
  /** The eye row (the iris centres), model y. */
  eyeY: number;
  mouthY: number;
  /** The chin tip — the jaw outline's lowest point — model y. */
  chinY: number;
  /** The column of the plate's lowest paint, model x: the chin's tip on a
   *  face drawn without a neck. */
  tipX: number;
  /** The profile's head unit `hh`, px: the eye row → the chin tip. */
  hh: number;
  /** Half the face plate's painted width on row `y`. Given a side, how far
   *  from the axis its paint reaches there, where the sides are read apart
   *  (`readApart`). */
  paintedHalfAt(y: number, side?: -1 | 1): number;
  /** How far the skin the features turn over reaches from the axis on `side`
   *  of row `y`: `paintedHalfAt`, or an ear's own layer past it. */
  skinHalfAt(y: number, side: -1 | 1): number;
  /** Half the head's own width on row `y`: `paintedHalfAt` with the ears
   *  replaced by the head's outline under them. */
  headHalfAt(y: number): number;
  /** The face plate's widest half-width. */
  wMax: number;
  /** The head's own widest half-width, its ears left out. */
  headMax: number;
  /** The head's own widest reach from the axis on `side`. */
  headReach(side: -1 | 1): number;
  /** Whether the face carried a measured row profile. */
  hasProfile: boolean;
  /** The neck the face layer carries below its jaw, if any. */
  neck?: Neck;
  /** The ear on `side`, if any. */
  earOn(side: -1 | 1): Ear | undefined;
  /** The head's lower boundary at column x, model y: just under the jaw's
   *  outline across the neck, just under the plate's own edge elsewhere.
   *  What lies below it (the neck) stays with the body. */
  cutAt(x: number): number;
  /** Where the plate ends at the jaw. The cut uses the first painted
   *  row below the ear, motion its smoothed height above the chin. */
  jaw?: {
    tip: number;
    topAt(x: number): number;
    edgeAt(x: number): number;
    height(x: number): number;
  };
  /** The rows the plate's width change is read at. */
  cheekY: number;
  jawY: number;
  /** The held silhouette's edges at the eye row, model x. */
  shellLeft: number;
  shellRight: number;
  /** True when a measured head (hair) is wider than the face plate. */
  hairShell: boolean;
  /** The head half-width the turn cues are fractions of. */
  holdBase: number;
  /** A hair layer's opaque runs on the pixel row holding model y, as model x
   *  boundaries `[start0, end0, start1, end1, …]` (its `rowRuns`); `[]` off
   *  its crop, `undefined` when the layer is absent or carries none. */
  hairRuns(
    role: "hair_front" | "hair_back" | "hair_side_L" | "hair_side_R",
    y: number,
  ): number[] | undefined;
  /** The face's runs on model row `y`, as `hairRuns` answers them. */
  faceRuns(y: number): number[] | undefined;
  /** Whether the back hair is painted on the canvas's last row, which cuts it
   *  off there: its runs on that row, or without runs, its crop reaching it. */
  backHairCut: boolean;
}

/** The outermost edge of `runs` (model x boundaries) on `side` of the axis:
 *  the last run's end on +x, the first run's start on −x; `undefined` when
 *  no run reaches past the axis on that side. */
export function outerEdge(
  runs: number[],
  axisX: number,
  side: -1 | 1,
): number | undefined {
  if (runs.length === 0) return undefined;
  const x = side > 0 ? runs[runs.length - 1] : runs[0];
  return side * (x - axisX) > 0 ? x : undefined;
}

/** How far the run of `runs` holding the pixel just inside boundary `x` on
 *  `side` reaches inward of `x` and outward past it, px; 0 both where that
 *  pixel is transparent. A run beyond a gap does not count. */
export function runReach(
  runs: number[],
  x: number,
  side: -1 | 1,
): { inward: number; outward: number } {
  // The pixel just inside x: [x − 1, x) on +x, [x, x + 1) on −x.
  const px = side > 0 ? x - 1 : x;
  for (let k = 0; k < runs.length; k += 2) {
    const [a, b] = [runs[k], runs[k + 1]];
    if (a <= px && px + 1 <= b) {
      return side > 0
        ? { inward: x - a, outward: b - x }
        : { inward: b - x, outward: x - a };
    }
  }
  return { inward: 0, outward: 0 };
}

/** Rows filled in; `null` without a usable profile. */
function filledProfile(rows: number[] | undefined): number[] | null {
  if (rows === undefined || !rows.some((v) => v > 0)) return null;
  const out = rows.slice();
  const first = out.findIndex((v) => v > 0);
  for (let i = 0; i < first; i++) out[i] = out[first];
  for (let i = first + 1; i < out.length; i++)
    if (!(out[i] > 0)) out[i] = out[i - 1];
  return out;
}

/** A light box filter: a stray pixel on the outline must not move the cut. */
const smoothProfile = (rows: number[]): number[] =>
  boxSmooth(rows, Math.max(1, Math.round(rows.length * 0.01)));

/** Where an ear juts out: the outline steps out by EAR_STEP of the plate's
 *  widest half-width within EAR_ROWS rows, and back in below. */
const EAR_STEP = 0.03;
const EAR_ROWS = 3;
const earStep = (wMax: number) => Math.max(4, EAR_STEP * wMax);

/**
 * An ear on the plate's outline: a step out, a band at least a tenth of the
 * eye→chin span tall, and a step back in, all above the chin. The head's own
 * outline under it is the line between the rows just outside the band. The
 * band ends on the last row that steps back in, not the first: a lobe that
 * slopes toward the head reads as a step in rows before the outline is back
 * on the head, and a line ending there would leave a wedge of the ear on the
 * head's side of it.
 */
function findEars(
  raw: number[],
  wMax: number,
  firstRow: number,
  lastRow: number,
  minRows: number,
  maxRows: number,
): { top: number; bottom: number } | undefined {
  const step = earStep(wMax);
  for (let t = Math.max(firstRow, EAR_ROWS); t < lastRow; t++) {
    if (raw[t] - raw[t - EAR_ROWS] < step) continue;
    for (let b = t + minRows; b <= Math.min(lastRow, t + maxRows); b++) {
      if (raw[b - EAR_ROWS] - raw[b] >= step) {
        // Any further step in within an ear's least height of the first
        // is the same ear's end (measured from the first, so a steep jaw
        // below cannot carry the band on down to the chin).
        let end = b;
        for (let k = b + 1; k <= Math.min(lastRow, b + minRows); k++) {
          if (raw[k - EAR_ROWS] - raw[k] >= step) end = k;
        }
        return { top: t - EAR_ROWS, bottom: end };
      }
    }
    return undefined;
  }
  return undefined;
}

/** One value per side of the axis. */
type Sides = Record<-1 | 1, number[]>;

/** The crop rows an ear's outline steps out and back in on. */
interface Band {
  top: number;
  bottom: number;
}

/** A face whose two sides are read apart. */
interface Apart {
  axisX: number;
  /** Each side's ear, where it has one. */
  bands: Partial<Record<-1 | 1, Band>>;
  /** Per crop row, how far the paint reaches from the axis on each side. */
  reach: Sides;
}

/**
 * A face whose sides half a row's span describes neither of, read off its
 * runs: an ear on one side only, or two that one band of rows (`pair`, found
 * on the half spans) does not hold, as on a tilted head. `undefined` for any
 * other plate, and without runs: it is read as even.
 *
 * A lone ear moves the plate's centre off the head's, so there the axis is the
 * middle of the head without it. One side's outline alone can miss an ear
 * whose lobe slopes in too evenly to step, so the head has to bear it out: a
 * lone ear moves the middle by half of what juts out, a pair hardly at all,
 * and toward the eyes' (`eyesX`). An ear also moves it by `least`, the step a
 * half-width shows one by, or it is some bump; so do two.
 */
function readApart(
  face: LayerInput,
  eyesX: number,
  least: number,
  pair: Band | undefined,
  find: (reach: number[]) => Band | undefined,
  eyeRow: number | undefined,
  layered: boolean,
): Apart | undefined {
  const middle = face.bbox.x + face.cropW / 2;
  const cropX = middle - face.canvasW / 2;
  const reachOf = (side: -1 | 1): number[] | undefined => {
    const rows = face.rowRuns?.map((runs) =>
      runs.length === 0
        ? undefined
        : side * ((side > 0 ? runs[runs.length - 1] : runs[0]) - middle),
    );
    let last = rows?.find((v) => v !== undefined);
    if (rows === undefined || last === undefined) return undefined;
    return rows.map((v) => (last = v ?? last!));
  };
  const left = reachOf(-1);
  const right = reachOf(1);
  if (left === undefined || right === undefined) return undefined;
  if (layered)
    return {
      axisX: cropX,
      bands: {},
      reach: { [-1]: left, [1]: right } as Sides,
    };
  const bands = { [-1]: find(left), [1]: find(right) };
  const [l, r] = [bands[-1], bands[1]];
  const juts = (rows: number[], band: Band) =>
    Math.max(...underEar(rows, band).map((v, k) => rows[k] - v));
  if (l !== undefined && r !== undefined) {
    // One side's step shows half as wide in a half-width.
    if (Math.min(juts(left, l), juts(right, r)) < 2 * least) return undefined;
    const held = (b: Band) =>
      pair !== undefined &&
      b.top >= pair.top - EAR_ROWS &&
      b.bottom <= pair.bottom + EAR_ROWS;
    if (held(l) && held(r)) return undefined;
    // Two ears on different rows still share some with the pair's. A step
    // clear of them all is not an ear (a strip of temple over it, say).
    const clear = (b: Band) =>
      pair !== undefined &&
      (b.bottom <= pair.top + EAR_ROWS || b.top >= pair.bottom - EAR_ROWS);
    if (clear(l) || clear(r)) return undefined;
    return { axisX: cropX, bands, reach: { [-1]: left, [1]: right } as Sides };
  }
  const band = l ?? r;
  if (band === undefined) return undefined;
  // Both sides over the same rows, or a round skull bulges past the line.
  const a = underEar(left, band);
  const b = underEar(right, band);
  let shift = (Math.max(...b) - Math.max(...a)) / 2;
  const [side, own, other] =
    l === undefined ? [1, right, left] : [-1, left, right];
  const jut = juts(own, band);
  const towardEyes = (dx: number) =>
    -side * dx >= least &&
    Math.abs(cropX + dx - eyesX) < Math.abs(cropX - eyesX);
  if (-side * shift < jut / 4 || !towardEyes(shift)) {
    // A tilted crown can set the widest column on the bare side. Before
    // mirroring an ear there, check the centre at eye level. The band must
    // show a full step on just one side, as for the two sides above.
    if (
      eyeRow === undefined ||
      !pair ||
      jut < 2 * least ||
      juts(other, band) >= 2 * least
    )
      return undefined;
    shift = (b[eyeRow] - a[eyeRow]) / 2;
    if (!towardEyes(shift)) return undefined;
  }
  return {
    axisX: cropX + shift,
    bands,
    reach: {
      [-1]: left.map((v) => v + shift),
      [1]: right.map((v) => v - shift),
    } as Sides,
  };
}

/** `rows` with an ear's band replaced by the line under it, between the rows
 *  just outside the band. */
function underEar(rows: number[], { top, bottom }: Band): number[] {
  const [a, b] = [rows[top], rows[bottom]];
  return rows.map((v, r) =>
    r > top && r < bottom
      ? a + ((b - a) * (r - top)) / Math.max(1, bottom - top)
      : v,
  );
}

function boxSmooth(v: number[], k: number): number[] {
  return v.map((_, i) => {
    let s = 0;
    let n = 0;
    for (let j = i - k; j <= i + k; j++) {
      if (j < 0 || j >= v.length) continue;
      s += v[j];
      n++;
    }
    return s / n;
  });
}

const JAW_REACH = 0.55;

/** Follow the continuous paint down from the middle of the jaw. Keeping
 *  the last row's midpoint lets the tip fall either side of the axis without
 *  picking up detached strokes beside it. Interpolate between pixel centres
 *  so subpixel mesh columns follow one curve. */
function jawContour(
  face: Box,
  axisX: number,
  hh: number,
  runs: HeadFrame["faceRuns"],
  earOn: HeadFrame["earOn"],
): HeadFrame["jaw"] {
  const h = Math.ceil(JAW_REACH * hh);
  if (!runs(face.y0 + 0.5)) return;
  const heights = Array<number>(Math.ceil(face.x1 - face.x0)).fill(h);
  let tip = axisX;
  for (let r = h - 1; r >= 0; r--) {
    const row = runs(face.y0 + r + 0.5)!;
    const x = face.x0 + Math.floor(tip - face.x0);
    const { inward, outward } = runReach(row, x, -1);
    if (!inward) continue;
    heights.fill(r, Math.max(0, x - outward - face.x0), x + inward - face.x0);
    tip = x + (inward - outward) / 2;
  }
  if (heights.every((v) => v === h)) return;
  const ys = boxSmooth(heights, Math.max(1, Math.round(0.015 * hh)));
  return {
    tip,
    topAt(x) {
      const ear = earOn(x < axisX ? -1 : 1);
      return Math.min(face.y0 + JAW_REACH * hh, ear?.bottom ?? Infinity);
    },
    edgeAt(x) {
      const i = clamp(Math.floor(x - face.x0), 0, heights.length - 1);
      return face.y0 + heights[i];
    },
    height(x) {
      const q = clamp(x - face.x0 - 0.5, 0, ys.length - 1);
      const i = Math.floor(q);
      return ys[i] + (q - i) * (ys[Math.ceil(q)] - ys[i]);
    },
  };
}

/** How far under the jaw's outline the cut runs, px: the stroke's
 *  antialiased fringe stays on the head. */
const CUT_MARGIN = 2;
/** The cut takes the lowest of each column's neighbours this many columns
 *  either side, and is read linearly between columns. On a jaw rising away
 *  from the chin, that draws the cut's shape — the shade band's end among it
 *  — up to one column more than that further out. */
const CUT_LOW = 3;
/** How much of a depth under the jaw's line holds at offset d from the axis:
 *  all of it under the chin, thinning evenly to none at the neck's outline,
 *  where the outline's own first pixels lie. The cut's fringe margin thins
 *  so, and the depth the neck's hidden rows sample the drawing at. */
export function fadeToOutline(d: number, nk: Neck): number {
  return Math.max(0, 1 - d / nk.waist);
}

/** A measured stroke is the jaw's only if it runs within STROKE_SLACK px of
 *  the median of the STROKE_RUN columns either side of it. */
const STROKE_RUN = 4;
const STROKE_SLACK = 6;
/** Under a measured jaw stroke, the dark band a chin casts on the neck goes
 *  with the chin too (hh): left on the neck, it reads as a second jaw line
 *  once the chin slides off it. It goes only as far as a full turn keeps it
 *  on the neck: given the chin's slide at AngleX 30, the cut draws the
 *  band's end no nearer the waist than that slide and a CUT_MARGIN, so at
 *  ±30 the end lands at least 2 px inside the neck's outline. Carried
 *  further, a turn slides it past the outline, an unlined wedge of neck over
 *  the outline's top. */
const JAW_SHADE = 0.05;

export function buildHeadFrame(
  layers: LayerInput[],
  opts: {
    headHalfWidth?: number;
    headEdges?: HeadEdges;
    projected?: boolean;
    /** The chin's slide at AngleX 30, px. Without it the chin's shade band
     *  reaches the neck's outline. */
    chinSlide?: number;
  },
): HeadFrame {
  const byRole = new Map(layers.map((l) => [l.role, l]));
  const faceLayer = byRole.get("face")!;
  const { canvasW, canvasH } = faceLayer;
  const face = boxOfLayer(faceLayer);
  let axisX = cx(face);
  const plateHalf = faceLayer.cropW / 2;

  const centreY = (role: string) => {
    const l = byRole.get(role);
    return l === undefined ? undefined : cy(boxOfLayer(l));
  };
  const pair = (a: string, b: string) => {
    const ya = centreY(a);
    const yb = centreY(b);
    return ya === undefined || yb === undefined ? undefined : (ya + yb) / 2;
  };
  const eyeY = pair("iris_L", "iris_R") ?? pair("eye_L", "eye_R")!;
  const mouthY = mouthAnchor(byRole).at.y;
  const eyes = (["eye_L", "eye_R"] as const).map((r) =>
    cx(boxOfLayer(byRole.get(r)!)),
  );
  const eyesX = (eyes[0] + eyes[1]) / 2;
  const earLayers = [byRole.get("ear_L"), byRole.get("ear_R")].filter(
    (l) => l !== undefined,
  );
  const earLayerOn = (side: -1 | 1) =>
    earLayers.find((l) => side * (cx(boxOfLayer(l)) - axisX) > 0);
  /** How far an ear's own layer reaches from the axis on canvas row `row`. */
  const earReach = (side: -1 | 1, row: number): number => {
    const l = earLayerOn(side);
    const runs = l?.rowRuns?.[row - l.bbox.y];
    if (!runs?.length) return -Infinity;
    const x = side > 0 ? runs[runs.length - 1] : runs[0];
    return side * (x - canvasW / 2 - axisX);
  };

  // Model y of crop row r's centre, and of its lower boundary.
  const rowY = (r: number) => canvasH / 2 - (faceLayer.bbox.y + r + 0.5);
  const raw = filledProfile(faceLayer.rowHalfWidths);
  const profile = raw === null ? null : smoothProfile(raw);

  let wMax = plateHalf;
  let paintedHalfAt: HeadFrame["paintedHalfAt"] = () => plateHalf;
  let neck: Neck | undefined;
  let earOn: HeadFrame["earOn"] = () => undefined;
  let headHalfAt: (y: number) => number = (y) => paintedHalfAt(y);
  let headMax = plateHalf;
  let headReach: HeadFrame["headReach"] = () => headMax;
  let chinY = face.y0;
  let cutAt: (x: number) => number = () => face.y0 - 1;

  if (profile !== null && raw !== null) {
    wMax = Math.max(...profile);
    headMax = wMax;
    let widestRow = 0;
    for (let r = 0; r < profile.length; r++) {
      if (profile[r] >= wMax - 0.5) widestRow = r;
    }
    const readRows = (rows: number[]) => (y: number) => {
      const r = canvasH / 2 - y - faceLayer.bbox.y - 0.5;
      const i = clamp(Math.floor(r), 0, rows.length - 1);
      const j = Math.min(i + 1, rows.length - 1);
      return rows[i] + (rows[j] - rows[i]) * clamp(r - i, 0, 1);
    };

    const rowOf = (y: number) =>
      Math.round(canvasH / 2 - y - faceLayer.bbox.y - 0.5);
    const earsIn = (rows: number[], chin: number) => {
      // With the ears on layers of their own, what juts out here is the head's.
      if (earLayers.length > 0) return undefined;
      const span = Math.max(1, eyeY - chin);
      // A high crop can put the ear in the plate's top fifth. Projection
      // includes the temple, or its forehead narrows by an entire ear.
      const first = Math.round(0.2 * rows.length);
      return findEars(
        rows,
        wMax,
        opts.projected ? Math.min(first, rowOf(eyeY + 0.4 * span)) : first,
        Math.min(rows.length - 1, rowOf(chin)),
        Math.round(0.1 * span),
        Math.round(0.8 * span),
      );
    };
    let apart: Apart | undefined;

    // Ears, looked for by `earsIn` above the chin: a side's rows with their
    // band replaced by the head's own outline under them (a
    // line between the rows just outside the band).
    const sideOf = (rows: number[], band: Band | undefined) => {
      if (band === undefined) return { head: smoothProfile(rows) };
      const { top, bottom } = band;
      const under = underEar(rows, band);
      const attach = readRows(under);
      const inBand = (y: number) => clamp(y, rowY(bottom), rowY(top));
      const ear: Ear = {
        top: rowY(top) + 0.5,
        bottom: rowY(bottom) - 0.5,
        attachAt: (y) => attach(inBand(y)),
        outer: Math.max(...rows.slice(top, bottom + 1)),
        edgeAt: (y) => attach(inBand(y)) + EAR_EDGE,
        layered: false,
      };
      return { head: smoothProfile(under), ear, band };
    };
    // An ear on a layer of its own hides none of the head's outline: its band
    // is the rows it reaches out past that on.
    const layeredSide = (rows: number[], side: -1 | 1) => {
      const past = rows.flatMap((w, r) =>
        earReach(side, faceLayer.bbox.y + r) > w ? [r] : [],
      );
      if (past.length === 0) return { head: smoothProfile(rows) };
      const band = { top: past[0], bottom: past[past.length - 1] };
      const attach = readRows(rows);
      const inBand = (y: number) => clamp(y, rowY(band.bottom), rowY(band.top));
      const ear: Ear = {
        top: rowY(band.top) + 0.5,
        bottom: rowY(band.bottom) - 0.5,
        attachAt: (y) => attach(inBand(y)),
        outer: Math.max(
          ...past.map((r) => earReach(side, faceLayer.bbox.y + r)),
        ),
        edgeAt: (y) => attach(inBand(y)) + EAR_EDGE,
        layered: true,
      };
      return { head: smoothProfile(rows), ear, band };
    };
    const rawRows = raw;
    const earless = (chin: number) => {
      const plate = sideOf(rawRows, earsIn(rawRows, chin));
      const { reach, bands } = apart ?? {};
      const read = (side: -1 | 1) =>
        earLayers.length > 0
          ? layeredSide(reach?.[side] ?? rawRows, side)
          : reach
            ? sideOf(reach[side], bands?.[side])
            : plate;
      const left = read(-1);
      const right = read(1);
      earOn = (side) => (side < 0 ? left : right).ear;
      return {
        mean: left.head.map((v, r) => (v + right.head[r]) / 2),
        of: { [-1]: left, [1]: right } as Record<-1 | 1, typeof left>,
      };
    };

    // A neck: below the jaw the plate settles onto a narrow plateau that
    // runs on for a while (the last few rows are the neck's own cut edge).
    // A detached stroke beside the chin can hold the outer span wide right
    // to the last row. Follow the run crossing the axis for projection.
    // The parallax cut and all its travel were sized from the whole span.
    const runs = opts.projected ? faceLayer.rowRuns : undefined;
    const centre = Math.floor(canvasW / 2 + axisX);
    const jawProfile = runs?.some((row) => row.length > 2)
      ? smoothProfile(
          rawRows.map((width, i) => {
            const row = runs[i];
            if (row.length <= 2) return width;
            const { inward, outward } = runReach(row, centre, -1);
            return (inward + outward) / 2 || width;
          }),
        )
      : profile;
    const n = profile.length;
    const tail = Math.max(1, Math.floor(n * 0.05));
    let minW = Infinity;
    for (let r = widestRow; r < n - tail; r++)
      minW = Math.min(minW, jawProfile[r]);
    if (Number.isFinite(minW) && minW < 0.7 * wMax) {
      const threshold = minW + 0.15 * (wMax - minW);
      let neckRow = -1;
      for (let r = widestRow + 1; r < n; r++) {
        if (jawProfile[r] <= threshold) {
          neckRow = r;
          break;
        }
      }
      if (neckRow >= 0 && n - neckRow >= 0.12 * n) {
        let span = 0;
        let waist = Infinity;
        for (let r = neckRow; r < n; r++) {
          span = Math.max(span, profile[r]);
          if (r < n - tail) waist = Math.min(waist, profile[r]);
        }
        neck = {
          topY: rowY(neckRow),
          half: profile[neckRow],
          span,
          waist: Math.min(waist, profile[neckRow]),
        };
      }
    }

    // The chin where no stroke marks it: the anime proportion, kept between
    // the neck's top and its bottom. Without a neck, the plate's own end.
    const plainChin =
      neck === undefined
        ? face.y0
        : clamp(
            mouthY - 0.55 * (eyeY - mouthY),
            face.y0 + 0.4 * (neck.topY - face.y0),
            neck.topY,
          );
    // The axis comes before the measured chin, which is looked for beside it.
    const chinned = (rows: number[]) => earsIn(rows, plainChin);
    apart = readApart(
      faceLayer,
      eyesX,
      earStep(wMax),
      chinned(raw),
      chinned,
      opts.projected && !neck ? clamp(rowOf(eyeY), 0, n - 1) : undefined,
      earLayers.length > 0,
    );
    if (apart !== undefined) axisX = apart.axisX;
    const even = readRows(profile);
    const painted = apart && {
      [-1]: readRows(smoothProfile(apart.reach[-1])),
      [1]: readRows(smoothProfile(apart.reach[1])),
    };
    paintedHalfAt = (y, side) =>
      side === undefined || painted === undefined ? even(y) : painted[side](y);

    if (neck !== undefined) {
      const nk = neck;
      // Where the measurer found the jaw's stroke, per crop column: model y
      // of its lower boundary — only inside the neck, and only between the
      // neck's top and its bottom (a dark mark anywhere else is not a jaw).
      const jaw = faceLayer.jawRows;
      const rawStroke = (i: number): number | undefined => {
        const row = jaw?.[i];
        if (row === undefined || row < 0) return undefined;
        const y = canvasH / 2 - (row + 1);
        return y <= nk.topY + 2 && y > face.y0 + 0.1 * (nk.topY - face.y0)
          ? y
          : undefined;
      };
      // A jaw line runs on from column to column: a stroke far off its
      // neighbours' is some other mark the scan met (a collar, a choker, a
      // column that slipped through the line's antialiasing), not the jaw.
      const strokes = Array.from({ length: faceLayer.cropW }, (_, i) =>
        rawStroke(i),
      );
      const strokeAt = (i: number): number | undefined => {
        const y = strokes[i];
        if (y === undefined) return undefined;
        const near: number[] = [];
        for (let j = i - STROKE_RUN; j <= i + STROKE_RUN; j++) {
          const v = strokes[j];
          if (j !== i && v !== undefined) near.push(v);
        }
        if (near.length < STROKE_RUN) return undefined;
        near.sort((a, b) => a - b);
        const median = near[near.length >> 1];
        return Math.abs(y - median) <= STROKE_SLACK ? y : undefined;
      };
      const colX = (i: number) => faceLayer.bbox.x + i + 0.5 - canvasW / 2;
      // The chin: the stroke's lowest point near the axis, or failing a
      // measured stroke the proportion's.
      let measuredChin = Infinity;
      for (let i = 0; i < faceLayer.cropW; i++) {
        if (Math.abs(colX(i) - axisX) > 0.35 * nk.half) continue;
        const y = strokeAt(i);
        if (y !== undefined) measuredChin = Math.min(measuredChin, y);
      }
      chinY = Number.isFinite(measuredChin) ? measuredChin : plainChin;
      // The jaw's own outline at a column offset d from the axis, off the
      // neck: the lowest row above the neck whose span, less any ear, reaches
      // it.
      const neckRow = Math.round(
        canvasH / 2 - nk.topY - faceLayer.bbox.y - 0.5,
      );
      const head = earless(chinY);
      headHalfAt = readRows(head.mean);
      headMax = Math.max(...head.mean);
      headReach = (side) => Math.max(...head.of[side].head);
      // Read apart, a side's jaw may run on below the row the span settles on.
      const endOf = (side: -1 | 1): number => {
        if (apart === undefined) return neckRow;
        const rows = head.of[side].head;
        let r = neckRow;
        while (r + 1 < rows.length && rows[r + 1] < rows[r] - 0.05) r++;
        return r;
      };
      const jawEnd = { [-1]: endOf(-1), [1]: endOf(1) };
      const outlineAt = (d: number, side: -1 | 1): number => {
        for (let r = jawEnd[side]; r >= 0; r--) {
          if (head.of[side].head[r] >= d) return rowY(r) - 0.5;
        }
        // A column wholly outside the head (past its ears' reach, say)
        // collapses to its top.
        return face.y1;
      };
      const chin = chinY;
      const shade = JAW_SHADE * Math.max(1, eyeY - chin);
      // Where the band thins to nothing: CUT_LOW + 1 columns short of the
      // furthest the cut may draw its end. Without a slide, at the neck's
      // outline.
      const reach =
        opts.chinSlide === undefined
          ? nk.waist
          : clamp(
              nk.waist - opts.chinSlide - CUT_MARGIN - (CUT_LOW + 1),
              0,
              nk.waist,
            );
      // The furthest column the band reaches under a measured stroke.
      let banded = -1;
      const cut = new Float64Array(faceLayer.cropW);
      for (let i = 0; i < faceLayer.cropW; i++) {
        const d = Math.abs(colX(i) - axisX);
        const side = colX(i) < axisX ? -1 : 1;
        // Across the neck, the jaw's measured stroke; without one, a V from
        // where the jaw meets the neck's sides down to the chin. Beside the
        // neck, the jaw's own outline (below it the layer is empty, save a
        // collar flare the neck keeps).
        const stroke = d <= nk.half ? strokeAt(i) : undefined;
        // The chin's shade goes with the head only across the neck's middle,
        // thinning to nothing at its reach (see JAW_SHADE). The stroke's
        // fringe margin thins on to the outline itself, where not even that
        // goes: the outline's own first pixels would go with it.
        const band = reach > 0 ? Math.max(0, 1 - d / reach) : 0;
        if (stroke !== undefined && band > 0) banded = Math.max(banded, d);
        const y =
          stroke !== undefined
            ? stroke - shade * band - CUT_MARGIN * fadeToOutline(d, nk)
            : (d <= nk.half
                ? chin + (nk.topY - chin) * (d / Math.max(1, nk.half))
                : outlineAt(d, side)) - CUT_MARGIN;
        // A column wholly outside the head stays collapsed onto its top.
        cut[i] = y >= face.y1 ? face.y1 : y;
      }
      // The lowest of each column's neighbours: a stroke that dips between
      // two sampled columns stays on the head.
      const low = cut.map((_, i) => {
        let m = Infinity;
        for (let j = i - CUT_LOW; j <= i + CUT_LOW; j++) {
          if (j >= 0 && j < cut.length) m = Math.min(m, cut[j]);
        }
        return m;
      });
      // Where the cut draws the band's end: CUT_LOW columns past the last
      // it reaches, then read toward the next.
      if (opts.chinSlide !== undefined && banded >= 0)
        nk.bandEnd = banded + CUT_LOW + 1;
      cutAt = (x: number) => {
        const f = x - (faceLayer.bbox.x - canvasW / 2) - 0.5;
        const i = clamp(Math.floor(f), 0, low.length - 1);
        const j = Math.min(i + 1, low.length - 1);
        const t = clamp(f - i, 0, 1);
        return Math.max(face.y0, low[i] + (low[j] - low[i]) * t);
      };
    } else {
      // No neck: the plate is all head, save its ears, which it ends beside.
      const head = earless(chinY);
      headHalfAt = readRows(head.mean);
      headMax = Math.max(...head.mean);
      headReach = (side) => Math.max(...head.of[side].head);
      if (earOn(-1) ?? earOn(1)) {
        // Under an ear the head runs EAR_EDGE past its own line.
        const edgeOf = ({ head: rows, band }: ReturnType<typeof sideOf>) =>
          rows.map((w, r) =>
            band !== undefined && r >= band.top && r <= band.bottom
              ? w + EAR_EDGE
              : w,
          );
        const edge = { [-1]: edgeOf(head.of[-1]), [1]: edgeOf(head.of[1]) };
        const bottomOf = (d: number, side: -1 | 1): number => {
          const rows = edge[side];
          // Beside no ear the plate paints, the crop ends on the head itself:
          // its last column is the head's, whatever the light filter took off
          // the widest row.
          const { ear } = head.of[side];
          const reach =
            ear === undefined || ear.layered ? Math.min(d, headReach(side)) : d;
          for (let r = rows.length - 1; r >= 0; r--) {
            if (rows[r] >= reach) return rowY(r) - 0.5;
          }
          return face.y1;
        };
        cutAt = (x: number) => {
          const y = bottomOf(Math.abs(x - axisX), x < axisX ? -1 : 1);
          return y >= face.y1 ? face.y1 : Math.max(face.y0, y - CUT_MARGIN);
        };
      }
    }
  }

  const hh = Math.max(1, eyeY - chinY);
  const lowest = faceLayer.rowRuns?.filter((runs) => runs.length > 0).at(-1);
  const tipX =
    lowest === undefined
      ? axisX
      : (lowest[0] + lowest[lowest.length - 1]) / 2 - canvasW / 2;

  const headHalf = opts.headHalfWidth;
  const hairShell = headHalf !== undefined;
  let shellLeft = face.x0;
  let shellRight = face.x1;
  if (hairShell) {
    if (
      opts.headEdges &&
      opts.headEdges.left.length > 0 &&
      opts.headEdges.right.length > 0
    ) {
      shellLeft = Math.min(...opts.headEdges.left.map((e) => e.x));
      // A right edge names its outermost pixel column; its outer boundary is
      // one pixel further.
      shellRight = Math.max(...opts.headEdges.right.map((e) => e.x)) + 1;
    } else {
      shellLeft = axisX - headHalf;
      shellRight = axisX + headHalf;
    }
  }

  const runsOf = (
    role: "face" | "hair_front" | "hair_back" | "hair_side_L" | "hair_side_R",
    y: number,
  ): number[] | undefined => {
    const l = byRole.get(role);
    if (l?.rowRuns === undefined) return undefined;
    const runs = l.rowRuns[Math.floor(canvasH / 2 - y) - l.bbox.y];
    return runs === undefined ? [] : runs.map((c) => c - canvasW / 2);
  };
  const hairRuns = (
    role: "hair_front" | "hair_back" | "hair_side_L" | "hair_side_R",
    y: number,
  ) => runsOf(role, y);
  const faceRuns = (y: number) => runsOf("face", y);
  const jaw = neck ? undefined : jawContour(face, axisX, hh, faceRuns, earOn);
  if (opts.projected && jaw && (earOn(-1) ?? earOn(1))) {
    // A pair's ear cut is symmetric about the head. A chin even a few pixels
    // to one side can put the stroke outside that cut. Reach under the
    // measured contour too. A low lobe can join that same run of paint.
    // Keep the ear cut through the whole band or the lobe turns twice.
    const beside = cutAt;
    cutAt = (x) => {
      const edge = beside(x);
      const y = jaw.edgeAt(x);
      if (y >= jaw.topAt(x) || edge <= y - 0.5) return edge;
      return Math.max(face.y0, y - CUT_MARGIN);
    };
  }
  const back = byRole.get("hair_back");
  const lastRow = runsOf("hair_back", -canvasH / 2 + 0.5);
  const backHairCut =
    back !== undefined &&
    (lastRow !== undefined
      ? lastRow.length > 0
      : back.bbox.y + back.bbox.h >= canvasH);

  return {
    canvasW,
    canvasH,
    face,
    axisX,
    eyeY,
    mouthY,
    chinY,
    tipX,
    hh,
    paintedHalfAt,
    skinHalfAt: (y, side) =>
      Math.max(
        paintedHalfAt(y, side),
        earReach(side, Math.floor(canvasH / 2 - y)),
      ),
    headHalfAt,
    wMax,
    headMax,
    headReach,
    hasProfile: profile !== null,
    neck,
    earOn,
    cutAt,
    jaw,
    cheekY: eyeY - 0.5 * (eyeY - chinY),
    jawY: eyeY - 0.8 * (eyeY - chinY),
    shellLeft,
    shellRight,
    hairShell,
    holdBase: headHalf ?? plateHalf,
    hairRuns,
    faceRuns,
    backHairCut,
  };
}

/** The crown: an ellipse on the head's axis, w² = rx² · (1 − ((y − cy) / ry)²)
 *  for the half-width w on model row y. */
export interface Crown {
  /** Its centre row, model y. */
  cy: number;
  /** Its half-width on that row, px. */
  rx: number;
  /** Its half-height, px. */
  ry: number;
}

/**
 * The crown fitted to the front hair's outline (`frontBox`, its box): on each
 * pixel row from its top down to its widest row at or above the eye row, the
 * half-width between its outer edges either side of the axis; w² is fitted as
 * a quadratic in the row by least squares. The ellipse's top is left free, so
 * hair cropped or flat at its top still fits. The back hair is not read: curls
 * drawn wide behind the bangs keep the joint outline widening to the eye row.
 * `undefined` without the front hair's runs, with fewer than three rows, or
 * when the quadratic is not a dome that pixel rounding could not draw alone.
 */
export function fitCrown(frame: HeadFrame, frontBox: Box): Crown | undefined {
  const top = frontBox.y1;
  if (frame.hairRuns("hair_front", top - 0.5) === undefined) return undefined;
  const rows: { y: number; w: number }[] = [];
  let widest = 0;
  let end = 0;
  for (let y = top - 0.5; y > frontBox.y0 && y >= frame.eyeY; y--) {
    const runs = frame.hairRuns("hair_front", y)!;
    const left = outerEdge(runs, frame.axisX, -1);
    const right = outerEdge(runs, frame.axisX, 1);
    if (left === undefined || right === undefined) continue;
    const w = (right - left) / 2;
    rows.push({ y, w });
    // The first row of the widest: a band of one width below it adds nothing
    // a dome draws.
    if (w > widest) {
      widest = w;
      end = rows.length;
    }
  }
  if (end < 3) return undefined;
  const span = rows.slice(0, end);
  const fit = fitQuadratic(span.map(({ y, w }) => [y, w * w]));
  if (fit === undefined || !(fit.a < 0)) return undefined;
  const { mean, a, b, c } = fit;
  // Rounding each edge to a pixel moves w by up to a pixel and w² by up to
  // the widest w's two; a curve whose bend over the span's half does not
  // exceed that is a straight outline the rounding drew, not a dome.
  const half = (span[0].y - span[span.length - 1].y) / 2;
  if (-a * half * half <= 2 * widest) return undefined;
  const rx2 = c - (b * b) / (4 * a);
  const ry = Math.sqrt(rx2 / -a);
  if (!(rx2 > 0) || !Number.isFinite(ry)) return undefined;
  return { cy: mean - b / (2 * a), rx: Math.sqrt(rx2), ry };
}
