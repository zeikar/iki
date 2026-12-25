/**
 * `lift_eye_set` on a small synthetic face (`helpers/eye-set-face.ts`): the
 * redraws it makes, the registration and colour it recovers, the layers it
 * lifts, and what it refuses.
 */

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { liftEyeSet, type LiftEyeSetInput } from "../src/eye-set-lift";
import { viewIllustrationGrid } from "../src/illustration-grid";
import {
  BACKDROP,
  CROP,
  EYE_X,
  EYE_Y,
  H,
  OLD,
  VIEW_BACKDROP,
  W,
  both,
  FRINGE,
  STRAND,
  FRINGE_X,
  FRINGE_Y,
  leftovers,
  makeFixture,
  scene,
  skinAt,
  writeRaw,
  writeRedraw,
  type Fixture,
  type Look,
  type Redraw,
} from "./helpers/eye-set-face";

const createdDirs: string[] = [];
function tmpDir(): string {
  const d = fs.mkdtempSync(
    path.join(process.cwd(), "node_modules", ".iki-mcp-eye-lift-"),
  );
  createdDirs.push(d);
  return d;
}
afterAll(() => {
  for (const d of createdDirs) fs.rmSync(d, { recursive: true, force: true });
});

async function readRaw(file: string) {
  const { data, info } = await sharp(file)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

let fixture: Fixture;
beforeAll(async () => {
  fixture = await makeFixture(tmpDir());
}, 120_000);

function input(
  redrawPath: string,
  over: Partial<LiftEyeSetInput> = {},
): LiftEyeSetInput {
  return {
    imagePath: fixture.opaque,
    layersDir: fixture.layers,
    redrawPath,
    crop: CROP,
    expression: "laugh",
    outputDir: tmpDir(),
    ...over,
  };
}

async function redrawOf(
  look: Look,
  over: Partial<Redraw> = {},
  name = "redraw.png",
): Promise<string> {
  return writeRedraw(path.join(tmpDir(), name), {
    look,
    backdrop: BACKDROP,
    ...over,
  });
}

async function ok(i: LiftEyeSetInput) {
  const r = await liftEyeSet(i);
  if (!r.ok) throw new Error(r.error);
  return r;
}

const LINE: Look = { eyes: both("line"), browDy: 0 };
const FILLED: Look = { eyes: both("filled"), browDy: 0 };

/** The alpha-weighted layer's pixel at a canvas point. */
async function layer(file: string) {
  const img = await readRaw(file);
  return {
    ...img,
    at: (x: number, y: number) => {
      const i = (y * img.width + x) * 4;
      return [...img.data.subarray(i, i + 4)];
    },
  };
}

/** Alpha of 128 or over: the box of the layer's paint. */
function paintBox(img: { data: Buffer; width: number; height: number }) {
  let x0 = img.width;
  let y0 = img.height;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      if (img.data[(y * img.width + x) * 4 + 3] < 128) continue;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
  }
  return [x0, y0, x1, y1];
}

