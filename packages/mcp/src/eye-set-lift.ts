/**
 * `lift_eye_set`: the four layers of one `eyeSets` entry, lifted from an image
 * model's redraw of the face. The agent crops the face from the picture
 * (`view_illustration_grid` with `grid: false`), has the redraw made with only
 * the eyes changed, and this registers the redraw to the picture and writes,
 * per side, the new eye (a canvas-sized layer that rides the eye lattice) and
 * a skin cover (rides the face plate) that hides what the old eye left on the
 * face: the lid crease, a lash tip.
 *
 * Frame: canvas px of the CANVAS-wide canvas, as `view_illustration_grid`
 * shows. `crop` is that view's rectangle, and the redraw is the image the
 * model made of exactly those pixels (`pictureView`, the picture over the
 * view's backdrop), so a picture with real transparency is compared with what
 * the model was shown.
 *
 * The method is general pixel work, ML-free and deterministic. Where the old
 * eye is comes from the cut's eye-family layers, not from a heuristic: a side's
 * window is those layers' alpha box grown by {@link WINDOW_MARGIN} of its
 * height.
 */

import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { ALPHA_OPAQUE, EYE_SET_EXPRESSIONS } from "@ikijs/editor";
import {
  dilate,
  erode,
  fillHoles,
  median,
  pushPull,
  PICTURE_FORMATS,
  readPictureOnCanvas,
  type CanvasPicture,
  type CanvasSize,
  type Mask,
} from "./illustration";
import { pictureView, VIEW_BACKDROP, type GridCrop } from "./illustration-grid";
import {
  AutoRigInputError,
  MAX_INPUT_PIXELS,
  resolveInputDir,
  resolveInputPath,
  resolveOutputDir,
  writeFileAtomic,
} from "./limits";
import {
  registerOnPaint,
  warpDrawing,
  type RgbaImage,
} from "./merge-generated";
import { decodePng } from "./node-images";
import type { AutoRigEyeSetInput } from "./tools";
import { luma } from "./trim";

export interface LiftEyeSetInput {
  /** The picture (PNG, JPEG or WebP), resolved against cwd. */
  imagePath: string;
  /** The cut's directory: `eye_L.png`, `eye_R.png` and the iris, lash and
   *  lower lash layers beside them, each the size of the picture's canvas. */
  layersDir: string;
  /** The image model's redraw of the crop. */
  redrawPath: string;
  /** The rectangle the redraw was made of, in canvas px: whole pixels inside
   *  the canvas, as `view_illustration_grid` returns it. */
  crop: GridCrop;
  /** One of `EYE_SET_EXPRESSIONS`. */
  expression: string;
  /** An existing directory under the working directory; the layers go into a
   *  new `eyes_<expression>/` in it. */
  outputDir: string;
}

type Side = "L" | "R";
const SIDES: readonly Side[] = ["L", "R"];
/** The roles whose paint is the old eye, per side. Only `eye` is required: a
 *  cut writes no layer for a part it does not find. */
const EYE_ROLES = ["eye", "iris", "lash", "lash_lower"] as const;

/** One side's numbers, for the agent to judge the lift by. */
export interface EyeSetSideReport {
  /** The comparison window, `[x0, y0, x1, y1]` canvas px, both corners in. */
  window: [number, number, number, number];
  /** Pixels the cover hides: the old eye's footprint and the changed pieces
   *  that touch it. */
  region: number;
  /** Changed pixels that touch no part of the old eye (a brow the redraw
   *  nudged) and so were left alone. */
  dropped: number;
  /** Pixels of the eye layer and of the cover layer with any alpha. */
  eyePx: number;
  coverPx: number;
  /** The eye layer's box, `[x0, y0, x1, y1]` canvas px. */
  eyeBox: [number, number, number, number];
  /** Region pixels on the window's outer ring: the region ran on past it. */
  regionOnWindowEdge: number;
  /** The share of the window the redraw changed. */
  changedShare: number;
  /** The cover's edge step: over the bare-skin pixels where the cover fades
   *  out, the mean and largest channel difference between the cover and the
   *  picture. */
  edgeStep: { mean: number; max: number };
}

export type LiftEyeSetResult =
  | {
      ok: true;
      /** The new `eyes_<expression>/` directory. */
      dir: string;
      /** The `eyeSets` entry for `auto_rig_from_layers`. */
      entry: AutoRigEyeSetInput & {
        covers: { L: string; R: string };
      };
      registration: {
        scale: number;
        dx: number;
        dy: number;
        correlation: number;
      };
      /** Per channel, added to the redraw so its skin matches the picture's. */
      colourOffset: [number, number, number];
      /** The share of the pixels outside the windows the redraw changed. */
      outsideChangedShare: number;
      sides: Record<Side, EyeSetSideReport>;
      warnings: string[];
    }
  | { ok: false; error: string };

// Tolerances of the comparison. Each was fixed on the spike's redraws of the
// twin-picture face (four redraws, a crop of 594 px of a 1254 px picture,
// drawn at 1024 px); where a value is chosen for the whole, its reason is
// given.

/** A side's window is the old eye's alpha box grown by this share of its
 *  height on every side: room for the new eye to be larger (shocked eyes were
 *  up to 1.3 times the old height) and for the crease and lash tips the cover
 *  must reach. */
const WINDOW_MARGIN = 0.4;
/** A redraw is compared with the picture allowing this many px of drift, so
 *  a registration under a pixel off, or an edge the model re-drew a pixel
 *  over, is not a change: a pixel is changed only when no pixel within it
 *  matches. */
const SHIFT_TOLERANCE = 2;
/** The largest channel difference, in levels, that still counts as the same
 *  colour. The four redraws' unchanged pixels sat within 24 levels of the
 *  picture's after the colour offset (their offsets were within 1.6 levels),
 *  the changed ones far over it. */
const SAME_LEVELS = 24;
/** Changed pixels this close join into one piece (a lid crease and the lash
 *  beside it), and the old footprint is grown this much to take the soft
 *  edge of paint the cut kept. */
const CLOSE_RADIUS = 3;
const FOOTPRINT_GROW = 2;
/** A guard inside the bare skin of that ring: a pixel is kept when it is within
 *  this many levels of the ring's median colour. It lets a shade across the
 *  upper lids through (the review's band was 32 levels darker) and drops an
 *  antialiased edge or a line the face layer still shows. */
