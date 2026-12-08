import { afterAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { parseLayerRoles } from "@ikijs/editor";
import { readPictureOnCanvas, type CanvasSize } from "../src/illustration";
import { MAX_LANDMARK_BODY_ONLY, MAX_LANDMARK_POINTS } from "../src/limits";
import {
  careMasks,
  chromaKey,
  coveredMask,
  drawOrder,
  formatMergeReport,
  mergeGeneratedLayer,
  mergeLayer,
  MIN_PAINT_CORRELATION,
  MIN_PAINT_SHARE,
  ownOcclusion,
  NOT_DRAWN_AT_REST,
  readGeneratedDrawing,
  regionMask,
  registerDrawing,
  visiblePaint,
  warpDrawing,
  type CanvasLayer,
  type ChromaKey,
  type MergeGeneratedInput,
  type MergeGeneratedResult,
  type MergeMode,
  type RgbaImage,
} from "../src/merge-generated";
import { globalTransfer, localTransfer } from "../src/merge-colour";
import { MAX_COLOUR_RADIUS } from "../src/limits";
import { outDir, removeCutDirs, tmpDir, W } from "./helpers/illustration-cut";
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
    expect(laid.height).toBe(1400);
    expect(laid.known.every((k) => k === 1)).toBe(true);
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
    expect(laid.height).toBe(1400);
    expect(laid.known.subarray(0, 1200 * W).every((k) => k === 1)).toBe(true);
    expect(laid.known.subarray(1200 * W).every((k) => k === 0)).toBe(true);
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
    const { silhouette, care } = careMasks(
      size,
      layers,
      ["hair_back", "body", "face", "hair_front"],
      ["body", "hair_back"],
    );
    expect([...silhouette]).toEqual([1, 1, 0, 0]);
    expect([...care]).toEqual([1, 0, 0, 1]);
  });

  it("returns the luma of the topmost fitTo paint, whatever order the layers come in", () => {
    const grey = (id: string, x: number, v: number): CanvasLayer => {
      const l = layer(id, size, (px) => px === x || px === 2);
      for (let i = 0; i < size.width; i++) l.rgba.fill(v, i * 4, i * 4 + 3);
      return l;
    };
    // hair_front is drawn after hair_back: its paint is the one that shows
    // where both paint (x 2).
    const { silhouette, care, paint } = careMasks(
      size,
      [grey("hair_front", 1, 200), grey("hair_back", 0, 50)],
      ["hair_back", "hair_front"],
      ["hair_back", "hair_front"],
    );
    expect([...silhouette]).toEqual([1, 1, 1, 0]);
    expect([...care]).toEqual([1, 1, 1, 1]);
    expect([...paint].map(Math.round)).toEqual([50, 200, 200, 0]);
  });

  it("counts the pixels a layer under the fitTo layers or one not drawn at rest paints", () => {
    const layers = [
      layer("hair_back", size, (x) => x === 0),
      layer("body", size, (x) => x === 1),
      layer("mouth_open", size, (x) => x === 2),
      layer("face", size, (x) => x === 3),
    ];
    const { silhouette, care } = careMasks(
      size,
      layers,
      ["hair_back", "body", "face", "mouth_open"],
      ["body"],
    );
    expect([...silhouette]).toEqual([0, 1, 0, 0]);
    expect([...care]).toEqual([1, 1, 1, 0]);
  });

  it("hides only behind layers drawn after the lowest fitTo layer, in the rig's draw order", () => {
    // Twin's hair: tail_R right after hair_back, then the body and the face,
    // then hair_front. fitTo names hair_front first, but its lowest layer is
    // tail_R: the body and the face between hide, hair_back under does not.
    const wide = { width: 6, height: 1 };
    const hair = [
      layer("hair_back", wide, (x) => x === 0),
      layer("tail_R", wide, (x) => x === 1),
      layer("body", wide, (x) => x === 2),
      layer("face", wide, (x) => x === 3),
      layer("hair_front", wide, (x) => x === 4),
    ];
    const twin = careMasks(
      wide,
      hair,
      drawOrder(
        ["hair_back", "body", "face", "hair_front"],
        [{ id: "tail_R", after: "hair_back" }],
      ),
      ["hair_front", "tail_R"],
    );
    expect([...twin.silhouette]).toEqual([0, 1, 0, 0, 1, 0]);
    expect([...twin.care]).toEqual([1, 1, 0, 0, 1, 1]);
    // Mint's body: a part after the body hides it, hair_back under does not.
    const parts = [
      layer("hair_back", size, (x) => x === 0),
      layer("body", size, (x) => x === 1),
      layer("tips_R", size, (x) => x === 2),
      layer("face", size, (x) => x === 3),
    ];
    const mint = careMasks(
      size,
      parts,
      drawOrder(
        ["hair_back", "body", "face"],
        [{ id: "tips_R", after: "body" }],
      ),
      ["body"],
    );
    expect([...mint.silhouette]).toEqual([0, 1, 0, 0]);
    expect([...mint.care]).toEqual([1, 1, 0, 0]);
  });

  it("counts fitTo paint that shows over a layer between the fitTo layers: bangs over the face", () => {
    // fitTo hair_back + hair_front, the face drawn between them: at 1 the
    // bangs lie over the face and show, at 2 the face hides where no fitTo
    // layer paints.
    const layers = [
      layer("hair_back", size, (x) => x === 0 || x === 1),
      layer("face", size, (x) => x === 1 || x === 2),
      layer("hair_front", size, (x) => x === 1 || x === 3),
    ];
    const { silhouette, care } = careMasks(
      size,
      layers,
      ["hair_back", "face", "hair_front"],
      ["hair_back", "hair_front"],
    );
    expect([...silhouette]).toEqual([1, 1, 0, 1]);
    expect([...care]).toEqual([1, 1, 0, 1]);
  });

  it("refuses a fitTo id that is no layer of the set", () => {
    expect(() =>
      careMasks(
        size,
        [layer("body", size, () => true)],
        ["body"],
        ["body", "tail"],
      ),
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
  const { silhouette, care } = careMasks(
    canvas,
    [target, hair],
    ["body", "hair_front"],
    ["body"],
  );

  it("finds a scale and shift within 0.005 and 1 px, counting only uncovered pixels", () => {
    const fit = registerDrawing(drawing, canvas, silhouette, care);
    expect(Math.abs(fit.scale - 0.98)).toBeLessThanOrEqual(0.005);
    expect(Math.abs(fit.dx - 8)).toBeLessThanOrEqual(1);
    expect(Math.abs(fit.dy + 4)).toBeLessThanOrEqual(1);
    // Every fine candidate is scored over the pixels they all read the
    // drawing at: at scale 0.97 its last row lands on canvas row 1378, and
    // shifted by the least dy, -8, on row 1370; its first row on row 21, by
    // the most dy, 0, there too; its first column on column 17, by the most
    // dx, 12, on column 29. The hair covers from column 560.
    expect(fit.care).toBe((560 - 29) * (1371 - 21));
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
    const all = careMasks(canvas, [body], ["body"], ["body"]);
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

  it("finds a body running off both sides and the bottom, scaled down and shifted", () => {
    // The cut's body runs to the canvas's sides and bottom, past the edges
    // of the drawing registered onto it, where the drawing is unknown.
    const bust = (x: number, y: number) =>
      ((x - 550) / 220) ** 2 + ((y - 500) / 280) ** 2 < 1 ||
      y >= 820 ||
      (x >= 760 && x < 880 && y >= 300 && y < 560);
    for (const [scale, dx, dy] of [
      [0.97, 0, 0],
      [0.98, 6, -5],
    ]) {
      const body = layer("body", canvas, landed(bust, scale, dx, dy));
      const m = careMasks(canvas, [body], ["body"], ["body"]);
      const fit = registerDrawing(
        drawn(canvas, bust),
        canvas,
        m.silhouette,
        m.care,
      );
      expect(Math.abs(fit.scale - scale)).toBeLessThanOrEqual(0.005);
      expect(Math.abs(fit.dx - dx)).toBeLessThanOrEqual(1);
      expect(Math.abs(fit.dy - dy)).toBeLessThanOrEqual(1);
    }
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
        layer("hair_front", canvas, (_, y) => y < 1300),
      ],
      ["body", "hair_front"],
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
      ["body", "hair_front"],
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
      ["body", "hair_front"],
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
    expect([fit.scale, fit.dx, fit.dy, fit.searched]).toEqual([1, 0, 0, false]);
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
      ["body"],
    );
    const fit = registerDrawing(drawing, canvas, masks.silhouette, masks.care);
    expect([fit.scale, fit.dx, fit.dy, fit.searched]).toEqual([
      1.02,
      -6,
      5,
      true,
    ]);
    expect(fit.mismatch).toBeLessThanOrEqual(10);
  });

  it("finds a body over hair_back exactly, its outline running along the hair", () => {
    // The hair is drawn under the body over the whole canvas: where it shows,
    // the drawing of the body is clear, so the body's whole outline counts.
    const reg = { scale: 1.02, dx: -6, dy: 5 };
    const warped = warpDrawing(drawing, canvas, reg);
    const masks = careMasks(
      canvas,
      [
        layer("hair_back", canvas, () => true),
        { id: "body", rgba: warped.rgba },
      ],
      ["hair_back", "body"],
      ["body"],
    );
    const fit = registerDrawing(drawing, canvas, masks.silhouette, masks.care);
    expect([fit.scale, fit.dx, fit.dy]).toEqual([1.02, -6, 5]);
    expect(fit.mismatch).toBeLessThanOrEqual(10);
  });

  it("stops on the edge of its range when the drawing is shifted past it", () => {
    const warped = warpDrawing(drawing, canvas, { scale: 1, dx: 40, dy: 0 });
    const masks = careMasks(
      canvas,
      [{ id: "body", rgba: warped.rgba }],
      ["body"],
      ["body"],
    );
    const fit = registerDrawing(drawing, canvas, masks.silhouette, masks.care);
    expect(fit.dx).toBe(28);
  });
});

describe("registerDrawing on paint", () => {
  const canvas: CanvasSize = { width: W, height: 1400 };
  const c = [canvas.width / 2, canvas.height / 2];
  const truth = { scale: 1.01, dx: 5, dy: -7 };
  /** Shading with no period a wrong scale or shift could fit. */
  const tone = (x: number, y: number) =>
    128 +
    70 * Math.sin(x / 37 + y / 61) * Math.cos(y / 23 - x / 90) +
    30 * Math.sin((x * y) / 40000);
  const grey = (
    size: CanvasSize,
    on: (x: number, y: number) => boolean,
    value: (x: number, y: number) => number,
  ): Buffer => {
    const rgba = Buffer.alloc(size.width * size.height * 4);
    for (let y = 0; y < size.height; y++) {
      for (let x = 0; x < size.width; x++) {
        if (!on(x, y)) continue;
        const i = (y * size.width + x) * 4;
        rgba.fill(Math.round(value(x, y)), i, i + 3);
        rgba[i + 3] = 255;
      }
    }
    return rgba;
  };
  // The picture's body, and a redraw of it: the same shading where the truth
  // lands it, in a wider silhouette with a longer hem.
  const body = (x: number, y: number) =>
    x >= 300 && x < 800 && y >= 500 && y < 1200;
  const redrawn = (x: number, y: number) =>
    x >= 262 && x < 860 && y >= 470 && y < 1260;
  const land = (q: number, k: 0 | 1) =>
    c[k] + truth.scale * (q + 0.5 - c[k]) + (k ? truth.dy : truth.dx) - 0.5;
  const drawing: RgbaImage = {
    ...canvas,
    rgba: grey(canvas, redrawn, (x, y) => tone(land(x, 0), land(y, 1))),
  };
  const layers: CanvasLayer[] = [
    { id: "body", rgba: grey(canvas, body, tone) },
  ];
  const { silhouette, care, paint } = careMasks(
    canvas,
    layers,
    ["body"],
    ["body"],
  );

  it("lands a redrawn body on its paint where the outline leads off it", () => {
    const outline = registerDrawing(drawing, canvas, silhouette, care);
    expect(outline.matched).toBe("outline");
    expect([outline.scale, outline.dx, outline.dy]).not.toEqual([1.01, 5, -7]);

    const fit = registerDrawing(
      drawing,
      canvas,
      silhouette,
      care,
      undefined,
      paint,
    );
    expect([fit.scale, fit.dx, fit.dy, fit.searched, fit.matched]).toEqual([
      1.01,
      5,
      -7,
      true,
      "paint",
    ]);
    expect(fit.correlation).toBeGreaterThan(0.95);
    // The silhouettes still disagree there, and the fit says by how much.
    expect(fit.mismatch).toBeGreaterThan(outline.mismatch);
  });

  it("leaves flat paint to the outline", () => {
    const flat = new Float32Array(paint.length).fill(128);
    const fit = registerDrawing(
      drawing,
      canvas,
      silhouette,
      care,
      undefined,
      flat,
    );
    const outline = registerDrawing(drawing, canvas, silhouette, care);
    expect(fit).toEqual(outline);
  });

  it("leaves paint that correlates under MIN_PAINT_CORRELATION to the outline", () => {
    // The picture's shading under three times its spread of noise: the
    // drawing still correlates best where it lies, at about 0.3.
    const noise = (i: number) =>
      (((Math.sin(i * 12.9898) * 43758.5453) % 1) + 1) % 1;
    const noisy = paint.map((v, i) => v + 480 * (noise(i) - 0.5));
    const fit = registerDrawing(
      drawing,
      canvas,
      silhouette,
      care,
      undefined,
      noisy,
    );
    expect(fit).toEqual(registerDrawing(drawing, canvas, silhouette, care));
    // With an eighth of that noise it is the paint's again.
    const clearer = paint.map((v, i) => v + 60 * (noise(i) - 0.5));
    const on = registerDrawing(
      drawing,
      canvas,
      silhouette,
      care,
      undefined,
      clearer,
    );
    expect([on.scale, on.dx, on.dy, on.matched]).toEqual([
      1.01,
      5,
      -7,
      "paint",
    ]);
    expect(on.correlation).toBeGreaterThan(MIN_PAINT_CORRELATION);
    expect(on.correlation).toBeLessThan(0.99);
  });

  it("leaves paint under MIN_PAINT_SHARE of the canvas to the outline", () => {
    // 100 x 150 px of the body shows: under 1% of the canvas.
    const cover = layer(
      "hair_front",
      canvas,
      (x, y) => body(x, y) && !(x < 400 && y < 650),
    );
    const masks = careMasks(
      canvas,
      [...layers, cover],
      ["body", "hair_front"],
      ["body"],
    );
    expect(15000 / (canvas.width * canvas.height)).toBeLessThan(
      MIN_PAINT_SHARE,
    );
    const fit = registerDrawing(
      drawing,
      canvas,
      masks.silhouette,
      masks.care,
      undefined,
      masks.paint,
    );
    expect(fit.matched).toBe("outline");
  });

  it("only scores a given registration, with no match to name", () => {
    const fit = registerDrawing(
      drawing,
      canvas,
      silhouette,
      care,
      { scale: 1, dx: 0, dy: 0 },
      paint,
    );
    expect(fit.searched).toBe(false);
    expect(fit.matched).toBeUndefined();
    expect(fit.correlation).toBeUndefined();
  });
});

describe("formatMergeReport", () => {
  const merged = (
    registration: Partial<
      Extract<MergeGeneratedResult, { ok: true }>["registration"]
    >,
    extra: Partial<Extract<MergeGeneratedResult, { ok: true }>> = {},
  ): Extract<MergeGeneratedResult, { ok: true }> => ({
    ok: true,
    outputPath: "/work/layers/body.png",
    target: "body",
    registration: {
      scale: 0.98,
      dx: 8,
      dy: -4,
      mismatch: 120,
      care: 48000,
      searched: true,
      ...registration,
    },
    mode: "fill",
    colour: "local",
    colourRadius: 14,
    covered: 5000,
    painted: 4200,
    cleared: 0,
    ...extra,
  });

  it("names what a searched registration was matched on", () => {
    const line = (r: Parameters<typeof merged>[0]) =>
      formatMergeReport(merged(r)).split("\n")[1];
    expect(line({ matched: "paint", correlation: 0.964 })).toBe(
      "MERGE body: registration scale 0.98 shift (8, -4), mismatch 120 of 48000 px (0.3%), matched on paint (correlation 0.96)",
    );
    expect(line({ matched: "outline" })).toBe(
      "MERGE body: registration scale 0.98 shift (8, -4), mismatch 120 of 48000 px (0.3%), matched on outline",
    );
  });

  it("prints the path, the registration and what the merge changed", () => {
    expect(formatMergeReport(merged({}))).toBe(
      [
        "/work/layers/body.png",
        "MERGE body: registration scale 0.98 shift (8, -4), mismatch 120 of 48000 px (0.3%)",
        "MERGE body: mode fill, covered 5000 px, painted 4200 px, cleared 0 px, colour local radius 14",
      ].join("\n"),
    );
    const global = formatMergeReport(
      merged(
        {},
        {
          mode: "replace",
          colour: "global",
          colourRadius: undefined,
          cleared: 30,
        },
      ),
    );
    expect(global.split("\n")[2]).toBe(
      "MERGE body: mode replace, covered 5000 px, painted 4200 px, cleared 30 px, colour global",
    );
  });

  it("warns a mismatch over the limit", () => {
    const lines = formatMergeReport(merged({ mismatch: 6000 })).split("\n");
    expect(lines).toHaveLength(4);
    expect(lines[3]).toMatch(
      /^WARN registration: mismatch 12\.5% of the care pixels, over 5\.2%: .* or pass registration$/,
    );
    expect(
      formatMergeReport(merged({ mismatch: 6000, searched: false })),
    ).toMatch(
      /WARN registration: mismatch 12\.5% .* or the registration you passed$/,
    );
  });

  it("prints no share and warns nothing when no care pixel is left", () => {
    const lines = formatMergeReport(
      merged({ mismatch: 0, care: 0, searched: false }),
    ).split("\n");
    expect(lines).toHaveLength(3);
    expect(lines[1]).toBe(
      "MERGE body: registration scale 0.98 shift (8, -4), mismatch 0 of 0 px (none)",
    );
  });

  it("warns a search that ran out on the edge of its range, and not a given registration there", () => {
    for (const [reg, edge] of [
      [{ scale: 0.95 }, "scale 0.95"],
      [{ scale: 1.05 }, "scale 1.05"],
      [{ dx: -28 }, "dx -28"],
      [{ dx: 28, dy: 28 }, "dx 28, dy 28"],
    ] as const) {
      const lines = formatMergeReport(merged(reg)).split("\n");
      expect(lines).toHaveLength(4);
      expect(lines[3]).toBe(
        `WARN registration: ${edge} on the edge of the search (scale 0.95 to 1.05, shift up to 28 px): the drawing is framed differently from the picture and the search ran out; redraw it at the picture's framing, or pass registration`,
      );
      expect(
        formatMergeReport(merged({ ...reg, searched: false })).split("\n"),
      ).toHaveLength(3);
    }
    expect(
      formatMergeReport(merged({ scale: 0.955, dx: 27 })).split("\n"),
    ).toHaveLength(3);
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

  it("knows only the canvas pixels that read the drawing, on every side", () => {
    const size = { width: 40, height: 30 };
    const drawing = { ...size, rgba: Buffer.alloc(40 * 30 * 4) };
    const { known } = warpDrawing(drawing, size, { scale: 1, dx: 3, dy: -2 });
    const at = (x: number, y: number) => known[y * 40 + x];
    // Shifted right, the first 3 columns read off its left side; shifted
    // up, the last 2 rows read past its bottom.
    expect([at(2, 5), at(3, 5), at(39, 5), at(10, 27), at(10, 28)]).toEqual([
      0, 1, 1, 1, 0,
    ]);
    const shrunk = warpDrawing(drawing, size, { scale: 0.9, dx: 0, dy: 0 });
    // Scaled down about the centre, the drawing's edges come in on all sides.
    expect([shrunk.known[0], shrunk.known[15 * 40 + 20]]).toEqual([0, 1]);
    expect(shrunk.known[39]).toBe(0);
    expect(shrunk.known[29 * 40]).toBe(0);
  });
});

type RGBA = [number, number, number, number];

/** A full-canvas RGBA buffer, each pixel from `paint` (clear where null). */
function paint(
  size: CanvasSize,
  at: (x: number, y: number) => RGBA | null,
): Buffer {
  const rgba = Buffer.alloc(size.width * size.height * 4);
  for (let y = 0; y < size.height; y++) {
    for (let x = 0; x < size.width; x++) {
      const p = at(x, y);
      if (p) rgba.set(p, (y * size.width + x) * 4);
    }
  }
  return rgba;
}

describe("drawOrder", () => {
  it("orders the roles as ROLE_TABLE does and each custom part right after its role", () => {
    const roles = parseLayerRoles([
      "hair_front.png",
      "highlight_L.png",
      "face.png",
      "pupil_L.png",
      "eye_L.png",
      "eye_R.png",
      "mouth.png",
      "body.png",
      "hair_back.png",
      "iris_L.png",
    ]).map((p) => p.role);
    const order = drawOrder(roles, [
      { id: "tail", after: "body" },
      { id: "bun", after: "hair_back" },
      { id: "ribbon", after: "body" },
    ]);
    expect(order).toEqual([
      "hair_back",
      "bun",
      "body",
      "tail",
      "ribbon",
      "face",
      "mouth",
      "eye_L",
      "eye_R",
      "iris_L",
      "pupil_L",
      "highlight_L",
      "hair_front",
    ]);
  });

  it("refuses a custom part after a role the set does not have", () => {
    expect(() =>
      drawOrder(["face", "body"], [{ id: "tail", after: "arm_L" }]),
    ).toThrow(
      /^customParts\[0\]\.after must be a role of the set, one of body, face; got "arm_L"/,
    );
  });
});

describe("coveredMask", () => {
  const size = { width: 6, height: 1 };
  const at = (id: string, x: number, alpha = 255) =>
    layer(id, size, (px) => px === x, alpha);

  it("counts only layers drawn after the target, fully opaque, a custom part after body among them", () => {
    const layers = [
      layer("hair_back", size, () => true),
      layer("body", size, () => true),
      at("tail", 0),
      at("bun", 1),
      at("face", 2),
      at("hair_front", 3, 254),
    ];
    const order = drawOrder(
      ["hair_back", "body", "face", "hair_front"],
      [
        { id: "tail", after: "body" },
        { id: "bun", after: "hair_back" },
      ],
    );
    // bun is drawn after hair_back, under the body; hair_back under it all.
    expect([...coveredMask(size, layers, order, "body")]).toEqual([
      1, 0, 1, 0, 0, 0,
    ]);
    expect([...coveredMask(size, layers, order, "hair_back")]).toEqual([
      1, 1, 1, 1, 1, 1,
    ]);
  });

  it("leaves out the layers not drawn at rest: mouth_open and the lip set over the face, a pose forearm and the blush", () => {
    const roles = [
      "face",
      "blush_L",
      "mouth_open",
      "mouth_inner",
      "mouth_tongue",
      "mouth_teeth",
      "lip_lower",
      "lip_upper",
    ];
    const face = layer("face", { width: 8, height: 1 }, () => true);
    const above = roles
      .slice(1)
      .map((id, k) => layer(id, { width: 8, height: 1 }, (x) => x === k));
    expect([
      ...coveredMask(
        { width: 8, height: 1 },
        [face, ...above],
        drawOrder(roles, []),
        "face",
      ),
    ]).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    expect([
      ...coveredMask(
        size,
        [layer("body", size, () => true), at("forearm_pose_L", 0)],
        drawOrder(["body", "arm_L", "forearm_pose_L"], []),
        "body",
      ),
    ]).toEqual([0, 0, 0, 0, 0, 0]);
    for (const role of roles.slice(1)) {
      expect(NOT_DRAWN_AT_REST.get(role)).toBeTruthy();
    }
  });

  it("does not count a custom part where its occlusion's roles have paint: the rig may hide it at rest", () => {
    // The face paints at 1 at alpha 200: over the occlusion's half-strength
    // cover, short of covering the body itself.
    const layers = [
      layer("body", size, () => true),
      layer("tail", size, (x) => x < 3),
      at("face", 1, 200),
    ];
    const order = drawOrder(["body", "face"], [{ id: "tail", after: "body" }]);
    expect([...coveredMask(size, layers, order, "body")]).toEqual([
      1, 1, 1, 0, 0, 0,
    ]);
    const uncertain = new Uint8Array(6);
    const covered = coveredMask(
      size,
      layers,
      order,
      "body",
      new Map([["tail", ["face"]]]),
      uncertain,
    );
    expect([...covered]).toEqual([1, 0, 1, 0, 0, 0]);
    // The excluded pixel is uncertain, so it is no colour sample either.
    expect([...uncertain]).toEqual([0, 1, 0, 0, 0, 0]);
    const body = layers[0].rgba;
    expect([
      ...visiblePaint(
        body,
        covered.map((c, i) => c | uncertain[i]),
      ),
    ]).toEqual([0, 0, 0, 1, 1, 1]);
  });

  it("with eachShrunk, shrinks every covering layer by one pixel on its own: the seam between two covers is left out", () => {
    const row = { width: 12, height: 3 };
    const layers = [
      layer("body", row, () => true),
      layer("face", row, (x) => x < 6),
      layer("tail", row, (x) => x >= 6),
    ];
    const order = drawOrder(["body", "face"], [{ id: "tail", after: "face" }]);
    // The union is the whole canvas, which shrinking it would leave whole;
    // each cover loses its inner edge columns (the canvas edge is no edge).
    const rows = (cols: number[]) => [0, 1, 2].flatMap(() => cols);
    const seam = [1, 1, 1, 1, 1, 0, 0, 1, 1, 1, 1, 1];
    expect([...coveredMask(row, layers, order, "body")]).toEqual(
      rows(Array(12).fill(1)),
    );
    const inset = new Uint8Array(36);
    coveredMask(row, layers, order, "body", new Map(), undefined, inset);
    expect([...inset]).toEqual(rows(seam));
  });

  it("counts a clipped part only where the layer it is clipped to is opaque: an iris past its eye white, a brow drawn on the face", () => {
    const row = { width: 8, height: 1 };
    const roles = ["face", "eye_L", "iris_L", "brow_L"];
    const order = drawOrder(roles, []);
    const face = layer("face", row, (x) => x < 6);
    const eye = layer("eye_L", row, (x) => x >= 1 && x < 3);
    // The iris runs past the eye white at 3; the brow is on the face, at
    // 4 and 5, its soft end at 5 over face paint at 200.
    const iris = layer("iris_L", row, (x) => x >= 1 && x < 4);
    const onFace = layer("brow_L", row, (x) => x === 4 || x === 5);
    const softFace = layer("face", row, (x) => x < 5);
    softFace.rgba[5 * 4 + 3] = 200;
    expect([
      ...coveredMask(row, [softFace, eye, iris, onFace], order, "face"),
    ]).toEqual([0, 1, 1, 0, 1, 0, 0, 0]);
    // A brow running off the face is not clipped: it covers where it is.
    const offFace = layer("brow_L", row, (x) => x >= 5 && x < 7);
    expect([
      ...coveredMask(row, [face, eye, iris, offFace], order, "face"),
    ]).toEqual([0, 1, 1, 0, 0, 1, 1, 0]);
  });
});

describe("ownOcclusion", () => {
  it("marks the target's opaque pixels under its occlusion's roles, which are no colour sample", () => {
    const size = { width: 6, height: 1 };
    const tail = layer("tail", size, (x) => x < 4);
    const face = layer("face", size, (x) => x === 1 || x === 4);
    const soft = layer("face", size, (x) => x === 2, 100);
    expect([...ownOcclusion(tail, [tail, face], ["face"])]).toEqual([
      0, 1, 0, 0, 0, 0,
    ]);
    // Under the half-strength cover threshold: not hidden.
    expect([...ownOcclusion(tail, [tail, soft], ["face"])]).toEqual([
      0, 0, 0, 0, 0, 0,
    ]);
    expect([...ownOcclusion(tail, [tail, face], [])]).toEqual([
      0, 0, 0, 0, 0, 0,
    ]);
  });
});

describe("regionMask", () => {
  const size = { width: 10, height: 10 };
  it("is the union of its polygons, or the whole canvas without one", () => {
    const m = regionMask(size, [
      [
        [0, 0],
        [2, 0],
        [2, 2],
        [0, 2],
      ],
      [
        [5, 5],
        [9, 5],
        [9, 9],
        [5, 9],
      ],
    ]);
    expect(m.reduce((a, b) => a + b, 0)).toBe(9 + 25);
    expect(m[0]).toBe(1);
    expect(m[3 * 10 + 3]).toBe(0);
    expect(regionMask(size, undefined).every((v) => v === 1)).toBe(true);
  });

  it("refuses a polygon under 3 points, a point off the canvas and too many polygons", () => {
    const tri = [
      [0, 0],
      [2, 0],
      [0, 2],
    ];
    expect(() =>
      regionMask(size, [
        tri,
        [
          [0, 0],
          [2, 2],
        ],
      ]),
    ).toThrow(/^region\[1\] must have 3 or more points, got 2/);
    expect(() => regionMask(size, [[...tri.slice(0, 2), [10, 0]]])).toThrow(
      /^region\[0\]\[2\] \[10,0\] is outside the 10x10 canvas/,
    );
    expect(() =>
      regionMask(size, Array(MAX_LANDMARK_BODY_ONLY + 1).fill(tri)),
    ).toThrow(/^region has 17 polygons, over the 16/);
    expect(() => regionMask(size, [])).toThrow(
      /^region must hold at least one polygon/,
    );
    expect(() =>
      regionMask(size, [Array(MAX_LANDMARK_POINTS + 1).fill([1, 1])]),
    ).toThrow(
      /^region\[0\] has 2001 points, over the 2000 a region polygon may hold/,
    );
  });
});

describe("mergeLayer", () => {
  const size = { width: 5, height: 2 };
  const T: RGBA = [200, 150, 100, 255];
  const D: RGBA = [20, 40, 60, 255];
  // Row 0: painted, clear, soft paint, painted under a soft drawing, painted
  // outside the domain. Row 1 lies past the drawing's edges.
  const target = paint(size, (x, y) =>
    y === 1 ? T : x === 1 ? null : x === 2 ? [200, 150, 100, 100] : T,
  );
  const drawing = {
    ...size,
    known: Uint8Array.from([1, 1, 1, 1, 1, 0, 0, 0, 0, 0]),
    rgba: paint(size, (x, y) =>
      y === 1 ? null : x === 3 ? [20, 40, 60, 102] : D,
    ),
  };
  const domain = Uint8Array.from([1, 1, 1, 1, 0, 1, 1, 1, 1, 1]);
  const px = (rgba: Buffer, i: number) => pixel(rgba, i);

  it("fill repaints only the target's paint, by the drawing's opacity, keeping its alpha", () => {
    const { rgba, painted, cleared } = mergeLayer(
      target,
      drawing,
      domain,
      "fill",
    );
    expect(px(rgba, 0)).toEqual(D);
    expect(px(rgba, 1)).toEqual([0, 0, 0, 0]);
    expect(px(rgba, 2)).toEqual([20, 40, 60, 100]);
    // 0.4 of the drawing's colour over the target's.
    expect(px(rgba, 3)).toEqual([128, 106, 84, 255]);
    expect(px(rgba, 4)).toEqual(T);
    for (let i = 5; i < 10; i++) expect(px(rgba, i)).toEqual(T);
    expect([painted, cleared]).toEqual([3, 0]);
    // The layer never grows: its alpha is the target's, byte for byte.
    for (let i = 0; i < 10; i++)
      expect(rgba[i * 4 + 3]).toBe(target[i * 4 + 3]);
  });

  it("fill blends a pixel the key left partly clear with the target's colour, and leaves its made-up fill under a clear one", () => {
    const one = { width: 2, height: 1 };
    const soft = paint(one, () => [200, 150, 100, 100]);
    const keyed = {
      ...one,
      known: Uint8Array.from([1, 1]),
      rgba: paint(one, (x) => (x === 0 ? [20, 40, 60, 51] : null)),
    };
    const { rgba, painted } = mergeLayer(
      soft,
      keyed,
      Uint8Array.from([1, 1]),
      "fill",
    );
    // 0.2 of the drawing; the alpha stays the target's.
    expect(px(rgba, 0)).toEqual([164, 128, 92, 100]);
    expect(px(rgba, 1)).toEqual([200, 150, 100, 100]);
    expect(painted).toBe(1);
  });

  it("over composites the drawing over the target, clear or painted", () => {
    const { rgba, painted } = mergeLayer(target, drawing, domain, "over");
    expect(px(rgba, 1)).toEqual(D);
    expect(px(rgba, 2)).toEqual(D);
    // 0.4 of the drawing over the opaque target.
    expect(px(rgba, 3)).toEqual([128, 106, 84, 255]);
    expect(px(rgba, 4)).toEqual(T);
    for (let i = 5; i < 10; i++) expect(px(rgba, i)).toEqual(T);
    expect(painted).toBe(4);
  });

  it("replace makes the target the drawing, clearing it where the drawing is clear, but not past its edges", () => {
    const clearAt = {
      ...drawing,
      rgba: paint(size, (x, y) => (y === 1 || x <= 1 ? null : D)),
    };
    const { rgba, painted, cleared } = mergeLayer(
      target,
      clearAt,
      domain,
      "replace",
    );
    expect(px(rgba, 0)).toEqual([0, 0, 0, 0]);
    expect(px(rgba, 1)).toEqual([0, 0, 0, 0]);
    expect(px(rgba, 2)).toEqual(D);
    expect(px(rgba, 3)).toEqual(D);
    expect(px(rgba, 4)).toEqual(T);
    // Unknown past the drawing's edges: kept, and not counted.
    for (let i = 5; i < 10; i++) expect(px(rgba, i)).toEqual(T);
    // Pixel 1 was clear already.
    expect([painted, cleared]).toEqual([2, 1]);
  });
});

describe("localTransfer", () => {
  const size = { width: 120, height: 60 };
  const T: RGBA = [180, 140, 120, 255];
  // The right half is covered, and the cut's made-up fill there is green.
  const covered = Uint8Array.from({ length: 120 * 60 }, (_, i) =>
    i % 120 >= 60 ? 1 : 0,
  );
  const target = paint(size, (x) => (x >= 60 ? [20, 200, 20, 255] : T));
  const drawing = {
    ...size,
    rgba: paint(size, () => [150, 110, 90, 255]),
  };
  const source = covered.map((c) => (c ? 0 : 1));

  it("moves a drawing 30 levels darker to the target's visible paint at the seam, fading away from it", () => {
    const out = localTransfer(drawing, target, source, covered, 14);
    for (let y = 0; y < 60; y++) {
      const seam = pixel(out, y * 120 + 60);
      for (let c = 0; c < 3; c++) {
        expect(Math.abs(seam[c] - T[c]), `row ${y}`).toBeLessThanOrEqual(3);
      }
    }
    // A radius in, partly moved; four radii in, no source paint is near.
    const mid = pixel(out, 30 * 120 + 74)[0];
    expect(mid).toBeGreaterThan(150);
    expect(mid).toBeLessThan(177);
    expect(pixel(out, 30 * 120 + 119)).toEqual([150, 110, 90, 255]);
    // Off the domain, the drawing as it was.
    expect(pixel(out, 30 * 120 + 10)).toEqual([150, 110, 90, 255]);
  });
});

describe("globalTransfer", () => {
  const size = { width: 120, height: 60 };
  const colour = (x: number, y: number): RGBA => [
    40 + ((x * 7 + y * 3) % 180),
    60 + ((x * 3 + y * 11) % 150),
    30 + ((x * 13 + y * 5) % 200),
    255,
  ];
  const covered = Uint8Array.from({ length: 120 * 60 }, (_, i) =>
    i % 120 >= 60 ? 1 : 0,
  );
  const source = covered.map((c) => (c ? 0 : 1));
  const target = paint(size, colour);

  it("undoes an affine colour change applied to the drawing, to within rounding", () => {
    const drawing = {
      ...size,
      rgba: paint(size, (x, y) => {
        const [r, g, b] = colour(x, y);
        return [
          Math.round(0.8 * r + 0.1 * g + 10),
          Math.round(0.9 * g + 0.05 * b - 5),
          Math.round(0.05 * r + 0.85 * b + 20),
          255,
        ];
      }),
    };
    const out = globalTransfer(drawing, target, source, covered);
    let worst = 0;
    for (let i = 0; i < covered.length; i++) {
      if (!covered[i]) continue;
      for (let c = 0; c < 3; c++) {
        worst = Math.max(worst, Math.abs(out[i * 4 + c] - target[i * 4 + c]));
      }
    }
    expect(worst).toBeLessThanOrEqual(2);
  });

  it("keeps a flat drawing's own shading, moved by the offset, where it is flat with noise under the fit", () => {
    // The target's visible paint shaded 0..30 over a base; the drawing flat
    // there, but for a level of keyer noise, with its own highlight and
    // shadow on the covered side.
    const shaded = paint(size, (x, y) => {
      const t = (x * 7 + y * 13) % 31;
      return [150 + t, 110 + t, 170 + t, 255];
    });
    const BASE: RGBA = [120, 80, 140, 255];
    const flat = {
      ...size,
      rgba: paint(size, (x, y): RGBA => {
        if (x >= 60) {
          if (y < 20) return [200, 170, 220, 255];
          if (y >= 40) return [40, 20, 60, 255];
          return BASE;
        }
        const j = ((x * 31 + y * 17) % 3) - 1;
        const k = ((x * 11 + y * 29) % 3) - 1;
        return [BASE[0] + j, BASE[1] + k, BASE[2] - j, 255];
      }),
    };
    const out = globalTransfer(flat, shaded, source, covered);
    const light = pixel(out, 10 * 120 + 90);
    const base = pixel(out, 30 * 120 + 90);
    const dark = pixel(out, 50 * 120 + 90);
    for (let c = 0; c < 3; c++) {
      expect(light[c]).toBeGreaterThan(base[c]);
      expect(base[c]).toBeGreaterThan(dark[c]);
      // The base lands on the target's mean, base + 15.
      expect(Math.abs(base[c] - [165, 125, 185][c])).toBeLessThanOrEqual(3);
    }
  });

  it("refuses a drawing that shares no opaque pixel with the target's visible paint", () => {
    const clearOverSource = {
      ...size,
      rgba: paint(size, (x) => (x >= 60 ? [100, 100, 100, 255] : null)),
    };
    expect(() =>
      globalTransfer(clearOverSource, target, source, covered),
    ).toThrow(/^colour: global fits its colour map .* share no pixel/);
  });
});

describe("mergeGeneratedLayer", () => {
  const size = { width: W, height: 100 };
  const box =
    (x0: number, y0: number, x1: number, y1: number, rgba: RGBA) =>
    (x: number, y: number): RGBA | null =>
      x >= x0 && x < x1 && y >= y0 && y < y1 ? rgba : null;
  // The body's shading varies, so a colour map has something to fit to.
  const bodyColour = (x: number, y: number): RGBA => [
    60 + ((x * 3 + y * 7) % 120),
    80 + ((x * 5 + y * 3) % 100),
    120 + ((x * 2 + y * 11) % 110),
    255,
  ];
  const LAYERS: Record<string, (x: number, y: number) => RGBA | null> = {
    hair_back: box(300, 0, 800, 90, [...HAIR, 255]),
    body: (x, y) => (x >= 200 && x < 900 && y >= 60 ? bodyColour(x, y) : null),
    face: box(450, 10, 650, 75, [...SKIN, 255]),
    eye_L: box(480, 30, 510, 40, [...WHITE, 255]),
    eye_R: box(590, 30, 620, 40, [...WHITE, 255]),
    mouth: box(530, 55, 570, 62, [150, 60, 60, 255]),
    // Opaque bangs, and a soft lock that covers nothing.
    hair_front: (x, y) =>
      y < 25 && x >= 430 && x < 670
        ? [...HAIR, 255]
        : x >= 430 && x < 440 && y < 80
          ? [...HAIR, 200]
          : null,
    // Faded out at rest: covers nothing.
    mouth_open: box(300, 70, 340, 90, [120, 40, 40, 255]),
  };
  const CUSTOM: Record<string, (x: number, y: number) => RGBA | null> = {
    // Over the body, its top under the face.
    tail: box(440, 65, 520, 95, [...HAIR, 255]),
    bun: box(310, 5, 330, 30, [...HAIR, 255]),
  };
  const ORDER_AFTER = { tail: "body", bun: "hair_back" };

  async function writeRgba(file: string, s: CanvasSize, rgba: Buffer) {
    await sharp(rgba, { raw: { ...s, channels: 4 } })
      .png()
      .toFile(file);
    return file;
  }

  async function writeSet(): Promise<{
    dir: string;
    base: Pick<MergeGeneratedInput, "layers" | "customParts">;
  }> {
    const dir = outDir();
    fs.mkdirSync(path.join(dir, "custom"));
    const layers = await Promise.all(
      Object.entries(LAYERS).map(async ([role, at]) => ({
        path: await writeRgba(
          path.join(dir, `${role}.png`),
          size,
          paint(size, at),
        ),
      })),
    );
    const customParts = await Promise.all(
      Object.entries(CUSTOM).map(async ([id, at]) => ({
        id,
        after: ORDER_AFTER[id as keyof typeof ORDER_AFTER],
        path: await writeRgba(
          path.join(dir, "custom", `${id}.png`),
          size,
          paint(size, at),
        ),
      })),
    );
    return { dir, base: { layers, customParts } };
  }

  /** The generated body, 20 levels darker, on a green backdrop. */
  async function writeGenerated(dir: string): Promise<string> {
    return writeRgba(
      path.join(dir, "gen.png"),
      size,
      paint(size, (x, y) => {
        if (x >= 200 && x < 900 && y >= 60) {
          const [r, g, b] = bodyColour(x, y);
          return [r - 20, g - 20, b - 20, 255];
        }
        return [...KEY_GREEN, 255];
      }),
    );
  }

  const decode = async (file: string) =>
    (await sharp(file).ensureAlpha().raw().toBuffer()) as Buffer;

  /** The set flattened in draw order, the layers not drawn at rest left out:
   *  straight-alpha over, rounded once at the end. */
  function flatten(order: string[], rgba: Map<string, Buffer>): Buffer {
    const n = size.width * size.height;
    const acc = new Float64Array(n * 4);
    for (const id of order) {
      if (NOT_DRAWN_AT_REST.has(id)) continue;
      const src = rgba.get(id)!;
      for (let i = 0; i < n; i++) {
        const a = src[i * 4 + 3] / 255;
        if (a === 0) continue;
        const keep = acc[i * 4 + 3] * (1 - a);
        const ao = a + keep;
        for (let c = 0; c < 3; c++) {
          acc[i * 4 + c] = (src[i * 4 + c] * a + acc[i * 4 + c] * keep) / ao;
        }
        acc[i * 4 + 3] = ao;
      }
    }
    return Buffer.from(
      Array.from(acc, (v, i) => Math.round(i % 4 === 3 ? v * 255 : v)),
    );
  }

  const ORDER = drawOrder(
    [
      "hair_back",
      "body",
      "face",
      "eye_L",
      "eye_R",
      "mouth",
      "hair_front",
      "mouth_open",
    ],
    [
      { id: "tail", after: "body" },
      { id: "bun", after: "hair_back" },
    ],
  );
  const REST = { scale: 1, dx: 0, dy: 0 };

  async function expectInvariant(
    target: string,
    extra: Partial<MergeGeneratedInput>,
  ) {
    const { dir, base } = await writeSet();
    const generatedPath = await writeGenerated(dir);
    const files = new Map<string, string>([
      ...base.layers.map((l): [string, string] => [
        path.basename(l.path, ".png"),
        l.path,
      ]),
      ...base.customParts!.map((p): [string, string] => [p.id, p.path]),
    ]);
    const before = new Map<string, Buffer>();
    for (const [id, file] of files) before.set(id, await decode(file));
    const outputPath = path.join(dir, `${target}-merged.png`);
    const r = await mergeGeneratedLayer({
      ...base,
      target,
      generatedPath,
      key: "green",
      registration: REST,
      outputPath,
      ...extra,
    });
    if (!r.ok) throw new Error(r.error);
    expect(r.painted).toBeGreaterThan(0);
    const after = new Map(before);
    after.set(target, await decode(outputPath));
    expect(flatten(ORDER, after).equals(flatten(ORDER, before))).toBe(true);
    const layers = [...before].map(([id, rgba]) => ({ id, rgba }));
    const inset = new Uint8Array(size.width * size.height);
    coveredMask(size, layers, ORDER, target, new Map(), undefined, inset);
    const domain = inset.map((c, i) =>
      c && regionMask(size, extra.region)[i] ? 1 : 0,
    );
    const was = before.get(target)!;
    const now = after.get(target)!;
    let changed = 0;
    for (let i = 0; i < domain.length; i++) {
      const same = was
        .subarray(i * 4, i * 4 + 4)
        .equals(now.subarray(i * 4, i * 4 + 4));
      if (!domain[i]) expect(same, `pixel ${i}`).toBe(true);
      else if (!same) changed++;
    }
    expect(changed).toBeGreaterThan(0);
    return { r, before, now, domain };
  }

  for (const mode of ["fill", "over", "replace"] as MergeMode[]) {
    it(`${mode}: the set flattens to the same picture, and the target changes only under covered pixels`, async () => {
      const { r } = await expectInvariant("body", { mode });
      expect(r).toMatchObject({
        ok: true,
        target: "body",
        mode,
        colour: "local",
        colourRadius: 14,
      });
      // The face (its eyes and mouth inside it), the bangs past it and the
      // tail below the face; the mouth_open box and the soft lock cover
      // nothing. Covered pixels need no paint of the target's.
      // Shrunk by the one pixel the renderer's linear filtering blends in:
      // 448 fewer than the covers' own union, 200 * 65 + (240 - 200) * 25 +
      // 200 * 10 + 80 * 30 - 70 * 10.
      expect(r.ok && r.covered).toBe(17252);
      expect(r.ok && r.registration).toMatchObject(REST);
    });
  }

  it("global colour and a region: only covered pixels inside it change", async () => {
    const region = [
      [
        [200, 60],
        [500, 60],
        [500, 99],
        [200, 99],
      ],
    ] as [number, number][][];
    const { r } = await expectInvariant("body", {
      mode: "replace",
      colour: "global",
      region,
    });
    expect(r).toMatchObject({ ok: true, colour: "global" });
    expect(r.ok && "colourRadius" in r).toBe(false);
    // The face over the body left of x 501, and the tail there.
    expect(r.ok && r.covered).toBe(1980); // 2085 before the one-pixel shrink
  });

  it("merges into a custom part", async () => {
    const { r } = await expectInvariant("tail", { mode: "replace" });
    // The face and the bangs are drawn after the tail.
    expect(r).toMatchObject({
      ok: true,
      target: "tail",
      covered: 15612,
    });
  });

  it("writes over the target's own file, the registration searched", async () => {
    const { dir, base } = await writeSet();
    const own = path.join(dir, "hair_back.png");
    const r = await mergeGeneratedLayer({
      ...base,
      target: "hair_back",
      fitTo: ["body"],
      generatedPath: await writeGenerated(dir),
      key: "green",
      mode: "over",
      outputPath: own,
    });
    expect(r).toMatchObject({ ok: true, target: "hair_back" });
    if (!r.ok) return;
    expect(r.registration).toMatchObject({ scale: 1, dx: 0, dy: 0 });
    expect(r.outputPath).toBe(fs.realpathSync(own));
    expect(r.painted).toBeGreaterThan(0);
    expect((await decode(own)).equals(paint(size, LAYERS.hair_back))).toBe(
      false,
    );
  });

  it("leaves the target's pixels under a cover's outermost opaque ring as they are", async () => {
    const { dir, base } = await writeSet();
    // A cover over the body with a translucent rim round its opaque texels.
    const rim = (x: number, y: number): RGBA | null =>
      x >= 700 && x < 800 && y >= 78 && y < 95
        ? [...HAIR, x === 700 || y === 78 ? 100 : 255]
        : null;
    const coverFile = await writeRgba(
      path.join(dir, "custom", "cap.png"),
      size,
      paint(size, rim),
    );
    const outputPath = path.join(dir, "merged.png");
    const r = await mergeGeneratedLayer({
      ...base,
      customParts: [
        ...base.customParts!,
        { id: "cap", after: "face", path: coverFile },
      ],
      target: "body",
      generatedPath: await writeGenerated(dir),
      key: "green",
      registration: REST,
      mode: "replace",
      region: [
        [
          [690, 70],
          [810, 70],
          [810, 99],
          [690, 99],
        ],
      ],
      outputPath,
    });
    if (!r.ok) throw new Error(r.error);
    const [was, now] = [
      await decode(path.join(dir, "body.png")),
      await decode(outputPath),
    ];
    const same = (x: number, y: number) => {
      const i = y * size.width + x;
      return was
        .subarray(i * 4, i * 4 + 4)
        .equals(now.subarray(i * 4, i * 4 + 4));
    };
    // The cover's opaque ring (701..799 x 79..94) is left alone; the pixel
    // inside it is merged.
    for (let x = 701; x < 800; x++) {
      expect(same(x, 79)).toBe(true);
      expect(same(x, 94)).toBe(true);
    }
    for (let y = 79; y < 95; y++) {
      expect(same(701, y)).toBe(true);
      expect(same(799, y)).toBe(true);
    }
    expect(same(750, 86)).toBe(false);
  });

  it("leaves the target as it is under the seam between two abutting covers", async () => {
    const { dir, base } = await writeSet();
    const cap = (id: string, x0: number, x1: number) =>
      writeRgba(
        path.join(dir, "custom", `${id}.png`),
        size,
        paint(size, (x, y) =>
          x >= x0 && x < x1 && y >= 78 && y < 95 ? [...HAIR, 255] : null,
        ),
      );
    const outputPath = path.join(dir, "merged.png");
    const r = await mergeGeneratedLayer({
      ...base,
      customParts: [
        ...base.customParts!,
        { id: "capA", after: "face", path: await cap("capA", 700, 750) },
        { id: "capB", after: "face", path: await cap("capB", 750, 800) },
      ],
      target: "body",
      generatedPath: await writeGenerated(dir),
      key: "green",
      registration: REST,
      mode: "replace",
      region: [
        [
          [690, 70],
          [810, 70],
          [810, 99],
          [690, 99],
        ],
      ],
      outputPath,
    });
    if (!r.ok) throw new Error(r.error);
    const [was, now] = [
      await decode(path.join(dir, "body.png")),
      await decode(outputPath),
    ];
    const same = (x: number, y: number) => {
      const i = y * size.width + x;
      return was
        .subarray(i * 4, i * 4 + 4)
        .equals(now.subarray(i * 4, i * 4 + 4));
    };
    for (const x of [749, 750]) expect(same(x, 86)).toBe(true);
    expect(same(725, 86)).toBe(false);
    expect(same(775, 86)).toBe(false);
  });

  describe("refusals", () => {
    async function refused(
      extra: Partial<MergeGeneratedInput>,
      error: RegExp,
      edit?: (dir: string) => Promise<void>,
    ) {
      const { dir, base } = await writeSet();
      const generatedPath = await writeGenerated(dir);
      await edit?.(dir);
      const outputPath = path.join(dir, "out.png");
      const r = await mergeGeneratedLayer({
        ...base,
        target: "body",
        generatedPath,
        key: "green",
        registration: REST,
        outputPath,
        ...extra,
      });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toMatch(error);
      expect(fs.existsSync(outputPath)).toBe(false);
      expect(fs.readdirSync(dir).filter((f) => f.endsWith(".tmp"))).toEqual([]);
    }

    it("an outputPath that is another layer's file, or a link to it", async () => {
      const { dir, base } = await writeSet();
      const generatedPath = await writeGenerated(dir);
      const cover = path.join(dir, "hair_front.png");
      const before = fs.readFileSync(cover);
      const link = path.join(dir, "link.png");
      fs.symlinkSync(cover, link);
      for (const outputPath of [cover, link]) {
        const r = await mergeGeneratedLayer({
          ...base,
          target: "body",
          generatedPath,
          key: "green",
          registration: REST,
          outputPath,
        });
        expect(r.ok).toBe(false);
        if (!r.ok) {
          expect(r.error).toMatch(
            /^outputPath: .* is the file of layer hair_front/,
          );
        }
        expect(fs.readFileSync(cover).equals(before)).toBe(true);
      }
    });

    it("an outputPath that is another layer's file under a different case", async () => {
      const { dir, base } = await writeSet();
      const cover = path.join(dir, "hair_front.png");
      const alias = path.join(dir, "HAIR_FRONT.png");
      // Skip cleanly where the filesystem tells the two names apart.
      if (!fs.existsSync(alias)) return;
      const before = fs.readFileSync(cover);
      const r = await mergeGeneratedLayer({
        ...base,
        target: "body",
        generatedPath: await writeGenerated(dir),
        key: "green",
        registration: REST,
        outputPath: alias,
      });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toMatch(/is the file of layer hair_front/);
      expect(fs.readFileSync(cover).equals(before)).toBe(true);
    });

    it("an unknown target", () =>
      refused(
        { target: "tie" },
        /^target "tie" is no layer of the set: .* one of hair_back, bun, body, tail, face/,
      ));

    it("a custom part after no role of the set", async () => {
      const { base } = await writeSet();
      await refused(
        {
          customParts: [{ ...base.customParts![0], after: "arm_L" }],
        },
        /^customParts\[0\]\.after must be a role of the set/,
      );
    });

    it("a custom part id the rig refuses", async () => {
      const { base } = await writeSet();
      const [tail, bun] = base.customParts!;
      for (const [parts, error] of [
        [
          [{ ...tail, id: "arm_L" }],
          /^customParts\[0\]\.id "arm_L" is a role's name or a part id a role yields/,
        ],
        [
          [{ ...tail, id: "elbow_L" }],
          /^customParts\[0\]\.id "elbow_L" is a role's name or a part id a role yields/,
        ],
        [
          [{ ...tail, id: "my-tail" }],
          /^customParts\[0\]\.id must be a plain identifier/,
        ],
        [
          [tail, { ...bun, id: "tail" }],
          /^customParts\[1\]\.id "tail" repeats an earlier entry's id/,
        ],
      ] as const) {
        await refused({ customParts: [...parts] }, error);
      }
    });

    it("layers of different canvas sizes", () =>
      refused(
        {},
        /^layers\[2\]\.path size 1100x90 differs from canvas 1100x100/,
        async (dir) => {
          await writeRgba(
            path.join(dir, "face.png"),
            { width: W, height: 90 },
            paint({ width: W, height: 90 }, LAYERS.face),
          );
        },
      ));

    it("a region polygon under 3 points", () =>
      refused(
        {
          region: [
            [
              [0, 0],
              [5, 5],
            ],
          ],
        },
        /^region\[0\] must have 3 or more points/,
      ));

    it("an outputPath outside the working directory", async () => {
      const outside = path.join(tmpDir(), "out.png");
      const { dir, base } = await writeSet();
      const r = await mergeGeneratedLayer({
        ...base,
        target: "body",
        generatedPath: await writeGenerated(dir),
        key: "green",
        outputPath: outside,
      });
      expect(r).toMatchObject({ ok: false });
      if (!r.ok) {
        expect(r.error).toMatch(
          /^outputPath: output path escapes the working directory/,
        );
      }
      expect(fs.existsSync(outside)).toBe(false);
    });

    it("no covered pixel in the region", () =>
      refused(
        {
          region: [
            [
              [950, 0],
              [1050, 0],
              [1050, 50],
            ],
          ],
        },
        /^region: no layer drawn after body is fully opaque over any pixel of it, so there is nothing to merge/,
      ));

    it("a cover only two pixels wide: nothing is left once one pixel is kept off its edges", () =>
      refused(
        { target: "mouth" },
        /^target: no covered interior is left once one pixel is kept off each covering layer's edge/,
        async (dir) => {
          // Every layer drawn after the mouth, thinned to a strand.
          for (const [role, x] of [
            ["hair_front", 430],
            ["eye_L", 480],
            ["eye_R", 590],
          ] as const) {
            await writeRgba(
              path.join(dir, `${role}.png`),
              size,
              paint(size, box(x, 30, x + 2, 40, [...HAIR, 255])),
            );
          }
        },
      ));

    it("every covered pixel in the region past the drawing's bottom edge", async () => {
      const { dir } = await writeSet();
      const short = await writeRgba(
        path.join(dir, "short.png"),
        { width: W, height: 50 },
        paint({ width: W, height: 50 }, () => [...KEY_GREEN, 255]),
      );
      await refused(
        {
          generatedPath: short,
          // The tail over the body, below the face: rows 76 to 94.
          region: [
            [
              [440, 76],
              [519, 76],
              [519, 94],
              [440, 94],
            ],
          ],
        },
        /^generatedPath: every covered pixel of region lies past the drawing's edges as registered/,
      );
    });

    it("a layers entry that is no object", async () => {
      const { base } = await writeSet();
      await refused(
        { layers: [...base.layers, null as never] },
        /^layers\[8\] must be a plain object/,
      );
    });

    it("no covered pixel at all", () =>
      refused(
        { target: "hair_front" },
        /^target: no layer drawn after hair_front is fully opaque over any pixel/,
      ));

    it("colourRadius without the local transfer, or not over 0", async () => {
      await refused(
        { colour: "global", colourRadius: 10 },
        /^colourRadius is the local transfer's radius, and colour is global/,
      );
      await refused(
        { colourRadius: 0 },
        /^colourRadius must be a number over 0 and at most 256, not 0/,
      );
      await refused(
        { colourRadius: MAX_COLOUR_RADIUS + 1 },
        /^colourRadius must be a number over 0 and at most 256, not 257/,
      );
    });
  });
});