describe("liftEyeSet refusals that name the input", () => {
  it("refuses an expression that is not a plain identifier before any path is built", async () => {
    const redraw = await redrawOf(LINE);
    for (const expression of ["../x", "a b", ""]) {
      const i = input(redraw, { expression });
      const r = await liftEyeSet(i);
      expect(r.ok).toBe(false);
      if (!r.ok)
        expect(r.error).toMatch(/expression must be a plain identifier/);
      expect(fs.readdirSync(i.outputDir)).toEqual([]);
    }
  });

  it("refuses an existing eyes_<expression> and leaves its files alone", async () => {
    const redraw = await redrawOf(LINE);
    const i = input(redraw);
    const old = path.join(i.outputDir, "eyes_laugh");
    fs.mkdirSync(old);
    fs.writeFileSync(path.join(old, "eyes_L.png"), "earlier");
    const r = await liftEyeSet(i);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/eyes_laugh.*another directory/);
    expect(fs.readdirSync(old)).toEqual(["eyes_L.png"]);
    expect(fs.readFileSync(path.join(old, "eyes_L.png"), "utf8")).toBe(
      "earlier",
    );
  });

  it("refuses a crop past the canvas, a fractional one and a layer of another size", async () => {
    const redraw = await redrawOf(LINE);
    const past = input(redraw, { crop: { ...CROP, y: 400 } });
    const fraction = input(redraw, { crop: { ...CROP, x: 340.5 } });
    const other = tmpDir();
    for (const f of fs.readdirSync(fixture.layers)) {
      fs.copyFileSync(path.join(fixture.layers, f), path.join(other, f));
    }
    await sharp({
      create: {
        width: 40,
        height: 40,
        channels: 4,
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      },
    })
      .png()
      .toFile(path.join(other, "iris_L.png"));
    const wrong = input(redraw, { layersDir: other });
    const missing = tmpDir();
    fs.copyFileSync(
      path.join(fixture.layers, "eye_L.png"),
      path.join(missing, "eye_L.png"),
    );
    const none = input(redraw, { layersDir: missing });
    for (const [i, what] of [
      [past, /crop .* is not inside/],
      [fraction, /crop must be/],
      [wrong, /layersDir\/iris_L\.png is 40x40/],
      [none, /layersDir has no eye_R\.png/],
    ] as const) {
      const r = await liftEyeSet(i);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toMatch(what);
      expect(fs.readdirSync(i.outputDir)).toEqual([]);
    }
  });

  it("refuses a layersDir with no face.png, and one whose face layer shows no bare skin round an eye, naming the input", async () => {
    const redraw = await redrawOf(LINE);
    const noFace = tmpDir();
    const bare = tmpDir();
    for (const f of fs.readdirSync(fixture.layers)) {
      if (f !== "face.png") {
        fs.copyFileSync(path.join(fixture.layers, f), path.join(noFace, f));
      }
      fs.copyFileSync(path.join(fixture.layers, f), path.join(bare, f));
    }
    await sharp({
      create: {
        width: W,
        height: H,
        channels: 4,
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      },
    })
      .png()
      .toFile(path.join(bare, "face.png"));
    for (const [layersDir, what] of [
      [noFace, /layersDir has no face\.png/],
      [bare, /layersDir\/face\.png: the [LR] eye has no bare skin/],
    ] as const) {
      const i = input(redraw, { layersDir });
      const r = await liftEyeSet(i);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toMatch(what);
      expect(fs.readdirSync(i.outputDir)).toEqual([]);
    }
  });

  it("refuses a redraw of another aspect and a crop that does not hold the windows", async () => {
    const wide = path.join(tmpDir(), "wide.png");
    await writeRaw(wide, 840, 300, 3, () => [200, 160, 140]);
    const aspect = input(wide);
    const narrow = input(await redrawOf(LINE), {
      crop: { x: 430, y: 150, w: 200, h: 300 },
    });
    // The crop's redraw: its own size.
    const small = path.join(tmpDir(), "small.png");
    await writeRaw(small, 200, 300, 3, (x, y) => skinAt(x, y));
    narrow.redrawPath = small;
    for (const [i, what] of [
      [aspect, /redraw is 840x300/],
      [narrow, /crop does not hold the L eye's window/],
    ] as const) {
      const r = await liftEyeSet(i);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toMatch(what);
      expect(fs.readdirSync(i.outputDir)).toEqual([]);
    }
  });
});

