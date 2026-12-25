/**
 * The face-feature layers of `cut_layers_from_illustration`'s `faceFeatures`
 * input: the brows, eye whites, irises, lashes and creases an image model drew
 * as layers from an enlarged crop of the face. This file checks the input,
 * reads each layer onto the picture's canvas at the crop's place and registers
 * the flattened stack to the picture.
 *
 * Frame: the picture's canvas (`illustration.ts`), `crop` in canvas px as
 * `view_illustration_grid` returns it; a layer is straight-alpha RGBA bytes on
 * the canvas, clear outside the crop.
 */

import path from "node:path";
import { ALPHA_BBOX_THRESHOLD } from "@ikijs/editor";
import { ASPECT_TOLERANCE, checkCrop, pieces } from "./eye-set-lift";
import {
  and,
  andNot,
  count,
  dilate,
  erode,
  or,
  readImageSize,
  readLayerOnCanvas,
  type Box,
  type CanvasSize,
  type Illustration,
  type Mask,
  type Point,
} from "./illustration";
import {
  LAYER_OPAQUE,
  REGISTRATION_MIN,
  clearMark,
  registrationCheck,
  registrationEdges,
  type PixelBudget,
} from "./illustration-decomposition";
import {
  STACK_LEVELS,
  fillFrom,
  skinSources,
  type CutCheck,
  type CutContext,
  type LayerPaint,
} from "./illustration-context";
import { BROW_EDGE, EYE_EDGE, type FeatureCut } from "./illustration-features";
import type { GridCrop } from "./illustration-grid";
import type {
  IllustrationBrow,
  IllustrationEye,
  IllustrationLandmarks,
} from "./illustration-landmarks";
import { AutoRigInputError, MAX_TOTAL_PIXELS } from "./limits";
import {
  registerOnPaint,
  warpDrawing,
  type RgbaImage,
} from "./merge-generated";
import { luma } from "./trim";

/** The six parts, in the rig's draw order. */
export const FACE_FEATURE_PARTS = [
  "creases",
  "whites",
  "irises",
  "lashes_lower",
  "lashes_upper",
  "brows",
] as const;
export type FaceFeaturePart = (typeof FACE_FEATURE_PARTS)[number];

export interface FaceFeatureEntry {
  path: string;
  part: FaceFeaturePart;
}

/** The lash corner's box per side, canvas px, inside the crop. */
export type LashCorner = { L?: Box; R?: Box };

/** The input as it is checked: the crop in whole pixels, every part once. */
export interface FaceFeaturesInput {
  crop: GridCrop;
  layers: FaceFeatureEntry[];
  lashCorner?: LashCorner;
  accept?: FaceFeaturePart[];
}

const at = "faceFeatures";
const KEYS = ["crop", "layers", "lashCorner", "accept"];
const ENTRY_KEYS = ["path", "part"];

