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
import { ALPHA_BBOX_THRESHOLD } from "@ikijs/editor";
import {
  CREASE_EDGE,
  FACE_FEATURE_PARTS,
  applyFaceFeatures,
  applyLashCorner,
  clearUnderPaintFloor,
  decideFaceFeatures,
  faceFeatureRoles,
  holdCreasesToFace,
  shiftWhites,
  faceFeaturesRegistrationCheck,
  readFaceFeatureParts,
  readFaceFeatures,
  registerFaceFeatures,
  sideReferences,
  splitBySide,
  splitColumn,
  validateFaceFeatures,
  type FaceFeatureLayer,
  type FaceFeaturePart,
  type FaceFeaturesInput,
  type FaceFeaturesRegistration,
  type PartReading,
} from "../src/illustration-face-features";
import { SKIN } from "../src/illustration-colour";
import {
  BROW_EDGE,
  EYE_EDGE,
  type FeatureCut,
} from "../src/illustration-features";
import { SEARCH_SCALES, SEARCH_SHIFT } from "../src/merge-generated";
import type { LayerPaint } from "../src/illustration-context";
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

  it("clears the web app's mark off a layer, the paint kept, and says so", async () => {
    // A star of 96 px, 64 px off the corner of a 2048 px layer.
    const size = 2048;
    const raw = Buffer.alloc(size * size * 4);
    for (let y = 400; y < 800; y++) {
      for (let x = 400; x < 800; x++) {
        raw.writeUInt32LE(0xff3080c0, (y * size + x) * 4);
      }
    }
    for (let y = 1888; y < 1984; y++) {
      for (let x = 1888; x < 1984; x++) {
        const [dx, dy] = [x, y].map((v) => Math.abs(v + 0.5 - 1936) / 48);
        if (dx ** 0.8 + dy ** 0.8 < 1) {
          raw.writeUInt32LE(0x80ffffff, (y * size + x) * 4);
        }
      }
    }
    const file = path.join(tmpDir(), "web.png");
    await sharp(raw, { raw: { width: size, height: size, channels: 4 } })
      .png()
      .toFile(file);
    const crop = { x: 50, y: 40, w: 300, h: 300 };
    const layers = await readFaceFeatures(
      { ...(await swap(2, file)), crop },
      { width: 400, height: 400 },
    );
    const irises = layers.find((l) => l.part === "irises")!;
    expect(irises.markCleared).toBe(true);
    const alpha = (x: number, y: number) =>
      irises.rgba[((crop.y + y) * 400 + crop.x + x) * 4 + 3];
    expect(alpha(90, 90)).toBe(255);
    for (let y = 250; y < crop.h; y++) {
      for (let x = 250; x < crop.w; x++) {
        // Under the paint floor: a ripple of the resize, cleared later.
        expect(alpha(x, y)).toBeLessThan(8);
      }
    }
    expect(layers.filter((l) => l.markCleared)).toHaveLength(1);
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
  }, 120_000);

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

// ---- Task 3: the sides, the references, the readings, the decision ----

type Rgb = [number, number, number];
type Stroke = { r: [number, number, number, number]; c?: Rgb; a?: number };
type Sides = { R: Stroke[]; L: Stroke[] };
type Spec = Record<FaceFeaturePart, Sides>;

const CW = { width: 240, height: 140 };
const CROP3 = { x: 10, y: 10, w: 220, h: 120 };
const SPLIT = 120;
const IDENTITY: FaceFeaturesRegistration = {
  scale: 1,
  dx: 0,
  dy: 0,
  correlation: 0.95,
};
const lm3 = (): Lm => {
  const e = (ox: number) => ({
    box: [30 + ox, 50, 90 + ox, 80] as [number, number, number, number],
    iris: { cx: 60 + ox, cy: 65, rx: 12, ry: 12 },
  });
  const b = (ox: number) => ({
    line: [
      [34 + ox, 32],
      [60 + ox, 30],
      [86 + ox, 32],
    ] as [number, number][],
    halfWidth: 6,
    tailHalfWidth: 4,
  });
  return { eyes: { R: e(0), L: e(120) }, brows: { R: b(0), L: b(120) } };
};

const COLOUR: Record<FaceFeaturePart, Rgb> = {
  creases: [150, 90, 80],
  whites: [240, 240, 240],
  irises: [60, 90, 140],
  lashes_lower: [40, 30, 30],
  lashes_upper: [30, 20, 20],
  brows: [70, 50, 40],
};
const st = (
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  c?: Rgb,
  a?: number,
): Stroke => ({ r: [x0, y0, x1, y1], c, a });
const mirror = (ss: Stroke[], dx = 120, dy = 0): Stroke[] =>
  ss.map(({ r: [x0, y0, x1, y1], c, a }) => ({
    r: [x0 + dx, y0 + dy, x1 + dx, y1 + dy],
    c,
    a,
  }));
const both = (ss: Stroke[]): Sides => ({ R: ss, L: mirror(ss) });
const PLACE: Spec = {
  creases: both([st(36, 44, 84, 45)]),
  whites: both([st(34, 53, 86, 77)]),
  irises: both([st(49, 54, 71, 76)]),
  lashes_lower: both([st(36, 74, 84, 76)]),
  lashes_upper: both([st(32, 50, 88, 54), st(30, 55, 34, 64)]),
  brows: both([st(36, 29, 84, 35)]),
};

function stackOf(spec: Spec, file = { width: 440, height: 240 }) {
  return FACE_FEATURE_PARTS.map((part): FaceFeatureLayer => {
    const rgba = Buffer.alloc(CW.width * CW.height * 4);
    for (const { r, c, a } of [...spec[part].R, ...spec[part].L]) {
      for (let y = r[1]; y <= r[3]; y++) {
        for (let x = r[0]; x <= r[2]; x++) {
          const i = (y * CW.width + x) * 4;
          rgba.set([...(c ?? COLOUR[part]), a ?? 255], i);
        }
      }
    }
    return { part, rgba, file };
  });
}

type RoleRects = Record<string, [number, number, number, number][] | null>;
const ROLE_RECTS: RoleRects = {
  eye: [[30, 52, 90, 78]],
  iris: [[48, 53, 72, 77]],
  lash: [[32, 50, 88, 54]],
  lash_lower: [[30, 55, 34, 64]],
  brow: [[34, 28, 86, 36]],
};
function rolesOf(over: RoleRects = {}): Map<string, LayerPaint> {
  const out = new Map<string, LayerPaint>();
  const rects = { ...ROLE_RECTS, ...over };
  for (const [name, list] of Object.entries(rects)) {
    if (list === null) continue;
    for (const [side, ox] of [
      ["R", 0],
      ["L", 120],
    ] as const) {
      const n = CW.width * CW.height;
      const alpha = new Float32Array(n);
      for (const [x0, y0, x1, y1] of list) {
        for (let y = y0; y <= y1; y++) {
          for (let x = x0 + ox; x <= x1 + ox; x++) {
            alpha[y * CW.width + x] = 1;
          }
        }
      }
      out.set(`${name}_${side}`, { rgb: new Float32Array(n * 3), alpha });
    }
  }
  return out;
}

function read(
  spec: Spec = PLACE,
  opts: {
    roles?: Map<string, LayerPaint>;
    landmarks?: Lm;
    registration?: FaceFeaturesRegistration | null;
    file?: { width: number; height: number };
  } = {},
) {
  return readFaceFeatureParts({
    layers: stackOf(spec, opts.file),
    canvas: CW,
    crop: CROP3,
    landmarks: opts.landmarks ?? lm3(),
    cut: { roles: opts.roles ?? rolesOf() },
    registration:
      opts.registration === undefined ? IDENTITY : opts.registration,
  });
}
const partOf = (r: { parts: PartReading[] }, part: FaceFeaturePart) =>
  r.parts.find((p) => p.part === part)!;
