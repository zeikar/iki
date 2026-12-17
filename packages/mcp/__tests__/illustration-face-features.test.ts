/**
 * The `faceFeatures` input's check, the layers' read onto the picture's canvas
 * at the crop's place and their registration to the picture
 * (`illustration-face-features.ts`), on small synthetic layers: no model, no
 * network.
 */

import { afterAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import {
  FACE_FEATURE_PARTS,
  readFaceFeatures,
  registerFaceFeatures,
  validateFaceFeatures,
  type FaceFeatureLayer,
  type FaceFeaturesInput,
} from "../src/illustration-face-features";
import type { IllustrationLandmarks } from "../src/illustration-landmarks";
import { MAX_INPUT_PIXELS, MAX_TOTAL_PIXELS } from "../src/limits";

const createdDirs: string[] = [];
function tmpDir(): string {
  const d = fs.mkdtempSync(
    path.join(process.cwd(), "node_modules", ".iki-mcp-face-features-"),
  );
  createdDirs.push(d);
  return d;
}
afterAll(() => {
  for (const d of createdDirs) fs.rmSync(d, { recursive: true, force: true });
});

type Lm = Pick<IllustrationLandmarks, "eyes" | "brows">;
const eye = (box: [number, number, number, number]) => ({
  box,
  iris: { cx: 0, cy: 0, rx: 1, ry: 1 },
});
const brow = (line: [number, number][]) => ({
  line,
  halfWidth: 8,
  tailHalfWidth: 5,
});

// Twin's and mint's stored crops, with landmarks that have the spans Facts
// give (twin's eyes x 350 to 747 and brows x 348 to 753 in a crop of x 325 to
// 775; the split column 551 on twin and 545 on mint).
const TWIN = {
  canvas: { width: 1100, height: 1100 },
  crop: { x: 325, y: 235, w: 450, h: 450 },
  landmarks: {
    eyes: { R: eye([350, 420, 545, 500]), L: eye([557, 420, 747, 500]) },
    brows: {
      R: brow([
        [348, 380],
        [450, 360],
        [540, 375],
      ]),
      L: brow([
        [560, 375],
        [650, 360],
        [753, 380],
      ]),
    },
  } as Lm,
  lashCorner: {
    L: [712, 413, 765, 503],
    R: [337, 414, 390, 504],
  },
};
const MINT = {
  canvas: { width: 1100, height: 1100 },
  crop: { x: 315, y: 195, w: 460, h: 460 },
  landmarks: {
    eyes: { R: eye([340, 350, 540, 480]), L: eye([550, 350, 750, 480]) },
    brows: {
      R: brow([
        [340, 310],
        [440, 300],
      ]),
      L: brow([
        [560, 300],
        [750, 310],
      ]),
    },
  } as Lm,
  lashCorner: {
    L: [689, 371, 736, 461],
    R: [352, 399, 401, 489],
  },
};

const layersOf = (): { path: string; part: string }[] =>
  FACE_FEATURE_PARTS.map((part) => ({ path: `${part}.png`, part }));

const good = (extra: Record<string, unknown> = {}) => ({
  crop: TWIN.crop,
  layers: layersOf(),
  ...extra,
});

const refusal = (
  input: unknown,
  { canvas, landmarks } = TWIN,
): string | null => {
  try {
    validateFaceFeatures(input, canvas, landmarks);
  } catch (e) {
    return (e as Error).message;
  }
  return null;
};

describe("validateFaceFeatures", () => {
  it("accepts twin's and mint's crops, layers, corner boxes and accept", () => {
    for (const p of [TWIN, MINT]) {
      const input = {
        crop: p.crop,
        layers: layersOf(),
        lashCorner: p.lashCorner,
        accept: ["brows", "creases"],
      };
      expect(validateFaceFeatures(input, p.canvas, p.landmarks)).toEqual(input);
    }
  });

  it("leaves lashCorner and accept out when they are not given", () => {
    const checked = validateFaceFeatures(good(), TWIN.canvas, TWIN.landmarks);
    expect(checked).toEqual(good());
    expect("lashCorner" in checked).toBe(false);
    expect("accept" in checked).toBe(false);
  });

  it("refuses what is not an object, and an unknown key", () => {
    expect(refusal(null)).toMatch(/^faceFeatures must be an object/);
    expect(refusal([])).toMatch(/^faceFeatures must be an object/);
    expect(refusal(good({ extra: 1 }))).toMatch(/^faceFeatures\.extra is not/);
  });

  it("refuses a crop that is not whole pixels inside the canvas, in checkCrop's words", () => {
    expect(refusal(good({ crop: { x: 1.5, y: 0, w: 10, h: 10 } }))).toMatch(
      /^faceFeatures\.crop: crop must be \{ x, y, w, h \}, whole pixels/,
    );
    expect(refusal(good({ crop: { x: 900, y: 0, w: 450, h: 450 } }))).toMatch(
      /^faceFeatures\.crop: crop \{ x: 900, y: 0, w: 450, h: 450 \} is not inside/,
    );
    expect(refusal({ layers: layersOf() })).toMatch(/^faceFeatures\.crop: /);
  });

  it("refuses a crop that cuts an eye box or a brow's line, naming the landmark", () => {
    expect(refusal(good({ crop: { x: 400, y: 235, w: 450, h: 450 } }))).toMatch(
      /^faceFeatures\.crop: does not hold landmarks\.eyes\.R\.box/,
    );
    // The eyes fit, one brow point lies above the crop.
    const lm = {
      ...TWIN.landmarks,
      brows: {
        L: brow([
          [560, 200],
          [650, 360],
        ]),
      },
    } as Lm;
    expect(refusal(good(), { ...TWIN, landmarks: lm })).toMatch(
      /^faceFeatures\.crop: does not hold the point \[560, 200\] of landmarks\.brows\.L\.line/,
    );
  });

  it("refuses a layers list that is wrong", () => {
    expect(refusal(good({ layers: "x" }))).toMatch(
      /^faceFeatures\.layers must be a list/,
    );
    expect(refusal(good({ layers: ["a.png"] }))).toMatch(
      /^faceFeatures\.layers\[0\] must be \{ path, part \}/,
    );
    expect(
      refusal(good({ layers: [{ path: "a.png", part: "brows", x: 1 }] })),
    ).toMatch(/^faceFeatures\.layers\[0\]\.x is not one of path, part/);
    expect(refusal(good({ layers: [{ path: "", part: "brows" }] }))).toMatch(
      /^faceFeatures\.layers\[0\]\.path must be a non-empty string/,
    );
    expect(
      refusal(good({ layers: [{ path: "a.png", part: "ears" }] })),
    ).toMatch(
      /^faceFeatures\.layers\[0\]\.part must be one of creases, whites/,
    );
  });

  it("refuses a part twice, a part missing and one path twice", () => {
    const [, ...rest] = layersOf();
    expect(
      refusal(
        good({ layers: [...layersOf(), { path: "z.png", part: "brows" }] }),
      ),
    ).toMatch(/^faceFeatures\.layers\[6\]\.part brows is named twice/);
    expect(refusal(good({ layers: rest }))).toMatch(
      /^faceFeatures\.layers has no entry for part creases/,
    );
    const same = layersOf().map((l) => ({ ...l, path: "same.png" }));
    expect(refusal(good({ layers: same }))).toMatch(
      /^faceFeatures\.layers\[1\]\.path names a file an earlier entry names/,
    );
  });

  it("refuses a bad lashCorner", () => {
    const corner = (lashCorner: unknown) => refusal(good({ lashCorner }));
    expect(corner([])).toMatch(/^faceFeatures\.lashCorner must be an object/);
    expect(corner({ X: [0, 0, 1, 1] })).toMatch(
      /^faceFeatures\.lashCorner\.X is not one of L, R/,
    );
    expect(corner({ L: [1, 2, 3] })).toMatch(
      /^faceFeatures\.lashCorner\.L must be \[x0, y0, x1, y1\], four whole numbers/,
    );
    expect(corner({ L: [400, 300, 410.5, 310] })).toMatch(
      /^faceFeatures\.lashCorner\.L must be \[x0, y0, x1, y1\]/,
    );
    expect(corner({ R: [410, 300, 400, 310] })).toMatch(
      /^faceFeatures\.lashCorner\.R must have x0 <= x1 and y0 <= y1/,
    );
    expect(corner({ L: [400, 300, 410, 290] })).toMatch(
      /^faceFeatures\.lashCorner\.L must have x0 <= x1 and y0 <= y1/,
    );
    expect(corner({ L: [300, 300, 410, 310] })).toMatch(
      /^faceFeatures\.lashCorner\.L \[300, 300, 410, 310\] is not inside the crop/,
    );
    expect(corner({ L: [400, 300, 410, 700] })).toMatch(
      /^faceFeatures\.lashCorner\.L .* is not inside the crop/,
    );
  });

  it("refuses a bad accept", () => {
    const accept = (a: unknown) => refusal(good({ accept: a }));
    expect(accept("brows")).toMatch(/^faceFeatures\.accept must be a list/);
    expect(accept(["brows", "ears"])).toMatch(
      /^faceFeatures\.accept\[1\] must be one of creases, whites/,
    );
    expect(accept(["brows", "brows"])).toMatch(
      /^faceFeatures\.accept\[1\] brows is named twice/,
    );
  });
});

// ---- reading the layers ----

const CANVAS = { width: 200, height: 200 };
const CROP = { x: 50, y: 40, w: 100, h: 100 };
const CHECKED = (files: string[]): FaceFeaturesInput => ({
  crop: CROP,
  layers: FACE_FEATURE_PARTS.map((part, k) => ({ part, path: files[k] })),
});

/** A layer file of `w` x `h`: clear, with an opaque block. */
async function layerFile(
  dir: string,
  name: string,
  w: number,
  h: number,
  block: [number, number, number, number] | "all" | "none" = [
    Math.round(w / 5),
    Math.round(h / 5),
    Math.round((2 * w) / 5),
    Math.round((2 * h) / 5),
  ],
  format: "png" | "tiff" = "png",
): Promise<string> {
  const raw = Buffer.alloc(w * h * 4);
  if (block !== "none") {
    const [x0, y0, x1, y1] = block === "all" ? [0, 0, w, h] : block;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++)
        raw.writeUInt32LE(0xff3080c0, (y * w + x) * 4);
    }
  }
  const file = path.join(dir, name);
  await sharp(raw, { raw: { width: w, height: h, channels: 4 } })
    [format]()
    .toFile(file);
  return file;
}