function fail(message: string): never {
  throw new AutoRigInputError(message);
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const isPart = (v: unknown): v is FaceFeaturePart =>
  (FACE_FEATURE_PARTS as readonly unknown[]).includes(v);

const insideCrop = (crop: GridCrop, [x0, y0, x1, y1]: Box) =>
  x0 >= crop.x &&
  y0 >= crop.y &&
  x1 <= crop.x + crop.w - 1 &&
  y1 <= crop.y + crop.h - 1;

/**
 * Check `input` against the `faceFeatures` schema and the landmarks. Throws
 * `AutoRigInputError` at the first fault, its message starting at that
 * field's path.
 */
export function validateFaceFeatures(
  input: unknown,
  canvas: CanvasSize,
  landmarks: Pick<IllustrationLandmarks, "eyes" | "brows">,
): FaceFeaturesInput {
  if (!isObject(input)) {
    return fail(`${at} must be an object with crop and layers`);
  }
  for (const key of Object.keys(input)) {
    if (!KEYS.includes(key)) {
      fail(`${at}.${key} is not one of ${KEYS.join(", ")}`);
    }
  }

  let crop: GridCrop;
  try {
    crop = checkCrop(input.crop, canvas);
  } catch (e) {
    if (e instanceof AutoRigInputError) {
      return fail(`${at}.crop: ${e.message}`);
    }
    throw e;
  }
  // A feature the crop cuts cannot come back whole.
  for (const side of ["L", "R"] as const) {
    const box = landmarks.eyes[side].box;
    if (!insideCrop(crop, box)) {
      fail(
        `${at}.crop: does not hold landmarks.eyes.${side}.box [${box.join(", ")}]: the layers cannot draw an eye the crop cuts, widen the crop`,
      );
    }
    const line = landmarks.brows?.[side]?.line ?? [];
    for (const [x, y] of line) {
      if (!insideCrop(crop, [x, y, x, y])) {
        fail(
          `${at}.crop: does not hold the point [${x}, ${y}] of landmarks.brows.${side}.line: widen the crop`,
        );
      }
    }
  }

  const list = input.layers;
  if (!Array.isArray(list)) return fail(`${at}.layers must be a list`);
  const parts = new Set<string>();
  const files = new Set<string>();
  const layers: FaceFeatureEntry[] = [];
  list.forEach((raw: unknown, k) => {
    const where = `${at}.layers[${k}]`;
    if (!isObject(raw)) fail(`${where} must be { path, part }`);
    const e = raw as Record<string, unknown>;
    for (const key of Object.keys(e)) {
      if (!ENTRY_KEYS.includes(key)) {
        fail(`${where}.${key} is not one of ${ENTRY_KEYS.join(", ")}`);
      }
    }
    if (typeof e.path !== "string" || e.path === "") {
      fail(`${where}.path must be a non-empty string`);
    }
    if (!isPart(e.part)) {
      fail(
        `${where}.part must be one of ${FACE_FEATURE_PARTS.join(", ")}, got ${JSON.stringify(e.part)}`,
      );
    }
    const part = e.part as FaceFeaturePart;
    if (parts.has(part)) fail(`${where}.part ${part} is named twice`);
    parts.add(part);
    const file = path.resolve(process.cwd(), e.path as string);
    if (files.has(file)) {
      fail(`${where}.path names a file an earlier entry names: ${file}`);
    }
    files.add(file);
    layers.push({ path: e.path as string, part });
  });
  for (const part of FACE_FEATURE_PARTS) {
    if (!parts.has(part)) fail(`${at}.layers has no entry for part ${part}`);
  }

  const out: FaceFeaturesInput = { crop, layers };

  if (input.lashCorner !== undefined) {
    const raw = input.lashCorner;
    if (!isObject(raw)) {
      return fail(`${at}.lashCorner must be an object with L and R boxes`);
    }
    const corner: LashCorner = {};
    for (const key of Object.keys(raw)) {
      if (key !== "L" && key !== "R") {
        fail(`${at}.lashCorner.${key} is not one of L, R`);
      }
      const where = `${at}.lashCorner.${key}`;
      const box = raw[key];
      if (
        !Array.isArray(box) ||
        box.length !== 4 ||
        !box.every((n) => typeof n === "number" && Number.isInteger(n))
      ) {
        fail(`${where} must be [x0, y0, x1, y1], four whole numbers`);
      }
      const [x0, y0, x1, y1] = box as Box;
      if (x0 > x1 || y0 > y1) {
        fail(
          `${where} must have x0 <= x1 and y0 <= y1, got [${box.join(", ")}]`,
        );
      }
      if (!insideCrop(crop, [x0, y0, x1, y1])) {
        fail(
          `${where} [${box.join(", ")}] is not inside the crop { x: ${crop.x}, y: ${crop.y}, w: ${crop.w}, h: ${crop.h} }`,
        );
      }
      corner[key as "L" | "R"] = [x0, y0, x1, y1];
    }
    out.lashCorner = corner;
  }

  if (input.accept !== undefined) {
    const raw = input.accept;
    if (!Array.isArray(raw)) {
      return fail(`${at}.accept must be a list of part names`);
    }
    const accept: FaceFeaturePart[] = [];
    raw.forEach((part: unknown, k) => {
      const where = `${at}.accept[${k}]`;
      if (!isPart(part)) {
        fail(
          `${where} must be one of ${FACE_FEATURE_PARTS.join(", ")}, got ${JSON.stringify(part)}`,
        );
      }
      if (accept.includes(part as FaceFeaturePart)) {
        fail(`${where} ${part} is named twice`);
      }
      accept.push(part as FaceFeaturePart);
    });
    out.accept = accept;
  }
  return out;
}

/** One layer on the canvas: its pixels laid at the crop's place, and the size
 *  of the file it came from (what a locator in the file's pixels is carried
 *  back through). */
export interface FaceFeatureLayer {
  part: FaceFeaturePart;
  rgba: Buffer;
  file: CanvasSize;
  /** The read cleared the web app's mark off this layer ({@link clearMark}). */
  markCleared?: true;
}

/**
 * Read the six layers onto `canvas`, in draw order. Each is resized to the
 * crop's size and laid at the crop's place, clear elsewhere. Refuses, each
 * message starting `faceFeatures.layers[k].path:`, a layer that is not an
 * image, is over the input limit, has not the crop's aspect, or has no clear
 * pixel (the request's layer 0 or a flattened export). A layer with no paint
 * is read: its check says so. The files' native pixels count against
 * `budget`, which the cut shares with the decomposition's layers, and are
 * all counted before any is decoded. The web app's mark is cleared off each.
 */
export async function readFaceFeatures(
  input: FaceFeaturesInput,
  canvas: CanvasSize,
  budget: PixelBudget = { total: 0 },
): Promise<FaceFeatureLayer[]> {
  const { crop } = input;
  const want = crop.w / crop.h;
  const named = async <T>(k: number, read: () => Promise<T>): Promise<T> => {
    try {
      return await read();
    } catch (e) {
      if (e instanceof AutoRigInputError) {
        throw new AutoRigInputError(`${at}.layers[${k}].path: ${e.message}`);
      }
      throw e;
    }
  };

  const sized: { k: number; file: string; width: number; height: number }[] =
    [];
  for (let k = 0; k < input.layers.length; k++) {
    const { file, width, height } = await named(k, () =>
      readImageSize(input.layers[k].path, "layer"),
    );
    budget.total += width * height;
    if (budget.total > MAX_TOTAL_PIXELS) {
      throw new AutoRigInputError(
        `${at}: total decoded pixels exceed ${MAX_TOTAL_PIXELS}`,
      );
    }
    if (Math.abs(width / height - want) > ASPECT_TOLERANCE * want) {
      throw new AutoRigInputError(
        `${at}.layers[${k}].path: the layer is ${width}x${height} (aspect ${(width / height).toFixed(3)}), not the crop's ${crop.w}x${crop.h} (${want.toFixed(3)}): ask the model for the layers at the crop's framing`,
      );
    }
    sized.push({ k, file, width, height });
  }

  const out: FaceFeatureLayer[] = [];
  for (const { k, file, width, height } of sized) {
    const read = await named(k, () =>
      readLayerOnCanvas(file, { width: crop.w, height: crop.h }),
    );
    const markCleared = clearMark(read, { width: crop.w, height: crop.h });
    let clear = false;
    for (let i = 3; i < read.length && !clear; i += 4) clear = read[i] === 0;
    if (!clear) {
      throw new AutoRigInputError(
        `${at}.layers[${k}].path: the layer has no clear pixel (the request's layer 0 or a flattened picture, not a layer): ${file}`,
      );
    }
    const rgba = Buffer.alloc(canvas.width * canvas.height * 4);
    for (let y = 0; y < crop.h; y++) {
      const from = y * crop.w * 4;
      read.copy(
        rgba,
        ((crop.y + y) * canvas.width + crop.x) * 4,
        from,
        from + crop.w * 4,
      );
    }
    out.push({
      part: input.layers[k].part,
      rgba,
      file: { width, height },
      ...(markCleared && { markCleared }),
    });
  }
  const order = (l: FaceFeatureLayer) => FACE_FEATURE_PARTS.indexOf(l.part);
  return out.sort((a, b) => order(a) - order(b));
}

/** How the stack lay on the picture: the scale and shift (canvas px) that
 *  laid it back, and the luma correlation over the crop. */
export interface FaceFeaturesRegistration {
  scale: number;
  dx: number;
  dy: number;
  correlation: number;
}

/** The layers' alpha-over in the order given. */
function flatten(layers: FaceFeatureLayer[], canvas: CanvasSize): RgbaImage {
  const n = canvas.width * canvas.height;
  const rgb = new Float32Array(n * 3);
  const alpha = new Float32Array(n);
  for (const { rgba } of layers) {
    for (let i = 0; i < n; i++) {
      const a = rgba[i * 4 + 3] / 255;
      if (a === 0) continue;
      const keep = alpha[i] * (1 - a);
      const total = a + keep;
      for (let c = 0; c < 3; c++) {
        rgb[i * 3 + c] = (rgba[i * 4 + c] * a + rgb[i * 3 + c] * keep) / total;
      }
      alpha[i] = total;
    }
  }
  const out = Buffer.alloc(n * 4);
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < 3; c++) out[i * 4 + c] = Math.round(rgb[i * 3 + c]);
    out[i * 4 + 3] = Math.round(alpha[i] * 255);
  }
  return { ...canvas, rgba: out };
}

/**
 * Register the layers flattened in draw order to the picture's luma over the
 * crop's rectangle and lay every one back with the result. One registration
 * serves all six: a single layer alone does not register reliably. With no
 * registration found the layers come back as read and the registration is
 * null (the cut reports it; it does not stop).
 */
export function registerFaceFeatures(
  layers: FaceFeatureLayer[],
  picture: RgbaImage,
  crop: GridCrop,
): {
  layers: FaceFeatureLayer[];
  registration: FaceFeaturesRegistration | null;
} {
  const canvas: CanvasSize = { width: picture.width, height: picture.height };
  const paint = new Float32Array(canvas.width * canvas.height);
  for (let i = 0; i < paint.length; i++) paint[i] = luma(picture.rgba, i * 4);
  const region = new Uint8Array(canvas.width * canvas.height);
  for (let y = crop.y; y < crop.y + crop.h; y++) {
    region.fill(
      1,
      y * canvas.width + crop.x,
      y * canvas.width + crop.x + crop.w,
    );
  }
  const fit = registerOnPaint(flatten(layers, canvas), canvas, region, paint);
  if (fit === null) return { layers, registration: null };
  const { scale, dx, dy } = fit;
  const registration = { scale, dx, dy, correlation: fit.z };
  // Warping at identity would only resample the bytes the model returned.
  if (scale === 1 && dx === 0 && dy === 0) return { layers, registration };
  return {
    layers: layers.map((l) => ({
      ...l,
      rgba: warpDrawing({ ...canvas, rgba: l.rgba }, canvas, {
        scale,
        dx,
        dy,
      }).rgba,
    })),
    registration,
  };
}

