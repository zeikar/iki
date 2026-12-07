import { afterAll, describe, expect, it } from "vitest";
import path from "node:path";
import sharp from "sharp";
import { readPictureOnCanvas, type CanvasSize } from "../src/illustration";
import {
  careMasks,
  chromaKey,
  readGeneratedDrawing,
  registerDrawing,
  warpDrawing,
  type CanvasLayer,
  type ChromaKey,
  type RgbaImage,
} from "../src/merge-generated";
import { removeCutDirs, tmpDir, W } from "./helpers/illustration-cut";
import { KEY_GREEN, SKIN, WHITE } from "./helpers/parts";

afterAll(removeCutDirs);

type RGB = [number, number, number];
const MAGENTA: RGB = [255, 0, 255];
const HAIR: RGB = [90, 60, 50];

/** An opaque RGB PNG, each pixel's colour from `paint`. */
async function writeDrawing(
  file: string,
  width: number,
  height: number,
  paint: (x: number, y: number) => RGB,
): Promise<string> {
  const buf = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      buf.set(paint(x, y), (y * width + x) * 3);
    }
  }
  await sharp(buf, { raw: { width, height, channels: 3 } })
    .png()
    .toFile(file);
  return file;
}

function pixel(rgba: Buffer, i: number): number[] {
  return [...rgba.subarray(i * 4, i * 4 + 4)];
}

describe("chromaKey", () => {
  it("clears a green backdrop on key.py's ramp and despills the edge", () => {
    // prettier-ignore
    const rgba = Buffer.from([
      ...KEY_GREEN, 255,
      ...SKIN, 255,
      100, 155, 100, 255, // greenness 55: half way down the ramp
      100, 110, 100, 255, // greenness 10: opaque, tint held to 8
      100, 125, 100, 255, // greenness 25: just past opaque
    ]);
    const out = chromaKey(rgba, "green");
    expect(pixel(out, 0)[3]).toBe(0);
    expect(pixel(out, 1)).toEqual([...SKIN, 255]);
    expect(pixel(out, 2)).toEqual([100, 113, 100, 127]);
    expect(pixel(out, 3)).toEqual([100, 108, 100, 255]);
    expect(pixel(out, 4)).toEqual([100, 106, 100, 236]);
  });

  it("clears a magenta backdrop and pulls red and blue down on the edge", () => {
    // prettier-ignore
    const rgba = Buffer.from([
      ...MAGENTA, 255,
      ...HAIR, 255,
      150, 100, 155, 255, // magenta-ness 50
      105, 100, 108, 255, // magenta-ness 5: opaque
    ]);
    const out = chromaKey(rgba, "magenta");
    expect(pixel(out, 0)[3]).toBe(0);
    expect(pixel(out, 1)).toEqual([...HAIR, 255]);
    expect(pixel(out, 2)).toEqual([112, 100, 112, 145]);
    expect(pixel(out, 3)).toEqual([105, 100, 105, 255]);
  });
});