const SHADE_RANGE = 45;
/** The skin is read from this ring of px round the region (past a 2 px margin),
 *  where it is bare: the face layer is opaque and the picture's colour is within
 *  FACE_MATCH of it. On the twin picture that holds for 99.8% of the face
 *  layer's pixels where nothing is drawn above it (the 153 that fail are
 *  antialiased edges, 9 to 24 levels off, 13 over 80) and for 5% where hair,
 *  brows or the eye family are (the cut filled the face layer under them with
 *  something else). */
const SKIN_RING = 12;
const FACE_MATCH = 12;
/** The redraw's pixel is paint of the new eye when it is further than this
 *  from the local skin estimate (and a cover pixel is skin when it is within
 *  it). The estimate follows the picture's own shade round the region, so the
 *  limit is not asked to absorb it: the new eye's whites sat 17 to 26 levels
 *  from the skin, so a limit above that loses them. */
const PAINT_LEVELS = 12;
/** A piece of the new eye under this share of the largest is no part of it. */
const SMALL_PIECE = 0.05;
/** The eye layer's paint grown by EYE_GROW and averaged over a
 *  (2 EYE_FEATHER + 1) square, so its edge fades. It is kept this narrow
 *  because whatever it carries past the paint rides the eye lattice, 15 to
 *  22 px off the face on a nod or a turn: the first lift grew it 4 px and
 *  feathered 2 in the redraw's skin, a 6 px skin halo that rode off the face
 *  on a turn. The cover,
 *  which rides the face and is hidden by the eye at rest, is grown by
 *  COVER_GROW and averaged over (2 COVER_FEATHER + 1). */
const EYE_GROW = 1;
const EYE_FEATHER = 1;
const COVER_GROW = 3;
const COVER_FEATHER = 3;
/** A pixel of the registered redraw is read only at this alpha or over (a
 *  redraw's edge, shifted in, is not). */
const REDRAW_READ = 250;
/** A redraw's aspect may differ from the crop's by this share: a model
 *  returns whole pixels, a crop's width over its height is not always a
 *  ratio it keeps exactly. */
export const ASPECT_TOLERANCE = 0.01;

/** A side is refused when the redraw changed less than this share of its window
 *  within the region. The crop passed back, resampled (a 1024 px Lanczos copy)
 *  or compressed (JPEG at quality 80), differs from the picture in about 0.2%
 *  of a window on the twin picture and up to 2.1% on the tests' hard-edged
 *  synthetic face; the six real sides changed 16.6 to 18.5%. 5% is over twice
 *  the noisiest copy and under a third of the lowest real side, so a redraw
 *  that changed only a little of the eye passes and one that changed nothing
 *  does not. Its limit: a line-art eye with a thin outline and a pale iris,
 *  redrawn as a thin stroke, can change under 5% of its window (about 4% for
 *  an 80x60 eye and a 3 px stroke) and is refused; the way out is a redraw
 *  with heavier strokes, there is no override. */
const MIN_CHANGED_SHARE = 0.05;

// Warnings: whether a lift is good enough is the agent's call, from the
// numbers; none refuses. Each limit is set from the six lifts of the twin
// picture's three redraws (squeeze, laugh, surprised: the spike's, drawn from
// a crop cut by hand, 0.35 px off the whole pixels the view returns), which
// are all good ones, so a limit is a multiple of the worst of them.

/** WARN when the redraw changed more than this share of the pixels outside the
 *  windows (the face redrawn, not only the eyes). The three changed 0.29 to
 *  0.44 %; this is about three times that. */
const MAX_OUTSIDE_CHANGED = 0.013;
/** WARN when more than this many region pixels lie on the window's edge: the
 *  region ran past the window, so the cover or the eye is cut off there. The
 *  six lifts had none. */
const MAX_REGION_ON_EDGE = 0;
/** WARN when the cover's edge step (the mean channel difference between the
 *  cover and the picture where the cover fades out, on bare skin) is over this
 *  many levels: the cover would show as a patch. Measured: Stella 4.3 to 6.7 before the correction (a visible patch), 0.8 to 2.7 after; the twin 2.1 to 3.1 before, 0.1 to 0.4 after. */
const MAX_EDGE_STEP = 4;
/** WARN when more than this share of a side's region was dropped as touching
 *  no part of the old eye. The six lifts dropped 0.1 to 2.1 % (a brow, a
 *  strand); this is about five times that. */
const MAX_DROPPED_SHARE = 0.1;
/** The three expressions a set can carry, as a refusal lists them. */
const EXPRESSIONS: readonly string[] = EYE_SET_EXPRESSIONS;

const isInt = (v: unknown): v is number =>
  typeof v === "number" && Number.isInteger(v);

interface Raw extends CanvasSize {
  rgba: Buffer;
}

/** A side's old eye: where its layers have paint, and the box of that. */
interface Footprint {
  mask: Mask;
  /** The side's eye-family layers (RGBA, canvas sized). */
  layers: Buffer[];
  box: [number, number, number, number];
}