// ---- reading the layers against the landmark cut ----

export type Side = "L" | "R";
const SIDES: readonly Side[] = ["R", "L"];

/**
 * Clear, per layer, every pixel under the paint floor (`ALPHA_BBOX_THRESHOLD`,
 * what the rig's bounding-box scan takes as coverage): what is left is the one
 * set every later reading, role and hole is made of. A pixel at the floor
 * keeps its own alpha; no pixel is dropped for its size or its place. The
 * layers as read are not written to.
 */
export function clearUnderPaintFloor(
  layers: FaceFeatureLayer[],
): FaceFeatureLayer[] {
  return layers.map((l) => {
    const rgba = Buffer.from(l.rgba);
    for (let i = 3; i < rgba.length; i += 4) {
      if (rgba[i] < ALPHA_BBOX_THRESHOLD) rgba.fill(0, i - 3, i + 1);
    }
    return { ...l, rgba };
  });
}

/** The column midway between the eyes: half the sum of R's box's right edge
 *  and L's box's left edge, rounded down. */
export function splitColumn(landmarks: Pick<IllustrationLandmarks, "eyes">) {
  return Math.floor((landmarks.eyes.R.box[2] + landmarks.eyes.L.box[0]) / 2);
}

/** One side's paint of a layer: the pixels left of the split column are R's,
 *  right of it L's. */
export interface SidePaint {
  mask: Mask;
  pixels: number;
}

/** A layer (floor-cleared) split by side; `onColumn` counts the paint on the
 *  split column itself, which belongs to neither. */
export interface SplitLayer {
  part: FaceFeaturePart;
  rgba: Buffer;
  file: CanvasSize;
  sides: Record<Side, SidePaint>;
  onColumn: number;
}

export function splitBySide(
  layer: FaceFeatureLayer,
  canvas: CanvasSize,
  column: number,
): SplitLayer {
  const n = canvas.width * canvas.height;
  const masks = { R: new Uint8Array(n), L: new Uint8Array(n) };
  const pixels = { R: 0, L: 0 };
  let onColumn = 0;
  for (let i = 0; i < n; i++) {
    if (layer.rgba[i * 4 + 3] === 0) continue;
    const x = i % canvas.width;
    if (x === column) onColumn++;
    else {
      const side = x < column ? "R" : "L";
      masks[side][i] = 1;
      pixels[side]++;
    }
  }
  return {
    part: layer.part,
    rgba: layer.rgba,
    file: layer.file,
    sides: {
      R: { mask: masks.R, pixels: pixels.R },
      L: { mask: masks.L, pixels: pixels.L },
    },
    onColumn,
  };
}

/** Where the landmark cut found a side's features. A reference the cut did not
 *  write is null, never empty. */
export interface SideReferences {
  /** `E`: the pixels the `eye`, `iris`, `lash` and `lash_lower` roles hold. */
  eye: Mask | null;
  lash: Mask | null;
  lashLower: Mask | null;
  /** The eye's visible white: the `eye` role minus the `iris`, `lash` and
   *  `lash_lower` roles; null without the `eye` role. */
  white: Mask | null;
  /** `lash` and `lash_lower` together (`lash` alone without the second); null
   *  without `lash`. */
  lashes: Mask | null;
  brow: Mask | null;
  iris: IllustrationEye["iris"];
  browLine: { line: Point[]; halfWidth: number } | null;
}

export function sideReferences(
  cut: Pick<FeatureCut, "roles">,
  landmarks: Pick<IllustrationLandmarks, "eyes" | "brows">,
  canvas: CanvasSize,
): Record<Side, SideReferences> {
  const role = (name: string): Mask | null => {
    const paint = cut.roles.get(name);
    if (!paint) return null;
    const m: Mask = new Uint8Array(canvas.width * canvas.height);
    for (let i = 0; i < m.length; i++) if (paint.alpha[i] > 0) m[i] = 1;
    return count(m) > 0 ? m : null;
  };
  const union = (masks: (Mask | null)[]): Mask | null => {
    const present = masks.filter((m): m is Mask => m !== null);
    return present.length > 0 ? present.reduce(or) : null;
  };
  const out = {} as Record<Side, SideReferences>;
  for (const side of SIDES) {
    const lash = role(`lash_${side}`);
    const lashLower = role(`lash_lower_${side}`);
    const brow: IllustrationBrow | undefined = landmarks.brows?.[side];
    out[side] = {
      eye: union([role(`eye_${side}`), role(`iris_${side}`), lash, lashLower]),
      lash,
      lashLower,
      white: visibleWhite(cut.roles, side, canvas.width * canvas.height),
      lashes: lash && union([lash, lashLower]),
      brow: role(`brow_${side}`),
      iris: landmarks.eyes[side].iris,
      browLine: brow ? { line: brow.line, halfWidth: brow.halfWidth } : null,
    };
  }
  return out;
}

// Every distance and share below is a default verdict read off two requests
// (twin's and mint's, Decision 7 of the plan), not a fact about every picture:
// it decides whether the set is used, shapes no pixel, and the caller
// overturns it by part name with `accept`. A distance is the Chebyshev reach
// of `dilate` and `erode`, never longer than the Euclidean one.

/** A white outside the landmark cut's eye (its E), px and share. */
const WHITE_OUTSIDE_PX = 2;
const WHITE_OUTSIDE_SHARE = 0.05;
/** A white's paint under the iris layer's paint within `STACK_LEVELS` of it:
 *  the iris left drawn in the white. */
const WHITE_IRIS_SHARE = 0.5;
/** An iris outside E, px and share. */
const IRIS_OUTSIDE_PX = 2;
const IRIS_OUTSIDE_SHARE = 0.05;
/** An iris box's centre off the ellipse's, in the ellipse's radii. */
const IRIS_CENTRE_RADII = 0.25;
/** An iris outside its own white, px and share. */
const IRIS_OFF_WHITE_PX = 2;
const IRIS_OFF_WHITE_SHARE = 0.05;
/** A lower lash outside E, or deep inside it, px; share. */
const LOWER_OUTSIDE_PX = 4;
const LOWER_INSIDE_PX = 6;
const LOWER_SHARE = 0.1;
/** An upper lash away from the landmark cut's lash and lash_lower, px; share. */
const UPPER_FROM_PX = 8;
const UPPER_SHARE = 0.03;
/** The landmark cut's lash away from the upper-lash layer, px; share. */
const UPPER_REF_PX = 4;
const UPPER_REF_SHARE = 0.15;
/** The share of a lower-lash layer's paint also painted in the upper layer. */
const UPPER_LID_SHARE = 0.5;
/** A crease away from the landmark cut's lash, px; share. */
const CREASE_FROM_PX = 16;
const CREASE_SHARE = 0.3;
/** The landmark cut's visible white away from the paint of the side's whites
 *  and lash layers, px; share. */
