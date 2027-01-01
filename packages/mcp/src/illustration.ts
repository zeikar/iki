/**
 * One finished character picture on the layer canvas, and the raster helpers
 * an in-place cut of it is built from.
 *
 * Frame: canvas px, origin top-left, x right, y down, CANVAS wide and as tall
 * as the picture's aspect gives — the frame of the layer PNGs the cut writes,
 * so a landmark read off `view_illustration_grid` lands on the same pixel here.
 *
 * Masks are one byte per canvas pixel, row-major, 1 on and 0 off. A point
 * `[x, y]` names the pixel at column x, row y.
 */

import sharp from "sharp";
import { CANVAS } from "./compose";
import {
  AutoRigInputError,
  MAX_CANVAS_DIM,
  MAX_INPUT_PIXELS,
  resolveInputPath,
} from "./limits";

export type Point = [number, number];
/** `[x0, y0, x1, y1]`, both corners inside: columns x0..x1, rows y0..y1. */
export type Box = [number, number, number, number];
export type Mask = Uint8Array;

/** What every helper needs to index a canvas-sized buffer. */
export interface CanvasSize {
  width: number;
  height: number;
}

export interface Illustration extends CanvasSize {
  /** The paint's own colour, 3 floats per pixel in 0..255: a soft edge's
   *  colour with the backdrop taken back out of it. */
  rgb: Float32Array;
  /** Coverage, 0..1 per pixel. */
  alpha: Float32Array;
  /** `transparent`: the file's own alpha, less the spill `keyedFrom` takes
   *  out. `flat`: an opaque picture whose
   *  backdrop colour was keyed out. */
  background: "transparent" | "flat";
  /** The keyed backdrop colour, on a `flat` picture. */
  backdrop?: [number, number, number];
}

/** The picture scaled onto the canvas, straight-alpha RGBA bytes. */
export interface CanvasPicture extends CanvasSize {
  rgba: Buffer;
  /** The same picture upright at its own size, straight-alpha RGBA bytes:
   *  what a flat backdrop is keyed on, before the resize spreads its edges. */
  source: CanvasSize & { rgba: Buffer };
}

export interface LoadIllustrationOptions {
  /** Points on backdrop the figure encloses (a gap between an arm and the
   *  body), each keyed like the backdrop around the figure. Used on a picture
   *  with a flat backdrop only. */
  backgroundSeeds?: Point[];
  /** The screen a transparent picture was keyed off before it came here: its
   *  spill is then taken out of the figure's edge. The caller's to say, since
   *  the picture does not show it. Refused on an opaque picture, whose own
   *  backdrop is read. */
  keyedFrom?: KeyedFrom;
}

/** A screen colour whose spill can be taken out. */
export type KeyedFrom = "green";
/** Each screen's pure colour, assumed where the picture no longer shows it. */
const SCREENS: Record<KeyedFrom, readonly [number, number, number]> = {
  green: [0, 255, 0],
};

/** Formats a finished picture comes in; anything else sharp could open
 *  (an SVG that might pull in other files, a PDF) is refused. */
export const PICTURE_FORMATS = new Set(["png", "jpeg", "webp"]);

/** An image file's upright size, after the checks a picture and a layer of
 *  one share: it opens, it is a PNG, JPEG or WebP, and it is within
 *  MAX_INPUT_PIXELS. `what` names it in the refusals. */
export async function readImageSize(
  imagePath: string,
  what: string,
): Promise<{ file: string; width: number; height: number }> {
  const file = resolveInputPath(imagePath, what);
  let meta: sharp.Metadata;
  try {
    meta = await sharp(file).metadata();
  } catch (e) {
    throw new AutoRigInputError(
      `failed to read ${what} ${file}: ${e instanceof Error ? e.message : String(e)}`,
    );
  }
  if (!PICTURE_FORMATS.has(meta.format ?? "")) {
    throw new AutoRigInputError(
      `${what} must be a PNG, JPEG or WebP, not ${meta.format ?? "unknown"}: ${file}`,
    );
  }
  // EXIF orientations 5 to 8 turn the picture a quarter: its upright width is
  // the stored height.
  const quarter = (meta.orientation ?? 1) >= 5;
  const width = (quarter ? meta.height : meta.width) ?? 0;
  const height = (quarter ? meta.width : meta.height) ?? 0;
  if (width * height > MAX_INPUT_PIXELS) {
    throw new AutoRigInputError(
      `${what} is ${width}x${height} = ${width * height} px, over the ${MAX_INPUT_PIXELS} px limit: ${file}`,
    );
  }
  return { file, width, height };
}

/** A layer file scaled to `canvas` (Lanczos3 on premultiplied colour, as the
 *  picture is), upright, straight-alpha RGBA. Holds no native-resolution
 *  buffer past the call; the caller has checked the layer's aspect. */
export async function readLayerOnCanvas(
  file: string,
  canvas: CanvasSize,
): Promise<Buffer> {
  try {
    return await sharp(file, { limitInputPixels: MAX_INPUT_PIXELS })
      .rotate()
      .ensureAlpha()
      .resize(canvas.width, canvas.height, {
        fit: "fill",
        kernel: "lanczos3",
      })
      .raw()
      .toBuffer();
  } catch (e) {
    throw new AutoRigInputError(
      `failed to decode layer ${file}: ${e instanceof Error ? e.message : String(e)}`,
    );
  }
}

/**
 * Decode `imagePath`, turn it upright by its EXIF orientation and scale it to
 * CANVAS wide (Lanczos), its height by the picture's aspect, keeping the
 * upright picture at its own size beside it. Refuses a missing file, another
 * format, a picture over MAX_INPUT_PIXELS and one whose canvas would be over
 * MAX_CANVAS_DIM tall.
 */
export async function readPictureOnCanvas(
  imagePath: string,
): Promise<CanvasPicture> {
  const {
    file,
    width: w,
    height: h,
  } = await readImageSize(imagePath, "picture");
  const height = Math.max(1, Math.round((h * CANVAS) / w));
  if (height > MAX_CANVAS_DIM) {
    throw new AutoRigInputError(
      `picture is ${w}x${h}; at ${CANVAS} px wide its canvas would be ${height} px tall, over ${MAX_CANVAS_DIM}: ${file}`,
    );
  }
  let source: CanvasPicture["source"];
  try {
    const { data, info } = await sharp(file, {
      limitInputPixels: MAX_INPUT_PIXELS,
    })
      .rotate()
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    source = { width: info.width, height: info.height, rgba: data };
  } catch (e) {
    throw new AutoRigInputError(
      `failed to decode picture ${file}: ${e instanceof Error ? e.message : String(e)}`,
    );
  }
  const rgba = await toCanvas(source, height);
  return { width: CANVAS, height, rgba, source };
}

