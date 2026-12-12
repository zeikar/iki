import { describe, expect, it } from "vitest";
import { drawnView, targetSize, topmostDrawn } from "../src/readback";

/** An RGBA readback of `width` x `height` with alpha `alpha` at each listed (col, row from the bottom). */
function readback(
  width: number,
  height: number,
  drawn: [number, number, number?][] = [],
): Uint8Array {
  const pixels = new Uint8Array(width * height * 4);
  for (const [col, row, alpha = 255] of drawn) {
    pixels[(row * width + col) * 4 + 3] = alpha;
  }
  return pixels;
}

describe("targetSize", () => {
  it("fits the longer side to 1024 and rounds the other up", () => {
    expect(targetSize({ x: 0, y: 0, width: 1086, height: 3414 })).toEqual({
      width: 326,
      height: 1024,
    });
    expect(targetSize({ x: 0, y: 0, width: 3414, height: 1086 })).toEqual({
      width: 1024,
      height: 326,
    });
  });

  it("keeps a sliver at least one pixel", () => {
    expect(targetSize({ x: 0, y: 0, width: 0.01, height: 5000 })).toEqual({
      width: 1,
      height: 1024,
    });
  });
});

describe("drawnView", () => {
  const frame = { x: 10, y: -20, width: 100, height: 100 };

  it("is undefined for an empty readback", () => {
    expect(drawnView(readback(10, 10), 10, 10, frame)).toBeUndefined();
  });

  it("a full readback returns the frame", () => {
    const all = new Uint8Array(10 * 10 * 4).fill(255);
    expect(drawnView(all, 10, 10, frame)).toEqual(frame);
  });

  it("a full readback of a frame whose short side does not divide evenly is exactly the frame", () => {
    // 1000 x 333 gets a 1024 x 342 target, whose last row reaches past it.
    const odd = { x: 5, y: -7, width: 1000, height: 333 };
    const { width, height } = targetSize(odd);
    const all = new Uint8Array(width * height * 4).fill(255);
    expect(drawnView(all, width, height, odd)).toEqual(odd);
  });

  it("one pixel is a one-pixel box, +y up from the bottom row", () => {
    // Column 7, row 1 from the bottom: 10 units a pixel, so x 10 + 20..30,
    // y -20 - 40..-30 (the frame's bottom is -70).
    expect(drawnView(readback(10, 10, [[7, 1]]), 10, 10, frame)).toEqual({
      x: 35,
      y: -55,
      width: 10,
      height: 10,
    });
  });

  it("counts alpha 17 and not 16", () => {
    expect(
      drawnView(readback(4, 4, [[1, 1, 16]]), 4, 4, frame),
    ).toBeUndefined();
    expect(drawnView(readback(4, 4, [[1, 1, 17]]), 4, 4, frame)).toBeDefined();
  });

  it("fits a frame whose aspect differs from the target's, centred", () => {
    // 100 x 40 into 10 x 10: 0.1 pixel a unit, the frame fills the width and
    // sits in the middle four rows (3..6 from the bottom).
    const wide = { x: 0, y: 0, width: 100, height: 40 };
    const drawn: [number, number][] = [];
    for (let col = 0; col < 10; col++) {
      for (let row = 3; row < 7; row++) drawn.push([col, row]);
    }
    expect(drawnView(readback(10, 10, drawn), 10, 10, wide)).toEqual(wide);
  });
});

describe("topmostDrawn", () => {
  /** An n x 1 readback with these alphas. */
  const strip = (...alphas: number[]): Uint8Array => {
    const pixels = new Uint8Array(alphas.length * 4);
    alphas.forEach((alpha, i) => (pixels[i * 4 + 3] = alpha));
    return pixels;
  };

  it("is the last drawn of several", () => {
    expect(topmostDrawn(strip(255, 0, 200, 0))).toBe(2);
    expect(topmostDrawn(strip(255, 255, 255))).toBe(2);
  });

  it("skips a faint one above", () => {
    expect(topmostDrawn(strip(255, 17, 16))).toBe(1);
  });

  it("counts alpha 17 and not 16", () => {
    expect(topmostDrawn(strip(16))).toBeUndefined();
    expect(topmostDrawn(strip(17))).toBe(0);
  });

  it("is undefined when nothing is drawn", () => {
    expect(topmostDrawn(strip(0, 0, 0))).toBeUndefined();
    expect(topmostDrawn(strip())).toBeUndefined();
  });
});
