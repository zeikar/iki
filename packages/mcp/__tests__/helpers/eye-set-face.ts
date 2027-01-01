/**
 * A small synthetic face for the eye-set lift's tests: skin, two eyes (white,
 * iris, lash, lower lash), a lid crease and a lash-tip speck beside each,
 * brows, a nose, a mouth. It is drawn analytically, so the same scene is drawn
 * again as a redraw: a line eye, a filled eye larger than the old one, the face
 * unchanged, one eye wiped to skin; each optionally shifted, scaled, colour
 * shifted or with the brows nudged.
 */

import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

export type Side = "L" | "R";
export type RGB = [number, number, number];
/** What an eye is drawn as. `old` is the picture's; `gone` is the face layer
 *  the cut writes (the eye family taken off, crease and speck left on it);
 *  `skin` is nothing at all. */
export type EyeKind = "old" | "gone" | "skin" | "line" | "filled";

export const W = 1100;
export const H = 460;
export const EYE_Y = 300;
export const EYE_X: Record<Side, number> = { L: 620, R: 480 };
/** About 76k px: a registration reads every other pixel of a region over 60k,
 *  so a crop this size keeps the test's searches cheap. */
export const CROP = { x: 380, y: 215, w: 340, h: 225 };
export const BACKDROP: RGB = [170, 190, 215];
/** What the view shows where the picture is transparent. */
export const VIEW_BACKDROP: RGB = [64, 160, 96];
const WHITE: RGB = [240, 240, 245];
const IRIS: RGB = [80, 55, 45];
const LASH: RGB = [40, 28, 32];

