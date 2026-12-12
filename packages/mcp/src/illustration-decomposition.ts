/**
 * The layers of a picture's decomposition: one image model's answer to "draw
 * this picture's back hair, body, face and front hair as separate layers".
 * This file checks the request's `decomposition` input, reads each layer onto
 * the picture's canvas and registers the whole stack to the picture.
 *
 * Frame: the picture's canvas (`illustration.ts`); a layer is straight-alpha
 * RGBA bytes on it, clear where the model drew nothing.
 */

import path from "node:path";
import { ASPECT_TOLERANCE } from "./eye-set-lift";
import {
  readImageSize,
  readLayerOnCanvas,
  type CanvasSize,
  type Mask,
} from "./illustration";
import type { IllustrationLandmarks } from "./illustration-landmarks";
import {
  AutoRigInputError,
  MAX_LANDMARK_CUSTOM_PARTS,
  MAX_TOTAL_PIXELS,
} from "./limits";
import {
  registerOnPaint,
  warpDrawing,
  type RgbaImage,
} from "./merge-generated";
import { luma } from "./trim";

/** The roles a layer may fill, in the rig's draw order (a custom part has no
 *  layer of its own role; see {@link DecompositionEntry}). */
export const DECOMPOSITION_ROLES = [
  "hair_back",
  "body",
  "face",
  "hair_front",
] as const;
export type DecompositionRole = (typeof DECOMPOSITION_ROLES)[number];

/** One layer file: a role's whole layer, or the paint of the custom parts
 *  that share it (told apart by connected piece after the read). */
export type DecompositionEntry =
  | { path: string; role: DecompositionRole }
  | { path: string; parts: string[] };

export interface DecompositionInput {
  layers: DecompositionEntry[];
}

/** A `parts` entry once checked: whether its parts are cut `over: "body"`,
 *  which says where the layer sits in the draw order. */
export type CheckedEntry =
  | { path: string; role: DecompositionRole }
  | { path: string; parts: string[]; over: boolean };

export interface CheckedDecomposition {
  layers: CheckedEntry[];
}

/** An alpha at or over this is paint a layer owns (the spike's rule). */
export const LAYER_OPAQUE = 128;

const at = "decomposition";

function fail(message: string): never {
  throw new AutoRigInputError(message);
}

/**
 * Check `input` against the decomposition schema and the landmarks' custom
 * parts. Throws `AutoRigInputError` at the first fault, its message starting
 * at that field's path.
 */
export function validateDecomposition(
  input: unknown,
  landmarks: Pick<IllustrationLandmarks, "customParts">,
): CheckedDecomposition {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return fail(`${at} must be an object with a layers list`);
  }
  const list = (input as { layers?: unknown }).layers;
  if (!Array.isArray(list) || list.length === 0) {
    return fail(`${at}.layers must be a non-empty list`);
  }
  const most = DECOMPOSITION_ROLES.length + MAX_LANDMARK_CUSTOM_PARTS;
  if (list.length > most) {
    return fail(
      `${at}.layers has ${list.length} entries, over the ${most} one picture may hold`,
    );
  }

  const over = new Map(landmarks.customParts.map((c) => [c.id, c.over]));
  const roles = new Set<string>();
  const named = new Set<string>();
  const files = new Set<string>();
  const layers: CheckedEntry[] = [];
  list.forEach((raw: unknown, k) => {
    const where = `${at}.layers[${k}]`;
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
      fail(`${where} must be an object`);
    }
    const e = raw as { path?: unknown; role?: unknown; parts?: unknown };
    if (typeof e.path !== "string" || e.path === "") {
      fail(`${where}.path must be a non-empty string`);
    }
    const file = path.resolve(process.cwd(), e.path as string);
    if (files.has(file)) {
      fail(`${where}.path names a file an earlier entry names: ${file}`);
    }
    files.add(file);
    if ((e.role === undefined) === (e.parts === undefined)) {
      fail(`${where} must have exactly one of role and parts`);
    }
    if (e.role !== undefined) {
      if (!(DECOMPOSITION_ROLES as readonly unknown[]).includes(e.role)) {
        fail(
          `${where}.role must be one of ${DECOMPOSITION_ROLES.join(", ")}, got ${JSON.stringify(e.role)}`,
        );
      }
      const role = e.role as DecompositionRole;
      if (roles.has(role)) fail(`${where}.role ${role} is named twice`);
      roles.add(role);
      layers.push({ path: e.path as string, role });
      return;
    }
    if (
      !Array.isArray(e.parts) ||
      e.parts.length === 0 ||
      e.parts.some((id) => typeof id !== "string")
    ) {
      fail(`${where}.parts must be a non-empty list of custom part ids`);
    }
    const parts = e.parts as string[];
    parts.forEach((id, j) => {
      if (!over.has(id)) {
        fail(
          `${where}.parts[${j}] ${JSON.stringify(id)} is no landmarks.customParts id`,
        );
      }
      if (named.has(id)) fail(`${where}.parts[${j}] ${id} is named twice`);
      named.add(id);
    });
    const body = parts.map((id) => over.get(id) === "body");
    if (body.some((b) => b !== body[0])) {
      fail(
        `${where}.parts mix parts cut over the body with parts behind it: a layer holds one place in the draw order, give each its own entry`,
      );
    }
    layers.push({ path: e.path as string, parts, over: body[0] });
  });

  for (const role of DECOMPOSITION_ROLES) {
    if (!roles.has(role)) {
      fail(`${at}.layers has no entry with role ${role}`);
    }
  }
  for (const c of landmarks.customParts) {
    if (c.over === "body" && !named.has(c.id)) {
      fail(
        `${at}.layers: ${c.id} is cut over the body and no entry names it in parts (the back hair's layer sits behind the body)`,
      );
    }
  }
  return { layers };
}