/** Straight-alpha RGBA bytes scaled to CANVAS x `height` (Lanczos3, which
 *  sharp runs on premultiplied colour, so clear pixels lend none). */
async function toCanvas(
  { width, height: h, rgba }: CanvasPicture["source"],
  height: number,
): Promise<Buffer> {
  return sharp(rgba, { raw: { width, height: h, channels: 4 } })
    .resize(CANVAS, height, { fit: "fill", kernel: "lanczos3" })
    .raw()
    .toBuffer();
}

/** A picture with at least this share of its pixels under half alpha has
 *  real transparency and keeps it; below it (a stray clear speck on an opaque
 *  picture) the backdrop is keyed. */
const TRANSPARENT_SHARE = 0.005;
/** How deep into the picture the border ring reaches, px. */
const RING = 4;
/** Euclidean RGB distance a ring pixel may sit from the backdrop's colour and
 *  still be the backdrop: a JPEG's noise of a few levels per channel. */
const FLAT_TOLERANCE = 12;
/** Share of the border ring that must be the backdrop. The figure may cross
 *  the frame (a bust's chest, long hair), but a two-colour or gradient
 *  background leaves no one colour on most of the ring. */
const MIN_BACKDROP_SHARE = 0.6;
/** Euclidean RGB distance from the backdrop under which backdrop beside
 *  paint that mixes with no one paint is no paint at all: the noise floor,
 *  keyed to alpha 0. Without it a JPEG's noise beside the figure would key
 *  as faint specks of paint. */
const KEY_T0 = 14;
/** Euclidean RGB distance a pixel may sit off the line from the backdrop to
 *  a paint beside it and still be a mix of the two, at its share `t` of that
 *  paint: ROUNDING + MIX_TOLERANCE * t. Over the pixel's own rounding and a
 *  flat paint's grain at its share; under what a sliver of a second paint
 *  moves it: looser, an outline's inner px (a tenth pale beside the ink)
 *  reads as ink with the backdrop showing through, and a thin line on a
 *  mid-tone ground comes out partly clear. */
const MIX_TOLERANCE = 4;
/** A PNG's rounding of a pixel, under one level per channel: tighter, the
 *  faint outer px of an antialiased edge (whose share is too small for
 *  MIX_TOLERANCE to cover it) mixes with nothing. */
const ROUNDING = 1;
/** The key floods the backdrop only through pixels under this distance, and
 *  paint at or past it is what a soft edge is measured against. Worked on
 *  the picture the in-place cut was first tried on; flooding further runs
 *  into pale paint with no outline (a peach disc on white) and keys all of
 *  it partly clear. */
const KEY_FLOOD = 32;
/** Picture px a soft edge may take to climb from the backdrop to its paint:
 *  an antialiased edge takes one, a soft-shaded lineless edge about six. A
 *  wider ramp keys partly as paint (its outer px measured against its
 *  middle), and backdrop further than this from paint is clear however far
 *  its colour drifts (a gradient, a soft shadow). */
const RAMP = 6;
/** How much further toward its paint (Euclidean RGB, along the line from
 *  the backdrop) a pixel beside a step of a ramp, and no nearer the
 *  backdrop, must lie for the ramp to go on climbing: over a PNG's
 *  rounding, under one step of a soft edge. A pixel with no such neighbour
 *  is the paint the ramp ends on, opaque. Without it the rim of a flat
 *  region beside a darker paint of its own hue (black hair beside its
 *  shadow) reads as a step toward that paint and comes out partly clear. */
const CLIMB = 3;
/** Below this alpha a pixel takes the colour the resize carried from the
 *  keyed picture rather than its own with the backdrop taken out: dividing
 *  by a near zero alpha amplifies noise into colours the paint never had. */
const DECONTAM_MIN_ALPHA = 0.05;

/** A backdrop is a green screen when its greenness (`g - max(r, b)`) is at
 *  least this: #00FF00 has 255, a studio green (0, 177, 64) 113. */
const SCREEN_GREEN = 90;
/** How far from half clear, canvas px, a figure's edge may hold the screen's
 *  green: the mixed px of the drawn edge and the resize's spread of it. */
const SPILL_REACH = 4;
/** Greenness that is neither spill nor green paint: grain and rounding. */
const SPILL_TOLERANCE = 6;
/** Green paint is flat where spill is a ramp a picture px or two wide off the
 *  edge: a picture px is green paint when the greenness of the 3 x 3 px round
 *  it varies by at most this share of its greatest. */
const GREEN_FLAT_SHARE = 0.25;
/** And when at least this many of the 8 px beside it are not clear: a lone
 *  edge px, or one in a run a px wide, has nothing to differ from. */
const GREEN_FLAT_BESIDE = 6;

/** The pixel indices of the ring RING px in from every edge. */
function borderRing({ width, height }: CanvasSize): number[] {
  const out: number[] = [];
  for (let y = 0; y < height; y++) {
    const edgeRow = y < RING || y >= height - RING;
    for (let x = 0; x < width; x++) {
      if (edgeRow || x < RING || x >= width - RING) out.push(y * width + x);
    }
  }
  return out;
}

/** The median of `values` (the upper one of an even count). */
export function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  return s[s.length >> 1];
}

/**
 * Load a picture onto the canvas with its background matted out. A picture
 * with real transparency keeps its own alpha, less the spill `keyedFrom` takes
 * out. An opaque one must stand on one
 * flat colour, measured on the canvas's border ring (a ring that is not is
 * refused, naming what it measured), and is keyed at its own size, before
 * the resize: there an edge is at most a few px of mix between the backdrop
 * and one paint, and the resize then spreads the keyed alpha exactly as it
 * spread the drawn edge, its overshoot past the edge clipped to clear (see
 * {@link keySource}). The backdrop is what a flood from the border (and from
 * each of `backgroundSeeds`) reaches through pixels near its colour, so paint
 * of the backdrop's colour inside the figure (white eyes on a white ground)
 * stays. The backdrop is taken back out of each soft pixel's colour
 * (`F = (C - (1 - a) B) / a`), so the keyed picture over its backdrop gives
 * the picture back.
 */
