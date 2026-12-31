/**
 * A drawing an image model made of what a picture's cut hides (the body under
 * the hair, the hair behind the head), keyed off the flat backdrop it was
 * drawn on, registered to the cut's layers, and merged into one of them only
 * where the layers drawn after it cover it at rest.
 *
 * Frame: canvas px, origin top-left, x right, y down — the frame of the layer
 * PNGs. The drawing is first scaled to the canvas width and top-aligned,
 * keeping its own height ({@link readGeneratedDrawing}); a registration then
 * scales it by `scale` about the layers' canvas centre `c` and shifts it by
 * `(dx, dy)`, so the drawing's point `q` lands on
 * `c + scale * (q - c) + (dx, dy)`.
 */

import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import {
  ALPHA_OPAQUE,
  LIP_INSIDE_ROLES,
  LIP_ROLES,
  ROLE_TABLE,
  clipMaskOf,
  createLayerSetMeasurer,
  parseLayerRoles,
  type LayerInput,
} from "@ikijs/editor";
import {
  and,
  count,
  erode,
  polygonMask,
  readPictureOnCanvas,
  type CanvasSize,
  type Mask,
  type Point,
} from "./illustration";
import { ID_PATTERN, isReservedId, points } from "./illustration-landmarks";
import {
  AutoRigInputError,
  MAX_COLOUR_RADIUS,
  MAX_LANDMARK_BODY_ONLY,
  MAX_LAYERS,
  resolveInputPath,
  resolveOutputPath,
  writeFileAtomic,
} from "./limits";
import { byte, globalTransfer, localTransfer } from "./merge-colour";
import { LayerSetDecoder } from "./node-images";
import type { AutoRigCustomPartInput, AutoRigLayerInput } from "./tools";
import { luma } from "./trim";

/** The flat backdrop colour a drawing was made on. */
export type ChromaKey = "green" | "magenta";

const KEY_COLOURS: Record<ChromaKey, string> = {
  green: "#00FF00",
  magenta: "#FF00FF",
};

/** Straight-alpha RGBA bytes. */
export interface RgbaImage extends CanvasSize {
  rgba: Buffer;
}

/** One layer of the set, full canvas: a role or a custom part's id. */
export interface CanvasLayer {
  id: string;
  rgba: Buffer;
}

export interface Registration {
  scale: number;
  dx: number;
  dy: number;
}

export interface RegistrationFit extends Registration {
  /** Care pixels where the drawing's silhouette and `fitTo`'s disagree. */
  mismatch: number;
  /** The pixels the mismatch is counted over: the care pixels every
   *  candidate the search compared reads the drawing at. */
  care: number;
  /** False for a given registration, only scored. */
  searched: boolean;
  /** What a searched registration was matched on: the `fitTo` paint the
   *  picture shows, or the `fitTo` silhouette where that paint says too
   *  little. Absent for a given registration. */
  matched?: "paint" | "outline";
  /** Under `matched: "paint"`: the correlation of the drawing's luma with the
   *  picture's over that paint, 1 the same shading. */
  correlation?: number;
}

// The soft key ramp (iki-char/hybrid/mint/key.py): a pixel whose key strength
// (greenness g - max(r, b), or magenta-ness min(r, b) - g) is under KEY_OPAQUE
// stays opaque, over KEY_CLEAR goes clear, linearly between.
const KEY_OPAQUE = 20;
const KEY_CLEAR = 90;
// Despill: a soft edge's key channel drops to the other channels' neutral
// plus this share of its strength; an opaque pixel keeps at most
// DESPILL_OPAQUE of a tint.
const DESPILL_SHARE = 0.25;
const DESPILL_OPAQUE = 8;
// A bust runs off the bottom edge, so the backdrop is read off the top and
// side edges only, where it holds most pixels even with hair touching a side.
const MIN_EDGE_KEY_SHARE = 0.5;

// The search (iki-char/promo-pic/tilt/gen/reg.py, reg2.py): coarse at quarter
// resolution, then fine at full resolution round the coarse best, where a
// 1 px step shows.
export const COARSE_FACTOR = 4;
export const COARSE_SCALES = [
  0.96, 0.97, 0.98, 0.99, 1, 1.01, 1.02, 1.03, 1.04,
];
/** In quarter-resolution px: +-24 canvas px by 4. */
export const COARSE_SHIFT = 6;
export const FINE_SCALE_STEP = 0.005;
/** Fine scales either side of the coarse best: +-0.01 by FINE_SCALE_STEP. */
const FINE_SCALE_STEPS = 2;
export const FINE_SHIFT = 4;
const roundScale = (s: number) => Math.round(s * 1000) / 1000;
/** The farthest scales and shifts the search reaches: a registration found
 *  on one is where it ran out, the drawing framed past its reach. Rounded as
 *  registerDrawing rounds every scale it tries, so a scale found on the edge
 *  equals one of these exactly. */
export const SEARCH_SCALES: readonly [number, number] = [
  roundScale(COARSE_SCALES[0] - FINE_SCALE_STEPS * FINE_SCALE_STEP),
  roundScale(
    COARSE_SCALES[COARSE_SCALES.length - 1] +
      FINE_SCALE_STEPS * FINE_SCALE_STEP,
  ),
];
export const SEARCH_SHIFT = COARSE_SHIFT * COARSE_FACTOR + FINE_SHIFT;
// A mismatch over this share of the care pixels is warned: 1.5 times the
// largest share the six registrations of the real rebuilds reached (twin's
// hair 1.6% and body 0.2%, mint's body 3.48% and hair 1.5%, Stella's hair
// 1.2% and body 0.4%). Provisional: six registrations of three pictures.
export const MAX_MISMATCH_SHARE = 0.052;
// The paint match. The silhouette of a redrawn body is not the picture's (a
// shoulder a little wider, a sleeve ending elsewhere), and matching outlines
// took the six registrations of the real rebuilds up to 8 px and 0.5% off
// where the drawings' paint lies: on mint's body to scale 0.995, shift
// (0, -8), on Stella's to 1.005, (0, -5). The luma of the drawing against the
// picture's, over the fitTo paint the picture shows, peaks within 0.005 and
// 1 px of no change on all six (correlation 0.59 on mint's hair, the lowest,
// to 0.99 on twin's body), so that decides where it says enough. Provisional, as the
// mismatch limit is: six registrations of three pictures.
/** The paint decides only when the picture shows at least this share of the
 *  canvas as fitTo paint. */
export const MIN_PAINT_SHARE = 0.01;
/** And only when its best correlation reaches this: under it the paint is
 *  flat, or not the picture's, and the outline decides as before. */
export const MIN_PAINT_CORRELATION = 0.5;
/** A read of the drawing counts as paint at this alpha share or over, off its
 *  keyed edge. */
const PAINT_OPAQUE = 0.98;
/** A candidate must read at least this share of the samples the stage's
 *  fullest candidate reads, so none gains by sliding the drawing off them. */
const PAINT_OVERLAP = 0.9;
/** Each stage reads about this many samples at most, on a regular grid: the
 *  fine stage of full-resolution pixels, the coarse of quarter-resolution
 *  blocks, against four times the candidates. */
const MAX_PAINT_SAMPLES = 60_000;
const MAX_COARSE_PAINT_SAMPLES = MAX_PAINT_SAMPLES / 4;

function keyStrength(r: number, g: number, b: number, key: ChromaKey): number {
  return key === "green" ? g - Math.max(r, b) : Math.min(r, b) - g;
}

/** Refuse a key that is not one of the two backdrops. */
export function validateKey(key: unknown): asserts key is ChromaKey {
  if (key !== "green" && key !== "magenta") {
    throw new AutoRigInputError(
      `key must be green or magenta, not ${JSON.stringify(key)}`,
    );
  }
}