describe("liftEyeSet", () => {
  it("refuses a redraw that cannot be registered to the picture, naming the redraw, and writes nothing", async () => {
    const flat = path.join(tmpDir(), "flat.png");
    await writeRaw(flat, CROP.w, CROP.h, 3, () => [214, 172, 150]);
    const i = input(flat);
    const r = await liftEyeSet(i);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/^redraw: it could not be registered/);
    expect(fs.readdirSync(i.outputDir)).toEqual([]);
  });

  it("registers a redraw shifted 3 px, scaled 1.01 and colour shifted, and reports the colour it removed", async () => {
    const redraw = await redrawOf(LINE, {
      scale: 1.01,
      dx: 3,
      dy: -2,
      colour: [6, -4, 9],
    });
    const r = await ok(input(redraw));
    expect(Math.abs(r.registration.scale - 1.01)).toBeLessThanOrEqual(0.005);
    expect(Math.abs(r.registration.dx - 3)).toBeLessThanOrEqual(1);
    expect(Math.abs(r.registration.dy + 2)).toBeLessThanOrEqual(1);
    expect(r.registration.correlation).toBeGreaterThan(0.9);
    const [a, b, c] = r.colourOffset;
    expect(Math.abs(a + 6)).toBeLessThanOrEqual(1);
    expect(Math.abs(b - 4)).toBeLessThanOrEqual(1);
    expect(Math.abs(c + 9)).toBeLessThanOrEqual(1);
    expect(r.outsideChangedShare).toBeLessThan(0.02);
    expect(r.sides.L.eyePx).toBeGreaterThan(0);
  });

  it("lifts a line eye: the stroke alone, no white or skin, the crease and the speck under the cover", async () => {
    const redraw = await redrawOf(LINE);
    const r = await ok(input(redraw));
    expect(r.warnings).toEqual([]);
    for (const side of ["L", "R"] as const) {
      const eyes = await layer(r.entry.eyes[side]);
      const cx = EYE_X[side];
      // The stroke's crown, dark.
      const crown = eyes.at(cx, EYE_Y + 6 - 16 + 1);
      expect(crown[3]).toBeGreaterThan(200);
      expect(crown[0]).toBeLessThan(120);
      // Nothing but the stroke: no white, and no pixel in the skin's colour,
      // which would show as a pale mark where a turn or a nod moves the eye
      // layer off the face it was drawn on.
      let solid = 0;
      let skinned = 0;
      for (let y = EYE_Y - 40; y <= EYE_Y + 40; y++) {
        for (let x = cx - 60; x <= cx + 60; x++) {
          const [pr, pg, pb, pa] = eyes.at(x, y);
          // The feather's rim takes the stroke's edge colour, softened.
          if (pa < 200) continue;
          solid++;
          const skin = skinAt(x + 0.5, y + 0.5);
          const off = Math.max(
            Math.abs(pr - skin[0]),
            Math.abs(pg - skin[1]),
            Math.abs(pb - skin[2]),
          );
          if (off <= 8) skinned++;
        }
      }
      expect(solid).toBeGreaterThan(100);
      // Only the stroke's own edge: a halo of the redraw's skin round it would
      // ride the eye lattice and show as a pale mark off the face.
      expect(skinned).toBeLessThan(0.05 * solid);

      // The cover hides the crease and the speck: over the face layer they
      // leave nothing over 12 levels from the skin.
      const cover = await layer(r.entry.covers[side]);
      let checked = 0;
      for (let y = EYE_Y - 40; y <= EYE_Y + 20; y++) {
        for (let x = cx - 50; x <= cx + 50; x++) {
          const left = leftovers(x + 0.5, y + 0.5, side);
          if (!left.crease && !left.speck) continue;
          const face = scene(x + 0.5, y + 0.5, { ...OLD, eyes: both("gone") })!;
          const skin = scene(x + 0.5, y + 0.5, { ...OLD, eyes: both("skin") })!;
          const [cr, cg, cb, ca] = cover.at(x, y);
          const a = ca / 255;
          const shown = [cr, cg, cb].map((v, k) => v * a + face[k] * (1 - a));
          for (let k = 0; k < 3; k++) {
            expect(Math.abs(shown[k] - skin[k])).toBeLessThanOrEqual(12);
          }
          checked++;
        }
      }
      expect(checked).toBeGreaterThan(100);

      // The cover is skin and nothing else (it rides the face plate and the
      // eye layer hides it only at rest): the brows and the old eye's marks
      // are not in it.
      for (let y = EYE_Y - 60; y <= EYE_Y + 40; y++) {
        for (let x = cx - 60; x <= cx + 60; x++) {
          const [cr, cg, cb, ca] = cover.at(x, y);
          if (ca === 0) continue;
          const skin = skinAt(x + 0.5, y + 0.5);
          expect(Math.abs(cr - skin[0])).toBeLessThanOrEqual(16);
          expect(Math.abs(cg - skin[1])).toBeLessThanOrEqual(16);
          expect(Math.abs(cb - skin[2])).toBeLessThanOrEqual(16);
        }
      }
    }
  });

  it("leaves a mark the redraw drew apart from the new eye out of both layers", async () => {
    const redraw = await redrawOf({ ...LINE, dot: true });
    const r = await ok(input(redraw));
    for (const side of ["L", "R"] as const) {
      const [x, y] = [EYE_X[side] - 18, EYE_Y + 12];
      // The eye layer rides the eye lattice and the cover the face plate: a
      // mark in either shows where the two come apart.
      expect((await layer(r.entry.eyes[side])).at(x, y)[3]).toBe(0);
      const [cr, cg, cb, ca] = (await layer(r.entry.covers[side])).at(x, y);
      expect(ca).toBe(255);
      const skin = skinAt(x + 0.5, y + 0.5);
      expect(Math.abs(cr - skin[0])).toBeLessThanOrEqual(12);
      expect(Math.abs(cg - skin[1])).toBeLessThanOrEqual(12);
      expect(Math.abs(cb - skin[2])).toBeLessThanOrEqual(12);
    }
  });

  it("lifts a filled eye larger than the old one: white, iris, lash", async () => {
    const redraw = await redrawOf(FILLED, { k: 2 });
    const r = await ok(input(redraw));
    for (const side of ["L", "R"] as const) {
      const eyes = await layer(r.entry.eyes[side]);
      const cx = EYE_X[side];
      expect(eyes.at(cx + 24, EYE_Y)[3]).toBe(255);
      expect(eyes.at(cx + 24, EYE_Y).slice(0, 3)).toEqual([240, 240, 245]);
      const iris = eyes.at(cx, EYE_Y + 1);
      expect(iris[2]).toBeGreaterThan(iris[0] + 40);
      const lash = eyes.at(cx, EYE_Y - 24);
      expect(lash[3]).toBe(255);
      expect(lash[0]).toBeLessThan(80);
      const [x0, y0, x1, y1] = paintBox(eyes);
      // The old eye spans 62 x 39.
      expect(x1 - x0 + 1).toBeGreaterThan(70);
      expect(y1 - y0 + 1).toBeGreaterThan(44);
      expect(r.sides[side].eyeBox[0]).toBeLessThanOrEqual(x0);
    }
  });

  it("drops a nudged brow, counted, and keeps the eye's crease and speck in the region", async () => {
    const redraw = await redrawOf({ ...LINE, browDy: -4 });
    const r = await ok(input(redraw));
    expect(r.sides.L.dropped).toBeGreaterThan(50);
    expect(r.sides.R.dropped).toBeGreaterThan(50);
    const plain = await ok(input(await redrawOf(LINE)));
    expect(plain.sides.L.dropped).toBe(0);
    expect(r.sides.L.region).toBe(plain.sides.L.region);
    expect(r.sides.L.eyePx).toBe(plain.sides.L.eyePx);
    // The cover reaches the crease and the speck.
    const cover = await layer(r.entry.covers.L);
    const cx = EYE_X.L;
    expect(cover.at(cx + 35, EYE_Y - 4)[3]).toBe(255);
    expect(cover.at(cx, EYE_Y - 26)[3]).toBe(255);
  }, 120_000);

  it("refuses the picture's own crop passed back, naming the side, and writes nothing", async () => {
    const dir = tmpDir();
    const view = path.join(dir, "crop.png");
    const v = await viewIllustrationGrid({
      imagePath: fixture.transparent,
      outputPath: view,
      crop: CROP,
      grid: false,
    });
    expect(v.ok).toBe(true);
    const i = input(view, { imagePath: fixture.transparent });
    const r = await liftEyeSet(i);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/the L eye is not changed/);
    expect(fs.readdirSync(i.outputDir)).toEqual([]);
  });

  it("refuses the crop passed back resampled or compressed, naming the side, and writes nothing", async () => {
    const dir = tmpDir();
    const view = path.join(dir, "crop.png");
    expect(
      (
        await viewIllustrationGrid({
          imagePath: fixture.opaque,
          outputPath: view,
          crop: CROP,
          grid: false,
        })
      ).ok,
    ).toBe(true);
    // What an image model hands back: the crop at another size and back (a
    // non-integer factor), and a JPEG of it.
    const up = await sharp(view)
      .resize(1024, undefined, { kernel: "lanczos3" })
      .toBuffer();
    const resized = path.join(dir, "resized.png");
    await sharp(up)
      .resize(CROP.w, CROP.h, { fit: "fill", kernel: "lanczos3" })
      .png()
      .toFile(resized);
    const jpeg = path.join(dir, "copy.jpg");
    await sharp(up).jpeg({ quality: 80 }).toFile(jpeg);
    for (const file of [resized, jpeg]) {
      const i = input(file);
      const r = await liftEyeSet(i);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toMatch(/the L eye is not changed.*under 5%/);
      expect(fs.readdirSync(i.outputDir)).toEqual([]);
    }
  });

  it("refuses a redraw that is not a PNG, JPEG or WebP, or is over the pixel limit, and writes nothing", async () => {
    const svg = path.join(tmpDir(), "redraw.svg");
    fs.writeFileSync(
      svg,
      '<svg xmlns="http://www.w3.org/2000/svg" width="340" height="225"><rect width="340" height="225" fill="#c8a08c"/></svg>',
    );
    const big = path.join(tmpDir(), "big.png");
    await sharp({
      create: {
        width: 6000,
        height: 3970,
        channels: 3,
        background: { r: 200, g: 160, b: 140 },
      },
    })
      .png()
      .toFile(big);
    for (const [file, what] of [
      [svg, /^redraw must be a PNG, JPEG or WebP, not svg/],
      [big, /^redraw is 6000x3970 = 23820000 px, over the 16777216 px limit/],
    ] as const) {
      const i = input(file);
      const r = await liftEyeSet(i);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toMatch(what);
      expect(fs.readdirSync(i.outputDir)).toEqual([]);
    }
  });

  it("refuses a redraw file that is cut short, naming the redraw", async () => {
    const good = await redrawOf(LINE);
    const cut = path.join(tmpDir(), "cut.png");
    fs.writeFileSync(cut, fs.readFileSync(good).subarray(0, 300));
    const i = input(cut);
    const r = await liftEyeSet(i);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/^redraw: /);
    expect(fs.readdirSync(i.outputDir)).toEqual([]);
  });

  it("refuses a redraw that wiped one eye to skin, naming that side, and writes nothing", async () => {
    const look: Look = { eyes: { L: "line", R: "skin" }, browDy: 0 };
    const redraw = await redrawOf(look);
    const i = input(redraw);
    const r = await liftEyeSet(i);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/the R eye holds no paint/);
    expect(fs.readdirSync(i.outputDir)).toEqual([]);
  });

  it("lifts a picture with real transparency around the head as it lifts the opaque one", async () => {
    // The redraw's own transparency is flattened onto the view's backdrop, as
    // the picture's is: a redraw that is clear there comes out the same.
    const solid = await redrawOf(FILLED, { backdrop: VIEW_BACKDROP });
    const clear = path.join(tmpDir(), "clear.png");
    const { data } = await sharp(solid)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    for (let i = 0; i < data.length; i += 4) {
      if (
        data[i] === VIEW_BACKDROP[0] &&
        data[i + 1] === VIEW_BACKDROP[1] &&
        data[i + 2] === VIEW_BACKDROP[2]
      ) {
        data[i + 3] = 0;
      }
    }
    await sharp(data, { raw: { width: CROP.w, height: CROP.h, channels: 4 } })
      .png()
      .toFile(clear);
    const opaque = await ok(input(await redrawOf(FILLED)));
    for (const file of [solid, clear]) {
      const r = await ok(input(file, { imagePath: fixture.transparent }));
      expect(r.outsideChangedShare).toBeLessThan(0.01);
      for (const side of ["L", "R"] as const) {
        expect(r.sides[side].eyePx).toBeGreaterThan(0);
        for (let k = 0; k < 4; k++) {
          expect(
            Math.abs(r.sides[side].eyeBox[k] - opaque.sides[side].eyeBox[k]),
          ).toBeLessThanOrEqual(2);
        }
      }
    }
  }, 120_000);

  it("writes four canvas-sized layers into a new directory, the same bytes on a second run", async () => {
    const redraw = await redrawOf(LINE, { scale: 1.005, dx: 2, dy: 1 });
    const a = await ok(input(redraw));
    const b = await ok(input(redraw));
    expect(path.basename(a.dir)).toBe("eyes_laugh");
    expect(a.dir).not.toBe(b.dir);
    expect(fs.readdirSync(a.dir).sort()).toEqual([
      "cover_L.png",
      "cover_R.png",
      "eyes_L.png",
      "eyes_R.png",
    ]);
    for (const name of fs.readdirSync(a.dir)) {
      expect(
        fs
          .readFileSync(path.join(a.dir, name))
          .equals(fs.readFileSync(path.join(b.dir, name))),
      ).toBe(true);
    }
    const img = await readRaw(a.entry.eyes.L);
    expect([img.width, img.height]).toEqual([W, H]);
    expect(a.entry).toEqual({
      expression: "laugh",
      eyes: {
        L: path.join(a.dir, "eyes_L.png"),
        R: path.join(a.dir, "eyes_R.png"),
      },
      covers: {
        L: path.join(a.dir, "cover_L.png"),
        R: path.join(a.dir, "cover_R.png"),
      },
    });
  }, 120_000);
});