export async function loadIllustration(
  imagePath: string,
  options: LoadIllustrationOptions = {},
): Promise<Illustration> {
  return matteIllustration(await readPictureOnCanvas(imagePath), options);
}

/** {@link loadIllustration} on a picture already on the canvas. */
export async function matteIllustration(
  pic: CanvasPicture,
  options: LoadIllustrationOptions = {},
): Promise<Illustration> {
  const { keyedFrom } = options;
  if (keyedFrom !== undefined && !Object.hasOwn(SCREENS, keyedFrom)) {
    throw new AutoRigInputError(
      `keyedFrom must be green, not ${JSON.stringify(keyedFrom)}`,
    );
  }
  const { width, height, rgba, source } = pic;
  const n = width * height;
  const rgb = new Float32Array(n * 3);
  const srcAlpha = new Float32Array(n);
  let clear = 0;
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < 3; c++) rgb[i * 3 + c] = rgba[i * 4 + c];
    srcAlpha[i] = rgba[i * 4 + 3] / 255;
    if (srcAlpha[i] < 0.5) clear++;
  }
  if (clear / n >= TRANSPARENT_SHARE) {
    if (keyedFrom) {
      pullGreenSpill(pic, source, rgb, srcAlpha, SCREENS[keyedFrom]);
    }
    return { width, height, rgb, alpha: srcAlpha, background: "transparent" };
  }
  if (keyedFrom !== undefined) {
    throw new AutoRigInputError(
      "keyedFrom is for a picture that came transparent, and this one is opaque: its own backdrop is keyed; leave keyedFrom out",
    );
  }

  const ring = borderRing(pic);
  const opaqueRing = ring.filter((i) => srcAlpha[i] >= 0.5);
  const backdrop = [0, 1, 2].map((c) =>
    median(opaqueRing.map((i) => rgb[i * 3 + c])),
  ) as [number, number, number];
  const flatShare =
    opaqueRing.filter((i) => offBackdrop(rgba, i, backdrop) <= FLAT_TOLERANCE)
      .length / ring.length;
  if (flatShare < MIN_BACKDROP_SHARE) {
    throw new AutoRigInputError(
      `picture's backdrop is not one flat colour: ${Math.round(flatShare * 100)}% of its ${RING} px border ring is within ${FLAT_TOLERANCE} of its median colour rgb(${backdrop.map(Math.round).join(", ")}), and at least ${MIN_BACKDROP_SHARE * 100}% must be; give the picture on one flat colour or with a transparent background`,
    );
  }

  // Each seed starts the flood at the picture pixel under its canvas pixel.
  const seeds = (options.backgroundSeeds ?? []).map(([sx, sy], k) => {
    const x = Math.round(sx);
    const y = Math.round(sy);
    if (!(x >= 0 && y >= 0 && x < width && y < height)) {
      throw new AutoRigInputError(
        `backgroundSeeds[${k}] (${sx}, ${sy}) is off the ${width}x${height} canvas`,
      );
    }
    const { i, dist, ok } = backdropSeed(pic, backdrop, x, y);
    if (!ok) {
      throw new AutoRigInputError(
        `backgroundSeeds[${k}] (${sx}, ${sy}) is on paint, not backdrop: its colour is ${Math.round(dist)} from the backdrop rgb(${backdrop.map(Math.round).join(", ")}), and a seed must be under ${KEY_FLOOD}`,
      );
    }
    return i;
  });

  const cutOut = { ...source, rgba: keySource(source, backdrop, seeds) };
  const keyed = await toCanvas(cutOut, height);
  const alpha = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = keyed[i * 4 + 3] / 255;
    alpha[i] = a;
    // Clear (the backdrop) keeps its own colour; opaque is the picture's.
    if (a === 0 || a === 1) continue;
    for (let c = 0; c < 3; c++) {
      rgb[i * 3 + c] =
        a > DECONTAM_MIN_ALPHA
          ? Math.max(
              0,
              Math.min(255, (rgb[i * 3 + c] - (1 - a) * backdrop[c]) / a),
            )
          : keyed[i * 4 + c];
    }
  }
  pullGreenSpill(pic, cutOut, rgb, alpha, backdrop);
  return { width, height, rgb, alpha, background: "flat", backdrop };
}

/** Whether a keyed backdrop is a green screen, whose spill is pulled. */
function isGreenScreen(backdrop: readonly number[]): boolean {
  return greenness(backdrop[0], backdrop[1], backdrop[2]) >= SCREEN_GREEN;
}

/**
 * Take a green screen's spill out of the figure's edge, in place. The key
 * reads an edge px as the backdrop and ONE paint, so a px that mixes the
 * backdrop, an outline and the paint behind it stays opaque with the green in
 * it; and a picture keyed elsewhere comes with whatever its remover left.
 * Within SPILL_REACH of half clear and of no green paint (read off `picture`,
 * the same picture at its own size), a px's share of the screen's greenness is
 * the screen's share of the px, taken out of its alpha and its colour together,
 * so over the screen the px is as it was. `screen` is the backdrop's colour.
 * Green paint under three picture px wide, with grain past GREEN_FLAT_SHARE, or
 * fading over a few px at the edge cannot be told from spill.
 */