/** Key the backdrop out: a new straight-alpha buffer, its edges despilled. */
export function chromaKey(rgba: Buffer, key: ChromaKey): Buffer {
  const out = Buffer.alloc(rgba.length);
  for (let i = 0; i < rgba.length; i += 4) {
    let r = rgba[i];
    let g = rgba[i + 1];
    let b = rgba[i + 2];
    const s = keyStrength(r, g, b, key);
    const a =
      s < KEY_OPAQUE
        ? 1
        : s > KEY_CLEAR
          ? 0
          : 1 - (s - KEY_OPAQUE) / (KEY_CLEAR - KEY_OPAQUE);
    if (a > 0 && s > 0) {
      if (key === "green") {
        g =
          a < 1
            ? Math.max(r, b) + Math.trunc(s * DESPILL_SHARE)
            : Math.min(g, Math.max(r, b) + DESPILL_OPAQUE);
      } else {
        const k =
          a < 1
            ? g + Math.trunc(s * DESPILL_SHARE)
            : g + Math.min(s, DESPILL_OPAQUE);
        r = Math.min(r, k);
        b = Math.min(b, k);
      }
    }
    out[i] = r;
    out[i + 1] = g;
    out[i + 2] = b;
    out[i + 3] = Math.trunc(255 * a);
  }
  return out;
}

/** Refuse a drawing whose top and side edges are not mostly the key colour. */
export function checkBackdrop(pic: RgbaImage, key: ChromaKey): void {
  const { width, height, rgba } = pic;
  let keyed = 0;
  let edge = 0;
  const read = (i: number) => {
    edge++;
    if (
      keyStrength(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2], key) >
      KEY_CLEAR
    ) {
      keyed++;
    }
  };
  for (let x = 0; x < width; x++) read(x);
  for (let y = 1; y < height; y++) {
    read(y * width);
    if (width > 1) read(y * width + width - 1);
  }
  if (keyed / edge <= MIN_EDGE_KEY_SHARE) {
    throw new AutoRigInputError(
      `generatedPath: the drawing's backdrop is not ${key}: ${Math.round((keyed / edge) * 100)}% of its top and side edges' pixels key out as ${key}, and over ${MIN_EDGE_KEY_SHARE * 100}% must; redraw it on one flat ${key} ${KEY_COLOURS[key]} backdrop, or pass the key it was drawn on`,
    );
  }
}

/**
 * Read the drawing at `generatedPath` onto the layers' canvas width: refuse
 * a key that is no backdrop, and a drawing not on that backdrop, then key it.
 * Its height stays its own; {@link warpDrawing} lays it on the layers'
 * canvas.
 */
export async function readGeneratedDrawing(
  generatedPath: string,
  key: ChromaKey,
  canvasWidth: number,
): Promise<RgbaImage> {
  validateKey(key);
  let pic: RgbaImage;
  try {
    pic = await readPictureOnCanvas(generatedPath);
  } catch (e) {
    if (e instanceof AutoRigInputError) {
      throw new AutoRigInputError(`generatedPath: ${e.message}`);
    }
    throw e;
  }
  if (pic.width !== canvasWidth) {
    throw new AutoRigInputError(
      `layers are ${canvasWidth} px wide, and a drawing is scaled to ${pic.width}: merge into the cut's own layers, ${pic.width} px wide`,
    );
  }
  checkBackdrop(pic, key);
  // Keyed after the resize, as key.py keyed the drawings this was tuned on:
  // the soft ramp takes the edge the resize blends into the backdrop.
  return { ...pic, rgba: chromaKey(pic.rgba, key) };
}

/**
 * The silhouette to match — the union of the `fitTo` layers' paint — and the
 * pixels the match counts on: where no layer outside `fitTo` hides the
 * drawing's paint, since what such a layer hides was never drawn and the cut
 * made it up. A layer hides a pixel when it is drawn after the topmost `fitTo`
 * layer painting there, so `fitTo` paint that shows (the bangs over the face)
 * counts; where no `fitTo` layer paints, after the lowest `fitTo` layer in
 * `order`. A layer drawn under them all hides nothing: where it shows, the
 * drawing is clear, and that is evidence. Nor does a layer
 * {@link NOT_DRAWN_AT_REST}, absent from the picture at rest.
 *
 * `paint` is the luma of the topmost `fitTo` paint at each silhouette pixel:
 * on the silhouette's care pixels, the picture's own, which
 * {@link registerDrawing} matches the drawing's against.
 */
export function careMasks(
  size: CanvasSize,
  layers: readonly CanvasLayer[],
  order: readonly string[],
  fitTo: readonly string[],
): { silhouette: Mask; care: Mask; paint: Float32Array } {
  fitTo.forEach((id, k) => {
    if (!layers.some((l) => l.id === id)) {
      throw new AutoRigInputError(
        `fitTo[${k}] ${JSON.stringify(id)} is no layer of the set: name roles of layers or custom part ids`,
      );
    }
  });
  // Never -1: each fitTo id is a layer of the set (checked above), and `order`
  // holds every layer's id.
  const lowest = Math.min(...fitTo.map((id) => order.indexOf(id)));
  const n = size.width * size.height;
  const silhouette = new Uint8Array(n);
  const care = new Uint8Array(n).fill(1);
  const paint = new Float32Array(n);
  // Back to front, so each pixel ends as its topmost paint leaves it: fitTo
  // paint shows again over what hid the pixel under it.
  const backToFront = [...layers].sort(
    (a, b) => order.indexOf(a.id) - order.indexOf(b.id),
  );
  for (const { id, rgba } of backToFront) {
    const fit = fitTo.includes(id);
    if (!fit && (order.indexOf(id) <= lowest || NOT_DRAWN_AT_REST.has(id))) {
      continue;
    }
    for (let i = 0; i < n; i++) {
      if (rgba[i * 4 + 3] < ALPHA_OPAQUE) continue;
      if (fit) {
        silhouette[i] = 1;
        care[i] = 1;
        paint[i] = luma(rgba, i * 4);
      } else care[i] = 0;
    }
  }
  return { silhouette, care, paint };
}

function validateRegistration({ scale, dx, dy }: Registration): void {
  if (!Number.isFinite(scale) || scale <= 0) {
    throw new AutoRigInputError(
      `registration.scale must be a finite number over 0, not ${scale}`,
    );
  }
  for (const [field, v] of [
    ["dx", dx],
    ["dy", dy],
  ] as const) {
    if (!Number.isFinite(v)) {
      throw new AutoRigInputError(
        `registration.${field} must be a finite number, not ${v}`,
      );
    }
  }
}

/** Where canvas pixel centre `p` reads the drawing, in its pixel index
 *  space, under a scale `s` about `c` and a shift `d`. */
const sourceAt = (p: number, c: number, s: number, d: number) =>
  c + (p + 0.5 - d - c) / s - 0.5;

/** A drawing is cut off by its bottom edge (a bust runs off it), so what lies
 *  past its last row is unknown, not clear: a canvas row reading there is
 *  left out of the match, and the merge leaves the target as it is there. */
const pastBottom = (v: number, drawingHeight: number) => v > drawingHeight - 1;

// Slack for a pixel centre that reads exactly a drawing's first or last
// pixel, off it in floating point.
const ON_EDGE = 1e-9;

/** A read off a drawing's side or top edge is as unknown as one past its
 *  bottom: the drawing shows nothing there, drawn clear or not. */
const offDrawing = (u: number, len: number) =>
  u < -ON_EDGE || u > len - 1 + ON_EDGE;

/** Bilinear read of a one-channel plane, clear outside it. */
function sample(
  plane: ArrayLike<number>,
  { width, height }: CanvasSize,
  u: number,
  v: number,
): number {
  const x0 = Math.floor(u);
  const y0 = Math.floor(v);
  const fx = u - x0;
  const fy = v - y0;
  let sum = 0;
  for (let j = 0; j < 2; j++) {
    const y = y0 + j;
    if (y < 0 || y >= height) continue;
    const wy = j ? fy : 1 - fy;
    for (let i = 0; i < 2; i++) {
      const x = x0 + i;
      if (x < 0 || x >= width) continue;
      sum += plane[y * width + x] * wy * (i ? fx : 1 - fx);
    }
  }
  return sum;
}

