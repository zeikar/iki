/**
 * A drawing an image model made of what a picture's cut hides (the body under
 * the hair, the hair behind the head), keyed off the flat backdrop it was
 * drawn on and registered to the cut's layers.
 *
 * Frame: canvas px, origin top-left, x right, y down — the frame of the layer
 * PNGs. The drawing is first scaled to the canvas width and top-aligned,
 * keeping its own height ({@link readGeneratedDrawing}); a registration then
 * scales it by `scale` about the layers' canvas centre `c` and shifts it by
 * `(dx, dy)`, so the drawing's point `q` lands on
 * `c + scale * (q - c) + (dx, dy)`.
 */

import { ALPHA_OPAQUE } from "@ikijs/editor";
import {
  readPictureOnCanvas,
  type CanvasSize,
  type Mask,
} from "./illustration";
import { AutoRigInputError } from "./limits";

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
  /** The pixels the mismatch is counted over: the care pixels in the rows
   *  every candidate the search compared reads the drawing in. */
  care: number;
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
const COARSE_FACTOR = 4;
const COARSE_SCALES = [0.96, 0.97, 0.98, 0.99, 1, 1.01, 1.02, 1.03, 1.04];
/** In quarter-resolution px: +-24 canvas px by 4. */
const COARSE_SHIFT = 6;
const FINE_SCALE_STEP = 0.005;
/** Fine scales either side of the coarse best: +-0.01 by FINE_SCALE_STEP. */
const FINE_SCALE_STEPS = 2;
const FINE_SHIFT = 4;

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
 * pixels the match counts on: where no layer outside `fitTo` has paint, since
 * what another layer covers was never drawn and the cut made it up.
 */