const WHITE_REF_PX = 2;
const WHITE_REF_SHARE = 0.2;
/** A brow away from the landmark line, px beyond its half-width; share. */
const BROW_BEYOND_PX = 4;
const BROW_SHARE = 0.2;
/** The landmark cut's brow away from the brow layer, px; share. */
const BROW_REF_PX = 4;
const BROW_REF_SHARE = 0.2;

/** The holes reach this many px past a crease, the generated one and the
 *  cutter's own. The layer is the line alone, where a picture often shades the
 *  lid along it: at EYE_EDGE that shading's rim stayed on the face as a dotted
 *  arc over the shut eye on three of five pictures, at 4 on none. */
export const CREASE_EDGE = 4;

/** What a part's paint is grown by for the holes, where not EYE_EDGE. */
const EDGE: Partial<Record<FaceFeaturePart, number>> = {
  brows: BROW_EDGE,
  creases: CREASE_EDGE,
};

/** The first-column limit each part's check carries. */
const PART_LIMIT: Record<FaceFeaturePart, number> = {
  creases: CREASE_SHARE,
  whites: WHITE_OUTSIDE_SHARE,
  irises: IRIS_OUTSIDE_SHARE,
  lashes_lower: LOWER_SHARE,
  lashes_upper: UPPER_SHARE,
  brows: BROW_SHARE,
};

const fmt = (v: number, digits = 3) => Number(v.toFixed(digits));

/** `faceFeatures.registration`: the flattened layers' luma correlation with
 *  the picture at the registration found. The decomposition's check does the
 *  limit and the search's edge; no registration is handled here. */
export function faceFeaturesRegistrationCheck(
  r: FaceFeaturesRegistration | null,
): CutCheck {
  const id = "faceFeatures.registration";
  if (r === null) {
    return {
      id,
      level: "warn",
      pass: false,
      value: null,
      limit: REGISTRATION_MIN,
      hint: "no registration of the six layers flattened on the picture was found: the layers are not the crop's drawing, so ask for them again at the crop's framing",
    };
  }
  const c = registrationCheck(r);
  const edges = registrationEdges(r);
  return {
    ...c,
    id,
    hint: c.pass
      ? "the six layers lie on the picture over the crop"
      : `the six layers flattened correlate ${fmt(r.correlation)} with the picture's luma over the crop at scale ${r.scale}, shift (${r.dx}, ${r.dy})${edges.length > 0 ? `, on the edge of the search (${edges.join(", ")})` : ""}: the layers are not where the crop says, so ask for them again at the crop's framing`,
  };
}

/** One part's check, and whether its failure is a structural fault (a side
 *  with no paint, paint on the split column, no role to read it against) as
 *  against a reading of a limit. `accept` overturns readings only. */
export interface PartReading {
  part: FaceFeaturePart;
  check: CutCheck;
  structural: boolean;
}

export interface FaceFeatureReading {
  column: number;
  /** The floor-cleared layers split by side, in draw order: the paint handed
   *  on. A brow side the landmarks leave out is empty here. */
  layers: SplitLayer[];
  parts: PartReading[];
  registration: CutCheck;
}

interface SideRead {
  /** Out-of-place share of the side's paint, null when not read. */
  share: number | null;
  /** Readings that did not pass, each naming its rule. */
  readings: string[];
  structural: string[];
}

interface Ctx {
  canvas: CanvasSize;
  column: number;
  crop: GridCrop;
  registration: FaceFeaturesRegistration | null;
  split: Record<FaceFeaturePart, SplitLayer>;
  refs: Record<Side, SideReferences>;
}

const px = (n: number) => `${n} px`;
const share = (n: number, of: number) => (of === 0 ? 0 : n / of);

/** A canvas box carried back to the layer's file as it was passed: through the
 *  registration (the pixel the registered canvas read it from), the crop and
 *  the file's size. An approximation: the resampling and the paint floor keep
 *  it from being the paint's exact edge. */
function locate(
  [x0, y0, x1, y1]: Box,
  { canvas, crop, registration }: Ctx,
  file: CanvasSize,
): Box {
  const back = (e: number, half: number, d: number, s: number) =>
    half + (e - d - half) / s;
  const r = registration ?? { scale: 1, dx: 0, dy: 0 };
  const fx = (e: number) =>
    ((back(e, canvas.width / 2, r.dx, r.scale) - crop.x) * file.width) / crop.w;
  const fy = (e: number) =>
    ((back(e, canvas.height / 2, r.dy, r.scale) - crop.y) * file.height) /
    crop.h;
  const clamp = (v: number, hi: number) => Math.max(0, Math.min(hi, v));
  return [
    clamp(Math.floor(fx(x0)), file.width - 1),
    clamp(Math.floor(fy(y0)), file.height - 1),
    clamp(Math.ceil(fx(x1 + 1)) - 1, file.width - 1),
    clamp(Math.ceil(fy(y1 + 1)) - 1, file.height - 1),
  ];
}

/** The pieces of one part's paint a hint spells out: a noisy layer has
 *  thousands, and the hint has to stay readable. */
const PIECES_SHOWN = 5;

/** The pieces (joined by a side or a corner) of the side's paint that lie
 *  wholly out of place: how many, and the first `PIECES_SHOWN` as sentences. */
function standingPieces(
  ctx: Ctx,
  layer: SplitLayer,
  paint: Mask,
  out: Mask,
): { total: number; shown: string[] } {
  const { label, sizes } = pieces(ctx.canvas, paint);
  const outs = new Int32Array(sizes.length);
  const box = new Int32Array(sizes.length * 4);
  for (let id = 0; id < sizes.length; id++) {
    box[id * 4] = box[id * 4 + 1] = 1 << 30;
    box[id * 4 + 2] = box[id * 4 + 3] = -1;
  }
  const w = ctx.canvas.width;
  for (let i = 0; i < label.length; i++) {
    const id = label[i];
    if (id < 0) continue;
    if (out[i]) outs[id]++;
    const x = i % w;
    const y = (i / w) | 0;
    const o = id * 4;
    box[o] = Math.min(box[o], x);
    box[o + 1] = Math.min(box[o + 1], y);
    box[o + 2] = Math.max(box[o + 2], x);
    box[o + 3] = Math.max(box[o + 3], y);
  }
  const shown: string[] = [];
  let total = 0;
  sizes.forEach((size, id) => {
    if (outs[id] !== size) return;
    total++;
    if (shown.length >= PIECES_SHOWN) return;
    const b: Box = [
      box[id * 4],
      box[id * 4 + 1],
      box[id * 4 + 2],
      box[id * 4 + 3],
    ];
    const [lx0, ly0, lx1, ly1] = locate(b, ctx, layer.file);
    shown.push(
      `a piece of ${px(size)} at [${b.join(", ")}] stands wholly clear of its part (about [${lx0}, ${ly0}, ${lx1}, ${ly1}] in the file as passed)`,
    );
  });
  return { total, shown };
}