async function sixFiles(dir: string, w = 100, h = 100) {
  const files: string[] = [];
  for (let k = 0; k < 6; k++) {
    files.push(await layerFile(dir, `l${k}.png`, w, h, [20, 20, 40, 40]));
  }
  return files;
}

describe("readFaceFeatures", () => {
  const refused = async (
    input: FaceFeaturesInput,
    budget?: { total: number },
  ) => {
    try {
      await readFaceFeatures(input, CANVAS, budget);
    } catch (e) {
      return (e as Error).message;
    }
    throw new Error("expected a refusal");
  };
  /** The input with entry `k`'s file replaced. */
  const swap = async (k: number, file: string) => {
    const files = await sixFiles(tmpDir());
    files[k] = file;
    return CHECKED(files);
  };

  it("lays a 4x layer at the crop's place on a canvas-sized image, clear elsewhere", async () => {
    const dir = tmpDir();
    const files = await sixFiles(dir);
    // A 400 px file for the 100 px crop: its block at 80..160 is 20..40 px
    // into the crop.
    files[1] = await layerFile(dir, "big.png", 400, 400);
    const layers = await readFaceFeatures(CHECKED(files), CANVAS);
    const whites = layers.find((l) => l.part === "whites")!;
    expect(whites.rgba.length).toBe(200 * 200 * 4);
    expect(whites.file).toEqual({ width: 400, height: 400 });
    const alpha = (x: number, y: number) => whites.rgba[(y * 200 + x) * 4 + 3];
    expect(alpha(CROP.x + 30, CROP.y + 30)).toBe(255);
    expect(alpha(CROP.x + 10, CROP.y + 30)).toBe(0);
    expect(alpha(CROP.x + 50, CROP.y + 30)).toBe(0);
    let painted = 0;
    for (let y = 0; y < 200; y++) {
      for (let x = 0; x < 200; x++) {
        if (alpha(x, y) === 0) continue;
        painted++;
        expect(x).toBeGreaterThanOrEqual(CROP.x);
        expect(x).toBeLessThan(CROP.x + CROP.w);
        expect(y).toBeGreaterThanOrEqual(CROP.y);
        expect(y).toBeLessThan(CROP.y + CROP.h);
      }
    }
    expect(painted).toBeGreaterThan(0);
  });

  it("returns the layers in draw order whatever the input's", async () => {
    const files = await sixFiles(tmpDir());
    const input = CHECKED(files);
    input.layers.reverse();
    const layers = await readFaceFeatures(input, CANVAS);
    expect(layers.map((l) => l.part)).toEqual([...FACE_FEATURE_PARTS]);
  });

  it("accepts a layer with no paint at all", async () => {
    const dir = tmpDir();
    const empty = await layerFile(dir, "empty.png", 100, 100, "none");
    const layers = await readFaceFeatures(await swap(2, empty), CANVAS);
    const irises = layers.find((l) => l.part === "irises")!;
    expect(irises.rgba.every((b) => b === 0)).toBe(true);
  });

  it("refuses a missing file", async () => {
    expect(
      await refused(await swap(3, path.join(tmpDir(), "none.png"))),
    ).toMatch(/^faceFeatures\.layers\[3\]\.path: /);
  });

  it("refuses a format outside PNG, JPEG and WebP", async () => {
    const tiff = await layerFile(tmpDir(), "a.tiff", 100, 100, "all", "tiff");
    expect(await refused(await swap(0, tiff))).toMatch(
      /^faceFeatures\.layers\[0\]\.path: layer must be a PNG, JPEG or WebP, not tiff/,
    );
  });

  it("refuses a file over MAX_INPUT_PIXELS", async () => {
    const file = path.join(tmpDir(), "huge.png");
    const side = Math.ceil(Math.sqrt(MAX_INPUT_PIXELS)) + 1;
    await sharp({
      create: {
        width: side,
        height: side,
        channels: 4,
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      },
    })
      .png({ compressionLevel: 0 })
      .toFile(file);
    expect(await refused(await swap(5, file))).toMatch(
      /^faceFeatures\.layers\[5\]\.path: layer is \d+x\d+ = \d+ px, over the/,
    );
  }, 30_000);

  it("refuses an aspect off the crop's", async () => {
    const wide = await layerFile(tmpDir(), "wide.png", 120, 100);
    expect(await refused(await swap(4, wide))).toMatch(
      /^faceFeatures\.layers\[4\]\.path: the layer is 120x100 .* not the crop's 100x100/,
    );
  });

  it("refuses a layer with no clear pixel", async () => {
    const flat = await layerFile(tmpDir(), "flat.png", 100, 100, "all");
    expect(await refused(await swap(0, flat))).toMatch(
      /^faceFeatures\.layers\[0\]\.path: the layer has no clear pixel/,
    );
  });

  it("refuses a spent total before decoding any layer, and adds to the total otherwise", async () => {
    const dir = tmpDir();
    const files = await sixFiles(dir);
    // Entry 0 opens (its header reads) but its pixels are garbage: a refusal on
    // the total shows no layer was decoded first.
    const whole = fs.readFileSync(files[0]);
    whole.fill(0x55, whole.indexOf("IDAT") + 6, whole.length - 20);
    fs.writeFileSync(files[0], whole);
    const spent = { total: MAX_TOTAL_PIXELS - 5 * 100 * 100 };
    expect(await refused(CHECKED(files), spent)).toBe(
      `faceFeatures: total decoded pixels exceed ${MAX_TOTAL_PIXELS}`,
    );
    const roomy = { total: 1000 };
    await readFaceFeatures(CHECKED(await sixFiles(dir)), CANVAS, roomy);
    expect(roomy.total).toBe(1000 + 6 * 100 * 100);
  });
});

