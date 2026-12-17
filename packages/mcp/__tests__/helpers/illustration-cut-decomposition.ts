/** What the decomposed cut's tests share. */

import sharp from "sharp";
import {
  characterLandmarks,
  DECOMPOSITION_HOLE,
  PINK_ON_PEACH,
  writeDecomposition,
  type DecompositionOptions,
} from "./illustration-character";
import { cut, tmpDir, W } from "./illustration-cut";

export const colours = PINK_ON_PEACH;
export const DECOMPOSITION_CHECKS = [
  "decomposition.registration",
  "decomposition.coverage",
  "decomposition.hair_back.hole",
  "decomposition.hair_back.below",
  "decomposition.face.features",
];
export const N = W * W;
/** Behind the head, under the face and the bangs: where the back hair's
 *  layer has its hole and the sliver has nothing, less the few px of soft
 *  edge the scaling to the canvas leaves round a hole. */
const { cx, cy, rx, ry } = DECOMPOSITION_HOLE;
export const inHole = (x: number, y: number) =>
  ((x - cx) / (rx - 4)) ** 2 + ((y - cy) / (ry - 4)) ** 2 <= 1;

/** The decomposed cut of the picture, and the layers it was given. */
export async function decomposed(
  imagePath: string,
  options: DecompositionOptions = {},
  landmarks: Record<string, any> = characterLandmarks(),
) {
  const input = await writeDecomposition(tmpDir(), colours, options);
  return { input, r: await cut(imagePath, landmarks, input) };
}

/** A written layer as raw RGBA. */
export const raw = (file: string) => sharp(file).ensureAlpha().raw().toBuffer();

/** The stack's topmost painted pixel at i, or null. */
export function topmost(stack: Buffer[], i: number): number[] | null {
  for (let k = stack.length - 1; k >= 0; k--) {
    if (stack[k][i * 4 + 3] > 0)
      return [...stack[k].subarray(i * 4, i * 4 + 4)];
  }
  return null;
}