/** The side's paint that is more than `r` px from the polyline. */
function farFromLine(
  paint: Mask,
  width: number,
  line: Point[],
  r: number,
): Mask {
  const out: Mask = new Uint8Array(paint.length);
  for (let i = 0; i < paint.length; i++) {
    if (!paint[i]) continue;
    const x = i % width;
    const y = (i / width) | 0;
    let best = Infinity;
    for (let k = 0; k + 1 < line.length; k++) {
      const [ax, ay] = line[k];
      const [bx, by] = line[k + 1];
      const dx = bx - ax;
      const dy = by - ay;
      const len = dx * dx + dy * dy;
      const t =
        len === 0
          ? 0
          : Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len));
      best = Math.min(best, Math.hypot(x - (ax + t * dx), y - (ay + t * dy)));
    }
    if (best > r) out[i] = 1;
  }
  return out;
}

/** `mask` less the pixels too faint to clip an iris or show as white: the rig
 *  clips the iris to the white, and the engine's stencil needs `LAYER_OPAQUE`
 *  alpha there. The layer's soft edges are kept in what is written. */
function opaque(layer: SplitLayer, mask: Mask): Mask {
  const out: Mask = new Uint8Array(mask.length);
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] && layer.rgba[i * 4 + 3] >= LAYER_OPAQUE) out[i] = 1;
  }
  return out;
}

const faint = (side: Side, part: FaceFeaturePart) =>
  `${side}'s ${part} has no paint at alpha ${LAYER_OPAQUE} or over: too faint to show as the part the cut found`;

const missing = (side: Side, what: string) =>
  `the landmark cut wrote no ${what} on ${side} to read the part against`;

function readSide(ctx: Ctx, part: FaceFeaturePart, side: Side): SideRead {
  const layer = ctx.split[part];
  const paint = layer.sides[side].mask;
  const total = layer.sides[side].pixels;
  const refs = ctx.refs[side];
  const w = ctx.canvas.width;
  const size = ctx.canvas;
  const readings: string[] = [];
  const structural: string[] = [];
  const over = (value: number, limit: number) => value > limit;
  const other = (p: FaceFeaturePart) => ctx.split[p].sides[side];

  let out: Mask | null = null;
  let phrase = "";
  const limit = PART_LIMIT[part];
  switch (part) {
    case "whites":
    case "irises": {
      if (!refs.eye) {
        structural.push(missing(side, "eye, iris or lash role"));
        break;
      }
      const px_ = part === "whites" ? WHITE_OUTSIDE_PX : IRIS_OUTSIDE_PX;
      out = andNot(paint, dilate(size, refs.eye, px_));
      phrase = `lies more than ${px(px_)} outside the landmark cut's eye`;
      break;
    }
    case "lashes_lower": {
      if (!refs.eye) {
        structural.push(missing(side, "eye, iris or lash role"));
        break;
      }
      out = or(
        andNot(paint, dilate(size, refs.eye, LOWER_OUTSIDE_PX)),
        and(paint, erode(size, refs.eye, LOWER_INSIDE_PX)),
      );
      phrase = `lies more than ${px(LOWER_OUTSIDE_PX)} outside or more than ${px(LOWER_INSIDE_PX)} inside the edge of the landmark cut's eye`;
      break;
    }
    case "lashes_upper": {
      if (!refs.lashes) {
        structural.push(missing(side, "lash role"));
        break;
      }
      out = andNot(paint, dilate(size, refs.lashes, UPPER_FROM_PX));
      phrase = `lies more than ${px(UPPER_FROM_PX)} from the landmark cut's lash and lash_lower`;
      break;
    }
    case "creases": {
      if (!refs.lash) {
        structural.push(missing(side, "lash role"));
        break;
      }
      const upper = ctx.split.lashes_upper;
      const top = new Int32Array(w).fill(-1);
      for (let i = upper.rgba.length / 4 - 1; i >= 0; i--) {
        if (upper.rgba[i * 4 + 3] > 0) top[i % w] = (i / w) | 0;
      }
      out = andNot(paint, dilate(size, refs.lash, CREASE_FROM_PX));
      for (let i = 0; i < paint.length; i++) {
        const t = top[i % w];
        if (paint[i] && t >= 0 && ((i / w) | 0) >= t) out[i] = 1;
      }
      phrase = `lies on or under the upper lash's top edge in its column, or more than ${px(CREASE_FROM_PX)} from the landmark cut's lash`;
      break;
    }
    case "brows": {
      if (!refs.brow) {
        structural.push(missing(side, "brow role"));
        break;
      }
      const line = refs.browLine!;
      const reach = line.halfWidth + BROW_BEYOND_PX;
      out = farFromLine(paint, w, line.line, reach);
      phrase = `lies more than ${line.halfWidth}+${BROW_BEYOND_PX} px from the landmark brow line`;
      break;
    }
  }
  if (out === null) return { share: null, readings, structural };

  const first = share(count(out), total);
  if (over(first, limit)) {
    readings.push(
      `${fmt(first)} of ${side}'s ${part} paint ${phrase} (limit ${limit})`,
    );
  }

  // Rules for a layer that holds another part's drawing.
  switch (part) {
    case "whites": {
      const iris = ctx.split.irises;
      const irisPaint = iris.sides[side].mask;
      let under = 0;
      let same = 0;
      for (let i = 0; i < paint.length; i++) {
        if (!paint[i] || !irisPaint[i]) continue;
        under++;
        let worst = 0;
        for (let c = 0; c < 3; c++) {
          worst = Math.max(
            worst,
            Math.abs(layer.rgba[i * 4 + c] - iris.rgba[i * 4 + c]),
          );
        }
        if (worst <= STACK_LEVELS) same++;
      }
      const left = share(same, under);
      if (over(left, WHITE_IRIS_SHARE)) {
        readings.push(
          `${fmt(left)} of ${side}'s whites paint under the iris layer's paint is within ${STACK_LEVELS} levels of the iris layer there: the iris is left drawn in the white (limit ${WHITE_IRIS_SHARE})`,
        );
      }
      if (refs.white) {
        // The landmark cut's eye role reaches under the lash wing and the lid
        // too, where the drawn white stops short: what the lash layers paint
        // is not a white the whites miss.
        const drawn = [ctx.split.lashes_upper, ctx.split.lashes_lower].reduce(
          (m, l) => or(m, opaque(l, l.sides[side].mask)),
          opaque(layer, paint),
        );
        const far = share(
          count(andNot(refs.white, dilate(size, drawn, WHITE_REF_PX))),
          count(refs.white),
        );
        if (over(far, WHITE_REF_SHARE)) {
          readings.push(
            `${fmt(far)} of the landmark cut's visible white on ${side} lies more than ${px(WHITE_REF_PX)} from the paint of the whites and lash layers: the whites lack the white the cut found (limit ${WHITE_REF_SHARE})`,
          );
        }
      }
      break;
    }
    case "irises": {
      let x0 = Infinity;
      let y0 = Infinity;
      let x1 = -Infinity;
      let y1 = -Infinity;
      for (let i = 0; i < paint.length; i++) {
        if (!paint[i]) continue;
        const x = i % w;
        const y = (i / w) | 0;
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x);
        y1 = Math.max(y1, y);
      }
      const { cx, cy, rx, ry } = refs.iris;
      const off = Math.hypot(
        ((x0 + x1) / 2 - cx) / rx,
        ((y0 + y1) / 2 - cy) / ry,
      );
      if (off > IRIS_CENTRE_RADII) {
        readings.push(
          `the centre of ${side}'s irises paint is ${fmt(off)} of the landmark ellipse's radii from its centre (limit ${IRIS_CENTRE_RADII})`,
        );
      }
      if (count(opaque(layer, paint)) === 0) {
        readings.push(faint(side, part));
      }
      const white = other("whites");
      if (white.pixels > 0) {
        const beyond = share(
          count(
            andNot(
              paint,
              dilate(
                size,
                opaque(ctx.split.whites, white.mask),
                IRIS_OFF_WHITE_PX,
              ),
            ),
          ),
          total,
        );
        if (over(beyond, IRIS_OFF_WHITE_SHARE)) {
          readings.push(
            `${fmt(beyond)} of ${side}'s irises paint lies more than ${px(IRIS_OFF_WHITE_PX)} outside its white (limit ${IRIS_OFF_WHITE_SHARE})`,
          );
        }
      }
      break;
    }
    case "lashes_lower": {
      if (count(opaque(layer, paint)) === 0) {
        readings.push(faint(side, part));
      }
      break;
    }
    case "lashes_upper": {
      const reach = dilate(size, opaque(layer, paint), UPPER_REF_PX);
      const far = share(count(andNot(refs.lash!, reach)), count(refs.lash!));
      if (over(far, UPPER_REF_SHARE)) {
        readings.push(
          `${fmt(far)} of the landmark cut's lash on ${side} lies more than ${px(UPPER_REF_PX)} from the upper-lash layer: the layer lacks the lash the cut found (limit ${UPPER_REF_SHARE})`,
        );
      }
      const lower = other("lashes_lower");
      if (lower.pixels > 0) {
        const lid = share(count(and(lower.mask, paint)), lower.pixels);
        if (over(lid, UPPER_LID_SHARE)) {
          readings.push(
            `${fmt(lid)} of ${side}'s lower-lash layer's paint is painted in this layer too: the lid line is drawn into the upper lash (limit ${UPPER_LID_SHARE})`,
          );
        }
      }
      break;
    }
    case "brows": {
      const reach = dilate(size, opaque(layer, paint), BROW_REF_PX);
      const far = share(count(andNot(refs.brow!, reach)), count(refs.brow!));
      if (over(far, BROW_REF_SHARE)) {
        readings.push(
          `${fmt(far)} of the landmark cut's brow on ${side} lies more than ${px(BROW_REF_PX)} from it: the layer lacks the brow the cut found (limit ${BROW_REF_SHARE})`,
        );
      }
      break;
    }
  }

  const { total: stray, shown } = standingPieces(ctx, layer, paint, out);
  for (const sentence of shown) readings.push(`${side}'s ${part}: ${sentence}`);
  if (stray > shown.length) {
    readings.push(
      `${side}'s ${part}: ${stray - shown.length} more pieces stand wholly clear of its part (${stray} in all)`,
    );
  }
  return { share: first, readings, structural };
}