async function readFootprints(
  layersDir: string,
  canvas: CanvasSize,
): Promise<Record<Side, Footprint>> {
  const dir = resolveInputDir(layersDir);
  const out = {} as Record<Side, Footprint>;
  for (const side of SIDES) {
    const mask = new Uint8Array(canvas.width * canvas.height);
    const layers: Buffer[] = [];
    for (const role of EYE_ROLES) {
      const name = `${role}_${side}.png`;
      const file = path.join(dir, name);
      if (!fs.existsSync(file)) {
        if (role === "eye") {
          throw new AutoRigInputError(
            `layersDir has no ${name}: the cut's sclera layer for the ${side} eye is how the old eye is found`,
          );
        }
        continue;
      }
      const layer = await decodePng(file);
      if (layer.width !== canvas.width || layer.height !== canvas.height) {
        throw new AutoRigInputError(
          `layersDir/${name} is ${layer.width}x${layer.height}, not the picture's ${canvas.width}x${canvas.height} canvas: layers of another cut`,
        );
      }
      layers.push(layer.rgba);
      for (let i = 0; i < mask.length; i++) {
        if (layer.rgba[i * 4 + 3] >= ALPHA_OPAQUE) mask[i] = 1;
      }
    }
    let x0 = canvas.width;
    let y0 = canvas.height;
    let x1 = -1;
    let y1 = -1;
    for (let i = 0; i < mask.length; i++) {
      if (!mask[i]) continue;
      const x = i % canvas.width;
      const y = (i / canvas.width) | 0;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
    if (x1 < 0) {
      throw new AutoRigInputError(
        `layersDir/eye_${side}.png has no paint: the old eye cannot be found`,
      );
    }
    out[side] = { mask, layers, box: [x0, y0, x1, y1] };
  }
  return out;
}

/** The cut's face layer: where it is opaque and equals the picture, the picture
 *  shows bare skin. */
async function readFace(layersDir: string, canvas: CanvasSize): Promise<Raw> {
  const file = path.join(resolveInputDir(layersDir), "face.png");
  if (!fs.existsSync(file)) {
    throw new AutoRigInputError(
      "layersDir has no face.png: the cut's face layer says where the picture shows bare skin round the eyes",
    );
  }
  const layer = await decodePng(file);
  if (layer.width !== canvas.width || layer.height !== canvas.height) {
    throw new AutoRigInputError(
      `layersDir/face.png is ${layer.width}x${layer.height}, not the picture's ${canvas.width}x${canvas.height} canvas: layers of another cut`,
    );
  }
  return layer;
}

type Box = [number, number, number, number];

/** The comparison windows: each box grown by WINDOW_MARGIN of its height,
 *  held on the canvas, and kept apart where the two would overlap. */
function windowsOf(
  feet: Record<Side, Footprint>,
  canvas: CanvasSize,
): Record<Side, Box> {
  const win = {} as Record<Side, Box>;
  for (const side of SIDES) {
    const [x0, y0, x1, y1] = feet[side].box;
    const m = Math.round(WINDOW_MARGIN * (y1 - y0 + 1));
    win[side] = [
      Math.max(0, x0 - m),
      Math.max(0, y0 - m),
      Math.min(canvas.width - 1, x1 + m),
      Math.min(canvas.height - 1, y1 + m),
    ];
  }
  const [a, b] = win.L[0] < win.R[0] ? [win.L, win.R] : [win.R, win.L];
  if (a[2] >= b[0]) {
    const mid = Math.round((a[2] + b[0]) / 2);
    a[2] = mid - 1;
    b[0] = mid;
  }
  return win;
}

const inBox = ([x0, y0, x1, y1]: Box, x: number, y: number) =>
  x >= x0 && x <= x1 && y >= y0 && y <= y1;

/** The crop is the view's rectangle: whole pixels, inside the canvas. A
 *  crop the view clamped has been returned in this form already. */
export function checkCrop(crop: unknown, canvas: CanvasSize): GridCrop {
  const c = crop as Partial<GridCrop> | null | undefined;
  if (
    typeof c !== "object" ||
    c === null ||
    !isInt(c.x) ||
    !isInt(c.y) ||
    !isInt(c.w) ||
    !isInt(c.h)
  ) {
    throw new AutoRigInputError(
      "crop must be { x, y, w, h }, whole pixels: the crop view_illustration_grid returned",
    );
  }
  if (
    c.w <= 0 ||
    c.h <= 0 ||
    c.x < 0 ||
    c.y < 0 ||
    c.x + c.w > canvas.width ||
    c.y + c.h > canvas.height
  ) {
    throw new AutoRigInputError(
      `crop { x: ${c.x}, y: ${c.y}, w: ${c.w}, h: ${c.h} } is not inside the picture's ${canvas.width}x${canvas.height} canvas: pass the crop view_illustration_grid returned`,
    );
  }
  return { x: c.x, y: c.y, w: c.w, h: c.h };
}

/** The redraw resampled to the crop's size and laid on a canvas-sized image
 *  at its place, clear elsewhere. */
async function placeRedraw(
  redrawPath: string,
  crop: GridCrop,
  canvas: CanvasSize,
): Promise<RgbaImage> {
  const file = resolveInputPath(redrawPath, "redraw");
  let meta: sharp.Metadata;
  try {
    meta = await sharp(file).metadata();
  } catch (e) {
    throw new AutoRigInputError(
      `failed to read redraw ${file}: ${e instanceof Error ? e.message : String(e)}`,
    );
  }
  if (!PICTURE_FORMATS.has(meta.format ?? "")) {
    throw new AutoRigInputError(
      `redraw must be a PNG, JPEG or WebP, not ${meta.format ?? "unknown"}: ${file}`,
    );
  }
  const quarter = (meta.orientation ?? 1) >= 5;
  const w = (quarter ? meta.height : meta.width) ?? 0;
  const h = (quarter ? meta.width : meta.height) ?? 0;
  if (w < 1 || h < 1) {
    throw new AutoRigInputError(`redraw is empty: ${file}`);
  }
  if (w * h > MAX_INPUT_PIXELS) {
    throw new AutoRigInputError(
      `redraw is ${w}x${h} = ${w * h} px, over the ${MAX_INPUT_PIXELS} px limit: ${file}`,
    );
  }
  const want = crop.w / crop.h;
  if (Math.abs(w / h - want) > ASPECT_TOLERANCE * want) {
    throw new AutoRigInputError(
      `redraw is ${w}x${h} (aspect ${(w / h).toFixed(3)}), not the crop's ${crop.w}x${crop.h} (${want.toFixed(3)}): redraw the crop as it was written`,
    );
  }
  // A transparent part is flattened onto the backdrop the view showed the
  // model, as the picture's own is.
  const [r, g, bl] = VIEW_BACKDROP;
  let data: Buffer;
  try {
    ({ data } = await sharp(file, { limitInputPixels: MAX_INPUT_PIXELS })
      .rotate()
      .flatten({ background: { r, g, b: bl } })
      .resize(crop.w, crop.h, { fit: "fill", kernel: "lanczos3" })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true }));
  } catch (e) {
    throw new AutoRigInputError(
      `redraw: failed to read ${file}: ${e instanceof Error ? e.message : String(e)}`,
    );
  }
  const rgba = Buffer.alloc(canvas.width * canvas.height * 4);
  for (let y = 0; y < crop.h; y++) {
    data.copy(
      rgba,
      ((crop.y + y) * canvas.width + crop.x) * 4,
      y * crop.w * 4,
      (y + 1) * crop.w * 4,
    );
  }
  return { width: canvas.width, height: canvas.height, rgba };
}

