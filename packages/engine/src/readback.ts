import type { IkiView } from "./view";

/**
 * A pixel counts as drawn above this alpha byte (about 6 %): under it a
 * fringe of antialiasing or a faint wash is not part of the figure.
 */
export const DRAWN_ALPHA = 16;

/** The longer side, in pixels, of the offscreen target a measure draws into. */
export const BOUNDS_RESOLUTION = 1024;

/** The offscreen target for `frame`: the longer side `BOUNDS_RESOLUTION`, the other in proportion. */
export function targetSize(frame: IkiView): { width: number; height: number } {
  const long = Math.max(frame.width, frame.height);
  const side = (units: number): number =>
    Math.max(1, Math.ceil((BOUNDS_RESOLUTION * units) / long));
  return { width: side(frame.width), height: side(frame.height) };
}

/**
 * The box of the pixels drawn in `pixels`, a bottom-up RGBA readback
 * (`readPixels` order) of `frame` fitted into `width` x `height` the way
 * `projectView` fits it, as the view that frames them: each edge on a pixel
 * edge, kept inside `frame`. `undefined` when no pixel's alpha is above `DRAWN_ALPHA`.
 */
export function drawnView(
  pixels: Uint8Array,
  width: number,
  height: number,
  frame: IkiView,
): IkiView | undefined {
  let minCol = width;
  let maxCol = -1;
  let minRow = height;
  let maxRow = -1;
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      if (pixels[(row * width + col) * 4 + 3] <= DRAWN_ALPHA) continue;
      if (col < minCol) minCol = col;
      if (col > maxCol) maxCol = col;
      if (row < minRow) minRow = row;
      if (row > maxRow) maxRow = row;
    }
  }
  if (maxCol < 0) return undefined;
  const fit = Math.min(width / frame.width, height / frame.height);
  // The short side is rounded up, so edge pixels can reach past the frame.
  const left = Math.max(
    frame.x - frame.width / 2,
    frame.x + (minCol - width / 2) / fit,
  );
  const right = Math.min(
    frame.x + frame.width / 2,
    frame.x + (maxCol + 1 - width / 2) / fit,
  );
  const bottom = Math.max(
    frame.y - frame.height / 2,
    frame.y + (minRow - height / 2) / fit,
  );
  const top = Math.min(
    frame.y + frame.height / 2,
    frame.y + (maxRow + 1 - height / 2) / fit,
  );
  return {
    x: (left + right) / 2,
    y: (bottom + top) / 2,
    width: right - left,
    height: top - bottom,
  };
}

/**
 * The highest index of an `n` x 1 RGBA readback whose alpha byte is above
 * `DRAWN_ALPHA`: the topmost part when pixel `i` holds part `i`. `undefined`
 * when none is.
 */
export function topmostDrawn(pixels: Uint8Array): number | undefined {
  for (let i = pixels.length / 4 - 1; i >= 0; i--) {
    if (pixels[i * 4 + 3] > DRAWN_ALPHA) return i;
  }
  return undefined;
}