function readPart(
  ctx: Ctx,
  part: FaceFeaturePart,
  brows: Record<Side, boolean>,
) {
  const layer = ctx.split[part];
  const structural: string[] = [];
  const readings: string[] = [];
  const notes: string[] = [];
  const shares: number[] = [];

  if (part === "brows" && !brows.L && !brows.R) {
    return {
      part,
      structural: false,
      check: {
        id: `faceFeatures.${part}`,
        level: "warn" as const,
        pass: true,
        value: null,
        limit: PART_LIMIT[part],
        hint: "the landmarks declare no brow: the brow layer is not used",
      },
    };
  }

  if (layer.onColumn > 0) {
    structural.push(
      `${px(layer.onColumn)} on the split column ${ctx.column} belong to neither eye's side: keep the ${part} layer off the middle of the face`,
    );
  }
  const required = (side: Side): boolean => {
    if (part === "brows") return brows[side];
    if (part === "creases") {
      return ctx.split.creases.sides[side === "L" ? "R" : "L"].pixels > 0;
    }
    return true;
  };
  for (const side of SIDES) {
    if (part === "brows" && !brows[side]) {
      if (layer.sides[side].pixels > 0) {
        notes.push(
          `${side} has ${px(layer.sides[side].pixels)} of brow paint but the landmarks declare no brow there: not handed on`,
        );
      }
      continue;
    }
    if (layer.sides[side].pixels === 0) {
      if (required(side)) {
        structural.push(
          `${side} has no paint in the ${part} layer (under the paint floor counts as none): the rig needs it drawn`,
        );
      }
      continue;
    }
    const r = readSide(ctx, part, side);
    structural.push(...r.structural);
    readings.push(...r.readings);
    if (r.share !== null) shares.push(r.share);
  }
  const pass = structural.length === 0 && readings.length === 0;
  const none =
    part === "creases" &&
    layer.sides.L.pixels === 0 &&
    layer.sides.R.pixels === 0;
  const hint = pass
    ? none
      ? "no crease paint on either side, none was drawn: the face keeps the crease the cutter left"
      : [`${part} are where the landmark cut has them`, ...notes].join("; ")
    : [...structural, ...readings, ...notes].join("; ");
  return {
    part,
    structural: structural.length > 0,
    check: {
      id: `faceFeatures.${part}`,
      level: "warn" as const,
      pass,
      value: shares.length > 0 ? fmt(Math.max(...shares)) : null,
      limit: PART_LIMIT[part],
      hint,
    },
  };
}

/**
 * Read the six registered layers as the model returned them, against where
 * the landmark cut found each feature: clear what is under the paint floor,
 * split by the column between the eyes, read every part (Decision 7). Nothing
 * is deleted from the paint it hands on.
 */
export function readFaceFeatureParts(args: {
  layers: FaceFeatureLayer[];
  canvas: CanvasSize;
  crop: GridCrop;
  landmarks: Pick<IllustrationLandmarks, "eyes" | "brows">;
  cut: Pick<FeatureCut, "roles">;
  registration: FaceFeaturesRegistration | null;
}): FaceFeatureReading {
  const { canvas, crop, landmarks, registration } = args;
  const column = splitColumn(landmarks);
  const split = {} as Record<FaceFeaturePart, SplitLayer>;
  for (const layer of clearUnderPaintFloor(args.layers)) {
    split[layer.part] = splitBySide(layer, canvas, column);
  }
  const brows = {
    L: landmarks.brows?.L !== undefined,
    R: landmarks.brows?.R !== undefined,
  };
  const ctx: Ctx = {
    canvas,
    crop,
    registration,
    split,
    refs: sideReferences(args.cut, landmarks, canvas),
    column,
  };
  const parts = FACE_FEATURE_PARTS.map((part) => readPart(ctx, part, brows));
  for (const side of SIDES) {
    if (!brows[side]) {
      split.brows.sides[side] = {
        mask: new Uint8Array(canvas.width * canvas.height),
        pixels: 0,
      };
    }
  }
  return {
    column,
    layers: FACE_FEATURE_PARTS.map((p) => split[p]),
    parts,
    registration: faceFeaturesRegistrationCheck(registration),
  };
}