/** 8-connected pieces of a mask: each pixel's piece id (-1 off the mask) and
 *  the pieces' sizes. */
export function pieces(
  { width, height }: CanvasSize,
  mask: Mask,
): { label: Int32Array; sizes: number[] } {
  const label = new Int32Array(width * height).fill(-1);
  const sizes: number[] = [];
  for (let s = 0; s < mask.length; s++) {
    if (!mask[s] || label[s] >= 0) continue;
    const id = sizes.length;
    let n = 0;
    const stack = [s];
    label[s] = id;
    while (stack.length > 0) {
      const i = stack.pop()!;
      n++;
      const x = i % width;
      const y = (i / width) | 0;
      for (let ay = -1; ay <= 1; ay++) {
        for (let ax = -1; ax <= 1; ax++) {
          const xx = x + ax;
          const yy = y + ay;
          if (xx < 0 || yy < 0 || xx >= width || yy >= height) continue;
          const j = yy * width + xx;
          if (mask[j] && label[j] < 0) {
            label[j] = id;
            stack.push(j);
          }
        }
      }
    }
    sizes.push(n);
  }
  return { label, sizes };
}

/** A mask closed: grown by `r`, then shrunk by it. */
const close = (size: CanvasSize, m: Mask, r: number): Mask =>
  erode(size, dilate(size, m, r), r);

/** A mask's mean over the (2r + 1) square at each pixel, what lies outside
 *  the window counting as off: its edge fades. */
function feather(
  { width, height }: CanvasSize,
  m: Mask,
  r: number,
): Float32Array {
  const out = new Float32Array(width * height);
  const area = (2 * r + 1) ** 2;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0;
      for (let ay = -r; ay <= r; ay++) {
        const yy = y + ay;
        if (yy < 0 || yy >= height) continue;
        for (let ax = -r; ax <= r; ax++) {
          const xx = x + ax;
          if (xx >= 0 && xx < width) sum += m[yy * width + xx];
        }
      }
      out[y * width + x] = sum / area;
    }
  }
  return out;
}

const byte = (v: number) => Math.max(0, Math.min(255, Math.round(v)));

/** The redraw and the picture over a window, in window px. */
interface Window {
  /** The window's canvas box. */
  box: Box;
  size: CanvasSize;
  /** RGB, 3 floats a pixel: the picture's view, and the redraw plus the
   *  colour offset. */
  picture: Float32Array;
  redraw: Float32Array;
  /** The old eye's paint. */
  footprint: Mask;
  /** Where the redraw differs from the picture. */
  changed: Mask;
  /** Bare skin: the face layer is opaque and is what the picture shows. */
  bare: Mask;
  /** The old eye as the picture shows it: an eye-family layer is opaque and
   *  is what the picture shows there. */
  seen: Mask;
}

interface SideLift {
  eye: Buffer;
  cover: Buffer;
  report: EyeSetSideReport;
}

/** The largest channel difference of two RGB triples at pixels `i` and `j`. */
function levels(a: Float32Array, i: number, b: Float32Array, j: number) {
  return Math.max(
    Math.abs(a[i * 3] - b[j * 3]),
    Math.abs(a[i * 3 + 1] - b[j * 3 + 1]),
    Math.abs(a[i * 3 + 2] - b[j * 3 + 2]),
  );
}

/** Where the redraw differs from the picture, allowing SHIFT_TOLERANCE px of
 *  drift: no pixel of either within it matches the other's. */
function changedMask(
  { width: w, height: h }: CanvasSize,
  picture: Float32Array,
  redraw: Float32Array,
): Mask {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      // A pixel that matches where it stands matches within the drift too.
      if (levels(redraw, i, picture, i) <= SAME_LEVELS) continue;
      let toPicture = Infinity;
      let toRedraw = Infinity;
      for (let ay = -SHIFT_TOLERANCE; ay <= SHIFT_TOLERANCE; ay++) {
        for (let ax = -SHIFT_TOLERANCE; ax <= SHIFT_TOLERANCE; ax++) {
          const xx = x + ax;
          const yy = y + ay;
          if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          const j = yy * w + xx;
          toPicture = Math.min(toPicture, levels(redraw, i, picture, j));
          toRedraw = Math.min(toRedraw, levels(picture, i, redraw, j));
        }
      }
      if (Math.max(toPicture, toRedraw) > SAME_LEVELS) out[i] = 1;
    }
  }
  return out;
}

const countOn = (m: ArrayLike<number>) => {
  let n = 0;
  for (let i = 0; i < m.length; i++) if (m[i]) n++;
  return n;
};

/** The pixels of `rest` that can be skin: within SHADE_RANGE of the colour most
 *  of `rest` has, per channel (its median). That keeps the shade a lid casts
 *  and a blush and drops what is not skin at all (a strand, the eye's flick). */
function skinLike(
  { width, height }: CanvasSize,
  rgb: Float32Array,
  rest: Mask,
): Mask {
  const middle = [0, 1, 2].map((c) => {
    const v: number[] = [];
    for (let i = 0; i < rest.length; i++) if (rest[i]) v.push(rgb[i * 3 + c]);
    return median(v);
  });
  const out = new Uint8Array(width * height);
  for (let i = 0; i < out.length; i++) {
    out[i] =
      rest[i] &&
      [0, 1, 2].every(
        (c) => Math.abs(rgb[i * 3 + c] - middle[c]) <= SHADE_RANGE,
      )
        ? 1
        : 0;
  }
  return out;
}

/** Each pixel's colour taken from the nearest `known` pixel (4-connected steps
 *  out from them), so what lies beside the region is read as it is there. */