/** The drawing's paint on the canvas under one registration. */
interface PaintRuns {
  /** Row runs `[y, x0, x1)`, flat. */
  runs: number[];
  /** The first and last canvas rows and columns that read the drawing; past
   *  them a read falls off its edges. */
  firstRow: number;
  lastRow: number;
  firstCol: number;
  lastCol: number;
}

/**
 * The drawing's paint (alpha ALPHA_OPAQUE or over) under a registration, as
 * row runs over the canvas grown by `margin` each side, so an integer shift
 * up to `margin` can be scored off them without rendering again.
 */
function paintRuns(
  alpha: ArrayLike<number>,
  drawing: CanvasSize,
  canvas: CanvasSize,
  [cx, cy]: [number, number],
  { scale, dx, dy }: Registration,
  margin: number,
): PaintRuns {
  const runs: number[] = [];
  let firstRow = canvas.height + margin;
  let lastRow = -margin - 1;
  for (let y = -margin; y < canvas.height + margin; y++) {
    const v = sourceAt(y, cy, scale, dy);
    if (pastBottom(v, drawing.height)) break;
    lastRow = y;
    if (v >= -ON_EDGE) firstRow = Math.min(firstRow, y);
    if (v <= -1) continue;
    let start: number | null = null;
    for (let x = -margin; x <= canvas.width + margin; x++) {
      const on =
        x < canvas.width + margin &&
        sample(alpha, drawing, sourceAt(x, cx, scale, dx), v) >= ALPHA_OPAQUE;
      if (on && start === null) start = x;
      else if (!on && start !== null) {
        runs.push(y, start, x);
        start = null;
      }
    }
  }
  let firstCol = canvas.width + margin;
  let lastCol = -margin - 1;
  for (let x = -margin; x < canvas.width + margin; x++) {
    if (offDrawing(sourceAt(x, cx, scale, dx), drawing.width)) continue;
    firstCol = Math.min(firstCol, x);
    lastCol = x;
  }
  return { runs, firstRow, lastRow, firstCol, lastCol };
}

/** Canvas pixels `[x0, x1) x [y0, y1)`. */
interface Window {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

/**
 * The canvas pixels every candidate of a stage reads the drawing at: those
 * inside the edges of each of its scales' runs under every shift of the
 * stage, `dx` in `[dxLo, dxHi]` and `dy` in `[dyLo, dyHi]`. Past a drawing's
 * edges a read is unknown, as the merge holds it, so the candidates are all
 * scored over the same pixels and none gains by moving an edge off
 * disagreement (a body running off the canvas's sides and bottom).
 */
function commonWindow(
  { width, height }: CanvasSize,
  stage: readonly { runs: PaintRuns }[],
  [dxLo, dxHi]: [number, number],
  [dyLo, dyHi]: [number, number],
): Window {
  const clamp = (v: number, hi: number) => Math.max(0, Math.min(hi, v));
  const all = stage.map((s) => s.runs);
  const x0 = clamp(Math.max(...all.map((r) => r.firstCol)) + dxHi, width);
  const y0 = clamp(Math.max(...all.map((r) => r.firstRow)) + dyHi, height);
  return {
    x0,
    x1: Math.max(
      x0,
      clamp(Math.min(...all.map((r) => r.lastCol)) + dxLo + 1, width),
    ),
    y0,
    y1: Math.max(
      y0,
      clamp(Math.min(...all.map((r) => r.lastRow)) + dyLo + 1, height),
    ),
  };
}

/**
 * The mismatch of a drawing's paint against the silhouette over the care
 * pixels of a window is the window's silhouette care count, plus one for each
 * painted care pixel in it off the silhouette, minus one for each on it: per
 * row prefix sums of those ±1 weights score a run in two reads, and summed
 * area tables count a window's pixels in four.
 */
class MismatchTable {
  private readonly prefix: Int32Array;
  /** Silhouette care pixels, and care pixels, in `[0, x) x [0, y)` at
   *  `y * (width + 1) + x`. */
  private readonly base: Int32Array;
  private readonly cared: Int32Array;

  constructor(
    private readonly size: CanvasSize,
    silhouette: Mask,
    care: Mask,
  ) {
    const { width, height } = size;
    const stride = width + 1;
    this.prefix = new Int32Array(stride * height);
    this.base = new Int32Array(stride * (height + 1));
    this.cared = new Int32Array(stride * (height + 1));
    for (let y = 0; y < height; y++) {
      let run = 0;
      let base = 0;
      let cared = 0;
      for (let x = 0; x < width; x++) {
        const i = y * width + x;
        if (care[i]) {
          cared++;
          if (silhouette[i]) {
            base++;
            run--;
          } else run++;
        }
        this.prefix[y * stride + x + 1] = run;
        const at = (y + 1) * stride + x + 1;
        this.base[at] = this.base[at - stride] + base;
        this.cared[at] = this.cared[at - stride] + cared;
      }
    }
  }

  private count(table: Int32Array, { x0, x1, y0, y1 }: Window): number {
    const stride = this.size.width + 1;
    return (
      table[y1 * stride + x1] -
      table[y0 * stride + x1] -
      table[y1 * stride + x0] +
      table[y0 * stride + x0]
    );
  }

  /** Silhouette care pixels on the whole canvas. */
  get silhouette(): number {
    const { width, height } = this.size;
    return this.count(this.base, { x0: 0, x1: width, y0: 0, y1: height });
  }

  /** The care pixels in `w`. */
  care(w: Window): number {
    return this.count(this.cared, w);
  }