const withPart = (part: FaceFeaturePart, sides: Sides): Spec => ({
  ...PLACE,
  [part]: sides,
});
const rgbaAt = (layer: FaceFeatureLayer, x: number, y: number) => [
  ...layer.rgba.subarray((y * CW.width + x) * 4, (y * CW.width + x) * 4 + 4),
];

describe("the paint floor", () => {
  it("clears a pixel under ALPHA_BBOX_THRESHOLD, keeps one at it at its own alpha, and keeps a lone pixel", () => {
    const layers = stackOf({
      ...PLACE,
      whites: {
        R: [
          st(40, 60, 40, 60, [10, 20, 30], ALPHA_BBOX_THRESHOLD - 1),
          st(42, 60, 42, 60, [10, 20, 30], ALPHA_BBOX_THRESHOLD),
          st(80, 100, 80, 100, [9, 9, 9], 200),
        ],
        L: [],
      },
    });
    const [, whites] = clearUnderPaintFloor(layers);
    expect(rgbaAt(whites, 40, 60)).toEqual([0, 0, 0, 0]);
    expect(rgbaAt(whites, 42, 60)).toEqual([10, 20, 30, ALPHA_BBOX_THRESHOLD]);
    expect(rgbaAt(whites, 80, 100)).toEqual([9, 9, 9, 200]);
    expect(whites.part).toBe("whites");
    expect(whites.file).toEqual(layers[1].file);
    // The layer as read is not written to.
    expect(rgbaAt(layers[1], 40, 60)[3]).toBe(ALPHA_BBOX_THRESHOLD - 1);
  });
});

describe("the split column and the sides", () => {
  const eyes = (rr: number, ll: number): Lm => ({
    eyes: { R: eye([20, 40, rr, 60]), L: eye([ll, 40, 130, 60]) },
  });
  it("is the half of the sum of the eye boxes' inner edges, rounded down", () => {
    expect(splitColumn(eyes(60, 90))).toBe(75);
    expect(splitColumn(eyes(61, 90))).toBe(75);
    expect(splitColumn(eyes(61, 91))).toBe(76);
  });

  it("puts the columns left of it on R, right of it on L, and counts the column apart, on an off-centre face", () => {
    const canvas = { width: 160, height: 80 };
    const lm = eyes(61, 90);
    const column = splitColumn(lm);
    const rgba = Buffer.alloc(160 * 80 * 4);
    for (const x of [column - 1, column, column + 1, column + 1]) {
      rgba.set([1, 2, 3, 255], (10 * 160 + x) * 4);
    }
    rgba.set([1, 2, 3, 255], (11 * 160 + column) * 4);
    const split = splitBySide(
      { part: "whites", rgba, file: canvas },
      canvas,
      column,
    );
    expect(column).toBe(75);
    expect(split.sides.R.pixels).toBe(1);
    expect(split.sides.R.mask[10 * 160 + 74]).toBe(1);
    expect(split.sides.L.pixels).toBe(1);
    expect(split.sides.L.mask[10 * 160 + 76]).toBe(1);
    expect(split.onColumn).toBe(2);
  });
});

describe("a side's references", () => {
  const n = CW.width * CW.height;
  const on = (m: Uint8Array) => m.reduce((s, v) => s + v, 0);
  it("reads E, the lash parts, the brow, the ellipse and the line off the roles and landmarks", () => {
    const refs = sideReferences({ roles: rolesOf() }, lm3(), CW);
    const R = refs.R;
    expect(R.eye![60 * CW.width + 31]).toBe(1);
    expect(R.eye![51 * CW.width + 31]).toBe(0);
    expect(R.eye![50 * CW.width + 40]).toBe(1);
    expect(R.eye![79 * CW.width + 60]).toBe(0);
    expect(on(R.lash!)).toBe(57 * 5);
    expect(on(R.lashLower!)).toBe(5 * 10);
    expect(on(R.lashes!)).toBe(57 * 5 + 50);
    expect(on(R.brow!)).toBe(53 * 9);
    expect(R.iris).toEqual({ cx: 60, cy: 65, rx: 12, ry: 12 });
    expect(R.browLine).toEqual({ line: lm3().brows!.R!.line, halfWidth: 6 });
    expect(refs.L.eye![60 * CW.width + 151]).toBe(1);
    expect(R.eye!.length).toBe(n);
  });

  it("takes an unwritten role as an absent reference, not an empty one", () => {
    const refs = sideReferences(
      { roles: rolesOf({ lash_lower: null, brow: null, iris: null }) },
      lm3(),
      CW,
    );
    expect(refs.R.lashLower).toBeNull();
    expect(on(refs.R.lashes!)).toBe(57 * 5);
    expect(refs.R.brow).toBeNull();
    expect(on(refs.R.eye!)).toBe(
      on(sideReferences({ roles: rolesOf() }, lm3(), CW).R.eye!),
    );
    const none = sideReferences(
      {
        roles: rolesOf({ eye: null, iris: null, lash: null, lash_lower: null }),
      },
      lm3(),
      CW,
    );
    expect(none.R.eye).toBeNull();
    expect(none.R.lashes).toBeNull();
    const noBrows = sideReferences(
      { roles: rolesOf() },
      { eyes: lm3().eyes },
      CW,
    );
    expect(noBrows.R.browLine).toBeNull();
  });
});