function pullGreenSpill(
  size: CanvasSize,
  picture: CanvasSize & { rgba: Buffer },
  rgb: Float32Array,
  alpha: Float32Array,
  screen: readonly number[],
): void {
  const { width, height } = size;
  const n = width * height;
  if (!isGreenScreen(screen)) return;
  const full = greenness(screen[0], screen[1], screen[2]);
  const green = new Float32Array(n);
  const outside = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const at = i * 3;
    green[i] = greenness(rgb[at], rgb[at + 1], rgb[at + 2]);
    // From half clear: where a strand leaves the figure the gap closes over a
    // few px that are never wholly clear.
    outside[i] = alpha[i] < 0.5 ? 1 : 0;
  }
  const nearClear = dilate(size, outside, SPILL_REACH);

  // Read before the resize, whose ripple off an edge no paint is flat through.
  // A gap the key did not reach is flat green too, so it stays whole with its
  // rim, for a seed to key or the cut to list.
  const { width: w, height: h, rgba } = picture;
  const own = new Float32Array(w * h);
  for (let i = 0; i < own.length; i++) {
    own[i] = greenness(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]);
  }
  const shown = (i: number) => rgba[i * 4 + 3] >= DECONTAM_MIN_ALPHA * 255;
  const paint = new Uint8Array(n);
  const around = new Int32Array(8);
  for (let i = 0; i < own.length; i++) {
    if (own[i] <= SPILL_TOLERANCE || !shown(i)) continue;
    let lo = own[i];
    let hi = own[i];
    let beside = 0;
    for (let k = neighbours8(picture, i, around) - 1; k >= 0; k--) {
      const j = around[k];
      if (!shown(j)) continue;
      beside++;
      lo = Math.min(lo, own[j]);
      hi = Math.max(hi, own[j]);
    }
    if (beside < GREEN_FLAT_BESIDE || hi - lo > hi * GREEN_FLAT_SHARE) continue;
    const x = Math.floor((((i % w) + 0.5) * width) / w);
    const y = Math.floor(((Math.floor(i / w) + 0.5) * height) / h);
    paint[y * width + x] = 1;
  }
  const nearPaint = dilate(size, paint, SPILL_REACH);

  for (let i = 0; i < n; i++) {
    // A px too faint to see counts: an atlas's palette spreads its colour.
    if (alpha[i] === 0 || !nearClear[i] || nearPaint[i]) continue;
    if (green[i] <= SPILL_TOLERANCE) continue;
    const share = Math.min(1, green[i] / full);
    alpha[i] *= 1 - share;
    if (alpha[i] < DECONTAM_MIN_ALPHA) {
      alpha[i] = 0;
      continue;
    }
    for (let c = 0; c < 3; c++) {
      const own = (rgb[i * 3 + c] - share * screen[c]) / (1 - share);
      rgb[i * 3 + c] = Math.max(0, Math.min(255, own));
    }
  }
}

/** How much greener than anything else a colour is; under 0 when it is not. */
function greenness(r: number, g: number, b: number): number {
  return g - Math.max(r, b);
}

/** Whether the key floods through a picture pixel: under KEY_FLOOD from the
 *  backdrop, or under half alpha. One rule for the flood, the seeds and the
 *  regions the flood leaves. */
function keyFloods(dist: number, alpha: number): boolean {
  return dist < KEY_FLOOD || alpha < 128;
}

/**
 * The rule a `backgroundSeeds` point is held to, at canvas pixel (x, y),
 * integers on the canvas: the picture pixel under it at the picture's own
 * size (`i`, where it starts the key's flood) must be under KEY_FLOOD from
 * the backdrop (`dist`), or under half alpha.
 */
export function backdropSeed(
  { width, height, source }: CanvasPicture,
  backdrop: readonly number[],
  x: number,
  y: number,
): { i: number; dist: number; ok: boolean } {
  const px = Math.min(
    source.width - 1,
    Math.floor(((x + 0.5) * source.width) / width),
  );
  const py = Math.min(
    source.height - 1,
    Math.floor(((y + 0.5) * source.height) / height),
  );
  const i = py * source.width + px;
  const dist = offBackdrop(source.rgba, i, backdrop);
  return { i, dist, ok: keyFloods(dist, source.rgba[i * 4 + 3]) };
}

/** An enclosed region of the picture: backdrop the border flood and the
 *  seeds so far have not reached, and what a seed in it would key. */
export interface EnclosedRegion {
  /** A canvas pixel `backdropSeed` maps into the region: one seed there
   *  floods all of it. */
  at: Point;
  /** Every canvas pixel (index) that any pixel of the region overlaps. */
  footprint: number[];
  /** False when a pixel of it is flooded only for being under half alpha:
   *  that is not backdrop-coloured paint, and a key there is not judged. */
  keyable: boolean;
  /** True when a picture pixel of it is under KEY_T0 from the backdrop, the
   *  floor `keySource` reads as backdrop itself. A region none of whose
   *  pixels is (all within KEY_FLOOD but never near it) is paint that
   *  resembles the backdrop, or a gap too thin to show it. */
  showsBackdrop: boolean;
}

/**
 * The enclosed regions of the picture at its own size: the 4-connected sets
 * of pixels the key floods through that the flood from the border and from
 * `seeds` (canvas points, as `backgroundSeeds`) does not reach, each with the
 * canvas pixels it overlaps (the whole region projected, not the one picture
 * pixel per canvas pixel a seed samples: at 2:1 that misses a one-px branch
 * between the samples). A region no canvas pixel maps into cannot be seeded:
 * it is returned in `thin`, not in `regions`. `at` is the region the picture
 * pixel under a canvas pixel is in.
 */
