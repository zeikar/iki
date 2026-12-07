/**
 * The colour transfers of `merge_generated_layer`: the generated drawing's
 * colour matched to the target layer's visible paint, either locally, by
 * low-frequency means, or by one affine colour map.
 */

import type { CanvasSize, Mask } from "./illustration";
import { AutoRigInputError } from "./limits";
import type { RgbaImage } from "./merge-generated";

/** The radii of three box blurs that together come near a Gaussian of
 *  `sigma` (each box `2r + 1` wide, odd, their variances summing to sigma²). */
function boxRadii(sigma: number): number[] {
  const passes = 3;
  const ideal = Math.sqrt((12 * sigma * sigma) / passes + 1);
  let lo = Math.floor(ideal);
  if (lo % 2 === 0) lo--;
  const narrow = Math.round(
    (12 * sigma * sigma - passes * lo * lo - 4 * passes * lo - 3 * passes) /
      (-4 * lo - 4),
  );
  return Array.from({ length: passes }, (_, i) =>
    i < narrow ? (lo - 1) / 2 : (lo + 1) / 2,
  );
}

/** One line of a box blur, by a running sum. Past the line's ends its end
 *  pixels repeat, as PIL's blur the experiments ran on does: a clear margin
 *  would thin the source paint along the canvas's edges, where a body runs
 *  off it, and weaken the transfer there. */
function boxLine(
  src: Float32Array,
  dst: Float32Array,
  start: number,
  step: number,
  len: number,
  r: number,
): void {
  const at = (k: number) =>
    src[start + Math.max(0, Math.min(len - 1, k)) * step];
  let sum = 0;
  for (let k = -r; k <= r; k++) sum += at(k);
  for (let k = 0; k < len; k++) {
    dst[start + k * step] = sum / (2 * r + 1);
    sum += at(k + r + 1) - at(k - r);
  }
}

/** A plane blurred in place by a near-Gaussian of `sigma`: separable box
 *  passes, so the cost does not grow with the radius. */
function blur(
  plane: Float32Array,
  { width, height }: CanvasSize,
  sigma: number,
) {
  const tmp = new Float32Array(plane.length);
  for (const r of boxRadii(sigma)) {
    for (let y = 0; y < height; y++)
      boxLine(plane, tmp, y * width, 1, width, r);
    for (let x = 0; x < width; x++) boxLine(tmp, plane, x, width, height, r);
  }
}

/** A picture's low-frequency colour: its colour times `weight` and the weight
 *  itself, blurred; their ratio is the weighted local mean, and the blurred
 *  weight how much paint is near. */
function lowFrequency(
  rgba: Buffer,
  size: CanvasSize,
  weight: (i: number) => number,
  sigma: number,
): Float32Array[] {
  const n = size.width * size.height;
  const planes = [0, 1, 2, 3].map(() => new Float32Array(n));
  for (let i = 0; i < n; i++) {
    const w = weight(i);
    if (w === 0) continue;
    planes[3][i] = w;
    for (let c = 0; c < 3; c++) planes[c][i] = rgba[i * 4 + c] * w;
  }
  for (const p of planes) blur(p, size, sigma);
  return planes;
}

export const byte = (v: number) => Math.max(0, Math.min(255, Math.round(v)));

// Under this much paint near (8 of 255, as Stella's merge_hair.py read it), a
// local mean is left unread.
const MIN_NEAR = 8 / 255;
// The source is visible paint only, so beside a straight edge of it half the
// blur reads paint: the drawing is moved all the way there, and less as the
// source thins away from it.
const SEAM_SHARE = 0.5;

/**
 * The drawing's colour on the `domain` pixels moved by the difference of the
 * `source` paint's local mean and the drawing's, weighted by how much source
 * paint is near: in full beside a straight edge of it, fading to none.
 */