/** A layer on the picture's canvas. */
export interface DecompositionLayer {
  entry: CheckedEntry;
  rgba: Buffer;
}

/**
 * Read every layer onto `canvas`, one at a time against the running total of
 * native pixels: a layer whose aspect is not the picture's, with no clear
 * pixel (a background, a flattened export) or no paint is refused, each
 * message starting `decomposition.layers[k].path:`.
 */
export async function readDecomposition(
  input: CheckedDecomposition,
  canvas: CanvasSize,
): Promise<DecompositionLayer[]> {
  const want = canvas.width / canvas.height;
  const out: DecompositionLayer[] = [];
  let total = 0;
  for (let k = 0; k < input.layers.length; k++) {
    const entry = input.layers[k];
    const where = `${at}.layers[${k}].path`;
    const named = async <T>(read: () => Promise<T>): Promise<T> => {
      try {
        return await read();
      } catch (e) {
        if (e instanceof AutoRigInputError) {
          throw new AutoRigInputError(`${where}: ${e.message}`);
        }
        throw e;
      }
    };
    const { file, width, height } = await named(() =>
      readImageSize(entry.path, "layer"),
    );
    total += width * height;
    if (total > MAX_TOTAL_PIXELS) {
      throw new AutoRigInputError(
        `${at}: total decoded pixels exceed ${MAX_TOTAL_PIXELS}`,
      );
    }
    if (Math.abs(width / height - want) > ASPECT_TOLERANCE * want) {
      throw new AutoRigInputError(
        `${where}: the layer is ${width}x${height} (aspect ${(width / height).toFixed(3)}), not the picture's ${canvas.width}x${canvas.height} (${want.toFixed(3)}): ask the model for the layers at the picture's framing`,
      );
    }
    const rgba = await named(() => readLayerOnCanvas(file, canvas));
    let clear = false;
    let paint = false;
    for (let i = 3; i < rgba.length; i += 4) {
      if (rgba[i] === 0) clear = true;
      else if (rgba[i] >= LAYER_OPAQUE) paint = true;
      if (clear && paint) break;
    }
    if (!clear) {
      throw new AutoRigInputError(
        `${where}: the layer has no clear pixel (a background or a flattened picture, not a layer): ${file}`,
      );
    }
    if (!paint) {
      throw new AutoRigInputError(
        `${where}: the layer has no pixel at alpha ${LAYER_OPAQUE} or over, it is empty: ${file}`,
      );
    }
    out.push({ entry, rgba });
  }
  return out;
}

/** How the stack lay on the picture: the scale and shift (canvas px) that
 *  laid it back, and the luma correlation over the picture's figure. */
export interface DecompositionRegistration {
  scale: number;
  dx: number;
  dy: number;
  correlation: number;
}

/** The layers in the rig's draw order: a `parts` entry right after
 *  `hair_back`, or right after `body` when its parts are cut over it. */
function drawOrder(layers: DecompositionLayer[]): DecompositionLayer[] {
  const role = (r: DecompositionRole) =>
    layers.filter((l) => "role" in l.entry && l.entry.role === r);
  const parts = (over: boolean) =>
    layers.filter((l) => "parts" in l.entry && l.entry.over === over);
  return [
    ...role("hair_back"),
    ...parts(false),
    ...role("body"),
    ...parts(true),
    ...role("face"),
    ...role("hair_front"),
  ];
}

function flatten(layers: DecompositionLayer[], canvas: CanvasSize): RgbaImage {
  const n = canvas.width * canvas.height;
  const rgb = new Float32Array(n * 3);
  const alpha = new Float32Array(n);
  for (const { rgba } of drawOrder(layers)) {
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
 * Register the stack flattened to the picture's luma over its `figure` and
 * lay every layer back with the result (what lies past a layer's edge is
 * clear). The model returns whole pixels of its own framing, so identity is
 * not assumed; a stack that is not the picture's is refused.
 */
export function registerDecomposition(
  layers: DecompositionLayer[],
  picture: RgbaImage,
  figure: Mask,
): { layers: DecompositionLayer[]; registration: DecompositionRegistration } {
  const canvas: CanvasSize = { width: picture.width, height: picture.height };
  const paint = new Float32Array(canvas.width * canvas.height);
  for (let i = 0; i < paint.length; i++) paint[i] = luma(picture.rgba, i * 4);
  const fit = registerOnPaint(flatten(layers, canvas), canvas, figure, paint);
  if (fit === null) {
    throw new AutoRigInputError(
      `${at}: the layers could not be registered to the picture (too little paint to match, or not the picture's): ask the model for the layers of this picture`,
    );
  }
  const { scale, dx, dy } = fit;
  // Warping at identity would only resample the bytes the model returned.
  const identity = scale === 1 && dx === 0 && dy === 0;
  return {
    layers: identity
      ? layers
      : layers.map((l) => ({
          entry: l.entry,
          rgba: warpDrawing({ ...canvas, rgba: l.rgba }, canvas, {
            scale,
            dx,
            dy,
          }).rgba,
        })),
    registration: { scale, dx, dy, correlation: fit.z },
  };
}