  /** The mismatch in `w`. */
  score({ runs }: PaintRuns, dx: number, dy: number, w: Window): number {
    const stride = this.size.width + 1;
    let m = this.count(this.base, w);
    for (let k = 0; k < runs.length; k += 3) {
      const y = runs[k] + dy;
      if (y < w.y0 || y >= w.y1) continue;
      const a = Math.max(w.x0, runs[k + 1] + dx);
      const b = Math.min(w.x1, runs[k + 2] + dx);
      if (a < b) m += this.prefix[y * stride + b] - this.prefix[y * stride + a];
    }
    return m;
  }
}

/** A mask's 4x4 blocks, each on where at least half its pixels are on: the
 *  box mean of {@link shrinkPlane}, thresholded at half as reg.py's shrink
 *  is. */
function shrinkMask(m: Mask, size: CanvasSize, q: CanvasSize): Mask {
  return Uint8Array.from(shrinkPlane(m, size, q), (v) => (v >= 0.5 ? 1 : 0));
}

/** A plane's 4x4 block means; a part block at the right or bottom edge is
 *  dropped. */
function shrinkPlane(
  plane: ArrayLike<number>,
  { width }: CanvasSize,
  q: CanvasSize,
): Float32Array {
  const f = COARSE_FACTOR;
  const out = new Float32Array(q.width * q.height);
  for (let y = 0; y < q.height; y++) {
    for (let x = 0; x < q.width; x++) {
      let sum = 0;
      for (let j = 0; j < f; j++) {
        for (let i = 0; i < f; i++) {
          sum += plane[(y * f + j) * width + x * f + i];
        }
      }
      out[y * q.width + x] = sum / (f * f);
    }
  }
  return out;
}

const shrink = ({ width, height }: CanvasSize): CanvasSize => ({
  width: Math.floor(width / COARSE_FACTOR),
  height: Math.floor(height / COARSE_FACTOR),
});

interface Candidate extends Registration {
  mismatch: number;
}

/** Fewer mismatched pixels wins; a tie goes to the registration nearer no
 *  change, a fine scale step weighing as a pixel. */
function better(a: Candidate, b: Candidate): boolean {
  if (a.mismatch !== b.mismatch) return a.mismatch < b.mismatch;
  return farFromNone(a) < farFromNone(b);
}

/** The pixels a paint match reads: `[x, y]` pairs, flat, and the picture's
 *  luma at each. */
interface PaintSamples {
  at: number[];
  luma: number[];
}

/** A drawing's luma, premultiplied by its alpha share so a bilinear read
 *  weighs paint only, and that share (0 to 1). */
interface PaintPlanes extends CanvasSize {
  luma: Float32Array;
  alpha: Float32Array;
}

/**
 * The correlation of the drawing's luma with the picture's over the samples
 * that read the drawing's paint under a registration (zero-mean, normalised,
 * so a drawing lighter or flatter than the picture still matches), and how
 * many samples that is. -1 when either side is flat there.
 */
function correlation(
  { at, luma: pic }: PaintSamples,
  planes: PaintPlanes,
  [cx, cy]: [number, number],
  { scale, dx, dy }: Registration,
): { z: number; n: number } {
  let n = 0;
  let sa = 0;
  let sb = 0;
  let saa = 0;
  let sbb = 0;
  let sab = 0;
  for (let k = 0; k < pic.length; k++) {
    const u = sourceAt(at[k * 2], cx, scale, dx);
    if (offDrawing(u, planes.width)) continue;
    const v = sourceAt(at[k * 2 + 1], cy, scale, dy);
    if (v < -ON_EDGE || pastBottom(v, planes.height)) continue;
    const alpha = sample(planes.alpha, planes, u, v);
    if (alpha < PAINT_OPAQUE) continue;
    const a = pic[k];
    const b = sample(planes.luma, planes, u, v) / alpha;
    n++;
    sa += a;
    sb += b;
    saa += a * a;
    sbb += b * b;
    sab += a * b;
  }
  if (n < 2) return { z: -1, n };
  const va = saa - (sa * sa) / n;
  const vb = sbb - (sb * sb) / n;
  // A luma step of under a hundredth over the samples is flat.
  const flat = n * 1e-4;
  return {
    z: va > flat && vb > flat ? (sab - (sa * sb) / n) / Math.sqrt(va * vb) : -1,
    n,
  };
}

export interface PaintCandidate extends Registration {
  z: number;
  n: number;
}

const farFromNone = (r: Registration) =>
  Math.abs(r.scale - 1) / FINE_SCALE_STEP + Math.abs(r.dx) + Math.abs(r.dy);

/** The best correlated of a stage's candidates that read enough of the
 *  samples; a tie goes to the registration nearer no change. */
function bestCorrelated(
  samples: PaintSamples,
  planes: PaintPlanes,
  centre: [number, number],
  scales: readonly number[],
  [dxLo, dxHi]: [number, number],
  [dyLo, dyHi]: [number, number],
): PaintCandidate | null {
  const all: PaintCandidate[] = [];
  for (const scale of scales) {
    for (let dx = dxLo; dx <= dxHi; dx++) {
      for (let dy = dyLo; dy <= dyHi; dy++) {
        const r = { scale, dx, dy };
        all.push({ ...r, ...correlation(samples, planes, centre, r) });
      }
    }
  }
  const enough = PAINT_OVERLAP * Math.max(...all.map((c) => c.n));
  let best: PaintCandidate | null = null;
  for (const c of all) {
    if (c.n < enough || c.z < 0) continue;
    if (
      best === null ||
      c.z > best.z ||
      (c.z === best.z && farFromNone(c) < farFromNone(best))
    ) {
      best = c;
    }
  }
  return best;
}

/**
 * Register the drawing on the paint the picture shows: the registration
 * whose luma correlates best with `paint` over `region`, searched as the
 * outline is (coarse at quarter resolution on block means, then fine at full
 * resolution round the coarse best). Null
 * when the region is under {@link MIN_PAINT_SHARE} of the canvas or the best
 * correlation under {@link MIN_PAINT_CORRELATION}.
 */
export function registerOnPaint(
  drawing: RgbaImage,
  canvas: CanvasSize,
  region: Mask,
  paint: Float32Array,
): PaintCandidate | null {
  const shown = count(region);
  if (shown < MIN_PAINT_SHARE * canvas.width * canvas.height) return null;

  const n = drawing.width * drawing.height;
  const planes: PaintPlanes = {
    width: drawing.width,
    height: drawing.height,
    luma: new Float32Array(n),
    alpha: new Float32Array(n),
  };
  for (let i = 0; i < n; i++) {
    const a = drawing.rgba[i * 4 + 3] / 255;
    planes.alpha[i] = a;
    planes.luma[i] = luma(drawing.rgba, i * 4) * a;
  }
  const centre: [number, number] = [canvas.width / 2, canvas.height / 2];

  const q = shrink(canvas);
  const qShare = shrinkPlane(region, canvas, q);
  const qPaint = shrinkPlane(
    paint.map((v, i) => (region[i] ? v : 0)),
    canvas,
    q,
  );
  const coarseSamples: PaintSamples = { at: [], luma: [] };
  const strideFor = (n: number, most: number) =>
    Math.max(1, Math.ceil(Math.sqrt(n / most)));
  const qStride = strideFor(
    shown / COARSE_FACTOR ** 2,
    MAX_COARSE_PAINT_SAMPLES,
  );
  for (let y = 0; y < q.height; y += qStride) {
    for (let x = 0; x < q.width; x += qStride) {
      const share = qShare[y * q.width + x];
      if (share < 0.5) continue;
      coarseSamples.at.push(x, y);
      coarseSamples.luma.push(qPaint[y * q.width + x] / share);
    }
  }
  const qDrawing = shrink(drawing);
  const coarse = bestCorrelated(
    coarseSamples,
    {
      ...qDrawing,
      luma: shrinkPlane(planes.luma, drawing, qDrawing),
      alpha: shrinkPlane(planes.alpha, drawing, qDrawing),
    },
    [centre[0] / COARSE_FACTOR, centre[1] / COARSE_FACTOR],
    COARSE_SCALES,
    [-COARSE_SHIFT, COARSE_SHIFT],
    [-COARSE_SHIFT, COARSE_SHIFT],
  );
  if (coarse === null) return null;

  const stride = strideFor(shown, MAX_PAINT_SAMPLES);
  const samples: PaintSamples = { at: [], luma: [] };
  for (let y = 0; y < canvas.height; y += stride) {
    for (let x = 0; x < canvas.width; x += stride) {
      const i = y * canvas.width + x;
      if (!region[i]) continue;
      samples.at.push(x, y);
      samples.luma.push(paint[i]);
    }
  }
  const within = (v: number): [number, number] => [
    v - FINE_SHIFT,
    v + FINE_SHIFT,
  ];
  const scales: number[] = [];
  for (let k = -FINE_SCALE_STEPS; k <= FINE_SCALE_STEPS; k++) {
    scales.push(roundScale(coarse.scale + k * FINE_SCALE_STEP));
  }
  const best = bestCorrelated(
    samples,
    planes,
    centre,
    scales,
    within(coarse.dx * COARSE_FACTOR),
    within(coarse.dy * COARSE_FACTOR),
  );
  return best !== null && best.z >= MIN_PAINT_CORRELATION ? best : null;
}

/**
 * Register the drawing (keyed, at the canvas width) to the `fitTo` layers on
 * the layers' `canvas`: a scale about the canvas centre and a shift. With
 * `paint` (the luma {@link careMasks} returns), on the paint the picture
 * shows, where it says enough ({@link registerOnPaint}); else on the
 * silhouette, the registration that leaves the fewest care pixels in
 * disagreement, searched coarse then fine. Either way the fit carries the
 * silhouette's mismatch. A `given` registration is validated and only scored.
 */
export function registerDrawing(
  drawing: RgbaImage,
  canvas: CanvasSize,
  silhouette: Mask,
  care: Mask,
  given?: Registration,
  paint?: Float32Array,
): RegistrationFit {
  const n = drawing.width * drawing.height;
  const alpha = new Uint8Array(n);
  for (let i = 0; i < n; i++) alpha[i] = drawing.rgba[i * 4 + 3];
  const full = new MismatchTable(canvas, silhouette, care);
  const centre: [number, number] = [canvas.width / 2, canvas.height / 2];

  /** One registration's silhouette mismatch, over the pixels it reads. */
  const scored = (r: Registration) => {
    const runs = paintRuns(alpha, drawing, canvas, centre, r, 0);
    const w = commonWindow(canvas, [{ runs }], [0, 0], [0, 0]);
    return { mismatch: full.score(runs, 0, 0, w), care: full.care(w) };
  };
  if (given) {
    validateRegistration(given);
    return { ...given, ...scored(given), searched: false };
  }
  if (full.silhouette === 0) {
    throw new AutoRigInputError(
      "fitTo: no paint of the fitTo layers is left uncovered by the other layers, so there is nothing to register the drawing against: name the layers the drawing shows in fitTo, or pass registration",
    );
  }

  if (paint !== undefined) {
    const on = registerOnPaint(drawing, canvas, and(silhouette, care), paint);
    if (on !== null) {
      const { scale, dx, dy, z } = on;
      return {
        scale,
        dx,
        dy,
        ...scored({ scale, dx, dy }),
        searched: true,
        matched: "paint",
        correlation: z,
      };
    }
  }

  const q = shrink(canvas);
  const coarse = new MismatchTable(
    q,
    shrinkMask(silhouette, canvas, q),
    shrinkMask(care, canvas, q),
  );
  const qDrawing = shrink(drawing);
  const qAlpha = shrinkPlane(alpha, drawing, qDrawing);
  const coarseRuns = COARSE_SCALES.map((scale) => ({
    scale,
    runs: paintRuns(
      qAlpha,
      qDrawing,
      q,
      // The full canvas's centre, in quarter px.
      [centre[0] / COARSE_FACTOR, centre[1] / COARSE_FACTOR],
      { scale, dx: 0, dy: 0 },
      COARSE_SHIFT,
    ),
  }));
  const coarseWindow = commonWindow(
    q,
    coarseRuns,
    [-COARSE_SHIFT, COARSE_SHIFT],
    [-COARSE_SHIFT, COARSE_SHIFT],
  );
  let best: Candidate = { scale: 1, dx: 0, dy: 0, mismatch: Infinity };
  for (const { scale, runs } of coarseRuns) {
    for (let dx = -COARSE_SHIFT; dx <= COARSE_SHIFT; dx++) {
      for (let dy = -COARSE_SHIFT; dy <= COARSE_SHIFT; dy++) {
        const c: Candidate = {
          scale,
          dx: dx * COARSE_FACTOR,
          dy: dy * COARSE_FACTOR,
          mismatch: coarse.score(runs, dx, dy, coarseWindow),
        };
        if (better(c, best)) best = c;
      }
    }
  }

  const around = best;
  const margin = COARSE_SHIFT * COARSE_FACTOR + FINE_SHIFT;
  const fineRuns: { scale: number; runs: PaintRuns }[] = [];
  for (let k = -FINE_SCALE_STEPS; k <= FINE_SCALE_STEPS; k++) {
    const scale = roundScale(around.scale + k * FINE_SCALE_STEP);
    fineRuns.push({
      scale,
      runs: paintRuns(
        alpha,
        drawing,
        canvas,
        centre,
        { scale, dx: 0, dy: 0 },
        margin,
      ),
    });
  }
  const fineWindow = commonWindow(
    canvas,
    fineRuns,
    [around.dx - FINE_SHIFT, around.dx + FINE_SHIFT],
    [around.dy - FINE_SHIFT, around.dy + FINE_SHIFT],
  );
  best = { scale: 1, dx: 0, dy: 0, mismatch: Infinity };
  for (const { scale, runs } of fineRuns) {
    for (let dx = around.dx - FINE_SHIFT; dx <= around.dx + FINE_SHIFT; dx++) {
      for (
        let dy = around.dy - FINE_SHIFT;
        dy <= around.dy + FINE_SHIFT;
        dy++
      ) {
        const c: Candidate = {
          scale,
          dx,
          dy,
          mismatch: full.score(runs, dx, dy, fineWindow),
        };
        if (better(c, best)) best = c;
      }
    }
  }
  return {
    ...best,
    care: full.care(fineWindow),
    searched: true,
    matched: "outline",
  };
}

/** A drawing laid on the layers' canvas. */
export interface LaidDrawing extends RgbaImage {
  /** The canvas pixels that read the drawing. The others lie past its edges:
   *  unknown, not drawn clear, so they hold no paint here and a merge must
   *  leave the target there as it is. */
  known: Mask;
}

/**
 * The drawing laid on the layers' `canvas` under a registration, resampled
 * bilinearly on premultiplied colour so a clear pixel lends none.
 */
export function warpDrawing(
  drawing: RgbaImage,
  canvas: CanvasSize,
  { scale, dx, dy }: Registration,
): LaidDrawing {
  const { width, height } = canvas;
  const n = drawing.width * drawing.height;
  const planes = [0, 1, 2, 3].map(() => new Float32Array(n));
  for (let i = 0; i < n; i++) {
    const a = drawing.rgba[i * 4 + 3];
    planes[3][i] = a;
    for (let c = 0; c < 3; c++) {
      planes[c][i] = (drawing.rgba[i * 4 + c] * a) / 255;
    }
  }
  const out = Buffer.alloc(width * height * 4);
  const known = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const v = sourceAt(y, height / 2, scale, dy);
    if (pastBottom(v, drawing.height)) break;
    if (v < -ON_EDGE) continue;
    for (let x = 0; x < width; x++) {
      const u = sourceAt(x, width / 2, scale, dx);
      if (offDrawing(u, drawing.width)) continue;
      known[y * width + x] = 1;
      const a = sample(planes[3], drawing, u, v);
      if (a <= 0) continue;
      const i = (y * width + x) * 4;
      for (let c = 0; c < 3; c++) {
        out[i + c] = Math.min(
          255,
          Math.round((sample(planes[c], drawing, u, v) * 255) / a),
        );
      }
      out[i + 3] = Math.min(255, Math.round(a));
    }
  }
  return { width, height, rgba: out, known };
}