describe("readGeneratedDrawing", () => {
  const canvas: CanvasSize = { width: W, height: 1400 };

  /** A bust on `back`: head and shoulders, the body running off the bottom
   *  edge, hair touching the left edge. */
  const bust =
    (back: RGB, w: number, h: number) =>
    (x: number, y: number): RGB => {
      if (y > h * 0.7) return SKIN;
      if (x < w * 0.3 && y > h * 0.2 && y < h * 0.45) return HAIR;
      if ((x - w / 2) ** 2 + (y - h * 0.35) ** 2 < (w * 0.2) ** 2) return SKIN;
      return back;
    };

  it("refuses a key that is no backdrop before reading the file", async () => {
    await expect(
      readGeneratedDrawing(
        path.join(tmpDir(), "none.png"),
        "blue" as ChromaKey,
        W,
      ),
    ).rejects.toThrow(/^key must be green or magenta, not "blue"/);
  });

  it("refuses a drawing whose backdrop is not the key colour, naming the key and the redraw", async () => {
    const dir = tmpDir();
    const white = await writeDrawing(
      path.join(dir, "white.png"),
      220,
      280,
      bust(WHITE, 220, 280),
    );
    await expect(readGeneratedDrawing(white, "green", W)).rejects.toThrow(
      /^generatedPath: the drawing's backdrop is not green: 0% .* redraw it on one flat green #00FF00 backdrop/,
    );
    const onMagenta = await writeDrawing(
      path.join(dir, "magenta.png"),
      220,
      280,
      bust(MAGENTA, 220, 280),
    );
    await expect(readGeneratedDrawing(onMagenta, "green", W)).rejects.toThrow(
      /^generatedPath: .*not green/,
    );
  });

  it("names generatedPath when the picture cannot be read", async () => {
    await expect(
      readGeneratedDrawing(path.join(tmpDir(), "none.png"), "green", W),
    ).rejects.toThrow(/^generatedPath: /);
  });

  it("accepts a bust cut off by its bottom edge with hair touching a side", async () => {
    const file = await writeDrawing(
      path.join(tmpDir(), "bust.png"),
      220,
      280,
      bust(MAGENTA, 220, 280),
    );
    const drawing = await readGeneratedDrawing(file, "magenta", W);
    expect([drawing.width, drawing.height]).toEqual([W, 1400]);
    // The corner is keyed clear, the face and the bottom row stay opaque.
    expect(pixel(drawing.rgba, 0)[3]).toBe(0);
    expect(pixel(drawing.rgba, 500 * W + 550)[3]).toBe(255);
    expect(pixel(drawing.rgba, 1399 * W + 550)[3]).toBe(255);
  });

  /** The keyed drawing laid on the canvas unregistered: its first rows as
   *  keyed (a clear pixel's colour zeroed), the rows past it clear. */
  function expectLaidTopAligned(laid: RgbaImage, keyed: Buffer) {
    const want = Buffer.alloc(laid.rgba.length);
    keyed.copy(want, 0, 0, Math.min(keyed.length, want.length));
    for (let i = 0; i < want.length; i += 4) {
      if (want[i + 3] === 0) want.fill(0, i, i + 4);
    }
    expect(laid.rgba.equals(want)).toBe(true);
  }

  it("keeps the rows of a drawing taller than the layers, and lays the top ones on the canvas", async () => {
    // W x 1600 at the canvas width.
    const file = await writeDrawing(
      path.join(tmpDir(), "tall.png"),
      220,
      320,
      bust(KEY_GREEN, 220, 320),
    );
    const keyed = chromaKey((await readPictureOnCanvas(file)).rgba, "green");
    const drawing = await readGeneratedDrawing(file, "green", W);
    expect(drawing.height).toBe(1600);
    expect(drawing.rgba.equals(keyed)).toBe(true);
    // Registered with the canvas's centre at 700, not the drawing's 800.
    const laid = warpDrawing(drawing, canvas, { scale: 1, dx: 0, dy: 0 });
    expect([laid.height, laid.rows]).toEqual([1400, 1400]);
    expectLaidTopAligned(laid, keyed);
  });

  it("lays a drawing shorter than the layers with clear rows past its bottom edge", async () => {
    // W x 1200 at the canvas width.
    const file = await writeDrawing(
      path.join(tmpDir(), "short.png"),
      220,
      240,
      bust(KEY_GREEN, 220, 240),
    );
    const keyed = chromaKey((await readPictureOnCanvas(file)).rgba, "green");
    const drawing = await readGeneratedDrawing(file, "green", W);
    expect(drawing.height).toBe(1200);
    const laid = warpDrawing(drawing, canvas, { scale: 1, dx: 0, dy: 0 });
    // The rows past the drawing hold no paint, and are reported unknown.
    expect([laid.height, laid.rows]).toEqual([1400, 1200]);
    expectLaidTopAligned(laid, keyed);
  });

  it("refuses layers not as wide as the cut's canvas", async () => {
    const file = await writeDrawing(
      path.join(tmpDir(), "bust.png"),
      220,
      280,
      bust(KEY_GREEN, 220, 280),
    );
    await expect(readGeneratedDrawing(file, "green", 1000)).rejects.toThrow(
      /^layers are 1000 px wide, .* merge into the cut's own layers, 1100 px wide/,
    );
  });
});

/** A full-canvas layer, opaque where `on`. */
function layer(
  id: string,
  size: CanvasSize,
  on: (x: number, y: number) => boolean,
  alpha = 255,
): CanvasLayer {
  const rgba = Buffer.alloc(size.width * size.height * 4);
  for (let y = 0; y < size.height; y++) {
    for (let x = 0; x < size.width; x++) {
      if (on(x, y)) rgba[(y * size.width + x) * 4 + 3] = alpha;
    }
  }
  return { id, rgba };
}

/** A drawing, opaque where `on`. */
function drawn(
  size: CanvasSize,
  on: (x: number, y: number) => boolean,
): RgbaImage {
  return { ...size, rgba: layer("drawing", size, on).rgba };
}