export function enclosedRegions(
  pic: CanvasPicture,
  backdrop: readonly number[],
  seeds: readonly Point[],
): {
  regions: EnclosedRegion[];
  /** The footprints of regions no canvas pixel maps into (a gap narrower
   *  than a canvas pixel): visible, but no seed can be given there. */
  thin: number[][];
  at: (x: number, y: number) => EnclosedRegion | undefined;
} {
  const { source } = pic;
  const { width: w, height: h, rgba } = source;
  const n = w * h;
  const flooding = new Uint8Array(n);
  const clearOnly = new Uint8Array(n);
  const own = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const dist = offBackdrop(rgba, i, backdrop);
    flooding[i] = keyFloods(dist, rgba[i * 4 + 3]) ? 1 : 0;
    clearOnly[i] = flooding[i] && dist >= KEY_FLOOD ? 1 : 0;
    own[i] = dist < KEY_T0 ? 1 : 0;
  }
  const reached = floodFromIndices(source, flooding, [
    ...borderRing(source),
    ...seeds.map(
      ([x, y]) => backdropSeed(pic, backdrop, Math.round(x), Math.round(y)).i,
    ),
  ]);
  const label = new Int32Array(n).fill(-1);
  const regions: EnclosedRegion[] = [];
  const members: number[][] = [];
  for (let s = 0; s < n; s++) {
    if (!flooding[s] || reached[s] || label[s] !== -1) continue;
    const id = members.length;
    const queue = [s];
    label[s] = id;
    for (let q = 0; q < queue.length; q++) {
      const i = queue[q];
      const x = i % w;
      for (const j of [
        x > 0 ? i - 1 : -1,
        x < w - 1 ? i + 1 : -1,
        i - w,
        i + w < n ? i + w : -1,
      ]) {
        if (j >= 0 && flooding[j] && !reached[j] && label[j] === -1) {
          label[j] = id;
          queue.push(j);
        }
      }
    }
    members.push(queue);
  }

  // The canvas pixels each picture pixel overlaps: columns floor(x * c / w)
  // to ceil((x + 1) * c / w) - 1, rows alike.
  const { width: cw, height: ch } = pic;
  const stamp = new Int32Array(cw * ch).fill(-1);
  const byLabel = new Array<EnclosedRegion | undefined>(members.length);
  const thin: number[][] = [];
  members.forEach((queue, id) => {
    const footprint: number[] = [];
    for (const i of queue) {
      const px = i % w;
      const py = (i - px) / w;
      const y1 = Math.min(ch - 1, Math.ceil(((py + 1) * ch) / h) - 1);
      const x1 = Math.min(cw - 1, Math.ceil(((px + 1) * cw) / w) - 1);
      for (let y = Math.floor((py * ch) / h); y <= y1; y++) {
        for (let x = Math.floor((px * cw) / w); x <= x1; x++) {
          if (stamp[y * cw + x] !== id) {
            stamp[y * cw + x] = id;
            footprint.push(y * cw + x);
          }
        }
      }
    }
    // The seed point is the one nearest the footprint's centre, so it lies
    // inside the gap, not on its blurred rim.
    let mx = 0;
    let my = 0;
    for (const c of footprint) {
      mx += c % cw;
      my += Math.floor(c / cw);
    }
    mx /= footprint.length;
    my /= footprint.length;
    let best: Point | undefined;
    let nearest = Infinity;
    for (const c of footprint) {
      const x = c % cw;
      const y = (c - x) / cw;
      const d = (x - mx) ** 2 + (y - my) ** 2;
      if (d < nearest && label[backdropSeed(pic, backdrop, x, y).i] === id) {
        nearest = d;
        best = [x, y];
      }
    }
    if (best) {
      byLabel[id] = {
        at: best,
        footprint,
        keyable: !queue.some((i) => clearOnly[i]),
        showsBackdrop: queue.some((i) => own[i]),
      };
    } else {
      thin.push(footprint);
    }
  });
  for (const r of byLabel) if (r) regions.push(r);
  return {
    regions,
    thin,
    at: (x, y) => byLabel[label[backdropSeed(pic, backdrop, x, y).i]],
  };
}

/**
 * How far from an enclosed region's footprint a seed in it can change the
 * canvas, px. Flooding a region changes alpha only in it and within RAMP
 * picture px (Chebyshev): paint goes soft only as a step of a ramp from the
 * flood, at most RAMP steps out, and backdrop reached before is read only
 * against unreached pixels at KEY_FLOOD or more in its window, which a
 * region of backdrop-coloured pixels never was (so a region with a pixel
 * flooded only by being under half alpha is not judged). The resize then
 * spreads a picture pixel over at most its three lobes on the coarser grid.
 * A picture pixel within RAMP of the region lies within RAMP * s canvas px of
 * the footprint, s = canvas width / picture width, so nothing changes
 * farther than ceil(RAMP * s) + ceil(3 * max(1, s)) + 1, the last px for
 * rounding: 10 px for a 1254 px picture on the 1100 px canvas, 19 for a
 * 550 px one, 7 for a 2200 px one. On a green screen the spill is pulled
 * after that, off what it changed: a px newly near clear is SPILL_REACH away,
 * one near paint that is newly flat or no longer so a picture px more.
 */
export function keyReach(
  canvasWidth: number,
  pictureWidth: number,
  backdrop: readonly number[],
): number {
  const s = canvasWidth / pictureWidth;
  const key = Math.ceil(RAMP * s) + Math.ceil(3 * Math.max(1, s)) + 1;
  return isGreenScreen(backdrop)
    ? key + Math.ceil(Math.max(1, s)) + SPILL_REACH
    : key;
}

/** Fill `out` with the in-picture 8-neighbours of pixel `i`; how many. */
function neighbours8(
  { width, height }: CanvasSize,
  i: number,
  out: Int32Array,
): number {
  const x = i % width;
  const y = (i - x) / width;
  let k = 0;
  for (let dy = -1; dy <= 1; dy++) {
    if (y + dy < 0 || y + dy >= height) continue;
    for (let dx = -1; dx <= 1; dx++) {
      if ((dx || dy) && x + dx >= 0 && x + dx < width) {
        out[k++] = i + dy * width + dx;
      }
    }
  }
  return k;
}

/** Euclidean RGB distance of RGBA pixel `i` from `backdrop`. */
function offBackdrop(
  rgba: Uint8Array,
  i: number,
  backdrop: readonly number[],
): number {
  return Math.hypot(
    rgba[i * 4] - backdrop[0],
    rgba[i * 4 + 1] - backdrop[1],
    rgba[i * 4 + 2] - backdrop[2],
  );
}

/**
 * Key `backdrop` out of the picture at its own size: straight-alpha RGBA
 * bytes, the paint's colour with the backdrop taken out.
 *
 * Keyed here, before the resize, an edge is a step from the backdrop to one
 * paint over at most a few px, and nothing rings past it; the resize then
 * spreads the keyed alpha as it spread the edge, and clips its overshoot
 * past the edge to clear. (Keyed after the resize, that overshoot lies on
 * the far side of the backdrop from the paint, and a rule that keeps a dark
 * line beside pale paint on a mid-tone ground opaque cannot also key it
 * clear: the line lies on that far side too.)
 *
 * The rule: the flood's backdrop is clear and the rest is opaque paint,
 * except a pixel that is a step of a ramp from the backdrop to a paint
 * further in, which takes its share of the way. A pixel is a mix with the
 * share `t` of paint Q (a pixel within RAMP px) when it lies on the line from
 * the backdrop to Q, at `t` along it (see MIX_TOLERANCE); of the paints it
 * mixes with, the one furthest out gives its share (on a soft-shaded edge
 * that is the flat paint the ramp ends on, not the next step of the ramp).
 * On the paint side it must also be a step: a neighbour nearer the backdrop
 * is backdrop or a lesser step toward the same paint (so paint behind an
 * opaque line, or across the inner edge of a thin one, is not measured
 * against it), and one no nearer climbs on toward that paint (so the rim of
 * a flat region is not, see CLIMB). Backdrop off its colour beside paint
 * that mixes with no one paint (two paints and the backdrop in one px) takes
 * the least alpha that keeps its paint inside 0..255, so it still stacks
 * back.
 */