/**
 * The layers whose file is not what the rig draws at rest, each with why:
 * they never cover a pixel, and the set flattened at rest leaves them out.
 * Not the measurer's `OFF_HEAD_ROLES` (`@ikijs/editor`'s `layer-measure.ts`):
 * that holds the ears, the arms and the pose and bent forearms, which it leaves
 * out of the silhouette it reads the head off; the other layers here still count
 * there.
 */
export const NOT_DRAWN_AT_REST: ReadonlyMap<string, string> = new Map([
  ["mouth_open", "faded out at rest"],
  ["forearm_bent_L", "flat until the elbow bends"],
  ["forearm_bent_R", "flat until the elbow bends"],
  ["forearm_pose_L", "flat until the arm goes up"],
  ["forearm_pose_R", "flat until the arm goes up"],
  ["blush_L", "drawn at the profile's rest opacity, not its file's"],
  ["blush_R", "drawn at the profile's rest opacity, not its file's"],
  ...[...LIP_ROLES, ...LIP_INSIDE_ROLES].map((role): [string, string] => [
    role,
    "its file is the open mouth: shut, the interior has no height and the lips lie elsewhere",
  ]),
]);

const ROLES: ReadonlySet<string> = new Set(ROLE_TABLE.map((r) => r.role));

/** What the draw order reads off a `customParts` entry. */
export interface DrawnAfter {
  id: string;
  after: string;
}

/**
 * The set's layer ids back to front, as the rig draws them: the roles in
 * `ROLE_TABLE`'s order, each custom part right after its `after` role and the
 * parts placed after that role before it.
 */