/** What the decision of Decisions 8 and 9 came to. */
export interface FaceFeaturesDecision {
  used: boolean;
  /** The ids of the checks that keep the set back. */
  keptBack: string[];
  /** In a used set: each check `accept` overturned and the rule that did not
   *  pass, from its hint. */
  accepted: { id: string; rule: string }[];
  /** Parts `accept` named whose check passed. */
  notNeeded: FaceFeaturePart[];
  /** Ids `accept` could not overturn: a structural fault, or the
   *  registration when parts were named. */
  couldNotOverturn: string[];
}

/** Decide whether the layers are used: all seven checks pass, or the ones that
 *  do not are readings of parts the caller named in `accept`. */
export function decideFaceFeatures(
  registration: CutCheck,
  parts: PartReading[],
  accept: readonly FaceFeaturePart[] = [],
): FaceFeaturesDecision {
  const keptBack: string[] = [];
  const overturned: { id: string; rule: string }[] = [];
  const couldNotOverturn: string[] = [];
  if (!registration.pass) {
    keptBack.push(registration.id);
    if (accept.length > 0) couldNotOverturn.push(registration.id);
  }
  for (const { part, check, structural } of parts) {
    if (check.pass) continue;
    if (accept.includes(part) && !structural) {
      overturned.push({ id: check.id, rule: check.hint });
      continue;
    }
    keptBack.push(check.id);
    if (accept.includes(part)) couldNotOverturn.push(check.id);
  }
  const used = keptBack.length === 0;
  return {
    used,
    keptBack,
    accepted: used ? overturned : [],
    notNeeded: FACE_FEATURE_PARTS.filter(
      (part) =>
        accept.includes(part) && parts.find((p) => p.part === part)!.check.pass,
    ),
    couldNotOverturn,
  };
}

// ---- building the used set ----

/** What the lash corner did on one side. `applied` is false when the box
 *  would have left the side's upper lash no paint; then nothing moved. */
export interface LashCornerReport {
  box: Box;
  applied: boolean;
  moved: number;
  left: number;
}

/**
 * Decision 10: on each side with a box, the upper lash's paint inside it is
 * laid over the lower lash's own (upper over lower, as the rig draws them) and
 * cleared from the upper lash. A side without a box is untouched, and so is
 * one whose box would leave the upper lash no paint. No soft edge is added.
 */
export function applyLashCorner(
  layers: SplitLayer[],
  corner: LashCorner | undefined,
  canvas: CanvasSize,
): { layers: SplitLayer[]; corners: Partial<Record<Side, LashCornerReport>> } {
  const out = [...layers];
  const corners: Partial<Record<Side, LashCornerReport>> = {};
  const iu = out.findIndex((l) => l.part === "lashes_upper");
  const il = out.findIndex((l) => l.part === "lashes_lower");
  for (const side of SIDES) {
    const box = corner?.[side];
    if (!box) continue;
    const upper = out[iu];
    const lower = out[il];
    const [x0, y0, x1, y1] = box;
    const moved: number[] = [];
    for (let y = Math.max(0, y0); y <= Math.min(canvas.height - 1, y1); y++) {
      for (let x = Math.max(0, x0); x <= Math.min(canvas.width - 1, x1); x++) {
        const i = y * canvas.width + x;
        if (upper.sides[side].mask[i]) moved.push(i);
      }
    }
    const left = upper.sides[side].pixels - moved.length;
    if (left <= 0) {
      corners[side] = {
        box,
        applied: false,
        moved: 0,
        left: upper.sides[side].pixels,
      };
      continue;
    }
    const u = Buffer.from(upper.rgba);
    const l = Buffer.from(lower.rgba);
    const upperMask = Uint8Array.from(upper.sides[side].mask);
    const lowerMask = Uint8Array.from(lower.sides[side].mask);
    let lowerPixels = lower.sides[side].pixels;
    for (const i of moved) {
      const au = u[i * 4 + 3] / 255;
      const al = l[i * 4 + 3] / 255;
      if (al === 0) {
        l.set(u.subarray(i * 4, i * 4 + 4), i * 4);
        lowerPixels++;
      } else {
        const a = au + al * (1 - au);
        for (let c = 0; c < 3; c++) {
          l[i * 4 + c] = Math.round(
            (u[i * 4 + c] * au + l[i * 4 + c] * al * (1 - au)) / a,
          );
        }
        l[i * 4 + 3] = Math.round(a * 255);
      }
      u.fill(0, i * 4, i * 4 + 4);
      upperMask[i] = 0;
      lowerMask[i] = 1;
    }
    out[iu] = {
      ...upper,
      rgba: u,
      sides: { ...upper.sides, [side]: { mask: upperMask, pixels: left } },
    };
    out[il] = {
      ...lower,
      rgba: l,
      sides: {
        ...lower.sides,
        [side]: { mask: lowerMask, pixels: lowerPixels },
      },
    };
    corners[side] = { box, applied: true, moved: moved.length, left };
  }
  return { layers: out, corners };
}

/**
 * Decision 12: per side, over the pixels where the white is fully painted, no
 * other face-feature layer has paint, the picture is the landmark cut's eye
 * and no hair lies over it, the picture's mean colour minus the white's is
 * added to every pixel of that side's white. With no such pixel the side is
 * not shifted and its shift is null.
 */
export function shiftWhites(
  layers: SplitLayer[],
  args: {
    pic: Pick<Illustration, "rgb">;
    eye: Record<Side, Mask | null>;
    hair: Mask;
  },
): {
  layers: SplitLayer[];
  shift: Record<Side, [number, number, number] | null>;
} {
  const out = [...layers];
  const iw = out.findIndex((l) => l.part === "whites");
  const shift = { R: null, L: null } as Record<
    Side,
    [number, number, number] | null
  >;
  for (const side of SIDES) {
    const white = out[iw];
    const others = out.filter((l) => l.part !== "whites");
    const eye = args.eye[side];
    const sum = [0, 0, 0];
    let n = 0;
    const mask = white.sides[side].mask;
    for (let i = 0; i < mask.length; i++) {
      if (!mask[i] || white.rgba[i * 4 + 3] !== 255) continue;
      if (!eye?.[i] || args.hair[i]) continue;
      if (others.some((l) => l.rgba[i * 4 + 3] > 0)) continue;
      for (let c = 0; c < 3; c++) {
        sum[c] += args.pic.rgb[i * 3 + c] - white.rgba[i * 4 + c];
      }
      n++;
    }
    if (n === 0) continue;
    const mean = sum.map((v) => v / n);
    const rgba = Buffer.from(white.rgba);
    for (let i = 0; i < mask.length; i++) {
      if (!mask[i]) continue;
      for (let c = 0; c < 3; c++) {
        rgba[i * 4 + c] = Math.max(
          0,
          Math.min(255, Math.round(rgba[i * 4 + c] + mean[c])),
        );
      }
    }
    out[iw] = { ...white, rgba };
    shift[side] = [fmt(mean[0], 2), fmt(mean[1], 2), fmt(mean[2], 2)];
  }
  return { layers: out, shift };
}