/** Whether the redraw draws something besides skin within 4 px of a pixel. */
function nearPaint(x: number, y: number, shade: Look["shade"]): boolean {
  for (let dy = -4; dy <= 4; dy++) {
    for (let dx = -4; dx <= 4; dx++) {
      const a = scene(x + dx + 0.5, y + dy + 0.5, { ...LINE, shade })!;
      const b = scene(x + dx + 0.5, y + dy + 0.5, {
        ...OLD,
        eyes: both("skin"),
        shade,
      })!;
      if (a.some((v, k) => v !== b[k])) return true;
    }
  }
  return false;
}

describe("liftEyeSet on shaded skin", () => {
  const LOOK = (shade: Look["shade"]): Look => ({ ...LINE, shade });

  it.each(["band", "blush"] as const)(
    "follows a %s across the eyes in the cover and keeps it out of the eye layer",
    async (shade) => {
      const dir = tmpDir();
      const shadedFixture = await makeFixture(dir, { shade });
      const plain = await ok(input(await redrawOf(LINE)));
      const r = await ok(
        input(await redrawOf(LOOK(shade)), {
          imagePath: shadedFixture.opaque,
          layersDir: shadedFixture.layers,
        }),
      );
      expect(r.warnings).toEqual([]);
      for (const side of ["L", "R"] as const) {
        // The eye layer is the stroke as in the unshaded case: the shade is
        // skin, not paint.
        const a = plain.sides[side];
        const b = r.sides[side];
        expect(Math.abs(b.eyePx - a.eyePx)).toBeLessThanOrEqual(0.05 * a.eyePx);
        for (let k = 0; k < 4; k++) {
          expect(Math.abs(b.eyeBox[k] - a.eyeBox[k])).toBeLessThanOrEqual(2);
        }
        // The cover holds the shaded skin, not one colour for the window: it
        // is within a few levels of the redraw's skin wherever it is opaque.
        const cover = await layer(r.entry.covers[side]);
        const cx = EYE_X[side];
        let checked = 0;
        let wrong = 0;
        let sum = 0;
        for (let y = EYE_Y - 40; y <= EYE_Y + 50; y++) {
          for (let x = cx - 50; x <= cx + 50; x++) {
            const [cr, cg, cb, ca] = cover.at(x, y);
            if (ca < 255) continue;
            const skin = scene(x + 0.5, y + 0.5, {
              ...OLD,
              eyes: both("skin"),
              shade,
            })!;
            // Under the new eye's stroke (and the brow) the cover is a fill
            // that crosses the shade's edge: the eye layer hides it at rest.
            // Everywhere the redraw is skin, the cover is that skin.
            if (nearPaint(x, y, shade)) continue;
            const off = Math.max(
              ...[cr, cg, cb].map((v, k) => Math.abs(v - skin[k])),
            );
            sum += off;
            if (off > 6) wrong++;
            checked++;
          }
        }
        expect(checked).toBeGreaterThan(1000);
        // Within a few levels of the shaded skin nearly everywhere: only the
        // rows where the shade's own edge crosses the region (a few px of
        // the blush's top) are filled from the unshaded side. One colour for
        // the window is 27 levels off across the whole band.
        expect(wrong).toBeLessThan(0.06 * checked);
        expect(sum / checked).toBeLessThan(2);
      }
    },
    120_000,
  );
});