export function drawOrder(
  roles: readonly string[],
  customParts: readonly DrawnAfter[],
): string[] {
  const rank = new Map(ROLE_TABLE.map((r, i) => [r.role, i]));
  const order = [...roles].sort((a, b) => rank.get(a)! - rank.get(b)!);
  const present = order.join(", ");
  customParts.forEach(({ id, after }, i) => {
    if (!roles.includes(after)) {
      throw new AutoRigInputError(
        `customParts[${i}].after must be a role of the set, one of ${present}; got ${JSON.stringify(after)}`,
      );
    }
    const group = new Set([
      after,
      ...customParts
        .slice(0, i)
        .filter((p) => p.after === after)
        .map((p) => p.id),
    ]);
    order.splice(order.map((l) => group.has(l)).lastIndexOf(true) + 1, 0, id);
  });
  return order;
}

/**
 * The pixels a layer drawn after `target` covers fully (alpha 255), the
 * layers {@link NOT_DRAWN_AT_REST} left out. A part the rig clips
 * (`clipMaskOf`, on the role layers as the rig measures them) covers only
 * where the layer it is clipped to is alpha 255 too: the engine clips to a
 * mask's pixels at alpha 0.5 or over, and holding to its opaque body leaves
 * out the soft rim the resampling at rest may not mark.
 *
 * `occludedBy` maps a custom part to the roles its `occlusion` hides it under.
 * The merge cannot tell whether the amount is over 0 at the keyed parameter's
 * default, so the part is not counted wherever one of those roles has paint:
 * counting a part the rig hides at rest would let the merge repaint pixels
 * the picture shows, and the set would no longer flatten to the same picture.
 * Those pixels are marked in `uncertain` (when given), where the target's
 * paint may or may not show: the colour transfer must not sample it either.
 *
 * With `inset` (a mask the caller made), it is filled with the union of every
 * covering layer's own mask shrunk by one pixel (`erode`: off the canvas counts as covered, as
 * nothing is sampled there). The renderer samples a layer's texture with
 * linear filtering, so at a cover's edge texels a rest-pose sample blends in
 * what lies past them: the target, or another cover that begins there and
 * gives each only about half its alpha. Editing the target right up to such
 * an edge would show a seam although the flattened pixels are byte for byte
 * the same; the union's own edge is not enough, the seam between two covers
 * lies inside it.
 */
export function coveredMask(
  size: CanvasSize,
  layers: readonly CanvasLayer[],
  order: readonly string[],
  target: string,
  occludedBy: ReadonlyMap<string, readonly string[]> = new Map(),
  uncertain?: Mask,
  inset?: Mask,
): Mask {
  const above = new Set(
    order
      .slice(order.indexOf(target) + 1)
      .filter((id) => !NOT_DRAWN_AT_REST.has(id)),
  );
  const byId = new Map(layers.map((l) => [l.id, l.rgba]));
  // `clipMaskOf` reads only the face and the brows, and only a brow drawn
  // after the target is clipped to the face.
  const brows = ["brow_L", "brow_R"].filter((id) => above.has(id));
  const measure = brows.length > 0 ? new Set(["face", ...brows]) : new Set();
  const measurer = createLayerSetMeasurer(size);
  const byRole = new Map<string, LayerInput>();
  for (const { id, rgba } of layers) {
    if (!measure.has(id)) continue;
    const measured = measurer.add({ role: id, fileName: id, rgba });
    if (measured) byRole.set(id, measured);
  }
  const n = size.width * size.height;
  const covered = new Uint8Array(n);
  for (const { id, rgba } of layers) {
    if (!above.has(id)) continue;
    const mask = ROLES.has(id) ? clipMaskOf(id, byRole) : undefined;
    const clip = mask === undefined ? undefined : byId.get(mask);
    // Clipped to a layer the set has not, a part draws nothing.
    if (mask !== undefined && clip === undefined) continue;
    const hiders = (occludedBy.get(id) ?? [])
      .map((role) => byId.get(role))
      .filter((l): l is Buffer => l !== undefined);
    const own = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      if (rgba[i * 4 + 3] !== 255 || (clip && clip[i * 4 + 3] !== 255))
        continue;
      if (hiders.some((h) => h[i * 4 + 3] >= ALPHA_OPAQUE)) {
        if (uncertain) uncertain[i] = 1;
      } else {
        own[i] = 1;
      }
    }
    for (let i = 0; i < n; i++) if (own[i]) covered[i] = 1;
    if (inset) {
      const kept = erode(size, own, 1);
      for (let i = 0; i < n; i++) if (kept[i]) inset[i] = 1;
    }
  }
  return covered;
}

/**
 * The target's opaque pixels where a role of its own `occlusion.by` has paint
 * (alpha 128 or over): the rig may hide the target there at rest, so the paint
 * is not known to show.
 */
export function ownOcclusion(
  target: CanvasLayer,
  layers: readonly CanvasLayer[],
  by: readonly string[],
): Mask {
  const hiders = by
    .map((role) => layers.find((l) => l.id === role)?.rgba)
    .filter((l): l is Buffer => l !== undefined);
  const n = target.rgba.length / 4;
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (
      target.rgba[i * 4 + 3] === 255 &&
      hiders.some((h) => h[i * 4 + 3] >= ALPHA_OPAQUE)
    ) {
      out[i] = 1;
    }
  }
  return out;
}

/** The union of the `region` polygons, validated as the cut's `bodyOnly`;
 *  absent, the whole canvas. */
export function regionMask(size: CanvasSize, region: unknown): Mask {
  const n = size.width * size.height;
  if (region === undefined) return new Uint8Array(n).fill(1);
  if (!Array.isArray(region)) {
    throw new AutoRigInputError(
      `region must be an array of polygons, got ${JSON.stringify(region)}`,
    );
  }
  if (region.length === 0) {
    throw new AutoRigInputError(
      "region must hold at least one polygon; leave it out to merge under every covered pixel",
    );
  }
  if (region.length > MAX_LANDMARK_BODY_ONLY) {
    throw new AutoRigInputError(
      `region has ${region.length} polygons, over the ${MAX_LANDMARK_BODY_ONLY} one merge may take`,
    );
  }
  const m = new Uint8Array(n);
  for (let k = 0; k < region.length; k++) {
    const polygon = polygonMask(
      size,
      points(`region[${k}]`, region[k], 3, size, "a region polygon"),
    );
    for (let i = 0; i < n; i++) if (polygon[i]) m[i] = 1;
  }
  return m;
}

/** The target's own visible paint: opaque and covered by no layer. */
export function visiblePaint(target: Buffer, covered: Mask): Mask {
  return covered.map((c, i) => (!c && target[i * 4 + 3] === 255 ? 1 : 0));
}

/** How the drawing goes into the target. */
export type MergeMode = "fill" | "over" | "replace";
const MERGE_MODES: readonly MergeMode[] = ["fill", "over", "replace"];

/** Where the drawing's colour is matched to the target's. */
export type ColourTransfer = "local" | "global";
const COLOUR_TRANSFERS: readonly ColourTransfer[] = ["local", "global"];

/** The local transfer's blur radius (sigma, canvas px) when none is given:
 *  merge_hair.py's. */
export const DEFAULT_COLOUR_RADIUS = 14;

/**
 * The target with the drawing merged on the `domain` pixels the drawing is
 * known on (past its edges it is unknown, so the target stays as it is
 * there). `fill` repaints only where the target has paint, by as much as the
 * drawing is opaque, keeping the target's alpha, so the layer never grows;
 * `over` composites the drawing over the target; `replace` makes the target
 * the drawing, clearing it where the drawing is clear.
 */