/** The role each part is written as. */
const ROLE_OF: Record<FaceFeaturePart, string> = {
  creases: "crease",
  whites: "eye",
  irises: "iris",
  lashes_lower: "lash_lower",
  lashes_upper: "lash",
  brows: "brow",
};

const paintOfSide = (layer: SplitLayer, side: Side): LayerPaint => {
  const n = layer.rgba.length / 4;
  const rgb = new Float32Array(n * 3);
  const alpha = new Float32Array(n);
  const { mask } = layer.sides[side];
  for (let i = 0; i < n; i++) {
    if (!mask[i]) continue;
    for (let c = 0; c < 3; c++) rgb[i * 3 + c] = layer.rgba[i * 4 + c];
    alpha[i] = layer.rgba[i * 4 + 3] / 255;
  }
  return { rgb, alpha };
};

/** The roles of a used set: `crease_`, `eye_`, `iris_`, `lash_`, `lash_lower_`
 *  and `brow_` per side, each only where the side has paint. */
export function faceFeatureRoles(
  layers: SplitLayer[],
): Map<string, LayerPaint> {
  const roles = new Map<string, LayerPaint>();
  for (const layer of layers) {
    for (const side of SIDES) {
      if (layer.sides[side].pixels > 0) {
        roles.set(`${ROLE_OF[layer.part]}_${side}`, paintOfSide(layer, side));
      }
    }
  }
  return roles;
}

/** The creases of `roles` held to the face, whose skin they lie on: none of
 *  one past the face's paint, and no role where none is left, since the rig
 *  refuses an empty layer. */
export function holdCreasesToFace(
  roles: Map<string, LayerPaint>,
  face: LayerPaint,
): void {
  for (const side of SIDES) {
    const crease = roles.get(`crease_${side}`);
    if (!crease) continue;
    const alpha = crease.alpha.map((a, i) => (face.alpha[i] > 0 ? a : 0));
    if (alpha.some((a) => a > 0)) {
      roles.set(`crease_${side}`, { ...crease, alpha });
    } else {
      roles.delete(`crease_${side}`);
    }
  }
}

/** What the cut tells of the layers: whether they were used and, per part and
 *  side, the paint as read (before a lash corner moves any). */
export interface FaceFeaturesReport {
  crop: GridCrop;
  registration: FaceFeaturesRegistration | null;
  used: boolean;
  keptBack: string[];
  accepted: { id: string; rule: string }[];
  notNeeded: FaceFeaturePart[];
  couldNotOverturn: string[];
  paint: Record<FaceFeaturePart, Record<Side, number>>;
  /** Per side the whites' shift, or null: not used, or no sample pixel. */
  whitesShift: Record<Side, [number, number, number] | null>;
  lashCorner: Partial<Record<Side, LashCornerReport>>;
  /** The parts whose layer the web app's mark was cleared off; absent when
   *  none. */
  markCleared?: FaceFeaturePart[];
  /** The zone's pixel count: 0 when not used. */
  zone: number;
}

/**
 * Decision 21's last step. For a used set: the lash corner, the whites' tone,
 * the roles replacing the landmark cut's eye and brow roles, the holes grown
 * by the cutter's own edge round the paint (CREASE_EDGE round a crease) and
 * held to the face, the skin made again and the zone `stack` counts apart. For
 * a set not used: the `FeatureCut` as given, no zone.
 */
export function applyFaceFeatures(args: {
  ctx: Pick<CutContext, "pic" | "labels">;
  features: FeatureCut;
  reading: FaceFeatureReading;
  decision: FaceFeaturesDecision;
  crop: GridCrop;
  lashCorner?: LashCorner;
  registration: FaceFeaturesRegistration | null;
}): {
  features: FeatureCut;
  zone: Mask | null;
  report: FaceFeaturesReport;
} {
  const { ctx, features, reading, decision } = args;
  const { pic, labels } = ctx;
  const paint = {} as FaceFeaturesReport["paint"];
  for (const l of reading.layers) {
    paint[l.part] = { R: l.sides.R.pixels, L: l.sides.L.pixels };
  }
  const report: FaceFeaturesReport = {
    crop: args.crop,
    registration: args.registration,
    used: decision.used,
    keptBack: decision.keptBack,
    accepted: decision.accepted,
    notNeeded: decision.notNeeded,
    couldNotOverturn: decision.couldNotOverturn,
    paint,
    whitesShift: { R: null, L: null },
    lashCorner: {},
    zone: 0,
  };
  if (!decision.used) return { features, zone: null, report };

  const n = pic.width * pic.height;
  const cornered = applyLashCorner(reading.layers, args.lashCorner, pic);
  const toned = shiftWhites(cornered.layers, {
    pic,
    eye: {
      R: visibleWhite(features.roles, "R", n),
      L: visibleWhite(features.roles, "L", n),
    },
    hair: labels.hair,
  });
  const layers = toned.layers;
  report.whitesShift = toned.shift;
  report.lashCorner = cornered.corners;

  const roles = new Map(features.roles);
  for (const role of Object.values(ROLE_OF)) {
    for (const side of SIDES) roles.delete(`${role}_${side}`);
  }
  for (const [name, p] of faceFeatureRoles(layers)) roles.set(name, p);

  const all = (part: FaceFeaturePart, side?: Side): Mask => {
    const l = layers.find((x) => x.part === part)!;
    return side ? l.sides[side].mask : or(l.sides.R.mask, l.sides.L.mask);
  };
  let painted: Mask = new Uint8Array(n);
  let grown: Mask = new Uint8Array(n);
  for (const part of FACE_FEATURE_PARTS) {
    const m = all(part);
    painted = or(painted, m);
    grown = or(grown, dilate(pic, m, EDGE[part] ?? EYE_EDGE));
  }
  // Where a generated crease replaces it, the cutter's own detached crease.
  for (const side of SIDES) {
    if (layers.find((l) => l.part === "creases")!.sides[side].pixels > 0) {
      grown = or(grown, dilate(pic, features.creases[side], CREASE_EDGE));
    }
  }
  const added = andNot(and(grown, labels.face), features.holes);
  const holes = or(features.holes, added);
  const sources = skinSources(ctx as CutContext, holes);
  const zone = or(painted, added);
  report.zone = count(zone);

  return {
    features: {
      ...features,
      roles,
      holes,
      skin: fillFrom(pic, sources),
      skinSources: sources,
    },
    zone,
    report,
  };
}

/** The eye role's pixels that no iris or lash role covers: the white the
 *  picture shows. */
function visibleWhite(
  roles: ReadonlyMap<string, LayerPaint>,
  side: Side,
  n: number,
): Mask | null {
  const white = roleMask(roles.get(`eye_${side}`), n);
  if (!white) return null;
  for (const name of [`iris_${side}`, `lash_${side}`, `lash_lower_${side}`]) {
    const cover = roleMask(roles.get(name), n);
    if (cover) for (let i = 0; i < n; i++) if (cover[i]) white[i] = 0;
  }
  return count(white) > 0 ? white : null;
}

const roleMask = (paint: LayerPaint | undefined, n: number): Mask | null => {
  if (!paint) return null;
  const m: Mask = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (paint.alpha[i] > 0) m[i] = 1;
  return m;
};
