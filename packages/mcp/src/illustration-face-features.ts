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
import { ASPECT_TOLERANCE, checkCrop } from "./eye-set-lift";
import {
  readImageSize,
  readLayerOnCanvas,
  type Box,
  type CanvasSize,
} from "./illustration";
import type { PixelBudget } from "./illustration-decomposition";
import type { GridCrop } from "./illustration-grid";
import type { IllustrationLandmarks } from "./illustration-landmarks";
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
}

/**
 * Read the six layers onto `canvas`, in draw order. Each is resized to the
 * crop's size and laid at the crop's place, clear elsewhere. Refuses, each
 * message starting `faceFeatures.layers[k].path:`, a layer that is not an
 * image, is over the input limit, has not the crop's aspect, or has no clear
 * pixel (the request's layer 0 or a flattened export). A layer with no paint
 * is read: its check says so. The files' native pixels count against
 * `budget`, which the cut shares with the decomposition's layers, and are
 * all counted before any is decoded.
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