export function localTransfer(
  drawing: RgbaImage,
  target: Buffer,
  source: Mask,
  domain: Mask,
  radius: number,
): Buffer {
  const src = lowFrequency(target, drawing, (i) => source[i], radius);
  // The drawing's mean reads all its paint near, not only where the source
  // paints, as twin/merge.py's did: on the covered side of a seam it lifts
  // the drawing's own shading there (hair darker behind the head) to the
  // picture's level, rather than keeping it.
  const own = lowFrequency(
    drawing.rgba,
    drawing,
    (i) => drawing.rgba[i * 4 + 3] / 255,
    radius,
  );
  const out = Buffer.from(drawing.rgba);
  for (let i = 0; i < domain.length; i++) {
    if (!domain[i] || out[i * 4 + 3] === 0) continue;
    const s = src[3][i];
    const d = own[3][i];
    if (s < MIN_NEAR || d < MIN_NEAR) continue;
    const w = Math.min(1, s / SEAM_SHARE);
    for (let c = 0; c < 3; c++) {
      out[i * 4 + c] = byte(
        out[i * 4 + c] + w * (src[c][i] / s - own[c][i] / d),
      );
    }
  }
  return out;
}

// The fit is pulled toward the identity map by this much, a colour variance
// in 0..1 units: a drawing flat where the fit reads, its colours spread by a
// level or two of keyer or JPEG noise (variance about 1e-5), keeps its own
// shading and moves by the offset alone, instead of fitting the noise to the
// target's shading and turning it over; one spread by 25 levels (variance
// 0.01) has its 3x3 moved 1 % toward the identity.
const RIDGE = 1e-4;

/**
 * The drawing's colour on the `domain` pixels through one affine colour map,
 * `[r g b 1] · X`, fitted by least squares to the `source` paint on the
 * pixels both it and the drawing paint opaque, its 3x3 held toward the
 * identity by a ridge ({@link RIDGE}); the offset is free.
 */
export function globalTransfer(
  drawing: RgbaImage,
  target: Buffer,
  source: Mask,
  domain: Mask,
): Buffer {
  // The normal equations [A | B], in 0..1 units.
  const m = Array.from({ length: 4 }, () => new Array<number>(7).fill(0));
  const v = [0, 0, 0, 1];
  let n = 0;
  for (let i = 0; i < source.length; i++) {
    if (!source[i] || drawing.rgba[i * 4 + 3] !== 255) continue;
    n++;
    for (let c = 0; c < 3; c++) v[c] = drawing.rgba[i * 4 + c] / 255;
    for (let j = 0; j < 4; j++) {
      for (let k = 0; k < 4; k++) m[j][k] += v[j] * v[k];
      for (let k = 0; k < 3; k++) {
        m[j][4 + k] += (v[j] * target[i * 4 + k]) / 255;
      }
    }
  }
  if (n === 0) {
    throw new AutoRigInputError(
      "colour: global fits its colour map where both the drawing and the target's visible paint are opaque, and they share no pixel: use colour local, or check the registration",
    );
  }
  for (let c = 0; c < 3; c++) {
    m[c][c] += RIDGE * n;
    m[c][4 + c] += RIDGE * n;
  }
  // Gauss-Jordan with partial pivoting; the ridge keeps A positive definite.
  for (let col = 0; col < 4; col++) {
    let pivot = col;
    for (let r = col + 1; r < 4; r++) {
      if (Math.abs(m[r][col]) > Math.abs(m[pivot][col])) pivot = r;
    }
    [m[col], m[pivot]] = [m[pivot], m[col]];
    for (let r = 0; r < 4; r++) {
      if (r === col) continue;
      const f = m[r][col] / m[col][col];
      for (let k = col; k < 7; k++) m[r][k] -= f * m[col][k];
    }
  }
  const x = m.map((row, j) => row.slice(4).map((b) => b / m[j][j]));
  const out = Buffer.from(drawing.rgba);
  for (let i = 0; i < domain.length; i++) {
    if (!domain[i] || out[i * 4 + 3] === 0) continue;
    for (let c = 0; c < 3; c++) v[c] = out[i * 4 + c] / 255;
    for (let k = 0; k < 3; k++) {
      let sum = 0;
      for (let j = 0; j < 4; j++) sum += v[j] * x[j][k];
      out[i * 4 + k] = byte(sum * 255);
    }
  }
  return out;
}