export function mergeLayer(
  target: Buffer,
  drawing: LaidDrawing,
  domain: Mask,
  mode: MergeMode,
): { rgba: Buffer; painted: number; cleared: number } {
  const out = Buffer.from(target);
  const d = drawing.rgba;
  let painted = 0;
  let cleared = 0;
  for (let i = 0; i < domain.length; i++) {
    if (!domain[i] || !drawing.known[i]) continue;
    const p = i * 4;
    const a = d[p + 3];
    if (mode === "fill") {
      if (out[p + 3] === 0 || a === 0) continue;
      // A soft rim or a pixel the key left partly clear blends with the
      // target's own colour rather than leaving its made-up fill there.
      const ad = a / 255;
      for (let c = 0; c < 3; c++) {
        out[p + c] = byte(d[p + c] * ad + out[p + c] * (1 - ad));
      }
    } else if (mode === "replace") {
      if (a === 0) {
        if (out[p + 3] !== 0) cleared++;
        out.fill(0, p, p + 4);
        continue;
      }
      d.copy(out, p, p, p + 4);
    } else {
      if (a === 0) continue;
      const ad = a / 255;
      const keep = (out[p + 3] / 255) * (1 - ad);
      const ao = ad + keep;
      for (let c = 0; c < 3; c++) {
        out[p + c] = byte((d[p + c] * ad + out[p + c] * keep) / ao);
      }
      out[p + 3] = byte(ao * 255);
    }
    painted++;
  }
  return { rgba: out, painted, cleared };
}

/** A `customParts` entry as the merge reads it: the rig's own entry, of
 *  which only `id`, `path`, `after` and the roles of `occlusion.by` are read. */
export type MergeCustomPartInput = Pick<
  AutoRigCustomPartInput,
  "id" | "path" | "after"
> & { occlusion?: { by: string[] } };

export interface MergeGeneratedInput {
  /** The role layers, as `auto_rig_from_layers` takes them. */
  layers: AutoRigLayerInput[];
  customParts?: MergeCustomPartInput[];
  /** A role of `layers` or a custom part's id: the layer merged into. */
  target: string;
  /** The image model's drawing of what the target hides. */
  generatedPath: string;
  key: ChromaKey;
  /** The layers the drawing shows, registered against; `[target]` absent. */
  fitTo?: string[];
  /** Skips the search. */
  registration?: Registration;
  /** Polygons in canvas px: only covered pixels inside them change. */
  region?: Point[][];
  mode?: MergeMode;
  colour?: ColourTransfer;
  /** The local transfer's blur radius, canvas px. */
  colourRadius?: number;
  /** A `.png` under the working directory; may be the target's own file. */
  outputPath: string;
}

export type MergeGeneratedResult =
  | {
      ok: true;
      outputPath: string;
      target: string;
      registration: RegistrationFit;
      mode: MergeMode;
      colour: ColourTransfer;
      /** Present under `colour: "local"`. */
      colourRadius?: number;
      /** Covered pixels inside the region: those the merge may change. */
      covered: number;
      /** Pixels the drawing was written into. */
      painted: number;
      /** Painted pixels `replace` cleared where the drawing is clear. */
      cleared: number;
    }
  | { ok: false; error: string };

/**
 * Read the layer set and its custom parts, each a canvas-sized PNG, as
 * `auto_rig_from_layers` reads them: the role parse, the size limits and one
 * canvas for all. Returns them with the set's draw order.
 */
async function readLayerSet(
  layers: unknown,
  customParts: unknown,
): Promise<{
  canvas: CanvasSize;
  order: string[];
  layers: CanvasLayer[];
  files: { id: string; file: string }[];
}> {
  if (!Array.isArray(layers) || layers.length === 0) {
    throw new AutoRigInputError("layers must be a non-empty array");
  }
  const customs: unknown = customParts ?? [];
  if (!Array.isArray(customs)) {
    throw new AutoRigInputError("customParts must be an array");
  }
  customs.forEach((entry: unknown, i) => {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
      throw new AutoRigInputError(`customParts[${i}] must be a plain object`);
    }
  });
  const entries = customs as MergeCustomPartInput[];
  if (layers.length + entries.length > MAX_LAYERS) {
    throw new AutoRigInputError(
      `layers: too many layers: ${layers.length + entries.length} > ${MAX_LAYERS}`,
    );
  }
  const files = (layers as AutoRigLayerInput[]).map((layer, i) => {
    if (typeof layer !== "object" || layer === null || Array.isArray(layer)) {
      throw new AutoRigInputError(`layers[${i}] must be a plain object`);
    }
    const resolved = resolveInputPath(layer.path, `layers[${i}].path`);
    return { resolved, fileName: layer.fileName ?? path.basename(resolved) };
  });
  let roles: string[];
  try {
    roles = parseLayerRoles(files.map((f) => f.fileName)).map((p) => p.role);
  } catch (e) {
    throw new AutoRigInputError(
      `layers: ${e instanceof Error ? e.message : String(e)}`,
    );
  }
  // The ids the rig refuses, so a merged part is one it can rig; an id names
  // the layer to `target` and `fitTo`, so it may name one only.
  const ids = new Set<string>();
  entries.forEach(({ id }, i) => {
    const at = `customParts[${i}].id`;
    if (typeof id !== "string" || !ID_PATTERN.test(id)) {
      throw new AutoRigInputError(
        `${at} must be a plain identifier (letters, digits, underscore; not starting with a digit), got ${JSON.stringify(id)}`,
      );
    }
    if (isReservedId(id)) {
      throw new AutoRigInputError(
        `${at} "${id}" is a role's name or a part id a role yields: auto_rig_from_layers refuses those, so pick a name no role would take`,
      );
    }
    if (ids.has(id)) {
      throw new AutoRigInputError(
        `${at} "${id}" repeats an earlier entry's id`,
      );
    }
    ids.add(id);
  });
  const order = drawOrder(roles, entries);
  const sources = [
    ...files.map((f, i) => ({
      id: roles[i],
      file: f.resolved,
      at: `layers[${i}]`,
    })),
    ...entries.map((e, i) => ({
      id: e.id,
      file: resolveInputPath(e.path, `customParts[${i}].path`),
      at: `customParts[${i}]`,
    })),
  ];

  const decoder = new LayerSetDecoder("layers: ");
  const read: CanvasLayer[] = [];
  for (const { id, file, at } of sources) {
    const png = await decoder.decode(file, {
      dim: `${at}.path ${file}`,
      size: `${at}.path`,
    });
    read.push({ id, rgba: png.rgba });
  }
  return {
    canvas: decoder.canvas!,
    order,
    layers: read,
    files: sources.map(({ id, file }) => ({ id, file })),
  };
}

/** Whether two paths name one file. An existing pair is compared by
 *  filesystem identity (device and inode), which sees through links and
 *  through a case-insensitive filesystem's aliases; a path that does not exist
 *  cannot alias an existing file, so the resolved strings decide. */
function sameFile(a: string, b: string): boolean {
  try {
    const [x, y] = [fs.statSync(a), fs.statSync(b)];
    return x.dev === y.dev && x.ino === y.ino;
  } catch {
    return path.resolve(a) === path.resolve(b);
  }
}

/** `fn`'s refusal with `field` in front of it. */
function inField<T>(field: string, fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    if (e instanceof AutoRigInputError) {
      throw new AutoRigInputError(`${field}: ${e.message}`);
    }
    throw e;
  }
}

/**
 * Merge a generated drawing into one layer of a picture's cut, only on the
 * pixels a layer drawn after it covers at rest (inside `region`), so the set
 * flattens to the same picture byte for byte: register the drawing to the
 * `fitTo` layers, match its colour to the target's visible paint, merge it by
 * `mode` and write the layer to `outputPath`. A refusal writes nothing.
 */