describe("careMasks", () => {
  const size = { width: 4, height: 1 };
  it("matches the union of fitTo where no other layer has alpha over 127", () => {
    const layers = [
      layer("body", size, (x) => x === 0),
      layer("hair_back", size, (x) => x === 1),
      layer("hair_front", size, (x) => x === 1 || x === 2, 128),
      layer("face", size, (x) => x === 3, 127),
    ];
    const { silhouette, care } = careMasks(size, layers, ["body", "hair_back"]);
    expect([...silhouette]).toEqual([1, 1, 0, 0]);
    expect([...care]).toEqual([1, 0, 0, 1]);
  });

  it("refuses a fitTo id that is no layer of the set", () => {
    expect(() =>
      careMasks(size, [layer("body", size, () => true)], ["body", "tail"]),
    ).toThrow(/^fitTo\[1\] "tail" is no layer of the set/);
  });
});

describe("registerDrawing", () => {
  const canvas: CanvasSize = { width: W, height: 1400 };
  const c = [canvas.width / 2, canvas.height / 2];
  // A head, a body and a lock off to one side: no symmetry a wrong scale or
  // shift could fit as well.
  const shape = (x: number, y: number) =>
    ((x - 520) / 230) ** 2 + ((y - 480) / 270) ** 2 < 1 ||
    (x >= 320 && x < 820 && y >= 700 && y < 1150) ||
    (x >= 760 && x < 880 && y >= 300 && y < 560);
  /** `on` as a drawing registered by (scale, dx, dy) lands on the canvas:
   *  each pixel centre read back through the registration onto the nearest
   *  drawn pixel, where a bilinear read of the drawing crosses half. */
  const landed =
    (
      on: (x: number, y: number) => boolean,
      scale: number,
      dx: number,
      dy: number,
    ) =>
    (x: number, y: number) =>
      on(
        Math.round(c[0] + (x + 0.5 - dx - c[0]) / scale - 0.5),
        Math.round(c[1] + (y + 0.5 - dy - c[1]) / scale - 0.5),
      );
  const drawing = drawn(canvas, shape);
  // The target's right half is hidden by the hair, and the cut made up a
  // block of fill there that matches nothing.
  const hair = layer("hair_front", canvas, (x) => x >= 560);
  const truth = landed(shape, 0.98, 8, -4);
  const target = layer("body", canvas, (x, y) =>
    x < 560 ? truth(x, y) : y >= 200 && y < 1300 && x < 1000,
  );
  const { silhouette, care } = careMasks(canvas, [target, hair], ["body"]);

  it("finds a scale and shift within 0.005 and 1 px, counting only uncovered pixels", () => {
    const fit = registerDrawing(drawing, canvas, silhouette, care);
    expect(Math.abs(fit.scale - 0.98)).toBeLessThanOrEqual(0.005);
    expect(Math.abs(fit.dx - 8)).toBeLessThanOrEqual(1);
    expect(Math.abs(fit.dy + 4)).toBeLessThanOrEqual(1);
    // Every fine candidate is scored over the rows they all read the drawing
    // in: at scale 0.97 the drawing's last row lands on canvas row 1378, and
    // shifted by the least dy, -8, on row 1370.
    expect(fit.care).toBe(560 * 1371);
    // Only pixel rounding along the edges disagrees.
    expect(fit.mismatch).toBeLessThan(200);
  });

  it("leaves out the rows past a drawing's bottom edge, where a body runs off it", () => {
    // The body runs off the drawing's bottom edge and on to the canvas's.
    const bust = (x: number, y: number) =>
      ((x - 520) / 230) ** 2 + ((y - 480) / 270) ** 2 < 1 ||
      (x >= 200 && x < 900 && y >= 700) ||
      (x >= 760 && x < 880 && y >= 300 && y < 560);
    const short = drawn({ width: W, height: 1360 }, bust);
    const body = layer("body", canvas, landed(bust, 0.97, 0, -10));
    const all = careMasks(canvas, [body], ["body"]);
    const fit = registerDrawing(short, canvas, all.silhouette, all.care);
    expect(Math.abs(fit.scale - 0.97)).toBeLessThanOrEqual(0.005);
    expect(Math.abs(fit.dx)).toBeLessThanOrEqual(1);
    expect(Math.abs(fit.dy + 10)).toBeLessThanOrEqual(1);
    // Scored over the rows every fine candidate reads the drawing in, which
    // end above the truth's own last row, 1329.
    expect(fit.care).toBeLessThan(W * 1330);
    // No worse than the truth, whose edges a bilinear read draws a pixel
    // apart from the nearest drawn pixel here and there.
    const truth = registerDrawing(short, canvas, all.silhouette, all.care, {
      scale: 0.97,
      dx: 0,
      dy: -10,
    });
    expect(fit.mismatch).toBeLessThanOrEqual(truth.mismatch);
  });

  it("does not lift a drawing's bottom edge off rows it disagrees in", () => {
    // Both bodies run off the bottom, the cut's with a gap the drawing's has
    // not: 20 px of disagreement in every row, whatever the shift up. Lifting
    // the drawing's bottom edge would drop the last rows and theirs, but
    // every candidate is scored over the same rows.
    const masks = careMasks(
      canvas,
      [
        layer("body", canvas, (x, y) => y >= 700 && (x < 540 || x >= 560)),
        layer("hair_back", canvas, (_, y) => y < 1300),
      ],
      ["body"],
    );
    const fit = registerDrawing(
      drawn(canvas, (_, y) => y >= 700),
      canvas,
      masks.silhouette,
      masks.care,
    );
    expect(fit).toMatchObject({ scale: 1, dx: 0, dy: 0 });
  });

  it("keeps a drawing already in place where other placements fit as well", () => {
    const disc = (r: number) => (x: number, y: number) =>
      (x - 550) ** 2 + (y - 650) ** 2 < r ** 2;
    // Hair covers all but the disc's middle, which every candidate covers
    // whole: they all tie at no mismatch.
    const masks = careMasks(
      canvas,
      [
        layer("body", canvas, disc(300)),
        layer("hair_front", canvas, (x, y) => !disc(200)(x, y)),
      ],
      ["body"],
    );
    const fit = registerDrawing(
      drawn(canvas, disc(300)),
      canvas,
      masks.silhouette,
      masks.care,
    );
    expect(fit).toMatchObject({ scale: 1, dx: 0, dy: 0, mismatch: 0 });
  });

  it("refuses to search when no fitTo paint is left uncovered", () => {
    const masks = careMasks(
      canvas,
      [target, layer("hair_front", canvas, () => true)],
      ["body"],
    );
    expect(() =>
      registerDrawing(drawing, canvas, masks.silhouette, masks.care),
    ).toThrow(/^fitTo: no paint of the fitTo layers is left uncovered/);
  });

  it("scores a given registration without searching", () => {
    const fit = registerDrawing(drawing, canvas, silhouette, care, {
      scale: 1,
      dx: 0,
      dy: 0,
    });
    expect([fit.scale, fit.dx, fit.dy]).toEqual([1, 0, 0]);
    expect(fit.mismatch).toBeGreaterThan(2000);
    expect(fit.care).toBe(560 * 1400);
  });

  it("validates a given registration", () => {
    for (const [reg, msg] of [
      [{ scale: 0, dx: 0, dy: 0 }, /^registration\.scale must be/],
      [{ scale: -1, dx: 0, dy: 0 }, /^registration\.scale must be/],
      [{ scale: NaN, dx: 0, dy: 0 }, /^registration\.scale must be/],
      [{ scale: 1, dx: Infinity, dy: 0 }, /^registration\.dx must be/],
      [{ scale: 1, dx: 0, dy: NaN }, /^registration\.dy must be/],
    ] as const) {
      expect(() =>
        registerDrawing(drawing, canvas, silhouette, care, reg),
      ).toThrow(msg);
    }
  });

  it("finds the registration a drawing was warped by", () => {
    const reg = { scale: 1.02, dx: -6, dy: 5 };
    const warped = warpDrawing(drawing, canvas, reg);
    const masks = careMasks(
      canvas,
      [{ id: "body", rgba: warped.rgba }],
      ["body"],
    );
    const fit = registerDrawing(drawing, canvas, masks.silhouette, masks.care);
    expect([fit.scale, fit.dx, fit.dy]).toEqual([1.02, -6, 5]);
    expect(fit.mismatch).toBeLessThanOrEqual(10);
  });
});

describe("warpDrawing", () => {
  it("leaves the drawing as it is at rest and moves it by a shift", () => {
    const size = { width: 40, height: 30 };
    const rgba = Buffer.alloc(size.width * size.height * 4);
    const i = (10 * size.width + 12) * 4;
    rgba.set([200, 100, 50, 255], i);
    const drawing = { ...size, rgba };
    const rest = { scale: 1, dx: 0, dy: 0 };
    expect(warpDrawing(drawing, size, rest).rgba).toEqual(rgba);
    const moved = warpDrawing(drawing, size, { scale: 1, dx: 3, dy: -2 }).rgba;
    expect(pixel(moved, 8 * size.width + 15)).toEqual([200, 100, 50, 255]);
    expect(pixel(moved, 10 * size.width + 12)[3]).toBe(0);
  });
});