const inEllipse = (
  x: number,
  y: number,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;

export interface Look {
  eyes: Record<Side, EyeKind>;
  /** Added to the brows' rows. */
  browDy: number;
  /** A small dark mark the redraw leaves where the old eye was, apart from
   *  the new eye's stroke. */
  dot?: boolean;
  /** A shade the skin carries in the picture and the redraw alike: a band
   *  across the upper lids (the shadow of a fringe), or a blush under the
   *  eyes. */
  shade?: "band" | "blush";
  /** A light fringe of hair over the top of both eyes' windows, drawn over
   *  everything else (the picture's and the redraw's alike). */
  fringe?: boolean;
  /** The cut's face layer: bare skin everywhere in the head (what the cut
   *  fills under hair and brows), the old eye's leftovers on it. */
  face?: boolean;
  /** A soft pink swell round each eye in the skin: the picture has it, the
   *  image model's redraw flattens it. */
  swell?: boolean;
  /** A strand of hair beside each eye, over everything, moved this many px
   *  outward (0 is where the picture has it). */
  strand?: number;
}
export const both = (kind: EyeKind): Record<Side, EyeKind> => ({
  L: kind,
  R: kind,
});
export const OLD: Look = { eyes: both("old"), browDy: 0 };

/** The skin: smooth shading, so a registration has something to read. */
export const skinAt = (x: number, y: number): RGB => [
  214 + (x - 550) * 0.03,
  172 + (y - 300) * 0.04,
  150,
];

/** The skin under a shade: a darker band across the lids, or a pink patch
 *  under each eye. It is the one skin the picture and the redraw both show. */
function shaded(c: RGB, x: number, y: number, shade: Look["shade"]): RGB {
  if (shade === "band" && y >= EYE_Y - 30 && y <= EYE_Y - 8) {
    return [c[0] * 0.86, c[1] * 0.86, c[2] * 0.86];
  }
  if (shade === "blush") {
    for (const cx of Object.values(EYE_X)) {
      if (inEllipse(x, y, cx, EYE_Y + 30, 42, 14)) {
        return [c[0] * 0.98, c[1] * 0.86, c[2] * 0.9];
      }
    }
  }
  return c;
}

/** Pink hair, lighter than the lash and within 45 levels of the skin on every
 *  channel (21, 12 and 35 off it). */
export const STRAND: RGB = [170, 150, 215];
export const FRINGE: RGB = [235, 160, 185];
export const FRINGE_Y = [EYE_Y - 30, EYE_Y - 12];
export const FRINGE_X = [EYE_X.R - 70, EYE_X.L + 70];

// Plain numbers, not an object's fields: once the lift puts fractions in its own
// `{ x, y, … }` boxes, V8 keeps dropping the optimized code that reads them, and
// the later tests of a file draw their faces about three times slower.
const inHead = (x: number, y: number) => inEllipse(x, y, 550, 320, 150, 240);

/** The old eye's parts at a point, each its own layer's paint. */
function oldEyeParts(x: number, y: number, side: Side) {
  const cx = EYE_X[side];
  const white = inEllipse(x, y, cx, EYE_Y, 28, 14);
  return {
    eye: white,
    iris: white && inEllipse(x, y, cx, EYE_Y + 1, 12, 12),
    lash:
      y < EYE_Y &&
      inEllipse(x, y, cx, EYE_Y - 3, 31, 18) &&
      !inEllipse(x, y, cx, EYE_Y, 28, 14),
    lash_lower: y >= EYE_Y + 16 && y <= EYE_Y + 17.5 && Math.abs(x - cx) < 22,
  };
}

/** What the old eye leaves on the face: the crease above it, and a speck
 *  past the lash's tip. */
export function leftovers(x: number, y: number, side: Side) {
  const cx = EYE_X[side];
  const out = side === "L" ? 1 : -1;
  return {
    crease:
      y < EYE_Y - 12 &&
      inEllipse(x, y, cx, EYE_Y - 6, 33, 21) &&
      !inEllipse(x, y, cx, EYE_Y - 6, 31.5, 19),
    speck: inEllipse(x, y, cx + out * 35, EYE_Y - 4, 2.2, 2.2),
  };
}

const CREASE: RGB = [176, 128, 110];
const SPECK: RGB = [70, 45, 45];

const FRECKLES: [number, number][] = [];
for (let k = 0; k < 26; k++) {
  const x = 410 + ((k * 61) % 280);
  const y = 222 + ((k * 37) % 210);
  // Not near either eye's window: a mark there would be a change.
  const nearEye = y >= 255 && y <= 341 && x >= 425 && x <= 675;
  if (!nearEye) FRECKLES.push([x, y]);
}

/** The scene at a point, or null where the picture is transparent. */
export function scene(x: number, y: number, look: Look): RGB | null {
  if (!inHead(x, y)) return null;
  let c = shaded(skinAt(x, y), x, y, look.shade);
  if (look.swell) {
    for (const cx of Object.values(EYE_X)) {
      const g =
        12 * Math.exp(-((x - cx) ** 2 + (y - EYE_Y) ** 2) / (2 * 55 ** 2));
      c = [c[0] + g, c[1], c[2] - g];
    }
  }
  if (y < 235 && !look.face)
    c = Math.floor(x / 9) % 4 === 0 ? [40, 30, 40] : [70, 50, 60];
  // Freckles and moles: small marks away from the eyes that pin a
  // registration's scale and shift.
  for (const [mx, my] of FRECKLES) {
    if (inEllipse(x, y, mx, my, 5, 5)) c = [150, 100, 90];
  }
  if (inEllipse(x, y, 550, 352, 9, 5)) c = [190, 140, 122];
  if (inEllipse(x, y, 550, 402, 40, 4)) c = [150, 60, 70];
  for (const bx of [440, 660]) {
    if (inEllipse(x, y, bx, 372, 22, 22)) c = [232, 160, 150];
  }
  for (const side of ["L", "R"] as const) {
    const cx = EYE_X[side];
    const kind = look.eyes[side];
    if (!look.face && inEllipse(x, y, cx, EYE_Y - 38 + look.browDy, 34, 3)) {
      c = [90, 60, 50];
    }
    // Everything else of an eye lies within 60 px of its centre.
    if (Math.abs(x - cx) > 60 || Math.abs(y - EYE_Y) > 60) continue;
    const left = leftovers(x, y, side);
    if (kind === "old" || kind === "gone") {
      if (left.crease) c = CREASE;
      if (left.speck) c = SPECK;
    }
    if (kind === "old") {
      const p = oldEyeParts(x, y, side);
      if (p.eye) c = WHITE;
      if (p.iris) c = IRIS;
      if (p.lash || p.lash_lower) c = LASH;
    } else if (kind === "line") {
      if (look.dot && inEllipse(x, y, cx - 18, EYE_Y + 12, 1.2, 1.2)) {
        c = [60, 40, 40];
      }
      // A thin upward arc, the `^` of a laughing eye.
      if (
        inEllipse(x, y, cx, EYE_Y + 6, 27, 16) &&
        !inEllipse(x, y, cx, EYE_Y + 9, 27, 16) &&
        y < EYE_Y + 4
      ) {
        c = [50, 35, 40];
      }
    } else if (kind === "filled") {
      const white = inEllipse(x, y, cx, EYE_Y, 36, 20);
      if (white) c = WHITE;
      if (white && inEllipse(x, y, cx, EYE_Y + 1, 16, 16)) c = [70, 100, 150];
      if (
        y < EYE_Y &&
        inEllipse(x, y, cx, EYE_Y - 3, 39, 24) &&
        !inEllipse(x, y, cx, EYE_Y, 36, 20)
      ) {
        c = LASH;
      }
    }
  }
  if (
    look.fringe &&
    !look.face &&
    y >= FRINGE_Y[0] &&
    y <= FRINGE_Y[1] &&
    x >= FRINGE_X[0] &&
    x <= FRINGE_X[1]
  ) {
    c = FRINGE;
  }
  if (look.strand !== undefined && !look.face) {
    for (const side of ["L", "R"] as const) {
      const out = side === "L" ? 1 : -1;
      const sx = (x - EYE_X[side]) * out;
      if (
        sx >= 33 + look.strand &&
        sx < 41 + look.strand &&
        Math.abs(y - EYE_Y) <= 30
      ) {
        c = STRAND;
      }
    }
  }
  return c;
}

const SAMPLES = [0.25, 0.75];

/** A pixel's coverage-weighted colour and alpha over the 2x2 samples, through
 *  `at` (a point's colour, or null for clear). */
function pixel(
  at: (x: number, y: number) => RGB | null,
  x: number,
  y: number,
): [number, number, number, number] {
  const sum = [0, 0, 0];
  let n = 0;
  for (const sy of SAMPLES) {
    for (const sx of SAMPLES) {
      const c = at(x + sx, y + sy);
      if (c === null) continue;
      n++;
      for (let k = 0; k < 3; k++) sum[k] += c[k];
    }
  }
  if (n === 0) return [0, 0, 0, 0];
  return [sum[0] / n, sum[1] / n, sum[2] / n, (n / 4) * 255];
}

export interface Fixture {
  dir: string;
  /** The picture, opaque on a flat backdrop, and the one with real
   *  transparency around the head. */
  opaque: string;
  transparent: string;
  /** The cut's directory: the eye family, canvas sized. */
  layers: string;
}

export async function writeRaw(
  file: string,
  width: number,
  height: number,
  channels: 3 | 4,
  fill: (x: number, y: number) => number[],
): Promise<void> {
  const buf = Buffer.alloc(width * height * channels);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const v = fill(x, y);
      for (let k = 0; k < channels; k++) {
        buf[(y * width + x) * channels + k] = Math.max(
          0,
          Math.min(255, Math.round(v[k])),
        );
      }
    }
  }
  await sharp(buf, { raw: { width, height, channels } }).png().toFile(file);
}

