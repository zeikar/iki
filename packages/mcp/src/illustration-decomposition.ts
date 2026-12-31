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
  count,
  fillHoles,
  or,
  pixelIndex,
  readImageSize,
  readLayerOnCanvas,
  type CanvasSize,
  type Illustration,
  type Mask,
  type Point,
} from "./illustration";
import type { BuiltLayers } from "./illustration-cut";
import {
  hairSeam,
  shellArea,
  sideLocks,
  type CutCheck,
  STACK_LEVELS,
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
  SEARCH_SCALES,
  SEARCH_SHIFT,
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
/** The roles an entry may add to the four, each one layer that holds a pair,
 *  told apart by connected piece after the read and rigged as parts of their
 *  own: `arms`, both arms; `ears`, the ears the picture shows, one or both,
 *  drawn apart from a face that then has none. */
export const OPTIONAL_ROLES = ["arms", "ears"] as const;
/** The entry's role: the four above, or an optional one. */
export type EntryRole = DecompositionRole | (typeof OPTIONAL_ROLES)[number];

/** One layer file: a role's whole layer, or the paint of the custom parts
 *  that share it (told apart by connected piece after the read). */
export type DecompositionEntry =
  | { path: string; role: EntryRole }
  | { path: string; parts: string[] };

export interface DecompositionInput {
  layers: DecompositionEntry[];
}

/** A `parts` entry once checked: whether its parts are cut `over: "body"`,
 *  which says where the layer sits in the draw order. */
export type CheckedEntry =
  | { path: string; role: EntryRole }
  | { path: string; parts: string[]; over: boolean };

export interface CheckedDecomposition {
  layers: CheckedEntry[];
}

/** The picture's alpha from which a pixel under an arm is the body layer's to
 *  take from the model: the pinholes in the matte (alpha 251..254 inside the
 *  figure) must not stay holes, but a softer pixel is the figure's edge, where
 *  the model's body would show through the arm's translucent rim. On
 *  `wave-arms` the pixels that came out off the picture lay at 82..223 and
 *  the pinholes at 251..254; 240 sits between. */
const UNDER_ARM_ALPHA = 240 / 255;

/** An alpha at or over this is paint a layer owns (the spike's rule). */
export const LAYER_OPAQUE = 128;

/** The visible mark the Gemini web app stamps on every image: a four-pointed
 *  star in a square, as shares of the image's short side. Measured on the
 *  layers of two pictures: on a 2048 px one side 96 px, 64 px off the right and
 *  the bottom edge; on a 1024 px one (what its download of several at once
 *  holds) side 48 px, 96 px off them; the star over 37 % of its square. The
 *  ranges leave room for a resize and for an image that is not square. */
const MARK = {
  side: [0.035, 0.075],
  gapsPerSide: [
    [0.5, 0.85],
    [1.75, 2.25],
  ],
  fill: [0.2, 0.55],
} as const;

const at = "decomposition";

const ENTRY_KEYS = ["path", "role", "parts"];

function fail(message: string): never {
  throw new AutoRigInputError(message);
}

/**
 * Check `input` against the decomposition schema, the landmarks' custom
 * parts and, for an `arms` entry, their shoulders. Throws
 * `AutoRigInputError` at the first fault, its message starting at that
 * field's path.
 */
export function validateDecomposition(
  input: unknown,
  landmarks: Pick<IllustrationLandmarks, "customParts" | "arms">,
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
  const most =
    DECOMPOSITION_ROLES.length +
    OPTIONAL_ROLES.length +
    MAX_LANDMARK_CUSTOM_PARTS;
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
      if (
        ![...DECOMPOSITION_ROLES, ...OPTIONAL_ROLES].includes(
          e.role as EntryRole,
        )
      ) {
        fail(
          `${where}.role must be one of ${DECOMPOSITION_ROLES.join(", ")}, or the optional ${OPTIONAL_ROLES.join(" or ")}, got ${JSON.stringify(e.role)}`,
        );
      }
      const role = e.role as EntryRole;
      if (roles.has(role)) fail(`${where}.role ${role} is named twice`);
      if (role === "arms") {
        // One layer holds both arms, told apart by their two shoulders: with
        // one given, the other arm's paint would go whole to the one.
        const missing = (["L", "R"] as const)
          .filter((side) => landmarks.arms?.[side] === undefined)
          .map((side) => `landmarks.arms.${side}.shoulder`);
        if (missing.length > 0) {
          fail(
            `${where}.role arms needs ${missing.join(" and ")}: the layer's two arms are told apart by their two shoulders, and a picture with one arm to separate is not asked for with an arms layer in this version (its arms stay on the body)`,
          );
        }
      }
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
  /** The read cleared the web app's mark off this layer ({@link clearMark}). */
  markCleared?: true;
}

/**
 * Clear the Gemini web app's mark off a layer, in place, and say whether it
 * was there: a piece of paint of its own (nothing else of the layer touches
 * it) with the mark's size, place and fill. Left in, it stretches the layer's
 * box to the canvas's corner, and the rig's face with it. A mark that touches
 * the layer's paint stays: it cannot be told from it. In a decomposition the
 * picture's own pixels are used where the layer is the visible one; in a
 * face-feature layer the mark counts as the part's paint, which its check
 * reads.
 */
export function clearMark(
  rgba: Buffer,
  { width, height }: CanvasSize,
): boolean {
  const short = Math.min(width, height);
  const within = (v: number, [lo, hi]: readonly [number, number]) =>
    v >= lo && v <= hi;
  // Under this a pixel joins nothing: a faint haze is no paint of the layer's.
  const on = (i: number) => rgba[i * 4 + 3] >= 16;
  // The farthest from the corner the mark's square may reach.
  const reach = Math.ceil(short * MARK.side[1] * (1 + MARK.gapsPerSide[1][1]));
  const left = width - reach;
  const top = height - reach;
  const seen = new Set<number>();
  for (let start = top * width + left; start < width * height; start++) {
    if (start % width < left || !on(start) || seen.has(start)) {
      continue;
    }
    const piece = [start];
    seen.add(start);
    let [x0, y0, x1, y1] = [width, height, -1, -1];
    let leaves = false;
    for (const i of piece) {
      const x = i % width;
      const y = (i - x) / width;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
      for (let ny = y - 1; ny <= y + 1; ny++) {
        for (let nx = x - 1; nx <= x + 1; nx++) {
          if (nx >= width || ny >= height) continue;
          const j = ny * width + nx;
          if (!on(j) || seen.has(j)) continue;
          if (nx < left || ny < top) {
            leaves = true;
            continue;
          }
          seen.add(j);
          piece.push(j);
        }
      }
    }
    const w = x1 - x0 + 1;
    const h = y1 - y0 + 1;
    const side = (w + h) / 2;
    if (
      !leaves &&
      Math.abs(w - h) <= 0.1 * side &&
      within(side / short, MARK.side) &&
      MARK.gapsPerSide.some(
        (gap) =>
          within((width - 1 - x1) / side, gap) &&
          within((height - 1 - y1) / side, gap),
      ) &&
      within(piece.length / (w * h), MARK.fill)
    ) {
      for (const i of piece) rgba.fill(0, i * 4, i * 4 + 4);
      // Its soft rim, and the specks the resize leaves off the star's tips.
      const rim = Math.ceil(0.1 * side);
      for (let y = y0 - rim; y <= y1 + rim; y++) {
        for (let x = x0 - rim; x <= x1 + rim; x++) {
          const i = (y * width + x) * 4;
          if (rgba[i + 3] < LAYER_OPAQUE) rgba.fill(0, i, i + 4);
        }
      }
      return true;
    }
  }
  return false;
}

/** The native pixels read so far across the cut's inputs, so that one
 *  MAX_TOTAL_PIXELS holds for all of them. */
export interface PixelBudget {
  total: number;
}

/**
 * Read every layer onto `canvas`, one at a time against the running total of
 * native pixels (`budget`'s, when the caller shares one with another input): a layer whose aspect is not the picture's, with no clear
 * pixel (a background, a flattened export) or no paint is refused, each
 * message starting `decomposition.layers[k].path:`. The web app's mark is
 * cleared first, so a layer holding nothing else counts as empty.
 */
export async function readDecomposition(
  input: CheckedDecomposition,
  canvas: CanvasSize,
  budget: PixelBudget = { total: 0 },
): Promise<DecompositionLayer[]> {
  const want = canvas.width / canvas.height;
  const out: DecompositionLayer[] = [];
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
    budget.total += width * height;
    if (budget.total > MAX_TOTAL_PIXELS) {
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
    const markCleared = clearMark(rgba, canvas);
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
    out.push({ entry, rgba, ...(markCleared && { markCleared }) });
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
 *  `hair_back`, or right after `body` when its parts are cut over it, the
 *  arms after those, and the ears right under the face. */
function drawOrder(layers: DecompositionLayer[]): DecompositionLayer[] {
  const role = (r: EntryRole) =>
    layers.filter((l) => "role" in l.entry && l.entry.role === r);
  const parts = (over: boolean) =>
    layers.filter((l) => "parts" in l.entry && l.entry.over === over);
  return [
    ...role("hair_back"),
    ...parts(false),
    ...role("body"),
    ...parts(true),
    ...role("arms"),
    ...role("ears"),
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

/** Why a custom part's layer would not split, and the way out. */
const PARTS_JOINED =
  "the parts were drawn joined, or a piece lies nearer another part's tie; ask for each part drawn apart, and check landmarks.customParts' tie points";

/** The connected pieces of a layer's paint (alpha at LAYER_OPAQUE or over),
 *  numbered from 1, a softer edge pixel with the piece it touches; 0 is no
 *  piece's. */
function paintPieces(
  rgba: Buffer,
  { width, height }: CanvasSize,
): { piece: Int32Array; pieces: number } {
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
  return { piece, pieces };
}

/**
 * Split one `parts` entry's layer among its parts: the connected pieces of
 * its paint ({@link paintPieces}), each to the part whose `tie` is
 * nearest the piece. A part no
 * piece goes to is refused (the model drew the parts joined, or a piece lies
 * nearer another part's tie, or the piece nearest its tie is another's);
 * `where` starts the message, `why` ends it.
 */
export function splitByPiece(
  rgba: Buffer,
  canvas: CanvasSize,
  parts: { id: string; tie: Point }[],
  where: string,
  why = PARTS_JOINED,
): Map<string, Buffer> {
  const { width, height } = canvas;
  const n = width * height;
  const { piece, pieces } = paintPieces(rgba, canvas);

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
  for (let k = 1; k <= pieces; k++) {
    let best = 0;
    for (let p = 1; p < parts.length; p++) {
      if (nearest[k * parts.length + p] < nearest[k * parts.length + best]) {
        best = p;
      }
    }
    takes[k] = best;
  }
  // A part is met when the piece nearest its tie is its own: a speck near a
  // tie must not stand in for a body of paint the parts share.
  parts.forEach(({ id }, p) => {
    let anchor = 0;
    for (let k = 1; k <= pieces; k++) {
      if (
        !anchor ||
        nearest[k * parts.length + p] < nearest[anchor * parts.length + p]
      ) {
        anchor = k;
      }
    }
    if (takes[anchor] !== p) {
      throw new AutoRigInputError(
        `${where}: ${id} gets no piece of the layer's paint: ${why}`,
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

/** Why the arms' layer would not split. The way out is never the same layers
 *  without the `arms` entry: the body was drawn without arms, so an arm's
 *  paint would fall to whichever layer has paint there and move with it. */
const ARMS_JOINED =
  "the two arms touch or cross in the layer, or a shoulder lies nearer the other arm's paint, and arms that touch or cross are not cut apart; cut again without decomposition (the landmark cut leaves the arms on body.png), since the same layers without the arms entry would leave each arm's paint to whichever layer has paint there";

/**
 * Split the arms entry's layer between the two shoulders, as `arm_L` and
 * `arm_R`: by connected piece to the nearest shoulder (`splitByPiece`).
 * `where` starts a refusal's message.
 */
export function splitArms(
  rgba: Buffer,
  canvas: CanvasSize,
  arms: NonNullable<IllustrationLandmarks["arms"]>,
  where: string,
): Map<string, Buffer> {
  return splitByPiece(
    rgba,
    canvas,
    (["L", "R"] as const).map((side) => ({
      id: `arm_${side}`,
      tie: arms[side]!.shoulder,
    })),
    where,
    ARMS_JOINED,
  );
}

/** The share of the layer's largest piece under which a piece of the ears'
 *  layer is a speck the model left, and no ear. */
const EAR_SPECK = 0.01;

/**
 * Split the ears entry's layer into `ear_L` and `ear_R`, the ones it holds:
 * each connected piece to the side of the face's middle (the line midway
 * between the irises and square to them, so a tilted head keeps its own) its
 * paint lies on. A picture that shows one ear has a layer with one. A piece
 * across the middle is refused: the ears were drawn joined, or something else
 * was drawn with them. `where` starts the message.
 */
export function splitEars(
  rgba: Buffer,
  canvas: CanvasSize,
  { L, R }: IllustrationLandmarks["eyes"],
  where: string,
): Map<string, Buffer> {
  const { piece, pieces } = paintPieces(rgba, canvas);
  const across = [L.iris.cx - R.iris.cx, L.iris.cy - R.iris.cy];
  const mid = [(L.iris.cx + R.iris.cx) / 2, (L.iris.cy + R.iris.cy) / 2];
  // Per piece, its pixels on each side of the middle: [R, L].
  const on = Array.from({ length: pieces + 1 }, () => [0, 0]);
  for (let i = 0; i < piece.length; i++) {
    if (!piece[i]) continue;
    const x = i % canvas.width;
    const y = Math.floor(i / canvas.width);
    const s = (x - mid[0]) * across[0] + (y - mid[1]) * across[1];
    on[piece[i]][s > 0 ? 1 : 0]++;
  }
  const largest = Math.max(...on.map(([r, l]) => r + l));
  const out = new Map<string, Buffer>();
  on.forEach(([r, l], k) => {
    if (r + l < EAR_SPECK * largest || k === 0) return;
    if (r > 0 && l > 0) {
      throw new AutoRigInputError(
        `${where}: a piece of the ears' layer crosses the middle of the face (${r + l} px): the ears were drawn joined, or something else with them; ask for the two ears alone, each apart from the other`,
      );
    }
    const id = l > 0 ? "ear_L" : "ear_R";
    if (!out.has(id)) out.set(id, Buffer.alloc(rgba.length));
  });
  for (let i = 0; i < piece.length; i++) {
    const [r, l] = on[piece[i]];
    if (!piece[i] || r + l < EAR_SPECK * largest) continue;
    out
      .get(l > 0 ? "ear_L" : "ear_R")!
      .set(rgba.subarray(i * 4, i * 4 + 4), i * 4);
  }
  return new Map([...out].sort(([p], [q]) => (p < q ? -1 : 1)));
}

/** Which of the pixels lie nearer to `a`'s than to `b`'s, up to 254 px. */
function nearerTo(a: Mask, b: Mask, width: number): Mask {
  const toA = distanceWithin(a, width, 254);
  const toB = distanceWithin(b, width, 254);
  return Uint8Array.from(toA, (d, i) => (d < toB[i] ? 1 : 0));
}

/** The pixels a layer paints at LAYER_OPAQUE or over. */
const paintOf = (rgba: Buffer): Mask =>
  Uint8Array.from({ length: rgba.length / 4 }, (_, i) =>
    rgba[i * 4 + 3] >= LAYER_OPAQUE ? 1 : 0,
  );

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
  /** Ids whose layer owns its own edge, as an arm's or an ear's does: it has
   *  no layer of the landmark cut's, so its outline left
   *  to another layer would stay behind where the part turns away. `width` is
   *  the canvas's; `edge` the figure's pixels the picture does not paint in
   *  full, its matte's soft edge. */
  soft?: { ids: string[]; width: number; edge: Mask };
}

/** How far from an arm's own paint its pixels are still its rim, px
 *  (Chebyshev): the width of a resampled edge, the picture's anti-aliased
 *  outline of the arm that the model's arm, often a pixel narrower, leaves
 *  out. Measured on a real request: of about 600 uncovered figure pixels
 *  within 2 px of the arms, about 570 were such edge pixels; past it, faint
 *  haze is a strand or ribbon the model left out of its layer, not the arm.
 *  The ghost of the outline over the torso, once the body kept it, was all
 *  within it but for about 120 px of the model's own haze 3 px out. */
const SOFT_REACH = 2;

/** How far from the pixels an arm owns (its rim included, so SOFT_REACH more
 *  from its paint) the picture's matte still has its soft edge, px
 *  (Chebyshev): the halo round an arm's silhouette over the backdrop is wider
 *  than its rim. Measured on a real request: the matte's soft pixels whose
 *  nearest paint is an arm's lay 1 to 6 px from it (880, 575, 235, 157, 100
 *  and 26 px at each distance), none farther. */
const HALO_REACH = 6;

/** Per pixel, its Chebyshev distance to the nearest pixel of `sources` up to
 *  `reach` px (0 on one), 255 beyond. */
function distanceWithin(
  sources: Mask,
  width: number,
  reach: number,
): Uint8Array {
  const n = sources.length;
  const height = n / width;
  const dist = new Uint8Array(n).fill(255);
  let ring: number[] = [];
  for (let i = 0; i < n; i++) {
    if (!sources[i]) continue;
    dist[i] = 0;
    ring.push(i);
  }
  for (let d = 1; d <= reach && ring.length > 0; d++) {
    const next: number[] = [];
    for (const i of ring) {
      const x = i % width;
      const y = Math.floor(i / width);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (x + dx < 0 || x + dx >= width || y + dy < 0 || y + dy >= height) {
            continue;
          }
          const j = i + dy * width + dx;
          if (dist[j] !== 255) continue;
          dist[j] = d;
          next.push(j);
        }
      }
    }
    ring = next;
  }
  return dist;
}

/**
 * Per figure pixel, its owner as an index into `order`, -1 for none: a fixed
 * owner; else the topmost generated layer (in `order`) whose alpha there is
 * LAYER_OPAQUE or over; else the landmark cut's owner. `uncovered` marks the
 * pixels that last rule decided. A pixel is judged alone: a piece no layer
 * touches keeps its landmark owner.
 *
 * A `soft` layer (an arm's) also owns its rim, and takes it from what is
 * drawn under it: a pixel within SOFT_REACH px of its own paint at
 * LAYER_OPAQUE or over is its own, whatever its alpha there (the model's arm
 * is often a pixel narrower than the drawn one), unless a layer drawn after
 * it covers the pixel; a pixel no layer covers is not counted uncovered. With
 * two such layers the one whose paint is nearer, a tie to the later. Then the
 * matte's soft edge beyond the rim, up to HALO_REACH px, goes to the `soft`
 * layer that owns the nearest pixel, unless another layer's owned pixel is
 * nearer; a tie goes to the `soft` layer.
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
  const soft = input.soft
    ? generated
        .filter((g) => input.soft!.ids.includes(input.order[g.k]))
        .map((g) => {
          const paint = new Uint8Array(n);
          for (let i = 0; i < n; i++) {
            if (g.rgba[i * 4 + 3] >= LAYER_OPAQUE) paint[i] = 1;
          }
          return {
            ...g,
            near: distanceWithin(paint, input.soft!.width, SOFT_REACH),
          };
        })
    : [];
  // The layer of `reach` nearest pixel i within `limit` px, a tie to the
  // later (`reach` runs front to back, so the later is seen first).
  const nearest = <G extends { k: number; dist: Uint8Array }>(
    reach: G[],
    i: number,
    limit: number,
    eligible: (g: G) => boolean = () => true,
  ): number => {
    let best = -1;
    let bestAt = 256;
    for (const g of reach) {
      const d = g.dist[i];
      if (d > limit || d >= bestAt || !eligible(g)) continue;
      best = g.k;
      bestAt = d;
    }
    return best;
  };
  const rims = soft.map((g) => ({ ...g, dist: g.near }));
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
    // An arm's own paint is its own, whatever other arm lies near it.
    const rim = rims.some((g) => g.k === top?.k)
      ? -1
      : nearest(rims, i, SOFT_REACH, (g) => !top || g.k > top.k);
    if (rim >= 0) {
      owner[i] = rim;
      continue;
    }
    if (top) {
      owner[i] = top.k;
      continue;
    }
    uncovered[i] = 1;
    owner[i] = landmark.find((l) => l.mask[i])?.k ?? -1;
  }
  if (input.soft) {
    // The matte's soft edge beyond the rim.
    const { width, edge } = input.soft;
    const armed = new Set(soft.map((g) => g.k));
    const held = (own: (k: number) => boolean) =>
      Uint8Array.from(owner, (k, i) =>
        fg[i] && !uncovered[i] && own(k) ? 1 : 0,
      );
    const others = distanceWithin(
      held((k) => !armed.has(k)),
      width,
      HALO_REACH,
    );
    const halo = soft.map((g) => ({
      k: g.k,
      dist: distanceWithin(
        held((k) => k === g.k),
        width,
        HALO_REACH,
      ),
    }));
    for (let i = 0; i < n; i++) {
      if (!uncovered[i] || !edge[i]) continue;
      const k = nearest(halo, i, Math.min(HALO_REACH, others[i]));
      if (k < 0) continue;
      owner[i] = k;
      uncovered[i] = 0;
    }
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
  /** Pixels where today's layer does not stand in (the body's, under an arm:
   *  today's holds the arm's paint there): where the picture is opaque or
   *  from UNDER_ARM_ALPHA, the generated pixel goes in as given when it has
   *  paint, and nothing otherwise, no blend over today's pixel and no fill;
   *  under that alpha the layer takes nothing. */
  todayOff?: Mask;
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
 * colour is noise), else today's fill; else nothing. On `todayOff` there is
 * no today's fill or pixel to fall back on or to lie over, and the picture
 * counts as opaque from UNDER_ARM_ALPHA (a matte pinhole at alpha 254 would
 * otherwise be left a hole); under it, the figure's soft edge, the layer takes
 * nothing.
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
    } else if (
      owner[i] > s.index &&
      (opaque[i] || (s.todayOff?.[i] && pic.alpha[i] >= UNDER_ARM_ALPHA))
    ) {
      if (a >= LAYER_OPAQUE && !s.keepOff?.[i]) {
        for (let c = 0; c < 3; c++)
          paint.rgb[i * 3 + c] = s.generated[i * 4 + c];
        paint.alpha[i] = a / 255;
        // A soft edge lies over what today's layer holds there (its fill,
        // or the picture's pixel the landmark cut gave it), not in place of
        // it: the pixel stays as opaque as the cut made it.
        const t = s.todayOff?.[i] ? 0 : s.today.alpha[i];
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
      } else if (s.filled[i] && !s.todayOff?.[i]) {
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
  /** The layers the web app's mark was cleared off, by role or part ids;
   *  absent when none had it. */
  markCleared?: string[];
}

/** The features' owned pixels: `own`, and the pixels `widened` adds that no
 *  layer in `above` paints at LAYER_OPAQUE or over. */
function widenedHoles(own: Mask, widened: Mask, above: Buffer[]): Mask {
  return Uint8Array.from(own, (o, i) =>
    o || (widened[i] && !above.some((rgba) => rgba[i * 4 + 3] >= LAYER_OPAQUE))
      ? 1
      : 0,
  );
}

/** The owner of the features' pixels. Not a plain identifier, so no custom
 *  part's id (`ID_PATTERN`) can be it. */
export const FEATURES_OWNER = "$features";

export interface ComposedDecomposition {
  /** The landmark cut's layers with the four large roles and the custom
   *  parts composed. */
  built: BuiltLayers;
  /** Each owner's pixels, by id (a role, a part, `FEATURES_OWNER`, a side lock). */
  owned: Map<string, Mask>;
  /** Per ear layer (`ear_L`, `ear_R`), the share of its paint the face's
   *  layer lies over. */
  ears: Map<string, number>;
  /** Per composed layer, the pixels today's fills still supply. */
  kept: Map<string, Mask>;
  layers: DecompositionLayerReport[];
  uncovered: Mask;
}

const union = (masks: Mask[], n: number): Mask =>
  masks.reduce((all, m) => or(all, m), new Uint8Array(n));

/** What the head covers, and the part of it that lies below `shellLower`. */
function headMasks(ctx: CutContext): { head: Mask; below: Mask } {
  const { labels, lm, pic } = ctx;
  const locks = sideLocks(labels) ?? new Uint8Array(pic.width * pic.height);
  const head = or(
    or(or(labels.face, labels.hairFront), labels.skullArea),
    locks,
  );
  return { head, below: andNot(head, shellArea(pic, lm)) };
}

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
  const { pic, labels } = ctx;
  const size: CanvasSize = { width: pic.width, height: pic.height };
  const n = size.width * size.height;

  const generated = new Map<string, Buffer>();
  const ties = new Map(built.parts.map((p) => [p.id, p.tie]));
  // The arms' and the ears' ids, in the rig's order, when an entry holds them.
  let armIds: string[] = [];
  let earIds: string[] = [];
  let earsAt = -1;
  layers.forEach(({ entry, rgba }, k) => {
    if ("role" in entry && entry.role === "ears") {
      const split = splitEars(rgba, size, ctx.lm.eyes, `${at}.layers[${k}]`);
      earIds = [...split.keys()];
      earsAt = k;
      for (const [id, img] of split) generated.set(id, img);
      return;
    }
    if ("role" in entry && entry.role === "arms") {
      const split = splitArms(rgba, size, ctx.lm.arms!, `${at}.layers[${k}]`);
      armIds = [...split.keys()];
      for (const [id, img] of split) generated.set(id, img);
      return;
    }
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
    ...armIds,
    ...earIds,
    "face",
    FEATURES_OWNER,
    "hair_side_L",
    "hair_side_R",
    "hair_front",
  ];
  const strand = and(labels.strandThrough, labels.hairFront);
  // The landmark cut's holes are the features' own. The pixels a used set of
  // face-feature layers widens them by keep the decomposition's face off
  // (`keepOff` below) but not the layers drawn over the face: where one of
  // those paints, it owns the pixel, as the rig draws hair over lashes.
  const featuresOwn = built.faceFeatures
    ? widenedHoles(
        built.faceFeatures.landmarkHoles,
        built.features.holes,
        ["hair_side_L", "hair_side_R", "hair_front"].flatMap((id) => {
          const rgba = generated.get(id);
          return rgba ? [rgba] : [];
        }),
      )
    : built.features.holes;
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
    { id: FEATURES_OWNER, mask: featuresOwn },
  ];
  // The landmark cut's face has the ears on it: with the ears apart, what of
  // it lies nearer an ear's paint than the face layer's is the ear's.
  const face = paintOf(generated.get("face")!);
  const ears = earIds.map((id) => {
    const paint = paintOf(generated.get(id)!);
    return { id, paint, beside: nearerTo(paint, face, size.width) };
  });
  const parted = [...armIds, ...earIds];
  const { owner, uncovered } = assignOwners({
    fg: labels.fg,
    order,
    fixed,
    generated: [...generated].map(([id, rgba]) => ({ id, rgba })),
    landmark: [
      ...ears.map(({ id, beside }) => ({
        id,
        mask: and(labels.face, beside),
      })),
      { id: "face", mask: labels.face },
      { id: "body", mask: labels.body },
      { id: "hair_front", mask: labels.hairFront },
      { id: "hair_back", mask: labels.hairBack },
      ...labels.parts.map((p) => ({ id: p.cut.id, mask: p.mask })),
    ],
    // The halo walks the whole canvas: only with arms or ears.
    soft:
      parted.length > 0
        ? {
            ids: parted,
            width: size.width,
            edge: andNot(labels.fg, built.opaque),
          }
        : undefined,
  });
  const owned = new Map(
    order.map((id, k) => [
      id,
      Uint8Array.from(owner, (o) => (o === k ? 1 : 0)),
    ]),
  );
  // The landmark cut's body holds the arms' paint: under an arm the body is
  // its own layer's pixel or nothing.
  const hasArms = armIds.length > 0;
  const underArms = hasArms
    ? union(
        armIds.map((id) => owned.get(id)!),
        n,
      )
    : undefined;
  // Likewise its face the ears' paint, under a strand over an ear too.
  const byEars = ears.length
    ? union(
        ears.flatMap(({ paint, beside }) => [paint, beside]),
        n,
      )
    : undefined;
  // An arm or an ear has no layer of the landmark cut's and no fill.
  const empty: LayerPaint | undefined = parted.length
    ? { rgb: new Float32Array(n * 3), alpha: new Float32Array(n) }
    : undefined;
  const noFill = parted.length ? new Uint8Array(n) : undefined;

  const { below: behindHead } = headMasks(ctx);
  const composed = new Map<string, ComposedLayer>();
  const ids = [
    "hair_back",
    ...partsAfter("hair_back"),
    "body",
    ...partsAfter("body"),
    ...parted,
    "face",
    "hair_front",
  ];
  // The layers part the front hair from the rest along their own line, not
  // `frontHair`'s, so the seam is read off who owns each pixel, and only where
  // the composed back hair is whole: a layer can leave it clear there.
  const faceSeam = (): Mask => {
    const backs = composed.get("hair_back")!.paint.alpha;
    return hairSeam(ctx, built.features.holes, {
      face: owned.get("face")!,
      hairFront: owned.get("hair_front")!,
      hairBack: owned.get("hair_back")!,
      parts: built.parts.map((p) => ({ mask: owned.get(p.id)! })),
    }).map((v, i) => (v && backs[i] >= 1 ? 1 : 0));
  };
  for (const id of ids) {
    const own = parted.includes(id);
    const seam = id === "face" ? faceSeam() : undefined;
    const fills = own
      ? noFill!
      : union(
          built.fills.filter((f) => f.layer === id).map((f) => f.region),
          n,
        );
    composed.set(
      id,
      composeLayer(pic, built.opaque, owner, {
        index: order.indexOf(id),
        generated: generated.get(id)!,
        today: own
          ? empty!
          : (built.roles.get(id) ??
            built.parts.find((p) => p.id === id)!.paint),
        filled: seam ? andNot(fills, seam) : fills,
        keepOff:
          id === "hair_back"
            ? behindHead
            : seam
              ? or(built.features.holes, seam)
              : undefined,
        strand: id === "hair_front" ? strand : undefined,
        todayOff:
          id === "body" ? underArms : id === "face" ? byEars : undefined,
      }),
    );
  }
  for (const id of earIds) {
    const { paint } = composed.get(id)!;
    if (paint.alpha.some((_, i) => writtenPaint(paint, i))) continue;
    throw new AutoRigInputError(
      `${at}.layers[${earsAt}]: ${id} has no paint once composed: its paint in the layer lies off the picture's figure; ask for the layers of this picture`,
    );
  }

  return {
    built: {
      ...built,
      roles: new Map([
        ...[...built.roles].map(
          ([role, paint]) =>
            [role, composed.get(role)?.paint ?? paint] as const,
        ),
        ...parted.map((id) => [id, composed.get(id)!.paint] as const),
      ]),
      parts: built.parts.map((p) => ({
        ...p,
        paint: composed.get(p.id)!.paint,
      })),
    },
    owned,
    ears: new Map(
      ears.map(({ id, paint }) => [
        id,
        count(and(paint, face)) / Math.max(1, count(paint)),
      ]),
    ),
    kept: new Map([...composed].map(([id, c]) => [id, c.kept])),
    layers: ids.map((id) => {
      const { picture, generated: gen, fill, offset } = composed.get(id)!;
      return { id, picture, generated: gen, fill, offset };
    }),
    uncovered,
  };
}

// ---- the checks ----

const fmt = (v: number, digits = 4) => Number(v.toFixed(digits));
const pct = (v: number) => `${(v * 100).toFixed(1)}%`;

// The limits below are provisional, read off two pictures and seven requests:
// a reading is a warning to look at the layers, never a reason to refuse a
// cut (the cut's own fill stands where a layer is faulty), so they stay
// warn-level and `passed` ignores them.

/** The luma correlation of the registered stack with the picture's figure:
 *  0.93 on twin's decomposition, the spike's second picture 0.88; a stack
 *  reframed or restyled by the model reads well under. */
export const REGISTRATION_MIN = 0.8;
/** The share of the figure's pixels no layer covers: the spike read 0.027 on
 *  twin, so a stack leaving twice that has dropped a part of the figure. */
const COVERAGE_MAX = 0.05;
/** The share of the head's region above `shellLower` where the back hair's
 *  layer is clear, of the share of its paint below `shellLower`, and of the
 *  face layer's feature pixels: under 0.1 a layer's soft edges and seams, over
 *  it a fault a person sees. */
const SHARE_MAX = 0.1;
/** The share of an ear's paint the face's layer lies over: 0.01 and 0.19 on two
 *  requests, 0.55 for a root drawn far in under the cheek, and all but 1 where
 *  the face was drawn with its ears on. */
const EAR_ROOT_MAX = 0.8;

/** The ends of the search a registration came to rest on: a fit found there
 *  may lie beyond it. */
export function registrationEdges(
  r: Pick<DecompositionRegistration, "scale" | "dx" | "dy">,
): string[] {
  return [
    ...(SEARCH_SCALES.includes(r.scale) ? [`scale ${r.scale}`] : []),
    ...(Math.abs(r.dx) >= SEARCH_SHIFT ? [`dx ${r.dx}`] : []),
    ...(Math.abs(r.dy) >= SEARCH_SHIFT ? [`dy ${r.dy}`] : []),
  ];
}

export function registrationCheck(r: DecompositionRegistration): CutCheck {
  const edges = registrationEdges(r);
  const pass = r.correlation >= REGISTRATION_MIN && edges.length === 0;
  return {
    id: "decomposition.registration",
    level: "warn",
    pass,
    value: fmt(r.correlation, 3),
    limit: REGISTRATION_MIN,
    hint: pass
      ? "the layers lie on the picture"
      : `the layers flattened correlate ${fmt(r.correlation, 3)} with the picture's luma at scale ${r.scale}, shift (${r.dx}, ${r.dy})${edges.length > 0 ? `, on the edge of the search (${edges.join(", ")})` : ""}: the model reframed or restyled the picture, so ask for the layers again at the picture's framing`,
  };
}

/** The pieces of `mask` (4-connected), the largest first as a pixel count and
 *  a pixel of it nearest its centroid. */
export function largestPiece(
  size: CanvasSize,
  mask: Mask,
): { px: number; at: Point } | null {
  const { width, height } = size;
  const n = width * height;
  const seen = new Uint8Array(n);
  let best: { px: number; at: Point } | null = null;
  for (let s = 0; s < n; s++) {
    if (!mask[s] || seen[s]) continue;
    const piece: number[] = [s];
    seen[s] = 1;
    for (let k = 0; k < piece.length; k++) {
      const i = piece[k];
      const x = i % width;
      for (const j of [
        x > 0 ? i - 1 : -1,
        x < width - 1 ? i + 1 : -1,
        i >= width ? i - width : -1,
        i < n - width ? i + width : -1,
      ]) {
        if (j < 0 || !mask[j] || seen[j]) continue;
        seen[j] = 1;
        piece.push(j);
      }
    }
    if (best !== null && piece.length <= best.px) continue;
    let cx = 0;
    let cy = 0;
    for (const i of piece) {
      cx += i % width;
      cy += Math.floor(i / width);
    }
    cx /= piece.length;
    cy /= piece.length;
    // The centroid of a bent piece may lie outside it.
    let near = piece[0];
    let d = Infinity;
    for (const i of piece) {
      const e = ((i % width) - cx) ** 2 + (Math.floor(i / width) - cy) ** 2;
      if (e < d) {
        d = e;
        near = i;
      }
    }
    best = { px: piece.length, at: [near % width, Math.floor(near / width)] };
  }
  return best;
}

/** The share of `within` no layer covers, `uncovered` being the figure's
 *  pixels the landmark cut's owner decided. */
export function coverageCheck(
  size: CanvasSize,
  uncovered: Mask,
  within: Mask,
): CutCheck {
  const left = and(uncovered, within);
  const value = count(left) / Math.max(1, count(within));
  const pass = value <= COVERAGE_MAX;
  const piece = largestPiece(size, left);
  return {
    id: "decomposition.coverage",
    level: "warn",
    pass,
    value: fmt(value),
    limit: COVERAGE_MAX,
    hint:
      piece === null
        ? "the layers cover the figure"
        : `${pct(value)} of the figure outside the features and the side locks is in no layer; the largest piece is ${piece.px} px, at [${piece.at[0]}, ${piece.at[1]}]: such pixels keep the landmark cut's layer${pass ? "" : ", so look there for a part the model left out"}`,
  };
}

/**
 * The decomposition's five checks, all warn-level: the registration, the
 * coverage, then what the back hair's and the face's layers show; with an
 * `ears` entry, one per ear after them, and with an `arms` entry, the arms'
 * three. The
 * `layers` are the registered ones; `composed` the cut's composition.
 */
export function decompositionChecks(
  ctx: CutContext,
  composed: ComposedDecomposition,
  layers: DecompositionLayer[],
  registration: DecompositionRegistration,
): CutCheck[] {
  const { pic, labels } = ctx;
  const size: CanvasSize = { width: pic.width, height: pic.height };
  const n = size.width * size.height;
  const { features } = composed.built;
  const role = (r: DecompositionRole) =>
    layers.find((l) => "role" in l.entry && l.entry.role === r)!.rgba;

  const locks = sideLocks(labels) ?? new Uint8Array(n);
  const within = andNot(andNot(labels.fg, features.holes), locks);

  const { head, below } = headMasks(ctx);
  const under = and(head, composed.built.opaque);
  const shell = andNot(under, below);
  const back = role("hair_back");
  let shellPx = 0;
  let clear = 0;
  let paint = 0;
  let left = 0;
  for (let i = 0; i < n; i++) {
    const painted = back[i * 4 + 3] >= LAYER_OPAQUE;
    if (shell[i]) {
      shellPx++;
      if (!painted) clear++;
    }
    if (under[i] && painted) {
      paint++;
      if (below[i]) left++;
    }
  }
  const hole = clear / Math.max(1, shellPx);
  const hung = left / Math.max(1, paint);

  const face = role("face");
  const skin = features.skin;
  let holes = 0;
  let carried = 0;
  for (let i = 0; i < n; i++) {
    if (!features.holes[i]) continue;
    holes++;
    if (face[i * 4 + 3] < LAYER_OPAQUE) continue;
    let worst = 0;
    for (let c = 0; c < 3; c++) {
      worst = Math.max(worst, Math.abs(face[i * 4 + c] - skin[i * 3 + c]));
    }
    if (worst > STACK_LEVELS) carried++;
  }
  const marked = carried / Math.max(1, holes);
  const hasArms = layers.some(
    (l) => "role" in l.entry && l.entry.role === "arms",
  );

  const share = (
    id: string,
    value: number,
    ok: string,
    problem: string,
  ): CutCheck => ({
    id,
    level: "warn",
    pass: value <= SHARE_MAX,
    value: fmt(value),
    limit: SHARE_MAX,
    hint: value <= SHARE_MAX ? ok : problem,
  });
  return [
    registrationCheck(registration),
    coverageCheck(size, composed.uncovered, within),
    share(
      "decomposition.hair_back.hole",
      hole,
      "the back hair's layer fills the head's shell",
      `the back hair's layer is clear on ${pct(hole)} of what the head covers above landmarks.shellLower: the cut's own fill stands there, and a new request may draw it`,
    ),
    share(
      "decomposition.hair_back.below",
      hung,
      "the back hair's layer ends at landmarks.shellLower",
      `${pct(hung)} of the back hair's layer under the head lies below landmarks.shellLower and was left out: lower landmarks.shellLower if the picture's hair does hang there`,
    ),
    share(
      "decomposition.face.features",
      marked,
      "the face's layer is bare under the features",
      `the face's layer is off the cut's skin on ${pct(marked)} of the pixels the features take off the face: the layer asked for as the bare face still carries features; the cut's skin is used under them, and look at face.png round them`,
    ),
    ...[...composed.ears].map(([id, share]) => earRootCheck(id, share)),
    ...(hasArms
      ? [...shoulderChecks(ctx, composed), underArmsCheck(size, composed)]
      : []),
  ];
}

/** Whether an ear's root runs in under the face, and the face's layer is the
 *  bare one: nearly all the ear under it is a face drawn with its ears. */
function earRootCheck(id: string, share: number): CutCheck {
  const pass = share > 0 && share <= EAR_ROOT_MAX;
  return {
    id: `decomposition.${id}.root`,
    level: "warn",
    pass,
    value: fmt(share),
    limit: EAR_ROOT_MAX,
    hint: pass
      ? `the face's layer lies over ${pct(share)} of ${id}, its root`
      : share === 0
        ? `${id}'s root does not reach under the face's layer: a turn may open a gap beside the cheek unless hair covers it, so look at the ear in the turned renders`
        : `the face's layer lies over ${pct(share)} of ${id}: the face was drawn with its ears, which then stay on it and hide the ear's own layer; look at the face's layer as it came back, and if it shows the ears cut again without the ears entry`,
  };
}

/** Paint as the layer's PNG writes it: alpha 128 or over. */
const writtenPaint = (paint: LayerPaint, i: number) =>
  Math.round(paint.alpha[i] * 255) >= LAYER_OPAQUE;

/**
 * One check per declared arm: of the two paints the shoulder's pixel should
 * have, the arm's own and the body's, how many it misses. The arm's layer is
 * the composed one as written: the file `drawnArmsOf` boxes and the rig turns
 * (it differs from the split model layer only at the arm's rim and the
 * matte's halo round it, where the picture's pixels are the arm's, and off
 * the figure), so a pivot off its paint is a point the arm does not cover. The
 * body is the composed body as written; its paint under an arm is the model's
 * own pixel or nothing.
 */
function shoulderChecks(ctx: CutContext, composed: ComposedDecomposition) {
  const { roles } = composed.built;
  const body = roles.get("body")!;
  return (["L", "R"] as const).map((side) => {
    const arm = roles.get(`arm_${side}`)!;
    const shoulder = ctx.lm.arms![side]!.shoulder;
    // The rig's pivot is the point plus half a pixel: `pixelIndex` rounds to
    // the pixel that holds it.
    const i = pixelIndex(ctx.pic, shoulder);
    const offArm = !writtenPaint(arm, i);
    const offBody = !writtenPaint(body, i);
    const value = Number(offArm) + Number(offBody);
    const where = `landmarks.arms.${side}.shoulder`;
    const misses = [
      ...(offArm
        ? [
            `${where} is not on arm_${side}'s paint: move ${where} onto the shoulder's round, a pixel of the arm's own paint, or the arm turns about a point it does not cover`,
          ]
        : []),
      ...(offBody
        ? [
            `${where} is not on the body's paint: the body's shoulder stops short of the pivot, and a turn of the arm may open a gap there, so look at the arm poses in the renders`,
          ]
        : []),
    ];
    return {
      id: `decomposition.arm_${side}.shoulder`,
      level: "warn" as const,
      pass: value === 0,
      value,
      limit: 0,
      hint:
        value === 0
          ? `${where} is on the arm's paint and on the body's`
          : misses.join("; "),
    };
  });
}

/**
 * The share of the pixels the arms own where the body is clear, though its
 * own paint encloses the pixel: a hole in the model's body layer, which an
 * arm's turn bares. An arm beside the torso over the backdrop is clear too,
 * but open to the canvas's edge, and reads 0.
 */
function underArmsCheck(
  size: CanvasSize,
  composed: ComposedDecomposition,
): CutCheck {
  const n = size.width * size.height;
  const body = composed.built.roles.get("body")!;
  const paint = new Uint8Array(n);
  for (let i = 0; i < n; i++) paint[i] = writtenPaint(body, i) ? 1 : 0;
  const hole = andNot(fillHoles(size, paint), paint);
  const arms = union(
    ["arm_L", "arm_R"].map((id) => composed.owned.get(id)!),
    n,
  );
  const bare = and(arms, hole);
  const px = count(bare);
  const value = px / Math.max(1, count(arms));
  const piece = largestPiece(size, bare);
  const found =
    piece === null
      ? ""
      : ` (${px} px, the largest piece ${piece.px} px at [${piece.at[0]}, ${piece.at[1]}])`;
  return {
    id: "decomposition.body.underArms",
    level: "warn",
    pass: value <= SHARE_MAX,
    value: fmt(value),
    limit: SHARE_MAX,
    hint:
      value <= SHARE_MAX
        ? piece === null
          ? "the body's layer is whole under the arms"
          : `the body's layer is clear under the arms only on ${px} px, the largest piece ${piece.px} px at [${piece.at[0]}, ${piece.at[1]}]`
        : `the body's layer has a hole under ${pct(value)} of the arms' pixels${found}: an arm's turn bares it, and nothing stands in for it; a further request for the layers, with the user's word, or cut again without decomposition (the arms then stay on the body)`,
  };
}