// ---- registering them ----

const RW = 400;
const RCROP = { x: 100, y: 100, w: 200, h: 200 };

/** Blocky luma texture: what a registration is matched on. */
function texture(x: number, y: number, seed: number): number {
  let h =
    (Math.floor(x / 14) * 73856093) ^
    (Math.floor(y / 14) * 19349663) ^
    (seed * 83492791);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return 40 + ((h ^ (h >>> 16)) & 0xff) * 0.7;
}

/** The picture's texture over columns [from, to) of the crop, laid (sx, sy)
 *  off its place. */
function strip(seed: number, from: number, to: number, sx = 0, sy = 0) {
  const rgba = Buffer.alloc(RW * RW * 4);
  for (let y = RCROP.y; y < RCROP.y + RCROP.h; y++) {
    for (let x = from; x < to; x++) {
      const px = x + sx;
      const py = y + sy;
      if (px < 0 || py < 0 || px >= RW || py >= RW) continue;
      const v = texture(x, y, seed);
      const i = (py * RW + px) * 4;
      rgba[i] = v;
      rgba[i + 1] = v * 0.9;
      rgba[i + 2] = v * 0.8;
      rgba[i + 3] = 255;
    }
  }
  return rgba;
}

/** The six parts, each a sixth of the crop's columns. */
function stack(seed: number, sx = 0, sy = 0): FaceFeatureLayer[] {
  const step = RCROP.w / 6;
  return FACE_FEATURE_PARTS.map((part, k) => ({
    part,
    rgba: strip(
      seed,
      Math.round(RCROP.x + k * step),
      Math.round(RCROP.x + (k + 1) * step),
      sx,
      sy,
    ),
    file: { width: 400, height: 400 },
  }));
}