export function careMasks(
  size: CanvasSize,
  layers: readonly CanvasLayer[],
  fitTo: readonly string[],
): { silhouette: Mask; care: Mask } {
  fitTo.forEach((id, k) => {
    if (!layers.some((l) => l.id === id)) {
      throw new AutoRigInputError(
        `fitTo[${k}] ${JSON.stringify(id)} is no layer of the set: name roles of layers or custom part ids`,
      );
    }
  });
  const n = size.width * size.height;
  const silhouette = new Uint8Array(n);
  const care = new Uint8Array(n).fill(1);
  for (const { id, rgba } of layers) {
    const fit = fitTo.includes(id);
    for (let i = 0; i < n; i++) {
      if (rgba[i * 4 + 3] >= ALPHA_OPAQUE) {
        if (fit) silhouette[i] = 1;
        else care[i] = 0;
      }
    }
  }
  return { silhouette, care };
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
 *  left out of the match and stays clear in the merge. */
const pastBottom = (v: number, drawingHeight: number) => v > drawingHeight - 1;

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
  /** The last canvas row that reads the drawing; rows past it read past its
   *  bottom edge. */
  lastRow: number;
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
  let lastRow = -margin - 1;
  for (let y = -margin; y < canvas.height + margin; y++) {
    const v = sourceAt(y, cy, scale, dy);
    if (pastBottom(v, drawing.height)) break;
    lastRow = y;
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
  return { runs, lastRow };
}

/**
 * The mismatch of a drawing's paint against the silhouette over the care
 * pixels is the silhouette's care count, plus one for each painted care pixel
 * off the silhouette, minus one for each on it: per row prefix sums of those
 * ±1 weights score a run in two reads, and per row counts end the match at
 * a row: the candidates a search compares are all scored over the same rows,
 * so none gains by lifting the drawing's bottom edge off disagreement.
 */
class MismatchTable {
  private readonly prefix: Int32Array;
  /** Silhouette care pixels, and care pixels, in the rows above each row. */
  private readonly baseAbove: Int32Array;
  private readonly careAbove: Int32Array;

  constructor(
    private readonly size: CanvasSize,
    silhouette: Mask,
    care: Mask,
  ) {
    const { width, height } = size;
    this.prefix = new Int32Array((width + 1) * height);
    this.baseAbove = new Int32Array(height + 1);
    this.careAbove = new Int32Array(height + 1);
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
        this.prefix[y * (width + 1) + x + 1] = run;
      }
      this.baseAbove[y + 1] = this.baseAbove[y] + base;
      this.careAbove[y + 1] = this.careAbove[y] + cared;
    }
  }

  /** The canvas rows, from the top, that read the drawing under a shift by
   *  `dy`. */
  rowsIn({ lastRow }: PaintRuns, dy: number): number {
    return Math.max(0, Math.min(this.size.height, lastRow + dy + 1));
  }

  /** Silhouette pixels in the match with no paint shifted onto them. */
  get silhouette(): number {
    return this.baseAbove[this.size.height];
  }

  /** The care pixels in the top `rows` rows. */
  care(rows: number): number {
    return this.careAbove[rows];
  }

  /** The mismatch in the top `rows` rows. */
  score({ runs }: PaintRuns, dx: number, dy: number, rows: number): number {
    const { width } = this.size;
    let m = this.baseAbove[rows];
    for (let k = 0; k < runs.length; k += 3) {
      const y = runs[k] + dy;
      if (y < 0 || y >= rows) continue;
      const a = Math.max(0, runs[k + 1] + dx);
      const b = Math.min(width, runs[k + 2] + dx);
      if (a < b) {
        const row = y * (width + 1);
        m += this.prefix[row + b] - this.prefix[row + a];
      }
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

const roundScale = (s: number) => Math.round(s * 1000) / 1000;

interface Candidate extends Registration {
  mismatch: number;
}

/** Fewer mismatched pixels wins; a tie goes to the registration nearer no
 *  change, a fine scale step weighing as a pixel. */
function better(a: Candidate, b: Candidate): boolean {
  if (a.mismatch !== b.mismatch) return a.mismatch < b.mismatch;
  const far = (r: Registration) =>
    Math.abs(r.scale - 1) / FINE_SCALE_STEP + Math.abs(r.dx) + Math.abs(r.dy);
  return far(a) < far(b);
}

/**
 * Register the drawing (keyed, at the canvas width) to the silhouette on the
 * layers' `canvas`: the scale about the canvas centre and the shift that
 * leave the fewest care pixels in disagreement, searched coarse then fine. A
 * `given` registration is validated and only scored.
 */
export function registerDrawing(
  drawing: RgbaImage,
  canvas: CanvasSize,
  silhouette: Mask,
  care: Mask,
  given?: Registration,
): RegistrationFit {
  const n = drawing.width * drawing.height;
  const alpha = new Uint8Array(n);
  for (let i = 0; i < n; i++) alpha[i] = drawing.rgba[i * 4 + 3];
  const full = new MismatchTable(canvas, silhouette, care);
  const centre: [number, number] = [canvas.width / 2, canvas.height / 2];

  if (given) {
    validateRegistration(given);
    const runs = paintRuns(alpha, drawing, canvas, centre, given, 0);
    const rows = full.rowsIn(runs, 0);
    return {
      ...given,
      mismatch: full.score(runs, 0, 0, rows),
      care: full.care(rows),
    };
  }
  if (full.silhouette === 0) {
    throw new AutoRigInputError(
      "fitTo: no paint of the fitTo layers is left uncovered by the other layers, so there is nothing to register the drawing against: name the layers the drawing shows in fitTo, or pass registration",
    );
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
  const coarseRows = commonRows(coarse, coarseRuns, -COARSE_SHIFT);
  let best: Candidate = { scale: 1, dx: 0, dy: 0, mismatch: Infinity };
  for (const { scale, runs } of coarseRuns) {
    for (let dx = -COARSE_SHIFT; dx <= COARSE_SHIFT; dx++) {
      for (let dy = -COARSE_SHIFT; dy <= COARSE_SHIFT; dy++) {
        const c: Candidate = {
          scale,
          dx: dx * COARSE_FACTOR,
          dy: dy * COARSE_FACTOR,
          mismatch: coarse.score(runs, dx, dy, coarseRows),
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
  const fineRows = commonRows(full, fineRuns, around.dy - FINE_SHIFT);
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
          mismatch: full.score(runs, dx, dy, fineRows),
        };
        if (better(c, best)) best = c;
      }
    }
  }
  return { ...best, care: full.care(fineRows) };
}

/** The rows every candidate of a stage reads the drawing in: those of the
 *  one lifting its bottom edge highest, at the stage's least shift down. */
function commonRows(
  table: MismatchTable,
  stage: readonly { runs: PaintRuns }[],
  leastDy: number,
): number {
  return Math.min(...stage.map(({ runs }) => table.rowsIn(runs, leastDy)));
}

/** A drawing laid on the layers' canvas. */
export interface LaidDrawing extends RgbaImage {
  /** The canvas rows, from the top, that read the drawing. The rows below
   *  lie past its bottom edge: unknown, not drawn clear, so they hold no
   *  paint here and a merge must leave the target there as it is. */
  rows: number;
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
  let rows = 0;
  for (let y = 0; y < height; y++) {
    const v = sourceAt(y, height / 2, scale, dy);
    if (pastBottom(v, drawing.height)) break;
    rows = y + 1;
    for (let x = 0; x < width; x++) {
      const u = sourceAt(x, width / 2, scale, dx);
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
  return { width, height, rgba: out, rows };
}