function keySource(
  src: CanvasPicture["source"],
  backdrop: readonly number[],
  seeds: number[],
): Buffer {
  const { width: w, height: h, rgba } = src;
  const n = w * h;
  const d = new Float32Array(n * 3);
  const dist = new Float32Array(n);
  const soft = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < 3; c++) d[i * 3 + c] = rgba[i * 4 + c] - backdrop[c];
    dist[i] = offBackdrop(rgba, i, backdrop);
    soft[i] = keyFloods(dist[i], rgba[i * 4 + 3]) ? 1 : 0;
  }
  const reached = floodFromIndices(src, soft, [...borderRing(src), ...seeds]);

  // Steps from the backdrop into the paint, 8-connected (a diagonal edge's
  // ramp is as many steps deep as a straight one's), out to RAMP + 1; the
  // queue holds every pixel it numbered, nearest the backdrop first.
  const FAR = 255;
  const nb = new Int32Array(8);
  const depth = new Uint8Array(n).fill(FAR);
  const queue = new Int32Array(n);
  let tail = 0;
  for (let i = 0; i < n; i++) {
    if (reached[i]) {
      depth[i] = 0;
      queue[tail++] = i;
    }
  }
  for (let head = 0; head < tail; head++) {
    const i = queue[head];
    if (depth[i] > RAMP) continue;
    for (let k = neighbours8(src, i, nb) - 1; k >= 0; k--) {
      const j = nb[k];
      if (depth[j] === FAR) {
        depth[j] = depth[i] + 1;
        queue[tail++] = j;
      }
    }
  }

  /** Pixel `i`'s share of the way from the backdrop to the colour of
   *  pixel `p`, when it is a mix of the two: taking the backdrop back out
   *  at that share leaves it within ROUNDING + MIX_TOLERANCE * share of the
   *  line to `p`. NaN when it is not, or the share is not above 0. */
  const shareOf = (i: number, p: number): number => {
    const d0 = d[i * 3];
    const d1 = d[i * 3 + 1];
    const d2 = d[i * 3 + 2];
    const q0 = d[p * 3];
    const q1 = d[p * 3 + 1];
    const q2 = d[p * 3 + 2];
    const t = (d0 * q0 + d1 * q1 + d2 * q2) / (dist[p] * dist[p]);
    if (!(t > 0)) return NaN;
    const r = (d0 - t * q0) ** 2 + (d1 - t * q1) ** 2 + (d2 - t * q2) ** 2;
    return r <= (ROUNDING + MIX_TOLERANCE * t) ** 2 ? t : NaN;
  };
  /** The paint pixel the last `mixShare` found. */
  let mixPaint = -1;
  /** The least share pixel `i` is a mix at with paint within RAMP px (the
   *  paint furthest out it mixes with), under `upTo`; `upTo` if none. */
  const mixShare = (i: number, upTo: number): number => {
    const x = i % w;
    const y = (i - x) / w;
    let best = upTo;
    for (
      let yy = Math.max(0, y - RAMP);
      yy <= Math.min(h - 1, y + RAMP);
      yy++
    ) {
      for (
        let xx = Math.max(0, x - RAMP);
        xx <= Math.min(w - 1, x + RAMP);
        xx++
      ) {
        const p = yy * w + xx;
        if (reached[p] || dist[p] < KEY_FLOOD) continue;
        const t = shareOf(i, p);
        if (t < best) {
          best = t;
          mixPaint = p;
        }
      }
    }
    return best;
  };

  const alpha = new Float32Array(n);
  const paintNear = dilate(src, invert(reached), RAMP);
  for (let i = 0; i < n; i++) {
    if (!reached[i]) {
      alpha[i] = 1;
    } else if (paintNear[i]) {
      // Backdrop beside paint: the paint's soft edge where it mixes with it,
      // however faint (the outer step of a pale ramp is under the noise
      // floor); past the noise floor and mixing with no one paint, the
      // least alpha that holds it.
      let a = mixShare(i, Infinity);
      if (a === Infinity) {
        a = 0;
        if (dist[i] < KEY_T0) continue;
        for (let c = 0; c < 3; c++) {
          const dc = d[i * 3 + c];
          const room = dc > 0 ? 255 - backdrop[c] : backdrop[c];
          a = Math.max(a, Math.abs(dc) / Math.max(room, 1));
        }
      }
      alpha[i] = a;
    }
  }
  for (let k = 0; k < tail; k++) {
    const i = queue[k];
    const step = depth[i];
    if (step === 0 || step > RAMP) continue;
    const around = neighbours8(src, i, nb);
    // Only beside backdrop or a step of a ramp: cheap, before the search.
    let nearer = false;
    for (let m = 0; m < around; m++) {
      if (depth[nb[m]] < step && alpha[nb[m]] < 1) nearer = true;
    }
    if (!nearer) continue;
    const a = mixShare(i, 1);
    if (!(a < 1)) continue;
    const p = mixPaint;
    // The pixel nearer the backdrop is backdrop, or a lesser step toward
    // the same paint; one further in climbs further toward it.
    let chained = false;
    let climbs = false;
    for (let m = 0; m < around; m++) {
      const j = nb[m];
      if (depth[j] < step) {
        chained ||= depth[j] === 0 || (alpha[j] < 1 && shareOf(j, p) < a);
      } else {
        const climb =
          ((d[j * 3] - d[i * 3]) * d[p * 3] +
            (d[j * 3 + 1] - d[i * 3 + 1]) * d[p * 3 + 1] +
            (d[j * 3 + 2] - d[i * 3 + 2]) * d[p * 3 + 2]) /
          dist[p];
        climbs ||= climb > CLIMB;
      }
    }
    if (chained && climbs) alpha[i] = a;
  }

  const out = Buffer.alloc(n * 4);
  for (let i = 0; i < n; i++) {
    const a = alpha[i];
    for (let c = 0; c < 3; c++) {
      out[i * 4 + c] =
        a > 0 && a < 1
          ? Math.max(
              0,
              Math.min(255, Math.round(backdrop[c] + d[i * 3 + c] / a)),
            )
          : rgba[i * 4 + c];
    }
    out[i * 4 + 3] = Math.round(a * rgba[i * 4 + 3]);
  }
  return out;
}