export async function makeFixture(
  dir: string,
  extra: Pick<Look, "shade" | "fringe" | "swell" | "strand"> = {},
): Promise<Fixture> {
  const at = (x: number, y: number) => scene(x, y, { ...OLD, ...extra });
  const opaque = path.join(dir, "opaque.png");
  const transparent = path.join(dir, "transparent.png");
  await writeRaw(opaque, W, H, 3, (x, y) => {
    const [r, g, b, a] = pixel(at, x, y);
    return [0, 1, 2].map(
      (k) => ([r, g, b][k] * a) / 255 + BACKDROP[k] * (1 - a / 255),
    );
  });
  await writeRaw(transparent, W, H, 4, (x, y) => pixel(at, x, y));
  const layers = path.join(dir, "layers");
  fs.mkdirSync(layers);
  await writeRaw(path.join(layers, "face.png"), W, H, 4, (x, y) =>
    pixel(
      (px, py) =>
        scene(px, py, { ...OLD, ...extra, eyes: both("gone"), face: true }),
      x,
      y,
    ),
  );
  const colours: Record<string, RGB> = {
    eye: WHITE,
    iris: IRIS,
    lash: LASH,
    lash_lower: LASH,
  };
  for (const side of ["L", "R"] as const) {
    for (const role of Object.keys(colours)) {
      const part = (x: number, y: number) =>
        oldEyeParts(x, y, side)[role as "eye"] ? colours[role] : null;
      await writeRaw(
        path.join(layers, `${role}_${side}.png`),
        W,
        H,
        4,
        (x, y) => pixel(part, x, y),
      );
    }
  }
  return { dir, opaque, transparent, layers };
}

export interface Redraw {
  look: Look;
  /** The redraw's pixels per canvas px. */
  k?: number;
  /** The registration that lays the redraw on the picture: its point q lands
   *  on c + scale (q - c) + (dx, dy). */
  scale?: number;
  dx?: number;
  dy?: number;
  /** Added to every channel. */
  colour?: RGB;
  /** What it shows where the picture is transparent. */
  backdrop: RGB;
}

/** The redraw of the crop: the scene drawn at the registration's inverse, so
 *  a lift that finds `scale` and `(dx, dy)` lays it on the picture. */
export async function writeRedraw(file: string, r: Redraw): Promise<string> {
  const k = r.k ?? 1;
  const s = r.scale ?? 1;
  const [cx, cy] = [W / 2, H / 2];
  const at = (u: number, v: number): RGB => {
    const x = cx + s * (u - cx) + (r.dx ?? 0);
    const y = cy + s * (v - cy) + (r.dy ?? 0);
    return scene(x, y, r.look) ?? r.backdrop;
  };
  await writeRaw(file, CROP.w * k, CROP.h * k, 3, (x, y) => {
    const [pr, pg, pb] = pixel(
      (sx, sy) => at(CROP.x + sx / k, CROP.y + sy / k),
      x,
      y,
    );
    return [pr, pg, pb].map((v, c) => v + (r.colour?.[c] ?? 0));
  });
  return file;
}