const pictureOf = (seed: number) => ({
  width: RW,
  height: RW,
  rgba: strip(seed, RCROP.x, RCROP.x + RCROP.w),
});

describe("registerFaceFeatures", () => {
  it("finds a stack laid 4 px right of its place and lays it back", () => {
    const { layers, registration } = registerFaceFeatures(
      stack(1, 4, 0),
      pictureOf(1),
      RCROP,
    );
    expect(registration).toMatchObject({ scale: 1, dx: -4, dy: 0 });
    expect(registration!.correlation).toBeGreaterThan(0.9);
    const x = 180;
    const y = 200;
    const px = layers[2].rgba;
    expect(px[(y * RW + x) * 4 + 3]).toBe(255);
    expect(
      Math.abs(px[(y * RW + x) * 4] - texture(x, y, 1)),
    ).toBeLessThanOrEqual(8);
    expect(layers.map((l) => l.part)).toEqual([...FACE_FEATURE_PARTS]);
    expect(layers[0].file).toEqual({ width: 400, height: 400 });
  });

  it("reads a stack in place as scale 1, shift (0, 0), returned as read", () => {
    const given = stack(1);
    const { layers, registration } = registerFaceFeatures(
      given,
      pictureOf(1),
      RCROP,
    );
    expect(registration).toMatchObject({ scale: 1, dx: 0, dy: 0 });
    expect(layers).toBe(given);
  });

  it("returns no registration, and the layers as read, for a stack unlike the picture", () => {
    const given = stack(2);
    const { layers, registration } = registerFaceFeatures(
      given,
      pictureOf(1),
      RCROP,
    );
    expect(registration).toBeNull();
    expect(layers).toBe(given);
  });
});