/**
 * Opaque paint a flood from the border would have keyed had it reached it:
 * within KEY_FLOOD of a `flat` picture's backdrop colour. Backdrop the
 * figure encloses (a gap between strands closed by a collar) reads so, and
 * so does paint of the backdrop's colour inside a line (white eyes on a
 * white ground); empty on a `transparent` picture.
 */
export function backdropColoured(pic: Illustration): Mask {
  const m = new Uint8Array(pic.width * pic.height);
  const b = pic.backdrop;
  if (!b) return m;
  for (let i = 0; i < m.length; i++) {
    if (pic.alpha[i] < 1) continue;
    const d = Math.hypot(
      pic.rgb[i * 3] - b[0],
      pic.rgb[i * 3 + 1] - b[1],
      pic.rgb[i * 3 + 2] - b[2],
    );
    if (d < KEY_FLOOD) m[i] = 1;
  }
  return m;
}

// ---- raster helpers ----

/** Slack for a crossing that lands on a pixel's centre but comes out a hair
 *  off it in floating point. */
const ON_CENTRE = 1e-9;

/**
 * The pixels inside a polygon whose vertices name pixels, like every other
 * landmark: the outline runs through pixel centres, as the grid viewer draws
 * it, and a pixel is in when its centre is inside (even-odd rule) or on the
 * outline. The square from `[0, 0]` to `[4, 4]` covers columns 0..4 and rows
 * 0..4.
 */
export function polygonMask(size: CanvasSize, points: readonly Point[]): Mask {
  const { width, height } = size;
  const m = new Uint8Array(width * height);
  const set = (x: number, y: number) => {
    if (x >= 0 && y >= 0 && x < width && y < height) m[y * width + x] = 1;
  };
  let y0 = Infinity;
  let y1 = -Infinity;
  for (const [, y] of points) {
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  const top = Math.max(0, Math.floor(y0));
  const bottom = Math.min(height - 1, Math.ceil(y1));
  for (let y = top; y <= bottom; y++) {
    const xs: number[] = [];
    for (let i = 0; i < points.length; i++) {
      const [ax, ay] = points[i];
      const [bx, by] = points[(i + 1) % points.length];
      if ((ay <= y && by > y) || (by <= y && ay > y)) {
        xs.push(ax + ((y - ay) / (by - ay)) * (bx - ax));
      }
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const from = Math.max(0, Math.ceil(xs[k] - ON_CENTRE));
      const to = Math.min(width - 1, Math.floor(xs[k + 1] + ON_CENTRE));
      for (let x = from; x <= to; x++) m[y * width + x] = 1;
    }
  }
  // The crossing rule above is half-open in y, so the outline's own pixels
  // are drawn too: a bottom edge, a lower vertex, a sliver thinner than a row.
  for (let i = 0; i < points.length; i++) {
    const [ax, ay] = points[i];
    const [bx, by] = points[(i + 1) % points.length];
    const n = Math.max(
      1,
      Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay))),
    );
    for (let k = 0; k <= n; k++) {
      set(
        Math.round(ax + ((bx - ax) * k) / n),
        Math.round(ay + ((by - ay) * k) / n),
      );
    }
  }
  return m;
}

/** The pixels of a box, both corners included, clipped to the canvas. */
export function boxMask(size: CanvasSize, [x0, y0, x1, y1]: Box): Mask {
  const { width, height } = size;
  const m = new Uint8Array(width * height);
  const left = Math.max(0, Math.ceil(x0));
  const right = Math.min(width - 1, Math.floor(x1));
  const bottom = Math.min(height - 1, Math.floor(y1));
  for (let y = Math.max(0, Math.ceil(y0)); y <= bottom; y++) {
    for (let x = left; x <= right; x++) m[y * width + x] = 1;
  }
  return m;
}

// The masks below are a canvas each and a cut makes thousands, so these are
// plain loops: a callback per pixel (`map`, `from`) took a third of a cut.

/** Grow a mask by a Chebyshev radius `r` (a square), in two separable passes. */
export function dilate(size: CanvasSize, m: Mask, r: number): Mask {
  const { width, height } = size;
  const t = new Uint8Array(width * height);
  const o = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    let run = -Infinity;
    for (let x = 0; x < width; x++) {
      if (m[row + x]) run = x;
      if (x - run <= r) t[row + x] = 1;
    }
    run = Infinity;
    for (let x = width - 1; x >= 0; x--) {
      if (m[row + x]) run = x;
      if (run - x <= r) t[row + x] = 1;
    }
  }
  // Down and up the columns, all of them a row at a time.
  const run = new Float64Array(width).fill(-Infinity);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      if (t[row + x]) run[x] = y;
      if (y - run[x] <= r) o[row + x] = 1;
    }
  }
  run.fill(Infinity);
  for (let y = height - 1; y >= 0; y--) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      if (t[row + x]) run[x] = y;
      if (run[x] - y <= r) o[row + x] = 1;
    }
  }
  return o;
}

function invert(m: Mask): Mask {
  const o = new Uint8Array(m.length);
  for (let i = 0; i < o.length; i++) o[i] = m[i] ? 0 : 1;
  return o;
}

export function and(a: Mask, b: Mask): Mask {
  const o = new Uint8Array(a.length);
  for (let i = 0; i < o.length; i++) o[i] = a[i] && b[i] ? 1 : 0;
  return o;
}
export function or(a: Mask, b: Mask): Mask {
  const o = new Uint8Array(a.length);
  for (let i = 0; i < o.length; i++) o[i] = a[i] || b[i] ? 1 : 0;
  return o;
}
export function andNot(a: Mask, b: Mask): Mask {
  const o = new Uint8Array(a.length);
  for (let i = 0; i < o.length; i++) o[i] = a[i] && !b[i] ? 1 : 0;
  return o;
}

/** The number of on pixels. */
export function count(m: ArrayLike<number>): number {
  let n = 0;
  for (let i = 0; i < m.length; i++) if (m[i]) n++;
  return n;
}

/** Shrink a mask by a Chebyshev radius `r`; off-canvas counts as on, so a
 *  mask touching the edge does not shrink away from it. */
export function erode(size: CanvasSize, m: Mask, r: number): Mask {
  return invert(dilate(size, invert(m), r));
}