describe("liftEyeSet under a light fringe", () => {
  it("keeps the hair out of the cover and reads the skin as it is without it", async () => {
    const withFringe = await makeFixture(tmpDir(), { fringe: true });
    const plain = await ok(input(await redrawOf(LINE)));
    const r = await ok(
      input(await redrawOf({ ...LINE, fringe: true }), {
        imagePath: withFringe.opaque,
        layersDir: withFringe.layers,
      }),
    );
    expect(r.warnings).toEqual([]);
    for (const side of ["L", "R"] as const) {
      const cover = await layer(r.entry.covers[side]);
      const base = await layer(plain.entry.covers[side]);
      const cx = EYE_X[side];
      let checked = 0;
      let wrong = 0;
      let sum = 0;
      for (let y = EYE_Y - 40; y <= EYE_Y + 40; y++) {
        for (let x = cx - 50; x <= cx + 50; x++) {
          const [cr, cg, cb, ca] = cover.at(x, y);
          const [br, bg, bb, ba] = base.at(x, y);
          if (ca < 255 || ba < 255) continue;
          const c = [cr, cg, cb];
          const skin = skinAt(x + 0.5, y + 0.5);
          const dist = (to: number[]) =>
            Math.max(...c.map((v, k) => Math.abs(v - to[k])));
          // Nothing of the cover is nearer the hair than the skin.
          expect(dist(skin)).toBeLessThan(dist(FRINGE));
          if (y <= FRINGE_Y[1] + 2 || x < FRINGE_X[0] || x > FRINGE_X[1]) {
            continue;
          }
          const off = Math.max(
            Math.abs(cr - br),
            Math.abs(cg - bg),
            Math.abs(cb - bb),
          );
          sum += off;
          if (off > 8) wrong++;
          checked++;
        }
      }
      expect(checked).toBeGreaterThan(1000);
      expect(wrong).toBeLessThan(0.02 * checked);
      expect(sum / checked).toBeLessThan(1);
    }
  }, 120_000);
});