function nearestSkin(
  { width: w, height: h }: CanvasSize,
  rgb: Float32Array,
  known: Mask,
): Float32Array {
  const out = new Float32Array(w * h * 3).fill(NaN);
  const queue: number[] = [];
  for (let i = 0; i < w * h; i++) {
    if (!known[i]) continue;
    for (let c = 0; c < 3; c++) out[i * 3 + c] = rgb[i * 3 + c];
    queue.push(i);
  }
  for (let head = 0; head < queue.length; head++) {
    const i = queue[head];
    const x = i % w;
    const y = (i / w) | 0;
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const xx = x + dx;
      const yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
      const j = yy * w + xx;
      if (!Number.isNaN(out[j * 3])) continue;
      for (let c = 0; c < 3; c++) out[j * 3 + c] = out[i * 3 + c];
      queue.push(j);
    }
  }
  return out;
}

/**
 * What the skin under `near` (the region and a margin) may be, as a few
 * guesses a pixel: the picture's own skin pixels of `ring` (the bare skin the
 * face layer shows there, see SKIN_RING) on the two sides
 * of the span, interpolated along the row; the same along the column. A shade that crosses the region (the shadow
 * of the hair on the lids) has the same colour at both ends of its rows, and a
 * blush the same at both ends of its columns, so one of the guesses follows
 * it where a single smooth fill (or one colour for the window) would flatten
 * it. Where no span has two ends alike, each end alone is a guess. A guess
 * there is none for is NaN. Null when the ring holds no skin at all.
 */
function skinGuesses(
  size: CanvasSize,
  rgb: Float32Array,
  near: Mask,
  ring: Mask,
): Float32Array[] | null {
  const { width: w, height: h } = size;
  const skinRing = skinLike(size, rgb, ring);
  if (!skinRing.some((v) => v)) return null;
  const nearest = nearestSkin(size, rgb, skinRing);
  const guesses = [
    new Float32Array(w * h * 3).fill(NaN),
    new Float32Array(w * h * 3).fill(NaN),
    ...[0, 1, 2, 3, 4].map(() => new Float32Array(w * h * 3).fill(NaN)),
  ];
  const end = (x: number, y: number, dx: number, dy: number) => {
    for (let k = 1; ; k++) {
      const xx = x + dx * k;
      const yy = y + dy * k;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) return 0;
      if (skinRing[yy * w + xx]) return k;
    }
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!near[i]) continue;
      const spans = [
        [1, 0],
        [0, 1],
      ].map(([dx, dy]) => {
        const ka = end(x, y, -dx, -dy);
        const kb = end(x, y, dx, dy);
        return {
          ka,
          kb,
          a: ka === 0 ? -1 : (y - dy * ka) * w + x - dx * ka,
          b: kb === 0 ? -1 : (y + dy * kb) * w + x + dx * kb,
        };
      });
      // A span whose two ends are one colour is skin to follow across.
      let agreed = false;
      spans.forEach(({ ka, kb, a, b }, g) => {
        if (a < 0 || b < 0 || levels(rgb, a, rgb, b) > PAINT_LEVELS) return;
        agreed = true;
        const t = ka / (ka + kb);
        for (let c = 0; c < 3; c++) {
          guesses[g][i * 3 + c] = rgb[a * 3 + c] * (1 - t) + rgb[b * 3 + c] * t;
        }
      });
      if (agreed) continue;
      // Where none does (a strand or the face's edge at one end), each end
      // alone is a guess, as is the nearest skin: the other end still has the
      // skin.
      for (let c = 0; c < 3; c++) guesses[2][i * 3 + c] = nearest[i * 3 + c];
      spans.forEach(({ a, b }, g) => {
        for (let c = 0; c < 3; c++) {
          if (a >= 0) guesses[3 + 2 * g][i * 3 + c] = rgb[a * 3 + c];
          if (b >= 0) guesses[4 + 2 * g][i * 3 + c] = rgb[b * 3 + c];
        }
      });
    }
  }
  return guesses;
}

/** How far pixel `i` of `rgb` is from the nearest of the skin guesses. */
function skinDistance(
  guesses: Float32Array[],
  rgb: Float32Array,
  i: number,
): number {
  let best = Infinity;
  for (const g of guesses) {
    if (!Number.isNaN(g[i * 3])) best = Math.min(best, levels(rgb, i, g, i));
  }
  return best;
}