export async function mergeGeneratedLayer(
  input: MergeGeneratedInput,
): Promise<MergeGeneratedResult> {
  try {
    // First, so a refused target costs no decode.
    const outPath = inField("outputPath", () =>
      resolveOutputPath(input.outputPath, ".png"),
    );
    validateKey(input.key);
    const mode = input.mode ?? "fill";
    if (!MERGE_MODES.includes(mode)) {
      throw new AutoRigInputError(
        `mode must be fill, over or replace, not ${JSON.stringify(mode)}`,
      );
    }
    const colour = input.colour ?? "local";
    if (!COLOUR_TRANSFERS.includes(colour)) {
      throw new AutoRigInputError(
        `colour must be local or global, not ${JSON.stringify(colour)}`,
      );
    }
    if (input.colourRadius !== undefined && colour !== "local") {
      throw new AutoRigInputError(
        `colourRadius is the local transfer's radius, and colour is ${colour}: drop colourRadius, or use colour local`,
      );
    }
    const radius = input.colourRadius ?? DEFAULT_COLOUR_RADIUS;
    if (
      typeof radius !== "number" ||
      !Number.isFinite(radius) ||
      radius <= 0 ||
      radius > MAX_COLOUR_RADIUS
    ) {
      throw new AutoRigInputError(
        `colourRadius must be a number over 0 and at most ${MAX_COLOUR_RADIUS}, not ${radius}`,
      );
    }
    const fitTo: unknown = input.fitTo ?? [input.target];
    if (!Array.isArray(fitTo)) {
      throw new AutoRigInputError(
        "fitTo must be an array of roles and custom part ids",
      );
    }

    const { canvas, order, layers, files } = await readLayerSet(
      input.layers,
      input.customParts,
    );
    const target = layers.find((l) => l.id === input.target);
    if (target === undefined) {
      throw new AutoRigInputError(
        `target ${JSON.stringify(input.target)} is no layer of the set: name a role of layers or a custom part's id, one of ${order.join(", ")}`,
      );
    }
    // The write replaces the file: one of the set's other layers (its covering
    // layers, say) must not be the file it replaces. `outPath` is already
    // resolved through its directory's real path.
    const clash = files.find(
      ({ id, file }) => id !== target.id && sameFile(file, outPath),
    );
    if (clash !== undefined) {
      throw new AutoRigInputError(
        `outputPath: ${outPath} is the file of layer ${clash.id}: write the merge to the target's own file or to a file of its own`,
      );
    }
    const region = regionMask(canvas, input.region);
    const occludedBy = new Map<string, readonly string[]>();
    for (const e of (input.customParts ?? []) as MergeCustomPartInput[]) {
      const by: unknown = e.occlusion?.by;
      if (Array.isArray(by)) {
        occludedBy.set(
          e.id,
          by.filter((r): r is string => typeof r === "string"),
        );
      }
    }
    const uncertain = new Uint8Array(canvas.width * canvas.height);
    const inset = new Uint8Array(canvas.width * canvas.height);
    const covered = coveredMask(
      canvas,
      layers,
      order,
      target.id,
      occludedBy,
      uncertain,
      inset,
    );
    // The target's own occlusion may hide its paint at rest: no colour sample.
    ownOcclusion(target, layers, occludedBy.get(target.id) ?? []).forEach(
      (m, i) => {
        if (m) uncertain[i] = 1;
      },
    );
    const domain = and(inset, region);
    const reach = count(domain);
    if (reach === 0) {
      const field = input.region === undefined ? "target" : "region";
      if (count(and(covered, region)) > 0) {
        throw new AutoRigInputError(
          `${field}: no covered interior is left once one pixel is kept off each covering layer's edge, so there is nothing to merge: the layers above cover it only in strands 2 px wide or less${input.region === undefined ? "" : ", or region reaches only their edges"}, where a merge would show`,
        );
      }
      throw new AutoRigInputError(
        input.region === undefined
          ? `target: no layer drawn after ${target.id} is fully opaque over any pixel, so there is nothing to merge`
          : `region: no layer drawn after ${target.id} is fully opaque over any pixel of it, so there is nothing to merge: draw it over the pixels the layers above cover`,
      );
    }
    const { silhouette, care, paint } = careMasks(canvas, layers, order, fitTo);
    const drawing = await readGeneratedDrawing(
      input.generatedPath,
      input.key,
      canvas.width,
    );
    const registration = registerDrawing(
      drawing,
      canvas,
      silhouette,
      care,
      input.registration,
      paint,
    );
    const laid = warpDrawing(drawing, canvas, registration);
    if (domain.every((v, i) => !v || !laid.known[i])) {
      throw new AutoRigInputError(
        `generatedPath: every covered pixel${input.region === undefined ? "" : " of region"} lies past the drawing's edges as registered, where it is unknown, so there is nothing to merge: draw it out past them, or check the registration`,
      );
    }
    // Where a part the rig may hide at rest was left out of the cover, the
    // target's paint may be hidden fill: no sample for the colour transfer.
    const source = visiblePaint(
      target.rgba,
      covered.map((c, i) => c | uncertain[i]),
    );
    const rgba =
      colour === "local"
        ? localTransfer(laid, target.rgba, source, domain, radius)
        : globalTransfer(laid, target.rgba, source, domain);
    const merged = mergeLayer(target.rgba, { ...laid, rgba }, domain, mode);
    const png = await sharp(merged.rgba, {
      raw: { width: canvas.width, height: canvas.height, channels: 4 },
    })
      .png()
      .toBuffer();
    writeFileAtomic(outPath, png);
    return {
      ok: true,
      outputPath: outPath,
      target: target.id,
      registration,
      mode,
      colour,
      ...(colour === "local" ? { colourRadius: radius } : {}),
      covered: reach,
      painted: merged.painted,
      cleared: merged.cleared,
    };
  } catch (e) {
    if (e instanceof AutoRigInputError) return { ok: false, error: e.message };
    throw e;
  }
}

const shareOf = (n: number, of: number) => `${((n / of) * 100).toFixed(1)}%`;

/**
 * The merge's text: the written path, the registration and its mismatch,
 * what the merge changed, then a `WARN registration` line for a mismatch over
 * {@link MAX_MISMATCH_SHARE} of the care pixels and one for a search that
 * ran out on the edge of its range.
 */
export function formatMergeReport(
  r: Extract<MergeGeneratedResult, { ok: true }>,
): string {
  const { scale, dx, dy, mismatch, care, searched, matched, correlation } =
    r.registration;
  const on =
    matched === "paint"
      ? `, matched on paint (correlation ${correlation!.toFixed(2)})`
      : matched === "outline"
        ? ", matched on outline"
        : "";
  const colour =
    r.colourRadius === undefined
      ? r.colour
      : `${r.colour} radius ${r.colourRadius}`;
  const lines = [
    r.outputPath,
    `MERGE ${r.target}: registration scale ${scale} shift (${dx}, ${dy}), mismatch ${mismatch} of ${care} px (${care > 0 ? shareOf(mismatch, care) : "none"})${on}`,
    `MERGE ${r.target}: mode ${r.mode}, covered ${r.covered} px, painted ${r.painted} px, cleared ${r.cleared} px, colour ${colour}`,
  ];
  if (care > 0 && mismatch / care > MAX_MISMATCH_SHARE) {
    lines.push(
      `WARN registration: mismatch ${shareOf(mismatch, care)} of the care pixels, over ${shareOf(MAX_MISMATCH_SHARE, 1)}: the drawing's silhouette disagrees with the fitTo layers'; check that fitTo names the layers the drawing shows, ${searched ? "or pass registration" : "or the registration you passed"}`,
    );
  }
  if (searched) {
    const edges = [
      ...(SEARCH_SCALES.includes(scale) ? [`scale ${scale}`] : []),
      ...(Math.abs(dx) >= SEARCH_SHIFT ? [`dx ${dx}`] : []),
      ...(Math.abs(dy) >= SEARCH_SHIFT ? [`dy ${dy}`] : []),
    ];
    if (edges.length > 0) {
      lines.push(
        `WARN registration: ${edges.join(", ")} on the edge of the search (scale ${SEARCH_SCALES[0]} to ${SEARCH_SCALES[1]}, shift up to ${SEARCH_SHIFT} px): the drawing is framed differently from the picture and the search ran out; redraw it at the picture's framing, or pass registration`,
      );
    }
  }
  return lines.join("\n");
}
