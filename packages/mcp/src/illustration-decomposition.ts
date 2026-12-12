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
  and,
  andNot,
  or,
  readImageSize,
  readLayerOnCanvas,
  type CanvasSize,
  type Illustration,
  type Mask,
  type Point,
} from "./illustration";
import type { BuiltLayers } from "./illustration-cut";
import {
  shellArea,
  sideLocks,
  type CutContext,
  type LayerPaint,
} from "./illustration-context";
import { cutPart } from "./illustration-labels";
import type {
  IllustrationCustomCut,
  IllustrationLandmarks,
} from "./illustration-landmarks";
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
const ENTRY_KEYS = ["path", "role", "parts"];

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
  for (const key of Object.keys(input)) {
    if (key !== "layers") fail(`${at}.${key} is not one of layers`);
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
    for (const key of Object.keys(raw)) {
      if (!ENTRY_KEYS.includes(key)) {
        fail(`${where}.${key} is not one of ${ENTRY_KEYS.join(", ")}`);
      }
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

// ---- the owners ----

/**
 * Split one `parts` entry's layer among its parts: the connected pieces of
 * its paint (alpha at LAYER_OPAQUE or over), each to the part whose `tie` is
 * nearest the piece, a softer edge pixel with the piece it touches. A part no
 * piece goes to is refused (the model drew the parts joined, or a piece lies
 * nearer another part's tie); `where` starts the message.
 */
export function splitByPiece(
  rgba: Buffer,
  canvas: CanvasSize,
  parts: { id: string; tie: Point }[],
  where: string,
): Map<string, Buffer> {
  const { width, height } = canvas;
  const n = width * height;
  const piece = new Int32Array(n);
  let pieces = 0;
  const neighbours = (i: number): number[] => {
    const x = i % width;
    return [
      x > 0 ? i - 1 : -1,
      x < width - 1 ? i + 1 : -1,
      i >= width ? i - width : -1,
      i < n - width ? i + width : -1,
    ];
  };
  const stack: number[] = [];
  for (let s = 0; s < n; s++) {
    if (piece[s] || rgba[s * 4 + 3] < LAYER_OPAQUE) continue;
    piece[s] = ++pieces;
    stack.push(s);
    while (stack.length > 0) {
      for (const j of neighbours(stack.pop()!)) {
        if (j < 0 || piece[j] || rgba[j * 4 + 3] < LAYER_OPAQUE) continue;
        piece[j] = pieces;
        stack.push(j);
      }
    }
  }
  // Softer paint joins the piece it touches, a pixel ring at a time.
  let ring: number[] = [];
  for (let i = 0; i < n; i++) if (piece[i]) ring.push(i);
  while (ring.length > 0) {
    const next: number[] = [];
    for (const i of ring) {
      for (const j of neighbours(i)) {
        if (j < 0 || piece[j] || rgba[j * 4 + 3] === 0) continue;
        piece[j] = piece[i];
        next.push(j);
      }
    }
    ring = next;
  }

  const nearest = new Float64Array((pieces + 1) * parts.length).fill(Infinity);
  for (let i = 0; i < n; i++) {
    if (!piece[i]) continue;
    const x = i % width;
    const y = Math.floor(i / width);
    parts.forEach(({ tie }, p) => {
      const d = (x - tie[0]) ** 2 + (y - tie[1]) ** 2;
      const at = piece[i] * parts.length + p;
      if (d < nearest[at]) nearest[at] = d;
    });
  }
  const takes = new Int32Array(pieces + 1).fill(-1);
  const got = new Set<number>();
  for (let k = 1; k <= pieces; k++) {
    let best = 0;
    for (let p = 1; p < parts.length; p++) {
      if (nearest[k * parts.length + p] < nearest[k * parts.length + best]) {
        best = p;
      }
    }
    takes[k] = best;
    got.add(best);
  }
  parts.forEach(({ id }, p) => {
    if (!got.has(p)) {
      throw new AutoRigInputError(
        `${where}: ${id} gets no piece of the layer's paint: the parts were drawn joined, or a piece lies nearer another part's tie; ask for each part drawn apart, and check landmarks.customParts' tie points`,
      );
    }
  });
  const out = new Map(parts.map(({ id }) => [id, Buffer.alloc(n * 4)]));
  for (let i = 0; i < n; i++) {
    if (!piece[i]) continue;
    out
      .get(parts[takes[piece[i]]].id)!
      .set(rgba.subarray(i * 4, i * 4 + 4), i * 4);
  }
  return out;
}

/**
 * Take each custom part's share out of the back hair's layer: what `cutPart`
 * takes of the layer's paint (any alpha), moved into an image of the part's
 * own, so a tail's paint under the body belongs to the tail and none is left
 * in the head's hair. `classes` are the picture's colour classes.
 */
export function splitOutParts(
  rgba: Buffer,
  canvas: CanvasSize,
  cuts: IllustrationCustomCut[],
  classes: Uint8Array,
): { rest: Buffer; parts: Map<string, Buffer> } {
  const n = canvas.width * canvas.height;
  const rest = Buffer.from(rgba);
  const parts = new Map<string, Buffer>();
  for (const cut of cuts) {
    const paint = new Uint8Array(n);
    for (let i = 0; i < n; i++) if (rest[i * 4 + 3] > 0) paint[i] = 1;
    const mask = cutPart(canvas, cut, paint, classes);
    const own = Buffer.alloc(n * 4);
    for (let i = 0; i < n; i++) {
      if (!mask[i]) continue;
      own.set(rest.subarray(i * 4, i * 4 + 4), i * 4);
      rest.fill(0, i * 4, i * 4 + 4);
    }
    parts.set(cut.id, own);
  }
  return { rest, parts };
}

export interface OwnerInput {
  /** The figure's pixels. */
  fg: Mask;
  /** Every id that can own a pixel, back to front. */
  order: string[];
  /** Owners the landmark cut decides whatever a layer shows, the first entry
   *  that holds a pixel winning. */
  fixed: { id: string; mask: Mask }[];
  /** The generated layers by id. */
  generated: { id: string; rgba: Buffer }[];
  /** The landmark cut's own owners, for a pixel no layer covers. */
  landmark: { id: string; mask: Mask }[];
}

/**
 * Per figure pixel, its owner as an index into `order`, -1 for none: a fixed
 * owner; else the topmost generated layer (in `order`) whose alpha there is
 * LAYER_OPAQUE or over; else the landmark cut's owner. `uncovered` marks the
 * pixels that last rule decided. A pixel is judged alone: a piece no layer
 * touches keeps its landmark owner.
 */
export function assignOwners(input: OwnerInput): {
  owner: Int16Array;
  uncovered: Mask;
} {
  const { fg, order } = input;
  const n = fg.length;
  const index = (id: string) => order.indexOf(id);
  const fixed = input.fixed.map((f) => ({ k: index(f.id), mask: f.mask }));
  const generated = input.generated
    .map((g) => ({ k: index(g.id), rgba: g.rgba }))
    .sort((a, b) => b.k - a.k);
  const landmark = input.landmark.map((l) => ({
    k: index(l.id),
    mask: l.mask,
  }));
  const owner = new Int16Array(n).fill(-1);
  const uncovered = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (!fg[i]) continue;
    const decided = fixed.find((f) => f.mask[i]);
    if (decided) {
      owner[i] = decided.k;
      continue;
    }
    const top = generated.find((g) => g.rgba[i * 4 + 3] >= LAYER_OPAQUE);
    if (top) {
      owner[i] = top.k;
      continue;
    }
    uncovered[i] = 1;
    owner[i] = landmark.find((l) => l.mask[i])?.k ?? -1;
  }
  return { owner, uncovered };
}

// ---- the composition ----

/** What one layer is composed from. */
export interface LayerSources {
  /** Where the layer is drawn, an index into the owners' order. */
  index: number;
  /** The decomposition's layer, canvas-sized RGBA. */
  generated: Buffer;
  /** The layer as the landmark cut built it. */
  today: LayerPaint;
  /** The pixels one of today's fills painted in it. */
  filled: Mask;
  /** Opaque pixels where the generated pixel is not taken, today's fill
   *  standing in. */
  keepOff?: Mask;
  /** Owned pixels that stay today's (the front hair's refilled strand). */
  strand?: Mask;
}

export interface ComposedLayer {
  paint: LayerPaint;
  /** Pixels taken from the picture, from the layer, from today's fills. */
  picture: number;
  generated: number;
  fill: number;
  /** The pixels today's fills still supply. */
  kept: Mask;
  /** Mean colour, picture minus layer, over the owned opaque pixels the
   *  layer paints in full. */
  offset: [number, number, number];
}

/**
 * One large layer: the picture's pixel where the layer owns it; where the
 * picture is opaque and the owner is drawn after the layer, the generated
 * pixel if it has paint there (alpha at LAYER_OPAQUE or over; colour and
 * alpha as given: under that is the soft residue of a scaled edge, whose
 * colour is noise), else today's fill; else nothing.
 */
export function composeLayer(
  pic: Pick<Illustration, "rgb" | "alpha">,
  opaque: Mask,
  owner: Int16Array,
  s: LayerSources,
): ComposedLayer {
  const n = owner.length;
  const paint: LayerPaint = {
    rgb: new Float32Array(n * 3),
    alpha: new Float32Array(n),
  };
  const kept = new Uint8Array(n);
  const sum = [0, 0, 0];
  let picture = 0;
  let generated = 0;
  let fill = 0;
  let matched = 0;
  const take = (i: number, from: LayerPaint) => {
    for (let c = 0; c < 3; c++) paint.rgb[i * 3 + c] = from.rgb[i * 3 + c];
    paint.alpha[i] = from.alpha[i];
  };
  for (let i = 0; i < n; i++) {
    const a = s.generated[i * 4 + 3];
    if (owner[i] === s.index) {
      if (s.strand?.[i]) {
        take(i, s.today);
        if (s.filled[i]) {
          kept[i] = 1;
          fill++;
        } else picture++;
      } else {
        take(i, pic);
        picture++;
      }
      if (opaque[i] && a === 255) {
        matched++;
        for (let c = 0; c < 3; c++) {
          sum[c] += pic.rgb[i * 3 + c] - s.generated[i * 4 + c];
        }
      }
    } else if (owner[i] > s.index && opaque[i]) {
      if (a >= LAYER_OPAQUE && !s.keepOff?.[i]) {
        for (let c = 0; c < 3; c++)
          paint.rgb[i * 3 + c] = s.generated[i * 4 + c];
        paint.alpha[i] = a / 255;
        // A soft edge lies over what today's layer holds there (its fill,
        // or the picture's pixel the landmark cut gave it), not in place of
        // it: the pixel stays as opaque as the cut made it.
        const t = s.today.alpha[i];
        if (a < 255 && t > 0) {
          const g = a / 255;
          const total = g + t * (1 - g);
          for (let c = 0; c < 3; c++) {
            paint.rgb[i * 3 + c] =
              (s.generated[i * 4 + c] * g +
                s.today.rgb[i * 3 + c] * t * (1 - g)) /
              total;
          }
          paint.alpha[i] = total;
        }
        generated++;
      } else if (s.filled[i]) {
        take(i, s.today);
        kept[i] = 1;
        fill++;
      }
    }
  }
  const mean = (v: number) => Number((v / Math.max(1, matched)).toFixed(2));
  return {
    paint,
    picture,
    generated,
    fill,
    kept,
    offset: [mean(sum[0]), mean(sum[1]), mean(sum[2])],
  };
}

/** One entry's share of the composed layers, as the cut reports it. */
export interface DecompositionLayerReport {
  /** A role or a custom part's id. */
  id: string;
  /** Pixels taken from the picture, from the generated layer, from the
   *  landmark cut's own fills. */
  picture: number;
  generated: number;
  fill: number;
  /** Mean colour offset, picture minus layer. */
  offset: [number, number, number];
}

export interface DecompositionReport {
  registration: DecompositionRegistration;
  /** Share of the figure's pixels no layer covers. */
  uncovered: number;
  layers: DecompositionLayerReport[];
}

export interface ComposedDecomposition {
  /** The landmark cut's layers with the four large roles and the custom
   *  parts composed. */
  built: BuiltLayers;
  /** Each owner's pixels, by id (a role, a part, `features`, a side lock). */
  owned: Map<string, Mask>;
  /** Per composed layer, the pixels today's fills still supply. */
  kept: Map<string, Mask>;
  layers: DecompositionLayerReport[];
  uncovered: Mask;
}

const union = (masks: Mask[], n: number): Mask =>
  masks.reduce((all, m) => or(all, m), new Uint8Array(n));

/**
 * Compose the large layers of `built` (the landmark cut) from the
 * decomposition's `layers`, registered to the picture and in the order
 * `validateDecomposition` checked. Who owns each figure pixel, and what each
 * layer shows where another hides it, is the plan's rule: see the pieces
 * above. Three limits keep the generated layers' known faults out: the back
 * hair behind the head is taken only above `shellLower`, the neck keeps the
 * cut's carried skin where the generated body stops, and the face keeps the
 * cut's own skin under the features.
 */
export function composeDecomposition(
  ctx: CutContext,
  built: BuiltLayers,
  layers: DecompositionLayer[],
): ComposedDecomposition {
  const { pic, labels, lm } = ctx;
  const size: CanvasSize = { width: pic.width, height: pic.height };
  const n = size.width * size.height;

  const generated = new Map<string, Buffer>();
  const ties = new Map(built.parts.map((p) => [p.id, p.tie]));
  layers.forEach(({ entry, rgba }, k) => {
    if ("role" in entry) {
      generated.set(entry.role, rgba);
      return;
    }
    const split = splitByPiece(
      rgba,
      size,
      entry.parts.map((id) => ({ id, tie: ties.get(id)! })),
      `${at}.layers[${k}]`,
    );
    for (const [id, img] of split) generated.set(id, img);
  });
  // A part no entry names is drawn behind the body, in the back hair's image.
  const loose = labels.parts
    .map((p) => p.cut)
    .filter((c) => !generated.has(c.id));
  if (loose.length > 0) {
    const { rest, parts } = splitOutParts(
      generated.get("hair_back")!,
      size,
      loose,
      labels.classes,
    );
    generated.set("hair_back", rest);
    for (const [id, img] of parts) generated.set(id, img);
  }

  const partsAfter = (role: "hair_back" | "body") =>
    built.parts.filter((p) => p.after === role).map((p) => p.id);
  const order = [
    "hair_back",
    ...partsAfter("hair_back"),
    "body",
    ...partsAfter("body"),
    "face",
    "features",
    "hair_side_L",
    "hair_side_R",
    "hair_front",
  ];
  const strand = and(labels.strandThrough, labels.hairFront);
  const roots = built.fills.filter((f) => /^hair_side_[LR]\.root$/.test(f.id));
  const fixed = [
    ...(["L", "R"] as const).flatMap((side) => {
      const mask = labels.hairSide[side];
      return mask ? [{ id: `hair_side_${side}`, mask }] : [];
    }),
    {
      id: "hair_front",
      mask: or(
        strand,
        union(
          roots.map((f) => f.region),
          n,
        ),
      ),
    },
    { id: "features", mask: built.features.holes },
  ];
  const { owner, uncovered } = assignOwners({
    fg: labels.fg,
    order,
    fixed,
    generated: [...generated].map(([id, rgba]) => ({ id, rgba })),
    landmark: [
      { id: "face", mask: labels.face },
      { id: "body", mask: labels.body },
      { id: "hair_front", mask: labels.hairFront },
      { id: "hair_back", mask: labels.hairBack },
      ...labels.parts.map((p) => ({ id: p.cut.id, mask: p.mask })),
    ],
  });

  const locks = sideLocks(labels) ?? new Uint8Array(n);
  const behindHead = andNot(
    or(or(or(labels.face, labels.hairFront), labels.skullArea), locks),
    shellArea(size, lm),
  );
  const composed = new Map<string, ComposedLayer>();
  const ids = [
    "hair_back",
    ...partsAfter("hair_back"),
    "body",
    ...partsAfter("body"),
    "face",
    "hair_front",
  ];
  for (const id of ids) {
    composed.set(
      id,
      composeLayer(pic, built.opaque, owner, {
        index: order.indexOf(id),
        generated: generated.get(id)!,
        today:
          built.roles.get(id) ?? built.parts.find((p) => p.id === id)!.paint,
        filled: union(
          built.fills.filter((f) => f.layer === id).map((f) => f.region),
          n,
        ),
        keepOff:
          id === "hair_back"
            ? behindHead
            : id === "face"
              ? built.features.holes
              : undefined,
        strand: id === "hair_front" ? strand : undefined,
      }),
    );
  }

  const owned = new Map(
    order.map((id, k) => [
      id,
      Uint8Array.from(owner, (o) => (o === k ? 1 : 0)),
    ]),
  );
  return {
    built: {
      ...built,
      roles: new Map(
        [...built.roles].map(([role, paint]) => [
          role,
          composed.get(role)?.paint ?? paint,
        ]),
      ),
      parts: built.parts.map((p) => ({
        ...p,
        paint: composed.get(p.id)!.paint,
      })),
    },
    owned,
    kept: new Map([...composed].map(([id, c]) => [id, c.kept])),
    layers: ids.map((id) => {
      const { picture, generated: gen, fill, offset } = composed.get(id)!;
      return { id, picture, generated: gen, fill, offset };
    }),
    uncovered,
  };
}