/** One side's eye layer and cover, or the refusal why there is none. */
function liftSide(side: Side, win: Window, canvas: CanvasSize): SideLift {
  const { size, box, picture, redraw, footprint, changed } = win;
  const { width: w, height: h } = size;
  const n = w * h;

  // The region: the old eye's footprint, and the changed pieces that reach it
  // (its crease, lash tips left on the face). A piece that does not (a brow the
  // redraw nudged) is no part of the eye: dropped, counted.
  const joined = close(size, changed, CLOSE_RADIUS);
  const { label, sizes } = pieces(size, joined);
  const touching = new Array<number>(sizes.length).fill(0);
  for (let i = 0; i < n; i++)
    if (label[i] >= 0) touching[label[i]] += footprint[i];
  const grown = dilate(size, footprint, FOOTPRINT_GROW);
  const reach = new Uint8Array(n);
  let dropped = 0;
  for (let i = 0; i < n; i++) {
    if (grown[i]) reach[i] = 1;
    else if (label[i] >= 0) {
      if (touching[label[i]] > 0) reach[i] = 1;
      else dropped++;
    }
  }
  const region = fillHoles(size, reach);
  // A redraw never comes back byte for byte: resampling and compression leave
  // a few changed pixels on the old eye's edge. Under the floor it is the crop
  // passed back, not a new eye.
  let kept = 0;
  for (let i = 0; i < n; i++) kept += region[i] & changed[i];
  if (kept < MIN_CHANGED_SHARE * n) {
    throw new AutoRigInputError(
      `redraw: the ${side} eye is not changed: the redraw differs from the picture at the old eye in ${((kept / n) * 100).toFixed(2)}% of its window, under ${MIN_CHANGED_SHARE * 100}% (is it the crop as it was written?)`,
    );
  }
  let onEdge = 0;
  for (let x = 0; x < w; x++) onEdge += region[x] + region[(h - 1) * w + x];
  for (let y = 1; y < h - 1; y++) {
    onEdge += region[y * w] + region[y * w + w - 1];
  }

  // The skin under the region, read from the picture around it, which the
  // redraw keeps: a shade or a blush that runs on past the region is carried
  // through it by the fill, so it is skin there and not paint.
  const near = dilate(size, region, 2);
  // Bare skin only: where the face layer is opaque and the picture shows it.
  // Under hair, a lash or a brow the cut filled the face layer with something
  // else than the picture shows, so those pixels drop out with no role named.
  const ring = dilate(size, region, 2 + SKIN_RING).map(
    (v, i) => v & (near[i] ^ 1) & win.bare[i],
  );
  const skin = skinGuesses(size, picture, near, ring);
  if (skin === null) {
    throw new AutoRigInputError(
      `layersDir/face.png: the ${side} eye has no bare skin within ${SKIN_RING} px of it (the face layer matches the picture nowhere there): is it the cut of this picture?`,
    );
  }

  // What the picture shows over the face that is not the eye: not bare skin
  // (the picture is not the face layer) and no part of this side's old eye as
  // the picture shows it (an eye layer is opaque there and is the colour the
  // picture has, grown by its soft edge: under hair that covers the eye the
  // layer is opaque too, but the picture is not its colour). Hair and brows
  // the model redrew a little differently touch the old eye's changed region,
  // but the rig draws them over the eye anyway, so none of it is the new eye's
  // paint.
  const oldEye = dilate(size, win.seen, FOOTPRINT_GROW);

  // The new eye: the redraw where it is not the skin estimate, inside the
  // region and where the redraw changed the picture or the old eye lay. Specks
  // dropped, outline gaps bridged, what the outline encloses kept (a white
  // inside it).
  let core: Mask = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (
      region[i] &&
      (win.bare[i] || oldEye[i]) &&
      (changed[i] || footprint[i]) &&
      skinDistance(skin, redraw, i) > PAINT_LEVELS
    ) {
      core[i] = 1;
    }
  }
  core = dilate(size, erode(size, core, 1), 1);
  core = close(size, core, CLOSE_RADIUS);
  const found = pieces(size, core);
  const largest = Math.max(0, ...found.sizes);
  // A piece of paint that overlaps none of the old eye is not the eye: a lock
  // of hair the redraw drew a little further over the skin, joined to the eye's
  // region only by the changed pieces round it. The new eye overlaps the old
  // one (it replaces it); detached decoration beside the eye is lost.
  const overlaps = new Array<boolean>(found.sizes.length).fill(false);
  for (let i = 0; i < n; i++) {
    if (core[i] && oldEye[i]) overlaps[found.label[i]] = true;
  }
  for (let i = 0; i < n; i++) {
    if (
      core[i] &&
      (found.sizes[found.label[i]] < SMALL_PIECE * largest ||
        !overlaps[found.label[i]])
    ) {
      core[i] = 0;
    }
  }
  core = fillHoles(size, close(size, core, CLOSE_RADIUS));
  if (countOn(core) === 0) {
    throw new AutoRigInputError(
      `redraw: the ${side} eye holds no paint: the redraw drew only skin where the old eye was`,
    );
  }

  // The eye layer rides the eye lattice and the cover the face plate, which
  // move apart on a turn and a nod, so the layer holds the eye's paint and
  // nothing else: its edge fades over EYE_FEATHER px past the paint, in the
  // paint's own colours, never in the redraw's skin, which would show as a
  // pale mark where the layer lands off the picture it was drawn on.
  const eyeAlpha = feather(size, dilate(size, core, EYE_GROW), EYE_FEATHER);
  const eyeRgb = pushPull(size, redraw, core);

  // The cover: skin and nothing else, for the same reason, and the one that
  // matters on the twin picture: a dark streak the redraw left at the old eye's
  // inner corner, kept in a cover filled only round the new eye, showed beside
  // the far eye on a turn and as pale marks above it on a nod, uncovered when
  // the eye layer moved off it. The redraw's skin over the region; what is not
  // skin in it (such leftovers, the new eye) is filled in from the skin
  // around it.
  const notEye = dilate(size, core, EYE_GROW);
  const skinPx = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    skinPx[i] =
      !notEye[i] && skinDistance(skin, redraw, i) <= PAINT_LEVELS ? 1 : 0;
  }
  const coverRgb = pushPull(size, redraw, skinPx);
  // The redraw's skin never has the picture's low-frequency shading exactly,
  // and the cover's edge would show as a step. Where the ring's bare skin and
  // the cover agree to within PAINT_LEVELS (a crease or a speck is not skin, and
  // a faint one still differs by more),
  // the difference picture - cover is diffused inward (push-pull) and added:
  // at the edge the cover is the face, inside it keeps the redraw's detail plus
  // a smooth correction.
  const gap = new Float32Array(n * 3);
  const sample = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (!ring[i]) continue;
    let small = true;
    for (let c = 0; c < 3; c++) {
      gap[i * 3 + c] = picture[i * 3 + c] - coverRgb[i * 3 + c];
      if (Math.abs(gap[i * 3 + c]) > PAINT_LEVELS) small = false;
    }
    sample[i] = small ? 1 : 0;
  }
  const fix = pushPull(size, gap, sample);
  for (let i = 0; i < n * 3; i++) coverRgb[i] += fix[i];
  const coverAlpha = feather(
    size,
    dilate(size, region, COVER_GROW + COVER_FEATHER),
    COVER_FEATHER,
  );

  let stepSum = 0;
  let stepMax = 0;
  let stepN = 0;
  for (let i = 0; i < n; i++) {
    if (!win.bare[i] || coverAlpha[i] <= 0 || coverAlpha[i] >= 1) continue;
    const d = levels(picture, i, coverRgb, i);
    stepSum += d;
    stepMax = Math.max(stepMax, d);
    stepN++;
  }

  const eye = Buffer.alloc(canvas.width * canvas.height * 4);
  const cover = Buffer.alloc(canvas.width * canvas.height * 4);
  let eyePx = 0;
  let coverPx = 0;
  let minX = canvas.width;
  let minY = canvas.height;
  let maxX = 0;
  let maxY = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const o = ((box[1] + y) * canvas.width + box[0] + x) * 4;
      if (eyeAlpha[i] > 0) {
        eyePx++;
        for (let c = 0; c < 3; c++) eye[o + c] = byte(eyeRgb[i * 3 + c]);
        eye[o + 3] = byte(eyeAlpha[i] * 255);
        minX = Math.min(minX, box[0] + x);
        maxX = Math.max(maxX, box[0] + x);
        minY = Math.min(minY, box[1] + y);
        maxY = Math.max(maxY, box[1] + y);
      }
      if (coverAlpha[i] > 0) {
        coverPx++;
        for (let c = 0; c < 3; c++) cover[o + c] = byte(coverRgb[i * 3 + c]);
        cover[o + 3] = byte(coverAlpha[i] * 255);
      }
    }
  }
  return {
    eye,
    cover,
    report: {
      window: box,
      region: countOn(region),
      dropped,
      eyePx,
      coverPx,
      eyeBox: [minX, minY, maxX, maxY],
      regionOnWindowEdge: onEdge,
      changedShare: kept / n,
      edgeStep: { mean: stepN > 0 ? stepSum / stepN : 0, max: stepMax },
    },
  };
}

