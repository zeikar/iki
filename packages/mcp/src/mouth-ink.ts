/**
 * The drawn mouth's corner ink on a lip set shut on its line
 * (`auto_rig_from_layers` `closedMouth.inkPath`). Painted on `lip_upper`'s
 * atlas crop once the rig is built, never into its layer file: most of the
 * texels that land on the ink are clear in the layer (153 of 201 on mint's
 * probe), and painting them in the file would change the column runs the
 * opening, and so the landing, is read from.
 */

import sharp from "sharp";
import {
  mouthRestLanding,
  type ClosedMouth,
  type LayerInput,
} from "@ikijs/editor";
import type { AtlasCrop, DecodedPng } from "./node-images";

/** What the ink painted: `painted` texels of `lip_upper`'s crop, landing on
 *  `covered` of the ink's `inkPixels` (its pixels over alpha 128). */
export interface MouthInkReport {
  painted: number;
  covered: number;
  inkPixels: number;
}

/** An ink pixel the texels take: over half opaque. */
const INK_ALPHA = 128;

/** The ink's pixels over alpha 128, the ones a texel can take. */
export function inkPixelCount(rgba: Buffer): number {
  let n = 0;
  for (let p = 3; p < rgba.length; p += 4) if (rgba[p] > INK_ALPHA) n++;
  return n;
}

/**
 * Paint `crop` (raw RGBA over the canvas box `x`, `y`, `w`, `h`, `scale`
 * texels to a canvas px, 1 by default) in place: every texel, inked or clear,
 * whose rest landing is an ink pixel over alpha 128 takes that pixel's colour,
 * opaque. A texel at canvas pixel `(col, row)`, fractional past one texel to a
 * px, lands at its centre `(col + 0.5, row + 0.5)` moved by `shift(col, row)`,
 * which is model `[dx, dy]` (+y up, so the landing's canvas y is
 * `row + 0.5 - dy`), and the ink pixel it lands on is the one containing that
 * point. `shift` must answer for every texel's centre.
 */
export function paintInk(
  crop: {
    rgba: Buffer;
    x: number;
    y: number;
    w: number;
    h: number;
    scale?: number;
  },
  ink: { rgba: Buffer; width: number; height: number },
  shift: (col: number, row: number) => [number, number] | undefined,
): MouthInkReport {
  const covered = new Set<number>();
  let painted = 0;
  const k = crop.scale ?? 1;
  for (let j = 0; j < k * crop.h; j++) {
    for (let i = 0; i < k * crop.w; i++) {
      const col = crop.x + (i + 0.5) / k - 0.5;
      const row = crop.y + (j + 0.5) / k - 0.5;
      const d = shift(col, row);
      if (d === undefined) {
        throw new Error(
          `mouth ink: no rest shift at canvas pixel (${col}, ${row}), inside the crop`,
        );
      }
      const x = Math.floor(col + 0.5 + d[0]);
      const y = Math.floor(row + 0.5 - d[1]);
      if (x < 0 || x >= ink.width || y < 0 || y >= ink.height) continue;
      const at = (y * ink.width + x) * 4;
      if (ink.rgba[at + 3] <= INK_ALPHA) continue;
      const o = (j * k * crop.w + i) * 4;
      ink.rgba.copy(crop.rgba, o, at, at + 3);
      crop.rgba[o + 3] = 255;
      painted++;
      covered.add(y * ink.width + x);
    }
  }
  return {
    painted,
    covered: covered.size,
    inkPixels: inkPixelCount(ink.rgba),
  };
}

/**
 * `lip_upper`'s crop with the ink painted on, landed by the rig's own field
 * at MouthOpen 0 (`mouthRestLanding` with the `closedMouth` the rig was built
 * with), the frame `closedLips` previews it in. `byRole` must be the layers
 * as the rig measured them, and `bbox` `lip_upper`'s crop box.
 */
export async function paintMouthInk(
  crop: AtlasCrop,
  bbox: { x: number; y: number; w: number; h: number },
  ink: DecodedPng,
  byRole: Map<string, LayerInput>,
  closedMouth: ClosedMouth,
): Promise<{ crop: AtlasCrop; report: MouthInkReport }> {
  const field = mouthRestLanding(byRole, closedMouth);
  const rgba = await sharp(crop.buffer).ensureAlpha().raw().toBuffer();
  const report = paintInk(
    { rgba, ...bbox, scale: crop.width / bbox.w },
    ink,
    (col, row) => field("lip_upper", col, row),
  );
  const buffer = await sharp(rgba, {
    raw: { width: crop.width, height: crop.height, channels: 4 },
  })
    .png()
    .toBuffer();
  return { crop: { ...crop, buffer }, report };
}