/** 4-connected flood over `pass` from pixel indices. */
function floodFromIndices(
  { width, height }: CanvasSize,
  pass: Mask,
  seeds: Iterable<number>,
): Mask {
  const out = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  let head = 0;
  let tail = 0;
  for (const i of seeds) {
    if (pass[i] && !out[i]) {
      out[i] = 1;
      queue[tail++] = i;
    }
  }
  const visit = (j: number) => {
    if (pass[j] && !out[j]) {
      out[j] = 1;
      queue[tail++] = j;
    }
  };
  while (head < tail) {
    const i = queue[head++];
    const x = i % width;
    if (x > 0) visit(i - 1);
    if (x < width - 1) visit(i + 1);
    if (i >= width) visit(i - width);
    if (i < (height - 1) * width) visit(i + width);
  }
  return out;
}

/** The index of the pixel a point names: rounded, then held on the canvas
 *  (a coordinate just under the width rounds to it). */
export function pixelIndex(
  { width, height }: CanvasSize,
  [x, y]: Point,
): number {
  const px = Math.max(0, Math.min(width - 1, Math.round(x)));
  const py = Math.max(0, Math.min(height - 1, Math.round(y)));
  return py * width + px;
}

/** 4-connected flood over `pass` from seed points, each at the pixel it
 *  names; a seed off `pass` starts nothing. */
export function flood(
  size: CanvasSize,
  pass: Mask,
  seeds: readonly Point[],
): Mask {
  return floodFromIndices(
    size,
    pass,
    seeds.map((p) => pixelIndex(size, p)),
  );
}

/** The mask with every hole closed: off pixels no 4-connected path of off
 *  pixels joins to the canvas's edge. */
export function fillHoles(size: CanvasSize, m: Mask): Mask {
  const { width, height } = size;
  const edge: number[] = [];
  for (let x = 0; x < width; x++) edge.push(x, (height - 1) * width + x);
  for (let y = 0; y < height; y++) edge.push(y * width, y * width + width - 1);
  return invert(floodFromIndices(size, invert(m), edge));
}

/**
 * Each pixel takes the value most of its (2r+1)² window has, the window cut
 * at the canvas's edge (a tie is off). Removes speckle between two labels.
 */
export function majority(size: CanvasSize, m: Mask, r: number): Mask {
  const { width, height } = size;
  const w1 = width + 1;
  // Summed-area table: any window's count in four reads, whatever r is.
  const sum = new Int32Array(w1 * (height + 1));
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      row += m[y * width + x];
      sum[(y + 1) * w1 + x + 1] = sum[y * w1 + x + 1] + row;
    }
  }
  const out = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const ya = Math.max(0, y - r);
    const yb = Math.min(height, y + r + 1);
    for (let x = 0; x < width; x++) {
      const xa = Math.max(0, x - r);
      const xb = Math.min(width, x + r + 1);
      const on =
        sum[yb * w1 + xb] -
        sum[ya * w1 + xb] -
        sum[yb * w1 + xa] +
        sum[ya * w1 + xa];
      out[y * width + x] = on * 2 > (yb - ya) * (xb - xa) ? 1 : 0;
    }
  }
  return out;
}

/**
 * Push-pull fill. Where `known` is above 0 a colour stays as it is (`known`
 * weighs it into the coarser levels); the rest is read, bilinearly, off a
 * half-size level made of the known colours, recursively, so a hole takes
 * the colours around it, smoothly, however wide it is. With no known pixel
 * at all there is nothing to fill from, and `rgb` comes back unchanged.
 */
export function pushPull(
  size: CanvasSize,
  rgb: Float32Array,
  known: ArrayLike<number>,
): Float32Array {
  const { width: w, height: h } = size;
  let any = false;
  for (let i = 0; i < w * h && !any; i++) any = known[i] > 0;
  if (!any) return new Float32Array(rgb);
  if (w <= 2 || h <= 2) return fillFromMean(rgb, known, w * h);
  const w2 = (w + 1) >> 1;
  const h2 = (h + 1) >> 1;
  const c2 = new Float32Array(w2 * h2 * 3);
  const k2 = new Float32Array(w2 * h2);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const k = known[y * w + x];
      if (!(k > 0)) continue;
      const j = (y >> 1) * w2 + (x >> 1);
      k2[j] += k;
      for (let c = 0; c < 3; c++) c2[j * 3 + c] += rgb[(y * w + x) * 3 + c] * k;
    }
  }
  for (let j = 0; j < w2 * h2; j++) {
    if (k2[j] > 0) {
      for (let c = 0; c < 3; c++) c2[j * 3 + c] /= k2[j];
      k2[j] = 1;
    }
  }
  const f2 = pushPull({ width: w2, height: h2 }, c2, k2);
  const out = new Float32Array(rgb);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (known[y * w + x] > 0) continue;
      const fx = Math.min(w2 - 1, Math.max(0, (x - 0.5) / 2));
      const fy = Math.min(h2 - 1, Math.max(0, (y - 0.5) / 2));
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      const x1 = Math.min(w2 - 1, x0 + 1);
      const y1 = Math.min(h2 - 1, y0 + 1);
      const tx = fx - x0;
      const ty = fy - y0;
      for (let c = 0; c < 3; c++) {
        const top =
          f2[(y0 * w2 + x0) * 3 + c] * (1 - tx) +
          f2[(y0 * w2 + x1) * 3 + c] * tx;
        const bottom =
          f2[(y1 * w2 + x0) * 3 + c] * (1 - tx) +
          f2[(y1 * w2 + x1) * 3 + c] * tx;
        out[(y * w + x) * 3 + c] = top * (1 - ty) + bottom * ty;
      }
    }
  }
  return out;
}

/** The coarsest level: an unknown pixel takes the known pixels' mean (there
 *  is one), so a level with no source nearby still reads a picture colour. */
function fillFromMean(
  rgb: Float32Array,
  known: ArrayLike<number>,
  n: number,
): Float32Array {
  const mean = [0, 0, 0];
  let total = 0;
  for (let i = 0; i < n; i++) {
    const k = known[i];
    if (!(k > 0)) continue;
    total += k;
    for (let c = 0; c < 3; c++) mean[c] += rgb[i * 3 + c] * k;
  }
  const out = new Float32Array(rgb);
  for (let i = 0; i < n; i++) {
    if (known[i] > 0) continue;
    for (let c = 0; c < 3; c++) out[i * 3 + c] = mean[c] / total;
  }
  return out;
}