/** The picture's colour at a canvas pixel as the view shows it. */
function viewReader(pic: CanvasPicture, crop: GridCrop) {
  const view = pictureView(pic, crop, 1);
  return (x: number, y: number, c: number) =>
    view.rgb[((y - crop.y) * crop.w + x - crop.x) * 3 + c];
}

/**
 * Lift the four layers of one eye set. Every refusal comes before the first
 * write; the layers go into a new `eyes_<expression>/` of `outputDir`, and the
 * entry comes back only once all four are written.
 */
export async function liftEyeSet(
  input: LiftEyeSetInput,
): Promise<LiftEyeSetResult> {
  try {
    // First, so no path is built from an expression that is not one.
    if (!EXPRESSIONS.includes(input.expression)) {
      throw new AutoRigInputError(
        `expression must be one of ${EXPRESSIONS.join(", ")}, not ${JSON.stringify(input.expression)}`,
      );
    }
    const outDir = resolveOutputDir(input.outputDir);
    const dir = path.join(outDir, `eyes_${input.expression}`);
    if (fs.existsSync(dir)) {
      throw new AutoRigInputError(
        `outputDir already holds eyes_${input.expression}: a new attempt names another directory`,
      );
    }

    const pic = await readPictureOnCanvas(input.imagePath);
    const canvas: CanvasSize = { width: pic.width, height: pic.height };
    const crop = checkCrop(input.crop, canvas);
    const feet = await readFootprints(input.layersDir, canvas);
    const face = await readFace(input.layersDir, canvas);
    const windows = windowsOf(feet, canvas);
    const redrawImage = await placeRedraw(input.redrawPath, crop, canvas);
    const cropBox: Box = [
      crop.x,
      crop.y,
      crop.x + crop.w - 1,
      crop.y + crop.h - 1,
    ];
    for (const side of SIDES) {
      const [x0, y0, x1, y1] = windows[side];
      if (!inBox(cropBox, x0, y0) || !inBox(cropBox, x1, y1)) {
        throw new AutoRigInputError(
          `crop does not hold the ${side} eye's window (x ${x0}..${x1}, y ${y0}..${y1}): crop wider round the face`,
        );
      }
    }

    const at = viewReader(pic, crop);
    const inWindow = (x: number, y: number) =>
      SIDES.some((s) => inBox(windows[s], x, y));

    // Registration on the paint outside the eyes, which the redraw keeps.
    const region: Mask = new Uint8Array(canvas.width * canvas.height);
    const paint = new Float32Array(canvas.width * canvas.height);
    for (let y = crop.y; y < crop.y + crop.h; y++) {
      for (let x = crop.x; x < crop.x + crop.w; x++) {
        const i = y * canvas.width + x;
        if (!inWindow(x, y)) region[i] = 1;
        paint[i] = luma([at(x, y, 0), at(x, y, 1), at(x, y, 2)], 0);
      }
    }
    const fit = registerOnPaint(redrawImage, canvas, region, paint);
    if (fit === null) {
      throw new AutoRigInputError(
        "redraw: it could not be registered to the picture outside the eyes (too little paint there, or not the picture's): redraw the crop as it was written",
      );
    }
    const { scale, dx, dy } = fit;
    const laid = warpDrawing(redrawImage, canvas, { scale, dx, dy }).rgba;

    // The redraw on the crop, as the picture is read: where it is not read (past
    // the redraw's edge once registered) it is taken as the picture.
    const cropSize = { width: crop.w, height: crop.h };
    const picture = new Float32Array(crop.w * crop.h * 3);
    const redraw = new Float32Array(crop.w * crop.h * 3);
    const read = new Uint8Array(crop.w * crop.h);
    const diffs: number[][] = [[], [], []];
    for (let y = 0; y < crop.h; y++) {
      for (let x = 0; x < crop.w; x++) {
        const i = y * crop.w + x;
        const o = ((crop.y + y) * canvas.width + crop.x + x) * 4;
        read[i] = laid[o + 3] >= REDRAW_READ ? 1 : 0;
        for (let c = 0; c < 3; c++) {
          picture[i * 3 + c] = at(crop.x + x, crop.y + y, c);
          redraw[i * 3 + c] = read[i] ? laid[o + c] : picture[i * 3 + c];
        }
        if (read[i] && !inWindow(crop.x + x, crop.y + y)) {
          const d = [0, 1, 2].map(
            (c) => picture[i * 3 + c] - redraw[i * 3 + c],
          );
          if (Math.max(...d.map(Math.abs)) <= SAME_LEVELS) {
            d.forEach((v, c) => diffs[c].push(v));
          }
        }
      }
    }
    // The colour offset: the median difference of what the redraw kept.
    const colourOffset = diffs.map((d) => (d.length > 0 ? median(d) : 0)) as [
      number,
      number,
      number,
    ];
    for (let i = 0; i < crop.w * crop.h; i++) {
      if (read[i])
        for (let c = 0; c < 3; c++) redraw[i * 3 + c] += colourOffset[c];
    }
    const changed = changedMask(cropSize, picture, redraw);
    let outside = 0;
    let outsideChanged = 0;
    for (let y = 0; y < crop.h; y++) {
      for (let x = 0; x < crop.w; x++) {
        if (!read[y * crop.w + x] || inWindow(crop.x + x, crop.y + y)) continue;
        outside++;
        outsideChanged += changed[y * crop.w + x];
      }
    }

    const lifts = {} as Record<Side, SideLift>;
    for (const side of SIDES) {
      const [x0, y0, x1, y1] = windows[side];
      const size = { width: x1 - x0 + 1, height: y1 - y0 + 1 };
      const win: Window = {
        box: windows[side],
        size,
        picture: new Float32Array(size.width * size.height * 3),
        redraw: new Float32Array(size.width * size.height * 3),
        footprint: new Uint8Array(size.width * size.height),
        changed: new Uint8Array(size.width * size.height),
        bare: new Uint8Array(size.width * size.height),
        seen: new Uint8Array(size.width * size.height),
      };
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const i = (y - y0) * size.width + x - x0;
          const j = (y - crop.y) * crop.w + x - crop.x;
          if (!read[j]) {
            throw new AutoRigInputError(
              `redraw, as registered (scale ${scale}, shift ${dx}, ${dy}), does not cover the ${side} eye's window (x ${x0}..${x1}, y ${y0}..${y1}): crop wider round the face`,
            );
          }
          win.footprint[i] = feet[side].mask[y * canvas.width + x];
          win.changed[i] = changed[j];
          const f = (y * canvas.width + x) * 4;
          for (const l of feet[side].layers) {
            if (
              l[f + 3] >= ALPHA_OPAQUE &&
              [0, 1, 2].every(
                (c) => Math.abs(picture[j * 3 + c] - l[f + c]) <= FACE_MATCH,
              )
            ) {
              win.seen[i] = 1;
            }
          }
          win.bare[i] =
            face.rgba[f + 3] >= ALPHA_OPAQUE &&
            [0, 1, 2].every(
              (c) =>
                Math.abs(picture[j * 3 + c] - face.rgba[f + c]) <= FACE_MATCH,
            )
              ? 1
              : 0;
          for (let c = 0; c < 3; c++) {
            win.picture[i * 3 + c] = picture[j * 3 + c];
            win.redraw[i * 3 + c] = redraw[j * 3 + c];
          }
        }
      }
      lifts[side] = liftSide(side, win, canvas);
    }

    // Every check has passed: the first write.
    try {
      fs.mkdirSync(dir);
    } catch (e) {
      throw new AutoRigInputError(
        `write: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
    const files = {} as Record<"eyes" | "covers", Record<Side, string>>;
    files.eyes = { L: "", R: "" };
    files.covers = { L: "", R: "" };
    for (const side of SIDES) {
      for (const [group, name, rgba] of [
        ["eyes", `eyes_${side}.png`, lifts[side].eye],
        ["covers", `cover_${side}.png`, lifts[side].cover],
      ] as const) {
        const png = await sharp(rgba, {
          raw: { width: canvas.width, height: canvas.height, channels: 4 },
        })
          .png()
          .toBuffer();
        files[group][side] = path.join(dir, name);
        writeFileAtomic(files[group][side], png);
      }
    }

    const sides = { L: lifts.L.report, R: lifts.R.report };
    return {
      ok: true,
      dir,
      entry: { expression: input.expression, ...files },
      registration: { scale, dx, dy, correlation: fit.z },
      colourOffset,
      outsideChangedShare: outside > 0 ? outsideChanged / outside : 0,
      sides,
      warnings: warningsOf(outside > 0 ? outsideChanged / outside : 0, sides),
    };
  } catch (e) {
    if (e instanceof AutoRigInputError) return { ok: false, error: e.message };
    throw e;
  }
}

function warningsOf(
  outsideChanged: number,
  sides: Record<Side, EyeSetSideReport>,
): string[] {
  const out: string[] = [];
  if (outsideChanged > MAX_OUTSIDE_CHANGED) {
    out.push(
      `the redraw changed ${(outsideChanged * 100).toFixed(1)}% of the pixels outside the eyes (over ${MAX_OUTSIDE_CHANGED * 100}%): it may be a different drawing of the face, or badly registered`,
    );
  }
  for (const side of SIDES) {
    const r = sides[side];
    if (r.regionOnWindowEdge > MAX_REGION_ON_EDGE) {
      out.push(
        `${side}: ${r.regionOnWindowEdge} region px lie on the window's edge: the change runs past the eye (a cover cut off there); crop wider or check the redraw`,
      );
    }
    if (r.edgeStep.mean > MAX_EDGE_STEP) {
      out.push(
        `${side}: the cover's edge is ${r.edgeStep.mean.toFixed(1)} levels off the face on average (over ${MAX_EDGE_STEP}): it may show as a patch`,
      );
    }
    if (r.dropped > MAX_DROPPED_SHARE * r.region) {
      out.push(
        `${side}: ${r.dropped} changed px touch no part of the old eye and were left alone (the region is ${r.region}): the redraw moved something besides the eyes`,
      );
    }
  }
  return out;
}