describe("faceFeatures.<part>: the rows of the table", () => {
  it("reads every part in place as passing, under its limit", () => {
    const r = read();
    expect(r.column).toBe(SPLIT);
    for (const p of r.parts) {
      expect(p.check.pass, `${p.part}: ${p.check.hint}`).toBe(true);
      expect(p.check.id).toBe(`faceFeatures.${p.part}`);
      expect(p.check.level).toBe("warn");
      expect(p.structural).toBe(false);
    }
    expect(r.registration.pass).toBe(true);
    expect(r.parts.map((p) => p.part)).toEqual([...FACE_FEATURE_PARTS]);
  });

  it("whites: 20 px down is outside the eye; the iris drawn in the white does not pass", () => {
    const down = read(withPart("whites", both([st(34, 73, 86, 97)])));
    const w = partOf(down, "whites");
    expect(w.check.pass).toBe(false);
    expect(w.structural).toBe(false);
    expect(w.check.value).toBeGreaterThan(0.05);
    expect(w.check.limit).toBe(0.05);
    expect(w.check.hint).toMatch(
      /more than 2 px outside the landmark cut's eye/,
    );

    const left = read(
      withPart(
        "whites",
        both([st(34, 53, 86, 77), st(49, 54, 71, 76, COLOUR.irises)]),
      ),
    );
    const l = partOf(left, "whites");
    expect(l.check.pass).toBe(false);
    expect(l.check.value).toBe(0);
    expect(l.check.hint).toMatch(/iris layer's paint/);
    expect(l.structural).toBe(false);
  });

  it("irises: a third of the ellipse sideways does not pass; hanging out of its white does not pass", () => {
    const side = read(withPart("irises", both([st(53, 54, 75, 76)])));
    const i = partOf(side, "irises");
    expect(i.check.pass).toBe(false);
    expect(i.check.hint).toMatch(/centre/);
    expect(i.check.value).toBe(0);

    const out = read({
      ...PLACE,
      whites: both([st(34, 53, 86, 62)]),
    });
    const o = partOf(out, "irises");
    expect(o.check.pass).toBe(false);
    expect(o.check.hint).toMatch(/outside its white/);
    // The short white is also short of the landmark cut's white: its own rule.
    expect(partOf(out, "whites").check.hint).toMatch(/lack the white/);
  });

  it("a white too faint to clip the iris is no white for the iris, nor for the landmark white", () => {
    const faint = read(
      withPart("whites", {
        R: [st(34, 53, 86, 77, undefined, 10)],
        L: PLACE.whites.L,
      }),
    );
    expect(partOf(faint, "irises").check.hint).toMatch(
      /R's irises paint lies more than 2 px outside its white/,
    );
    expect(partOf(faint, "whites").check.hint).toMatch(
      /visible white on R lies more than 2 px/,
    );
    const edge = read(
      withPart("whites", {
        R: [st(34, 53, 86, 77), st(33, 53, 33, 77, undefined, 40)],
        L: PLACE.whites.L,
      }),
    );
    expect(partOf(edge, "whites").check.pass).toBe(true);
    expect(partOf(edge, "irises").check.pass).toBe(true);
  });

  it.each([
    ["lashes_upper", /lacks the lash the cut found/],
    ["brows", /lacks the brow the cut found/],
    ["irises", /R's irises has no paint at alpha 128 or over/],
    ["lashes_lower", /R's lashes_lower has no paint at alpha 128 or over/],
  ] as const)(
    "%s: a layer at alpha 10 on one side does not pass, and `accept` overturns it",
    (part, rule) => {
      const faint = PLACE[part].R.map((s) => ({ ...s, a: 10 }));
      const r = read(withPart(part, { R: faint, L: PLACE[part].L }));
      const p = partOf(r, part);
      expect(p.check.pass).toBe(false);
      expect(p.structural).toBe(false);
      expect(p.check.hint).toMatch(rule);
      expect(decideFaceFeatures(r.registration, r.parts, [part]).used).toBe(
        true,
      );
    },
  );

  it("a faint upper lash does not stand for the white a lash covers", () => {
    // A white that passes only because the lash's paint covers the rest.
    const whites = { R: [st(42, 53, 86, 77)], L: PLACE.whites.L };
    expect(partOf(read({ ...PLACE, whites }), "whites").check.pass).toBe(true);
    const lash = PLACE.lashes_upper.R.map((s) => ({ ...s, a: 10 }));
    const r = read({
      ...PLACE,
      whites,
      lashes_upper: { R: lash, L: PLACE.lashes_upper.L },
    });
    expect(partOf(r, "whites").check.pass).toBe(false);
    expect(partOf(r, "whites").check.hint).toMatch(/visible white on R lies/);
  });

  it("whites: a white missing outside the iris's footprint does not pass, one side or both, and `accept` overturns it", () => {
    const footprint = [st(49, 54, 71, 76)];
    const oneSide = read(
      withPart("whites", { R: footprint, L: PLACE.whites.L }),
    );
    const w = partOf(oneSide, "whites");
    expect(w.check.pass).toBe(false);
    expect(w.structural).toBe(false);
    expect(w.check.hint).toMatch(
      /of the landmark cut's visible white on R lies more than 2 px from the paint of the whites and lash layers: the whites lack the white the cut found \(limit 0.2\)/,
    );
    expect(w.check.hint).not.toMatch(/white on L lies/);
    expect(w.check.value).toBe(0);

    const bothSides = read(withPart("whites", both(footprint)));
    const b = partOf(bothSides, "whites");
    expect(b.check.pass).toBe(false);
    expect(b.check.hint).toMatch(/white on R lies/);
    expect(b.check.hint).toMatch(/white on L lies/);
    expect(
      decideFaceFeatures(bothSides.registration, bothSides.parts).used,
    ).toBe(false);
    expect(
      decideFaceFeatures(bothSides.registration, bothSides.parts, ["whites"])
        .used,
    ).toBe(true);
  });

  it("lashes_lower: 12 px down and 12 px up into the eye do not pass", () => {
    for (const dy of [12, -12]) {
      const r = read(
        withPart("lashes_lower", both([st(36, 74 + dy, 84, 76 + dy)])),
      );
      const p = partOf(r, "lashes_lower");
      expect(p.check.pass, `dy ${dy}`).toBe(false);
      expect(p.check.value).toBeGreaterThan(0.1);
      expect(p.check.hint).toMatch(
        /outside or .* inside .*edge of the landmark cut's eye/,
      );
    }
  });

  it("lashes_upper: 20 px up does not pass; the lower outer corner in the landmark lash_lower reads in place", () => {
    const up = read(
      withPart("lashes_upper", both([st(32, 30, 88, 34), st(30, 35, 34, 44)])),
    );
    const u = partOf(up, "lashes_upper");
    expect(u.check.pass).toBe(false);
    expect(u.check.hint).toMatch(
      /more than 8 px from the landmark cut's lash and lash_lower/,
    );
    const inPlace = partOf(read(), "lashes_upper");
    expect(inPlace.check.pass).toBe(true);
    expect(inPlace.check.value).toBe(0);
  });

  it("lashes_upper: the lid line drawn into the upper layer as well as the lower does not pass", () => {
    // The landmark cut's lash_lower holds the lid line here so that the
    // first column reads in place and only the second rule can fail.
    const roles = rolesOf({
      lash_lower: [
        [30, 55, 34, 64],
        [36, 74, 84, 76],
      ],
    });
    const r = read(
      withPart(
        "lashes_upper",
        both([st(32, 50, 88, 54), st(30, 55, 34, 64), st(36, 74, 84, 76)]),
      ),
      { roles },
    );
    const p = partOf(r, "lashes_upper");
    expect(p.check.value).toBe(0);
    expect(p.check.pass).toBe(false);
    expect(p.structural).toBe(false);
    expect(p.check.hint).toMatch(
      /lower-lash layer's paint .* painted in this layer too/,
    );
  });

  it("lashes_upper: a lash far from the landmark lash fails the reverse rule", () => {
    const r = read(
      withPart("lashes_upper", both([st(32, 50, 50, 54), st(30, 55, 34, 64)])),
    );
    const p = partOf(r, "lashes_upper");
    expect(p.check.pass).toBe(false);
    expect(p.check.value).toBe(0);
    expect(p.check.hint).toMatch(
      /of the landmark cut's lash on R lies more than 4 px from the upper-lash layer/,
    );
  });

  it("creases: 20 px down onto the upper lash and 20 px up do not pass; in place passes", () => {
    for (const dy of [20, -20]) {
      const r = read(withPart("creases", both([st(36, 44 + dy, 84, 45 + dy)])));
      const p = partOf(r, "creases");
      expect(p.check.pass, `dy ${dy}`).toBe(false);
      expect(p.check.value).toBeGreaterThan(0.3);
      expect(p.check.limit).toBe(0.3);
      expect(p.check.hint).toMatch(/top edge/);
    }
  });

  it("brows: 10 px down and 10 px up do not pass", () => {
    for (const dy of [10, -10]) {
      const r = read(withPart("brows", both([st(36, 29 + dy, 84, 35 + dy)])));
      const p = partOf(r, "brows");
      expect(p.check.pass, `dy ${dy}`).toBe(false);
      expect(p.structural).toBe(false);
    }
    const down = partOf(
      read(withPart("brows", both([st(36, 39, 84, 45)]))),
      "brows",
    );
    expect(down.check.value).toBeGreaterThan(0.2);
    expect(down.check.hint).toMatch(
      /more than 6\+4 px from the landmark brow line/,
    );
    const up = partOf(
      read(withPart("brows", both([st(36, 19, 84, 25)]))),
      "brows",
    );
    expect(up.check.hint).toMatch(
      /of the landmark cut's brow on R lies more than 4 px from it/,
    );
  });
});

describe("faceFeatures.<part>: structural faults", () => {
  const structural = (r: ReturnType<typeof read>, part: FaceFeaturePart) => {
    const p = partOf(r, part);
    expect(p.check.pass).toBe(false);
    expect(p.structural).toBe(true);
    return p.check.hint;
  };

  it("a required side with no paint, and a side only under the floor", () => {
    for (const part of [
      "whites",
      "irises",
      "lashes_upper",
      "lashes_lower",
      "brows",
    ] as const) {
      const hint = structural(
        read(withPart(part, { R: PLACE[part].R, L: [] })),
        part,
      );
      expect(hint).toMatch(/L has no paint/);
    }
    const faint = read(
      withPart("whites", {
        R: PLACE.whites.R,
        L: [st(154, 53, 206, 77, undefined, ALPHA_BBOX_THRESHOLD - 1)],
      }),
    );
    expect(structural(faint, "whites")).toMatch(/L has no paint/);
  });

  it("creases on one side only; none on either side passes saying none was drawn", () => {
    expect(
      structural(
        read(withPart("creases", { R: PLACE.creases.R, L: [] })),
        "creases",
      ),
    ).toMatch(/L has no paint/);
    const none = partOf(read(withPart("creases", { R: [], L: [] })), "creases");
    expect(none.check.pass).toBe(true);
    expect(none.check.hint).toMatch(/none was drawn/);
    expect(none.check.value).toBeNull();
  });

  it("paint on the split column", () => {
    const r = read(
      withPart("whites", both([st(34, 53, 86, 77), st(SPLIT, 60, SPLIT, 61)])),
    );
    expect(structural(r, "whites")).toMatch(/2 px on the split column 120/);
  });

  it("no role of the landmark cut's to read the part against", () => {
    const roles = rolesOf({
      eye: null,
      iris: null,
      lash: null,
      lash_lower: null,
      brow: null,
    });
    const r = read(PLACE, { roles });
    for (const part of FACE_FEATURE_PARTS) {
      expect(structural(r, part)).toMatch(/landmark cut wrote no/);
    }
  });

  it("brow paint on a side the landmarks leave out is not handed on, and says so; none declared passes saying the layer is not used", () => {
    const lm = lm3();
    delete lm.brows!.L;
    const r = read(PLACE, { landmarks: lm });
    const p = partOf(r, "brows");
    expect(p.check.pass).toBe(true);
    expect(p.check.hint).toMatch(/L .* not handed on/);
    expect(r.layers.find((l) => l.part === "brows")!.sides.L.pixels).toBe(0);
    expect(
      r.layers.find((l) => l.part === "brows")!.sides.R.pixels,
    ).toBeGreaterThan(0);

    const none = partOf(
      read(PLACE, { landmarks: { eyes: lm3().eyes } }),
      "brows",
    );
    expect(none.check.pass).toBe(true);
    expect(none.check.hint).toMatch(/not used/);
    expect(none.check.value).toBeNull();
  });
});

describe("the pieces", () => {
  const patch = (part: FaceFeaturePart) =>
    read(
      withPart(part, {
        R: [...PLACE[part].R, st(20, 100, 22, 102, undefined, 100)],
        L: PLACE[part].L,
      }),
    );

  it("a small patch on the cheek keeps whites, upper lashes and creases from passing though it is under the share's limit, and is handed on", () => {
    for (const part of ["whites", "lashes_upper", "creases"] as const) {
      const r = patch(part);
      const p = partOf(r, part);
      expect(p.check.value, part).toBeLessThan(p.check.limit!);
      expect(p.check.pass, part).toBe(false);
      expect(p.structural).toBe(false);
      expect(p.check.hint).toMatch(/piece of 9 px at \[20, 100, 22, 102\]/);
      expect(p.check.hint).toMatch(/about \[\d+, \d+, \d+, \d+\]/);
      const layer = r.layers.find((l) => l.part === part)!;
      expect(layer.sides.R.mask[101 * CW.width + 21]).toBe(1);
      expect(rgbaAt(layer as unknown as FaceFeatureLayer, 21, 101)[3]).toBe(
        100,
      );
    }
  });

  it("carries the locator back through the registration, the crop and the file's size", () => {
    // The patch sits at canvas x 20..22 once laid back; as the model drew it,
    // 4 px right of that, in a file at twice the crop's size.
    const r = read(
      withPart("whites", {
        R: [...PLACE.whites.R, st(20, 100, 22, 102, undefined, 100)],
        L: PLACE.whites.L,
      }),
      { registration: { scale: 1, dx: -4, dy: 0, correlation: 0.95 } },
    );
    const hint = partOf(r, "whites").check.hint;
    const m = /about \[(\d+), (\d+), (\d+), (\d+)\]/.exec(hint)!;
    const [fx0, fy0, fx1, fy1] = m.slice(1).map(Number);
    // As passed: canvas x 24..26, y 100..102 -> file ((x - crop.x) * 2).
    const want = [
      (24 - CROP3.x) * 2,
      (100 - CROP3.y) * 2,
      (27 - CROP3.x) * 2 - 1,
      (103 - CROP3.y) * 2 - 1,
    ];
    expect(fx0 <= want[2] && fx1 >= want[0]).toBe(true);
    expect(fy0 <= want[3] && fy1 >= want[1]).toBe(true);
  });

  it("a single pixel 20 px off its part does not pass; one touching by a corner is no piece of its own", () => {
    const lone = read(
      withPart("whites", {
        R: [...PLACE.whites.R, st(20, 110, 20, 110)],
        L: PLACE.whites.L,
      }),
    );
    const l = partOf(lone, "whites");
    expect(l.check.pass).toBe(false);
    expect(l.check.hint).toMatch(/piece of 1 px at \[20, 110, 20, 110\]/);

    // The white's right edge runs down to (86, 81), more than 2 px below E.
    // (87, 82) touches that paint by a corner only: it joins it, so it counts
    // in the share and is no piece of its own. One column further it touches
    // nothing and is a piece.
    const strip = st(86, 53, 86, 81);
    const joined = partOf(
      read(
        withPart("whites", {
          R: [...PLACE.whites.R, strip, st(87, 82, 87, 82)],
          L: PLACE.whites.L,
        }),
      ),
      "whites",
    );
    expect(joined.check.value).toBeGreaterThan(
      partOf(
        read(
          withPart("whites", {
            R: [...PLACE.whites.R, strip],
            L: PLACE.whites.L,
          }),
        ),
        "whites",
      ).check.value!,
    );
    expect(joined.check.hint).not.toMatch(/piece of/);
    const apart = partOf(
      read(
        withPart("whites", {
          R: [...PLACE.whites.R, strip, st(88, 82, 88, 82)],
          L: PLACE.whites.L,
        }),
      ),
      "whites",
    );
    expect(apart.check.pass).toBe(false);
    expect(apart.check.hint).toMatch(/piece of 1 px at \[88, 82, 88, 82\]/);
  });

  it("a patch on the cheek just under the upper lash's outer end does not pass as a piece", () => {
    const r = read(
      withPart("lashes_upper", {
        R: [...PLACE.lashes_upper.R, st(30, 74, 32, 76, undefined, 100)],
        L: PLACE.lashes_upper.L,
      }),
    );
    const p = partOf(r, "lashes_upper");
    expect(p.check.value).toBeLessThan(p.check.limit!);
    expect(p.check.pass).toBe(false);
    expect(p.structural).toBe(false);
    expect(p.check.hint).toMatch(/piece of 9 px at \[30, 74, 32, 76\]/);
  });

  it("a layer of thousands of isolated specks is read as one hint, not a crash", () => {
    const big = { width: 1100, height: 1100 };
    const n = big.width * big.height;
    const eyeRole = (x0: number, x1: number): LayerPaint => {
      const alpha = new Float32Array(n);
      for (let y = 500; y < 540; y++)
        alpha.fill(1, y * big.width + x0, y * big.width + x1);
      return { rgb: new Float32Array(n * 3), alpha };
    };
    const roles = new Map([
      ["eye_R", eyeRole(100, 200)],
      ["eye_L", eyeRole(900, 1000)],
    ]);
    const rgba = Buffer.alloc(n * 4);
    // Every other pixel of every other row, far from both eyes: 300k pieces.
    for (let y = 0; y < 400; y += 2) {
      for (let x = 0; x < big.width; x += 2)
        rgba.set([9, 9, 9, 40], (y * big.width + x) * 4);
    }
    const layers = FACE_FEATURE_PARTS.map(
      (part): FaceFeatureLayer => ({
        part,
        rgba: part === "whites" ? rgba : Buffer.alloc(n * 4),
        file: big,
      }),
    );
    const r = readFaceFeatureParts({
      layers,
      canvas: big,
      crop: { x: 0, y: 0, w: big.width, h: big.height },
      landmarks: lm3(),
      cut: { roles },
      registration: IDENTITY,
    });
    const hint = partOf(r, "whites").check.hint;
    expect(partOf(r, "whites").check.pass).toBe(false);
    expect(hint).toMatch(/R's whites: \d+ more pieces stand wholly clear/);
    expect(hint.length).toBeLessThan(5000);
  });

  it("reads a piece on the L side, and only there", () => {
    const r = read(
      withPart("whites", {
        R: PLACE.whites.R,
        L: [...PLACE.whites.L, st(210, 100, 212, 102, undefined, 100)],
      }),
    );
    const p = partOf(r, "whites");
    expect(p.check.pass).toBe(false);
    expect(p.check.hint).toMatch(
      /L's whites: a piece of 9 px at \[210, 100, 212, 102\]/,
    );
    expect(p.check.hint).not.toMatch(/R's whites: a piece/);
  });

  it("out-of-place paint joined to paint in place counts in the share and is no piece", () => {
    const r = read(
      withPart("whites", {
        R: [st(34, 53, 86, 77), st(34, 78, 86, 85)],
        L: PLACE.whites.L,
      }),
    );
    const p = partOf(r, "whites");
    expect(p.check.value).toBeGreaterThan(0.05);
    expect(p.check.pass).toBe(false);
    expect(p.check.hint).not.toMatch(/piece of/);
  });
});

describe("faceFeatures.registration", () => {
  it("reads the correlation against REGISTRATION_MIN and passes in place", () => {
    const c = faceFeaturesRegistrationCheck({
      scale: 1,
      dx: 0,
      dy: 0,
      correlation: 0.9,
    });
    expect(c).toMatchObject({
      id: "faceFeatures.registration",
      level: "warn",
      pass: true,
      value: 0.9,
      limit: 0.8,
    });
    const low = faceFeaturesRegistrationCheck({
      scale: 1,
      dx: 0,
      dy: 0,
      correlation: 0.7,
    });
    expect(low.pass).toBe(false);
    expect(low.value).toBe(0.7);
  });

  it("does not pass on the search's edge, and with no registration", () => {
    const edge = faceFeaturesRegistrationCheck({
      scale: SEARCH_SCALES[0],
      dx: 0,
      dy: 0,
      correlation: 0.95,
    });
    expect(edge.pass).toBe(false);
    expect(edge.hint).toMatch(/edge of the search/);
    expect(
      faceFeaturesRegistrationCheck({
        scale: 1,
        dx: SEARCH_SHIFT,
        dy: 0,
        correlation: 0.95,
      }).pass,
    ).toBe(false);
    const both = faceFeaturesRegistrationCheck({
      scale: SEARCH_SCALES[0],
      dx: 0,
      dy: 0,
      correlation: 0.5,
    });
    expect(both.pass).toBe(false);
    expect(both.hint).toMatch(/correlate 0\.5 /);
    expect(both.hint).toMatch(/on the edge of the search \(scale /);
    const none = faceFeaturesRegistrationCheck(null);
    expect(none).toMatchObject({
      pass: false,
      value: null,
      limit: 0.8,
      level: "warn",
    });
  });
});

describe("the decision", () => {
  const reg = faceFeaturesRegistrationCheck(IDENTITY);
  const okParts = () => read().parts;
  const decide = (spec: Spec, accept: FaceFeaturePart[] = [], regCheck = reg) =>
    decideFaceFeatures(regCheck, read(spec).parts, accept);

  it("uses the set when all seven checks pass", () => {
    expect(decideFaceFeatures(reg, okParts())).toEqual({
      used: true,
      keptBack: [],
      accepted: [],
      notNeeded: [],
      couldNotOverturn: [],
    });
  });

  it("does not use it when a reading is over its limit or a piece stands out of place", () => {
    const d = decide(withPart("creases", both([st(36, 64, 84, 65)])));
    expect(d.used).toBe(false);
    expect(d.keptBack).toEqual(["faceFeatures.creases"]);
    const piece = decide({
      ...PLACE,
      whites: {
        R: [...PLACE.whites.R, st(20, 100, 22, 102)],
        L: PLACE.whites.L,
      },
    });
    expect(piece.keptBack).toEqual(["faceFeatures.whites"]);
  });

  it("uses it with that part in accept, handing on the rule overturned", () => {
    const spec = withPart("creases", both([st(36, 64, 84, 65)]));
    const parts = read(spec).parts;
    const d = decideFaceFeatures(reg, parts, ["creases"]);
    expect(d.used).toBe(true);
    expect(d.keptBack).toEqual([]);
    expect(d.accepted).toEqual([
      {
        id: "faceFeatures.creases",
        rule: partOf({ parts }, "creases").check.hint,
      },
    ]);
    expect(partOf({ parts }, "creases").check.pass).toBe(false);
  });

  it("uses it when the only failure is a piece and the part is named in accept", () => {
    const parts = read({
      ...PLACE,
      whites: {
        R: [...PLACE.whites.R, st(20, 100, 22, 102)],
        L: PLACE.whites.L,
      },
    }).parts;
    const d = decideFaceFeatures(reg, parts, ["whites"]);
    const check = partOf({ parts }, "whites").check;
    expect(d.used).toBe(true);
    expect(check.pass).toBe(false);
    expect(check.hint).toMatch(/piece of 9 px/);
    expect(d.accepted).toEqual([
      { id: "faceFeatures.whites", rule: check.hint },
    ]);
  });

  it("does not use it when the named part's fault is structural, or another part fails, or the registration fails", () => {
    const gone = withPart("irises", { R: PLACE.irises.R, L: [] });
    const s = decide(gone, ["irises"]);
    expect(s.used).toBe(false);
    expect(s.couldNotOverturn).toEqual(["faceFeatures.irises"]);
    expect(s.keptBack).toEqual(["faceFeatures.irises"]);

    const other = decide(withPart("creases", both([st(36, 64, 84, 65)])), [
      "brows",
    ]);
    expect(other.used).toBe(false);
    expect(other.keptBack).toEqual(["faceFeatures.creases"]);
    expect(other.notNeeded).toEqual(["brows"]);

    const lost = decideFaceFeatures(
      faceFeaturesRegistrationCheck(null),
      okParts(),
      [...FACE_FEATURE_PARTS],
    );
    expect(lost.used).toBe(false);
    expect(lost.keptBack).toEqual(["faceFeatures.registration"]);
    expect(lost.couldNotOverturn).toEqual(["faceFeatures.registration"]);
    expect(lost.notNeeded).toEqual([...FACE_FEATURE_PARTS]);
  });

  it("returns a named part whose check passed as not needed", () => {
    const d = decideFaceFeatures(reg, okParts(), ["brows", "whites"]);
    expect(d.used).toBe(true);
    expect(d.notNeeded).toEqual(["whites", "brows"]);
    expect(d.accepted).toEqual([]);
  });
});

// ---- building the used set ----

const N3 = CW.width * CW.height;
const at3 = (x: number, y: number) => y * CW.width + x;
const maskRect = (...rects: [number, number, number, number][]) => {
  const m = new Uint8Array(N3);
  for (const [x0, y0, x1, y1] of rects) {
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) m[at3(x, y)] = 1;
  }
  return m;
};
/** Laid in the rig's order: lower, then upper, alpha-over. */
function laid(lower: Buffer, upper: Buffer, i: number): number[] {
  const al = lower[i * 4 + 3] / 255;
  const au = upper[i * 4 + 3] / 255;
  const a = au + al * (1 - au);
  if (a === 0) return [0, 0, 0, 0];
  return [
    ...[0, 1, 2].map(
      (c) => (upper[i * 4 + c] * au + lower[i * 4 + c] * al * (1 - au)) / a,
    ),
    a * 255,
  ];
}
const layerOf = (layers: { part: string }[], part: FaceFeaturePart) =>
  layers.find((l) => l.part === part) as ReturnType<typeof splitBySide>;

const CORNER = { R: [28, 55, 36, 66], L: [148, 55, 156, 66] } as {
  R: [number, number, number, number];
  L: [number, number, number, number];
};

describe("the lash corner", () => {
  it("moves the upper paint inside the box under the upper lash, on both sides", () => {
    const before = read().layers;
    const r = applyLashCorner(before, CORNER, CW);
    for (const [side, ox] of [
      ["R", 0],
      ["L", 120],
    ] as const) {
      const upper = layerOf(r.layers, "lashes_upper");
      const lower = layerOf(r.layers, "lashes_lower");
      // The wing, 5 x 10 px, is gone from the upper lash and now in the lower.
      expect(rgbaAt(upper, 31 + ox, 60)[3]).toBe(0);
      expect(rgbaAt(lower, 31 + ox, 60)).toEqual([...COLOUR.lashes_upper, 255]);
      expect(upper.sides[side].mask[at3(31 + ox, 60)]).toBe(0);
      expect(lower.sides[side].mask[at3(31 + ox, 60)]).toBe(1);
      // The lash's body stays put.
      expect(rgbaAt(upper, 40 + ox, 52)[3]).toBe(255);
      expect(r.corners[side]).toMatchObject({
        applied: true,
        moved: 50,
        left: layerOf(before, "lashes_upper").sides[side].pixels - 50,
      });
      expect(upper.sides[side].pixels).toBe(r.corners[side]!.left);
    }
    // The layers handed in are not written to.
    expect(rgbaAt(layerOf(before, "lashes_upper"), 31, 60)[3]).toBe(255);
  });

  it("keeps a moved pixel's colour and alpha where the lower lash had none", () => {
    const spec = withPart("lashes_upper", {
      ...both([st(32, 50, 88, 54), st(30, 55, 34, 64, [10, 20, 30], 200)]),
    });
    const r = applyLashCorner(read(spec).layers, CORNER, CW);
    expect(rgbaAt(layerOf(r.layers, "lashes_lower"), 31, 60)).toEqual([
      10, 20, 30, 200,
    ]);
  });

  it("shows, laid in the rig's order, what the two layers showed before", () => {
    const spec: Spec = {
      ...PLACE,
      lashes_lower: both([
        st(36, 74, 84, 76),
        st(30, 58, 31, 58, [200, 60, 60], 128),
      ]),
      lashes_upper: both([
        st(32, 50, 88, 54),
        st(30, 55, 34, 64, [30, 20, 20], 200),
      ]),
    };
    const before = read(spec).layers;
    const after = applyLashCorner(before, CORNER, CW).layers;
    const [lb, ub] = [
      layerOf(before, "lashes_lower"),
      layerOf(before, "lashes_upper"),
    ];
    const [la, ua] = [
      layerOf(after, "lashes_lower"),
      layerOf(after, "lashes_upper"),
    ];
    const was = laid(lb.rgba, ub.rgba, at3(30, 58));
    const now = laid(la.rgba, ua.rgba, at3(30, 58));
    now.forEach((v, c) => expect(Math.abs(v - was[c])).toBeLessThanOrEqual(1));
    // No painted pixel of either layer is missing from both afterwards.
    for (let i = 0; i < N3; i++) {
      const was = lb.rgba[i * 4 + 3] > 0 || ub.rgba[i * 4 + 3] > 0;
      const now = la.rgba[i * 4 + 3] > 0 || ua.rgba[i * 4 + 3] > 0;
      expect(now).toBe(was);
    }
  });

  it("leaves a side without a box untouched", () => {
    const before = read().layers;
    const r = applyLashCorner(before, { R: CORNER.R }, CW);
    expect(r.corners.L).toBeUndefined();
    expect(layerOf(r.layers, "lashes_upper").sides.L).toBe(
      layerOf(before, "lashes_upper").sides.L,
    );
    expect(rgbaAt(layerOf(r.layers, "lashes_upper"), 151, 60)[3]).toBe(255);
    expect(applyLashCorner(before, undefined, CW).layers).toEqual(before);
  });

  it("moves nothing for a box holding no upper-lash paint", () => {
    const before = read().layers;
    const r = applyLashCorner(before, { R: [100, 100, 110, 110] }, CW);
    expect(r.corners.R).toMatchObject({ applied: true, moved: 0 });
    expect(
      layerOf(r.layers, "lashes_upper").rgba.equals(
        layerOf(before, "lashes_upper").rgba,
      ),
    ).toBe(true);
  });

  it("does not apply a box that would leave the side's upper lash no paint", () => {
    const before = read().layers;
    const r = applyLashCorner(before, { R: [28, 48, 92, 66] }, CW);
    expect(r.corners.R).toMatchObject({ applied: false, moved: 0 });
    expect(r.corners.R!.left).toBe(
      layerOf(before, "lashes_upper").sides.R.pixels,
    );
    expect(layerOf(r.layers, "lashes_upper").sides.R.pixels).toBe(
      r.corners.R!.left,
    );
    expect(rgbaAt(layerOf(r.layers, "lashes_upper"), 40, 52)[3]).toBe(255);
  });
});

const PIC = (fill: (x: number, y: number) => number) => {
  const rgb = new Float32Array(N3 * 3);
  for (let y = 0; y < CW.height; y++) {
    for (let x = 0; x < CW.width; x++)
      rgb.fill(fill(x, y), at3(x, y) * 3, at3(x, y) * 3 + 3);
  }
  return { rgb };
};
const E_MASKS = () => ({
  R: maskRect([30, 52, 90, 78]),
  L: maskRect([150, 52, 210, 78]),
});

describe("the whites' shift", () => {
  it("brings a lighter white to the picture's mean over the sample", () => {
    // 200 everywhere but under the iris, the lashes, the crease and a hair
    // pixel, where the picture is 50: left in, they would drag the mean.
    const hair = maskRect([40, 60, 40, 60], [160, 60, 160, 60]);
    const pic = PIC((x, y) => {
      const under =
        (y >= 54 &&
          y <= 76 &&
          ((x >= 49 && x <= 71) || (x >= 169 && x <= 191))) ||
        (y >= 50 && y <= 54) ||
        (y >= 74 &&
          y <= 76 &&
          ((x >= 36 && x <= 84) || (x >= 156 && x <= 204))) ||
        (y >= 44 && y <= 45) ||
        (y >= 64 &&
          y <= 66 &&
          ((x >= 40 && x <= 44) || (x >= 160 && x <= 164))) ||
        ((x === 40 || x === 160) && y === 60);
      return under ? 50 : 200;
    });
    // A crease drawn over part of the white (picture 50 under it too).
    const spec = {
      ...withPart("whites", both([st(34, 53, 86, 77, [212, 212, 212])])),
      creases: both([st(36, 44, 84, 45), st(40, 64, 44, 66)]),
    };
    const r = shiftWhites(read(spec).layers, { pic, eye: E_MASKS(), hair });
    const white = layerOf(r.layers, "whites");
    expect(r.shift.R).toEqual([-12, -12, -12]);
    expect(r.shift.L).toEqual([-12, -12, -12]);
    for (const [x, y] of [
      [40, 60],
      [60, 60],
      [40, 70],
      [160, 70],
    ]) {
      expect(rgbaAt(white, x, y)).toEqual([200, 200, 200, 255]);
    }
  });

  it("leaves a side with no sample pixel unshifted and says so", () => {
    const pic = PIC(() => 200);
    const spec = withPart(
      "whites",
      both([st(34, 53, 86, 77, [212, 212, 212])]),
    );
    const before = read(spec).layers;
    const r = shiftWhites(before, {
      pic,
      eye: { R: null, L: E_MASKS().L },
      hair: new Uint8Array(N3),
    });
    expect(r.shift.R).toBeNull();
    expect(r.shift.L).toEqual([-12, -12, -12]);
    expect(rgbaAt(layerOf(r.layers, "whites"), 40, 70)).toEqual([
      212, 212, 212, 255,
    ]);
    expect(rgbaAt(layerOf(r.layers, "whites"), 160, 70)).toEqual([
      200, 200, 200, 255,
    ]);
  });

  it("leaves a partly transparent pixel out of the sample but shifts it", () => {
    const pic = PIC(() => 200);
    const spec = withPart("whites", {
      R: [
        st(34, 53, 86, 77, [212, 212, 212]),
        st(34, 70, 34, 70, [100, 100, 100], 100),
      ],
      L: [st(154, 53, 206, 77, [212, 212, 212])],
    });
    const r = shiftWhites(read(spec).layers, {
      pic,
      eye: E_MASKS(),
      hair: new Uint8Array(N3),
    });
    expect(r.shift.R).toEqual([-12, -12, -12]);
    expect(rgbaAt(layerOf(r.layers, "whites"), 34, 70)).toEqual([
      88, 88, 88, 100,
    ]);
  });
});

describe("the roles of a used set", () => {
  it("writes crease, eye, iris, lash, lash_lower and brow per side from the paint", () => {
    const roles = faceFeatureRoles(read().layers);
    expect([...roles.keys()].sort()).toEqual(
      [
        ...["crease", "eye", "iris", "lash", "lash_lower", "brow"].flatMap(
          (r) => [`${r}_L`, `${r}_R`],
        ),
      ].sort(),
    );
    const eyeR = roles.get("eye_R")!;
    expect(eyeR.alpha[at3(40, 70)]).toBe(1);
    expect([
      ...eyeR.rgb.subarray(at3(40, 70) * 3, at3(40, 70) * 3 + 3),
    ]).toEqual(COLOUR.whites);
    expect(eyeR.alpha[at3(160, 70)]).toBe(0);
    expect(roles.get("eye_L")!.alpha[at3(160, 70)]).toBe(1);
    expect(roles.get("brow_R")!.alpha[at3(60, 32)]).toBe(1);
  });

  it("writes a brow only on a side the landmarks declare", () => {
    const lm = lm3();
    const roles = faceFeatureRoles(
      read(PLACE, { landmarks: { eyes: lm.eyes, brows: { R: lm.brows!.R } } })
        .layers,
    );
    expect(roles.has("brow_R")).toBe(true);
    expect(roles.has("brow_L")).toBe(false);
  });
});

describe("the creases held to the face", () => {
  const paint = (alpha: number[]) => ({
    rgb: new Float32Array(alpha.length * 3).fill(9),
    alpha: Float32Array.from(alpha),
  });

  it("drops a crease's paint past the face, and a crease with none left", () => {
    const roles = new Map([
      ["crease_L", paint([1, 0.5, 1, 0])],
      ["crease_R", paint([0, 0, 1, 1])],
      ["eye_L", paint([1, 1, 1, 1])],
    ]);
    holdCreasesToFace(roles, paint([1, 0.2, 0, 0]));
    expect([...roles.keys()]).toEqual(["crease_L", "eye_L"]);
    expect([...roles.get("crease_L")!.alpha]).toEqual([1, 0.5, 0, 0]);
    expect([...roles.get("eye_L")!.alpha]).toEqual([1, 1, 1, 1]);
  });
});

const cutOf = (over: Partial<FeatureCut> = {}): FeatureCut => {
  const roles = rolesOf();
  roles.set("nose", {
    rgb: new Float32Array(N3 * 3),
    alpha: new Float32Array(N3),
  });
  roles.get("eye_R")!.rgb.fill(7);
  return {
    roles,
    holes: new Uint8Array(N3),
    skin: new Float32Array(N3 * 3).fill(1),
    skinSources: new Uint8Array(N3).fill(1),
    mouth: new Uint8Array(N3),
    creases: { R: new Uint8Array(N3), L: new Uint8Array(N3) },
    checks: [],
    ...over,
  };
};
const ctxOf = (
  face: Uint8Array = new Uint8Array(N3).fill(1),
  hair = new Uint8Array(N3),
) => {
  const rgb = new Float32Array(N3 * 3).fill(200);
  return {
    pic: {
      ...CW,
      rgb,
      alpha: new Float32Array(N3).fill(1),
      background: "transparent" as const,
    },
    labels: {
      face,
      hair,
      skin: new Uint8Array(N3).fill(1),
      solid: new Uint8Array(N3).fill(1),
      classes: new Uint8Array(N3).fill(SKIN),
    } as never,
  };
};
const decided = (
  spec: Spec,
  lm: Lm = lm3(),
  accept: FaceFeaturePart[] = [],
) => {
  const reading = read(spec, { landmarks: lm });
  return {
    reading,
    decision: decideFaceFeatures(reading.registration, reading.parts, accept),
  };
};
const applyArgs = (over: Record<string, unknown> = {}) => ({
  ctx: ctxOf(),
  features: cutOf(),
  ...decided(PLACE),
  crop: CROP3,
  registration: IDENTITY,
  ...over,
});

describe("applying a used set to the feature cut", () => {
  it("replaces the eye and brow roles and removes the ones the set does not write", () => {
    const lm = lm3();
    const features = cutOf();
    const r = applyFaceFeatures(
      applyArgs({
        features,
        ...decided(PLACE, { eyes: lm.eyes, brows: { R: lm.brows!.R } }),
      }) as never,
    );
    expect(r.report.used).toBe(true);
    const roles = r.features.roles;
    // The white is shifted to the picture's tone (200), not the cut's 7.
    expect(roles.get("eye_R")!.rgb[at3(40, 70) * 3]).toBe(200);
    expect(roles.has("brow_L")).toBe(false);
    expect(roles.has("brow_R")).toBe(true);
    expect(roles.get("nose")).toBe(features.roles.get("nose"));
    expect(r.features.mouth).toBe(features.mouth);
    expect(r.features.checks).toBe(features.checks);
  });

  it("samples the white's tone only where the landmark cut shows white, not under its iris and lashes", () => {
    // The generated iris is smaller than the landmark cut's: the ring of the
    // landmark iris it leaves bare, and the landmark lashes, are 50 in the
    // picture, the white beside them 200.
    const ctx = ctxOf();
    const dark = (x: number, y: number) =>
      [0, 120].some(
        (ox) =>
          (x >= 48 + ox && x <= 72 + ox && y >= 53 && y <= 77) ||
          (x >= 32 + ox && x <= 88 + ox && y >= 50 && y <= 54) ||
          (x >= 30 + ox && x <= 34 + ox && y >= 55 && y <= 64),
      );
    for (let y = 0; y < CW.height; y++) {
      for (let x = 0; x < CW.width; x++) {
        ctx.pic.rgb.fill(
          dark(x, y) ? 50 : 200,
          at3(x, y) * 3,
          at3(x, y) * 3 + 3,
        );
      }
    }
    const small = { ...PLACE, irises: both([st(52, 57, 68, 73)]) };
    const args = applyArgs({ ctx, ...decided(small) });
    expect(args.decision.used).toBe(true);
    const r = applyFaceFeatures(args as never);
    // The white layer is 240: 200 - 240 on both sides.
    expect(r.report.whitesShift).toEqual({
      R: [-40, -40, -40],
      L: [-40, -40, -40],
    });
  });

  it("adds the paint to the holes, grown by the cutter's edge, and fills the skin again", () => {
    const features = cutOf();
    const r = applyFaceFeatures(applyArgs({ features }) as never);
    const { holes } = r.features;
    // The white ends on row 77: EYE_EDGE below it is a hole, one more is not.
    expect(holes[at3(60, 77 + EYE_EDGE)]).toBe(1);
    expect(holes[at3(60, 77 + EYE_EDGE + 1)]).toBe(0);
    // The brow's top is row 29, with its own edge.
    expect(holes[at3(60, 29 - BROW_EDGE)]).toBe(1);
    expect(holes[at3(60, 29 - BROW_EDGE - 1)]).toBe(0);
    // The skin is made again off the larger holes.
    expect(r.features.skinSources).not.toBe(features.skinSources);
    expect(r.features.skinSources[at3(60, 70)]).toBe(0);
    expect(r.features.skin).not.toBe(features.skin);
    // The input is not written to.
    expect(features.holes[at3(60, 70)]).toBe(0);
  });

  it("does not take a hair pixel inside a brow's paint into the holes", () => {
    const face = new Uint8Array(N3).fill(1);
    face[at3(60, 32)] = 0;
    const hair = new Uint8Array(N3);
    hair[at3(60, 32)] = 1;
    const r = applyFaceFeatures(applyArgs({ ctx: ctxOf(face, hair) }) as never);
    expect(r.features.holes[at3(60, 32)]).toBe(0);
    expect(r.features.holes[at3(61, 32)]).toBe(1);
    expect(r.zone![at3(60, 32)]).toBe(1);
  });

  it("clears the cutter's detached crease where a generated crease replaces it", () => {
    const creases = {
      R: maskRect([36, 43, 84, 43]),
      L: maskRect([156, 43, 204, 43]),
    };
    const r = applyFaceFeatures(
      applyArgs({ features: cutOf({ creases }) }) as never,
    );
    expect(r.features.holes[at3(60, 43)]).toBe(1);
    expect(r.features.holes[at3(180, 43)]).toBe(1);
    expect(r.features.holes[at3(60, 43 - CREASE_EDGE)]).toBe(1);
    expect(r.features.holes[at3(60, 43 - CREASE_EDGE - 1)]).toBe(0);
  });

  it("takes the generated crease's paint, grown past the lid's shading along it, into the holes", () => {
    const r = applyFaceFeatures(applyArgs() as never);
    // The crease is rows 44 and 45; nothing else's paint or edge reaches row 40.
    expect(r.features.holes[at3(60, 44)]).toBe(1);
    expect(r.features.holes[at3(60, 44 - CREASE_EDGE)]).toBe(1);
    expect(r.features.holes[at3(60, 44 - CREASE_EDGE - 1)]).toBe(0);
  });

  it("leaves the cutter's crease on the face when no crease was drawn", () => {
    const creases = {
      R: maskRect([36, 41, 84, 41]),
      L: maskRect([156, 41, 204, 41]),
    };
    const none = decided(withPart("creases", { R: [], L: [] }));
    const r = applyFaceFeatures(
      applyArgs({ features: cutOf({ creases }), ...none }) as never,
    );
    // Row 41 is clear of every other part's paint and its edge.
    expect(none.decision.used).toBe(true);
    expect(r.features.holes[at3(60, 41)]).toBe(0);
    expect(r.features.roles.has("crease_R")).toBe(false);
    expect(r.features.roles.has("crease_L")).toBe(false);
    expect(r.report.paint.creases).toEqual({ R: 0, L: 0 });
  });

  it("returns the crease layers, the zone and the report", () => {
    const features = cutOf();
    const r = applyFaceFeatures(
      applyArgs({ features, lashCorner: CORNER }) as never,
    );
    const crease = r.features.roles.get("crease_R")!;
    expect(crease.alpha[at3(60, 44)]).toBe(1);
    expect([
      ...crease.rgb.subarray(at3(60, 44) * 3, at3(60, 44) * 3 + 3),
    ]).toEqual(COLOUR.creases);
    expect(crease.alpha[at3(60, 60)]).toBe(0);
    expect(r.features.roles.get("crease_L")!.alpha[at3(60, 44)]).toBe(0);
    // The zone is the paint and the pixels added to the holes.
    expect(r.zone![at3(60, 44)]).toBe(1);
    expect(r.zone![at3(60, 79)]).toBe(1);
    expect(r.zone![at3(60, 100)]).toBe(0);
    let zone = 0;
    for (const v of r.zone!) zone += v;
    expect(r.report).toMatchObject({
      crop: CROP3,
      registration: IDENTITY,
      used: true,
      keptBack: [],
      accepted: [],
      notNeeded: [],
      couldNotOverturn: [],
      zone,
      whitesShift: { R: [-40, -40, -40], L: [-40, -40, -40] },
    });
    expect(r.report.paint.creases).toEqual({ R: 98, L: 98 });
    expect(r.report.lashCorner.R).toMatchObject({ applied: true, moved: 50 });
    expect(r.report.lashCorner.L).toMatchObject({ applied: true, moved: 50 });
    // The corner's paint is written in lash_lower and not in lash.
    expect(r.features.roles.get("lash_R")!.alpha[at3(31, 60)]).toBe(0);
    expect(r.features.roles.get("lash_lower_R")!.alpha[at3(31, 60)]).toBe(1);
  });

  it("hands back the feature cut as given when the set is not used", () => {
    const features = cutOf();
    const bad = decided(
      withPart("whites", both([st(34, 73, 86, 77), st(40, 100, 42, 102)])),
    );
    expect(bad.decision.used).toBe(false);
    const r = applyFaceFeatures(
      applyArgs({ features, ...bad, lashCorner: CORNER }) as never,
    );
    expect(r.features).toBe(features);
    expect(r.zone).toBeNull();
    expect(r.report).toMatchObject({
      used: false,
      keptBack: expect.arrayContaining(["faceFeatures.whites"]),
      zone: 0,
      lashCorner: {},
      whitesShift: { R: null, L: null },
    });
    expect(r.report.paint.whites.R).toBeGreaterThan(0);
  });
});