describe("liftEyeSet's cover and eye layer against the face round them", () => {
  it("meets a swell in the skin the redraw flattened: no step at the cover's edge", async () => {
    const swell = await makeFixture(tmpDir(), { swell: true });
    const r = await ok(
      input(await redrawOf(LINE), {
        imagePath: swell.opaque,
        layersDir: swell.layers,
      }),
    );
    expect(r.warnings).toEqual([]);
    for (const side of ["L", "R"] as const) {
      // The step as the report states it, and as the layers show it: where the
      // cover fades out, against the picture's own skin.
      expect(r.sides[side].edgeStep.mean).toBeLessThan(2);
      const cover = await layer(r.entry.covers[side]);
      let n = 0;
      let sum = 0;
      for (let y = EYE_Y - 60; y <= EYE_Y + 60; y++) {
        for (let x = EYE_X[side] - 90; x <= EYE_X[side] + 90; x++) {
          const [cr, cg, cb, ca] = cover.at(x, y);
          if (ca === 0 || ca === 255) continue;
          const skin = scene(x + 0.5, y + 0.5, {
            ...OLD,
            eyes: both("skin"),
            swell: true,
          })!;
          // Where the picture has no paint: the brows and the hair band are
          // not bare skin.
          if (Math.abs(y - (EYE_Y - 38)) < 5 || y < 236) continue;
          sum += Math.max(
            Math.abs(cr - skin[0]),
            Math.abs(cg - skin[1]),
            Math.abs(cb - skin[2]),
          );
          n++;
        }
      }
      expect(n).toBeGreaterThan(200);
      // The uncorrected cover is 5 to 12 levels off here (the swell's size).
      expect(sum / n).toBeLessThan(2);
    }
  }, 120_000);

  it("leaves a strand of hair the redraw moved out of the eye layer", async () => {
    const withStrand = await makeFixture(tmpDir(), { strand: 0 });
    const strandInput = (redraw: string) =>
      input(redraw, {
        imagePath: withStrand.opaque,
        layersDir: withStrand.layers,
      });
    const plain = await ok(strandInput(await redrawOf({ ...LINE, strand: 0 })));
    const moved = await ok(strandInput(await redrawOf({ ...LINE, strand: 4 })));
    for (const side of ["L", "R"] as const) {
      const eyes = await layer(moved.entry.eyes[side]);
      const out = side === "L" ? 1 : -1;
      let onStrand = 0;
      for (let y = EYE_Y - 30; y <= EYE_Y + 30; y++) {
        for (let sx = 33; sx < 46; sx++) {
          if (eyes.at(EYE_X[side] + out * sx, y)[3] > 0) onStrand++;
        }
      }
      expect(onStrand).toBe(0);
      expect(
        Math.abs(moved.sides[side].eyePx - plain.sides[side].eyePx),
      ).toBeLessThanOrEqual(0.03 * plain.sides[side].eyePx);
      expect(moved.sides[side].dropped).toBeLessThan(moved.sides[side].region);
    }
    expect(STRAND[2]).toBeGreaterThan(200);
  }, 120_000);
});