const px = (v: number) => (Math.round(v * 100) / 100 + 0).toString();

/** The report text: one `LIFT` line per side and one for the whole, then the
 *  `WARN` lines and the `EYESET` line carrying the entry. */
export function formatLiftReport(
  r: Extract<LiftEyeSetResult, { ok: true }>,
): string {
  const lines = [r.dir];
  const g = r.registration;
  lines.push(
    `LIFT ${r.entry.expression}: registration scale ${g.scale} shift (${g.dx}, ${g.dy}), correlation ${px(g.correlation)}, colour offset (${r.colourOffset.map(px).join(", ")}), changed outside the windows ${(r.outsideChangedShare * 100).toFixed(2)}%`,
  );
  for (const side of SIDES) {
    const s = r.sides[side];
    lines.push(
      `LIFT ${side}: window x ${s.window[0]}..${s.window[2]} y ${s.window[1]}..${s.window[3]}, region ${s.region} px, dropped ${s.dropped} px, eye ${s.eyePx} px box ${s.eyeBox.join(",")}, cover ${s.coverPx} px, region on the window's edge ${s.regionOnWindowEdge} px, changed at the old eye ${(s.changedShare * 100).toFixed(1)}% of the window (refused under ${MIN_CHANGED_SHARE * 100}%), cover edge step mean ${s.edgeStep.mean.toFixed(1)} max ${s.edgeStep.max.toFixed(0)}`,
    );
  }
  for (const w of r.warnings) lines.push(`WARN ${w}`);
  lines.push(`EYESET ${JSON.stringify(r.entry)}`);
  return lines.join("\n");
}
