import { afterAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { pictureView, viewIllustrationGrid } from "../src/illustration-grid";
import { readPictureOnCanvas } from "../src/illustration";

// Temp dirs live UNDER cwd (node_modules is gitignored) so they satisfy the
// working-directory confinement of the output path.
const createdDirs: string[] = [];
function tmpDir(): string {
  const d = fs.mkdtempSync(
    path.join(process.cwd(), "node_modules", ".iki-mcp-grid-"),
  );
  createdDirs.push(d);
  return d;
}
afterAll(() => {
  for (const d of createdDirs) fs.rmSync(d, { recursive: true, force: true });
});

const GREY = 128;

/** A flat grey 550x825 picture: 1100x1650 on the canvas, each pixel 2x2. */
async function writePicture(dir: string): Promise<string> {
  const file = path.join(dir, "pic.png");
  await sharp({
    create: {
      width: 550,
      height: 825,
      channels: 3,
      background: { r: GREY, g: GREY, b: GREY },
    },
  })
    .png()
    .toFile(file);
  return file;
}

async function pixels(file: string) {
  const { data, info } = await sharp(file)
    .raw()
    .toBuffer({ resolveWithObject: true });
  const at = (x: number, y: number) => {
    const i = (y * info.width + x) * info.channels;
    return [data[i], data[i + 1], data[i + 2]];
  };
  return { width: info.width, height: info.height, at };
}

describe("viewIllustrationGrid", () => {
  it("defaults to the whole canvas at zoom 1 with a line every 50 px", async () => {
    const dir = tmpDir();
    const imagePath = await writePicture(dir);
    const outputPath = path.join(dir, "grid.png");
    const r = await viewIllustrationGrid({ imagePath, outputPath });
    expect(r).toEqual({
      ok: true,
      path: fs.realpathSync(outputPath),
      crop: { x: 0, y: 0, w: 1100, h: 1650 },
      zoom: 1,
      step: 50,
      canvas: { width: 1100, height: 1650 },
    });
    const img = await pixels(outputPath);
    expect([img.width, img.height]).toEqual([1100, 1650]);
    // Away from the labels: a line on column 500, plain picture beside it.
    expect(img.at(500, 777)).not.toEqual([GREY, GREY, GREY]);
    expect(img.at(501, 777)).toEqual([GREY, GREY, GREY]);
    expect(img.at(777, 1200)).not.toEqual([GREY, GREY, GREY]);
    expect(img.at(777, 1201)).toEqual([GREY, GREY, GREY]);
  });

  it("draws the crop at its zoom, the grid on canvas coordinates, labelled along the top", async () => {
    const dir = tmpDir();
    const imagePath = await writePicture(dir);
    const outputPath = path.join(dir, "zoom.png");
    const r = await viewIllustrationGrid({
      imagePath,
      outputPath,
      crop: { x: 330, y: 410, w: 100, h: 60 },
      zoom: 4,
      step: 25,
    });
    expect(r).toMatchObject({
      ok: true,
      crop: { x: 330, y: 410, w: 100, h: 60 },
      zoom: 4,
    });
    const img = await pixels(outputPath);
    expect([img.width, img.height]).toEqual([400, 240]);
    // Canvas column 350 is output column (350 - 330) * 4 = 80; row 425 is 60.
    expect(img.at(80, 200)).not.toEqual([GREY, GREY, GREY]);
    expect(img.at(81, 200)).toEqual([GREY, GREY, GREY]);
    expect(img.at(300, 60)).not.toEqual([GREY, GREY, GREY]);
    expect(img.at(300, 61)).toEqual([GREY, GREY, GREY]);
    // The label "350" draws yellow ink just right of its line, at the top.
    let ink = 0;
    for (let y = 0; y < 20; y++) {
      for (let x = 82; x < 120; x++) {
        const [cr, cg, cb] = img.at(x, y);
        if (cr > 200 && cg > 200 && cb < 80) ink++;
      }
    }
    expect(ink).toBeGreaterThan(20);
    // And "425" down the left edge, just under its row line.
    ink = 0;
    for (let y = 62; y < 80; y++) {
      for (let x = 0; x < 40; x++) {
        const [cr, cg, cb] = img.at(x, y);
        if (cr > 200 && cg > 200 && cb < 80) ink++;
      }
    }
    expect(ink).toBeGreaterThan(20);
  });

  it("writes the crop alone with grid: false, the pixels pictureView gives, over an opaque picture and one with real transparency", async () => {
    const dir = tmpDir();
    // 1100 wide, so the canvas is the picture's own pixels: a colour ramp, and
    // in the transparent one a left half that is clear.
    const make = async (name: string, channels: 3 | 4) => {
      const buf = Buffer.alloc(1100 * 60 * channels);
      for (let y = 0; y < 60; y++) {
        for (let x = 0; x < 1100; x++) {
          const i = (y * 1100 + x) * channels;
          buf[i] = x % 256;
          buf[i + 1] = (y * 4) % 256;
          buf[i + 2] = 90;
          if (channels === 4) buf[i + 3] = x < 550 ? 0 : x < 560 ? 128 : 255;
        }
      }
      const file = path.join(dir, name);
      await sharp(buf, { raw: { width: 1100, height: 60, channels } })
        .png()
        .toFile(file);
      return file;
    };
    const crop = { x: 530, y: 10, w: 40, h: 30 };
    for (const [name, channels] of [
      ["opaque.png", 3],
      ["clear.png", 4],
    ] as const) {
      const imagePath = await make(name, channels);
      for (const zoom of [1, 3]) {
        const outputPath = path.join(dir, `view-${name}-${zoom}.png`);
        const r = await viewIllustrationGrid({
          imagePath,
          outputPath,
          crop,
          zoom,
          grid: false,
        });
        expect(r).toMatchObject({ ok: true, crop, zoom });
        const written = await sharp(outputPath)
          .raw()
          .toBuffer({ resolveWithObject: true });
        expect([written.info.width, written.info.height]).toEqual([
          crop.w * zoom,
          crop.h * zoom,
        ]);
        const want = pictureView(
          await readPictureOnCanvas(imagePath),
          crop,
          zoom,
        );
        expect(written.data.equals(want.rgb)).toBe(true);
      }
    }
    // The clear half shows the view's backdrop, the opaque half its paint.
    const clear = await pixels(path.join(dir, "view-clear.png-1.png"));
    expect(clear.at(0, 0)).toEqual([64, 160, 96]);
    expect(clear.at(39, 0)).toEqual([(530 + 39) % 256, 40, 90]);
    // The same crop with the grid draws lines on it.
    const gridded = path.join(dir, "gridded.png");
    await viewIllustrationGrid({
      imagePath: path.join(dir, "clear.png"),
      outputPath: gridded,
      crop,
      step: 10,
    });
    expect((await pixels(gridded)).at(0, 20)).not.toEqual([64, 160, 96]);
  });

  it("refuses landmarks with grid: false, writing nothing", async () => {
    const dir = tmpDir();
    const imagePath = await writePicture(dir);
    const outputPath = path.join(dir, "never.png");
    const r = await viewIllustrationGrid({
      imagePath,
      outputPath,
      grid: false,
      landmarks: { nose: [10, 10, 20, 20] },
    });
    expect(r).toMatchObject({ ok: false });
    expect(r.ok === false && r.error).toMatch(/grid: false .* landmarks/);
    expect(fs.existsSync(outputPath)).toBe(false);
  });

  it("clamps a crop that runs off the canvas", async () => {
    const dir = tmpDir();
    const imagePath = await writePicture(dir);
    const r = await viewIllustrationGrid({
      imagePath,
      outputPath: path.join(dir, "edge.png"),
      crop: { x: 1050.5, y: -20, w: 200, h: 80 },
      zoom: 2,
    });
    expect(r).toMatchObject({
      ok: true,
      crop: { x: 1050, y: 0, w: 50, h: 60 },
    });
    const img = await pixels(path.join(dir, "edge.png"));
    expect([img.width, img.height]).toEqual([100, 120]);
  });

  it("draws a landmark box through the centres of the pixels it names, and skips shapes it does not know", async () => {
    const dir = tmpDir();
    const imagePath = await writePicture(dir);
    const plain = path.join(dir, "plain.png");
    const marked = path.join(dir, "marked.png");
    const crop = { x: 300, y: 300, w: 200, h: 200 };
    await viewIllustrationGrid({ imagePath, outputPath: plain, crop, zoom: 2 });
    const r = await viewIllustrationGrid({
      imagePath,
      outputPath: marked,
      crop,
      zoom: 2,
      landmarks: {
        nose: [380, 420, 440, 470],
        unknown: "not a shape",
        nested: { odd: { a: 1 } },
      },
    });
    expect(r.ok).toBe(true);
    const a = await pixels(plain);
    const b = await pixels(marked);
    // The box's bottom edge runs through the centre of canvas row 470: output
    // row (470.5 - 300) * 2 = 341, in the key's colour, a dark stroke inside
    // it (row 340) and a light one outside (row 342); row 339 untouched.
    expect(b.at(221, 341).slice(0, 3)).toEqual([255, 64, 64]);
    expect(b.at(221, 340).slice(0, 3)).toEqual([0, 0, 0]);
    expect(b.at(221, 342).slice(0, 3)).toEqual([255, 255, 255]);
    expect(b.at(221, 339)).toEqual(a.at(221, 339));
    // Inside the box, off its edge and its label: untouched.
    const inside = [221, 2 * (450 - 300)] as const;
    expect(b.at(...inside)).toEqual(a.at(...inside));
  });

  it.each([
    ["light", 245],
    ["dark", 15],
  ] as const)(
    "draws every landmark so it reads over %s paint, at zoom 1 and 6",
    async (_name, level) => {
      const dir = tmpDir();
      const imagePath = path.join(dir, "flat.png");
      await sharp({
        create: {
          width: 550,
          height: 550,
          channels: 3,
          background: { r: level, g: level, b: level },
        },
      })
        .png()
        .toFile(imagePath);
      // One shape of each kind, under keys of every colour the cycle has.
      const landmarks: Record<string, unknown> = {
        box: [500, 500, 540, 530],
        iris: { cx: 600, cy: 520, rx: 12, ry: 15 },
        line: [
          [500, 560],
          [560, 575],
        ],
        skinSeeds: [[620, 570]],
        a: [0, 0, 1, 1],
        b: [0, 0, 1, 1],
        frontHair: [
          [640, 500],
          [680, 500],
          [680, 540],
        ],
      };
      const luma = (p: number[]) =>
        0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2];
      for (const zoom of [1, 6]) {
        const crop = { x: 490, y: 490, w: 200, h: 100 };
        const out = path.join(dir, `z${zoom}.png`);
        const r = await viewIllustrationGrid({
          imagePath,
          outputPath: out,
          crop,
          zoom,
          step: 1000,
          landmarks,
        });
        expect(r.ok).toBe(true);
        const img = await pixels(out);
        // Each shape's own stretch of the view, clear of every label, holds
        // a px far from the paint.
        for (const [x0, y0, x1, y1] of [
          [500, 500, 540, 530],
          [588, 505, 612, 535],
          [554, 570, 560, 577],
          [678, 525, 682, 541],
        ]) {
          let best = 0;
          for (
            let y = (y0 - crop.y) * zoom;
            y <= (y1 - crop.y + 1) * zoom;
            y++
          ) {
            for (
              let x = (x0 - crop.x) * zoom;
              x <= (x1 - crop.x + 1) * zoom;
              x++
            ) {
              best = Math.max(best, Math.abs(luma(img.at(x, y)) - level));
            }
          }
          expect(best, `zoom ${zoom} [${x0}, ${y0}]`).toBeGreaterThan(160);
        }
      }
    },
  );

  it("draws ellipses, polylines and point markers by shape", async () => {
    const dir = tmpDir();
    const imagePath = await writePicture(dir);
    const plain = path.join(dir, "plain.png");
    const marked = path.join(dir, "marked.png");
    await viewIllustrationGrid({ imagePath, outputPath: plain });
    const r = await viewIllustrationGrid({
      imagePath,
      outputPath: marked,
      landmarks: {
        eyes: { L: { iris: { cx: 700, cy: 900, rx: 40, ry: 60 } } },
        skull: [
          [210, 1210],
          [290, 1210],
          [290, 1290],
        ],
        brow: [
          [410, 1210],
          [490, 1210],
          [490, 1290],
        ],
        bodyOnly: [
          [
            [210, 1410],
            [290, 1410],
            [290, 1490],
          ],
        ],
        sideHair: {
          L: [
            [410, 1410],
            [490, 1410],
            [490, 1490],
          ],
        },
        skinSeeds: [[820, 1420]],
        paintSeeds: [[920, 1420]],
        samples: { hair: { base: [[620, 1520]] } },
      },
    });
    expect(r.ok).toBe(true);
    const a = await pixels(plain);
    const b = await pixels(marked);
    const changed = (x: number, y: number) =>
      b.at(x, y).join() !== a.at(x, y).join();
    expect(changed(740, 900)).toBe(true); // the ellipse's right end
    expect(changed(700, 900)).toBe(false); // its centre
    expect(changed(250, 1210)).toBe(true); // the skull's top edge
    // Closed: the edge back from the last point to the first.
    expect(changed(250, 1250)).toBe(true);
    // Open under any other key: no edge back to the first point.
    expect(changed(490, 1250)).toBe(true);
    expect(changed(450, 1250)).toBe(false);
    // Each bodyOnly polygon closes too, and each side lock's.
    expect(changed(250, 1450)).toBe(true);
    expect(changed(450, 1450)).toBe(true);
    expect(changed(820, 1420)).toBe(true); // a seed marker
    expect(changed(920, 1420)).toBe(true); // a paint seed's marker
    expect(changed(620, 1520)).toBe(true); // a sample marker
  });

  it("labels a shape in view even when its label's anchor is off it", async () => {
    const dir = tmpDir();
    const imagePath = await writePicture(dir);
    const plain = path.join(dir, "plain.png");
    const marked = path.join(dir, "marked.png");
    // A step past the crop: no grid labels to cover the landmark's.
    const view = { crop: { x: 300, y: 300, w: 200, h: 200 }, step: 500 };
    await viewIllustrationGrid({ imagePath, outputPath: plain, ...view });
    await viewIllustrationGrid({
      imagePath,
      outputPath: marked,
      ...view,
      // Its top, and the label above it, lie above the view.
      landmarks: { nose: [350, 250, 450, 400] },
    });
    const a = await pixels(plain);
    const b = await pixels(marked);
    // The label is moved down to the view's top edge, at the box's left.
    expect(b.at(60, 10)).not.toEqual(a.at(60, 10));
    expect(b.at(60, 10)[0]).toBeLessThan(GREY);
  });

  it("refuses a bad zoom, step, crop and output path, writing nothing", async () => {
    const dir = tmpDir();
    const imagePath = await writePicture(dir);
    const outputPath = path.join(dir, "no.png");
    const refuse = async (extra: object, message: RegExp) => {
      const r = await viewIllustrationGrid({ imagePath, outputPath, ...extra });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toMatch(message);
    };
    await refuse({ zoom: 0 }, /zoom must be an integer in 1\.\.8, not 0/);
    await refuse({ zoom: 9 }, /zoom must be an integer in 1\.\.8/);
    await refuse({ zoom: 1.5 }, /zoom must be an integer/);
    await refuse({ step: 4 }, /step must be an integer of at least 5, not 4/);
    await refuse(
      { crop: { x: 2000, y: 0, w: 10, h: 10 } },
      /crop .* misses the 1100x1650 canvas/,
    );
    await refuse({ crop: { x: 0, y: 0, w: 0, h: 10 } }, /positive size/);
    await refuse({ zoom: 8 }, /the view would be 8800x13200 .* over/);
    await refuse(
      { outputPath: path.join(dir, "grid.jpg") },
      /output path must end in \.png/,
    );
    await refuse(
      { outputPath: path.join(os.tmpdir(), "grid.png") },
      /escapes the working directory/,
    );
    expect(fs.existsSync(outputPath)).toBe(false);
  });

  describe("outputWidth", () => {
    const BACKDROP = [64, 160, 96];

    /** 2200x120 on a 1100x60 canvas: the picture's columns alternate black and
     *  white, which the canvas's 2:1 scaling averages to grey; the left half
     *  of the transparent one is clear. */
    async function writeStripes(dir: string, channels: 3 | 4, name: string) {
      const buf = Buffer.alloc(2200 * 120 * channels);
      for (let y = 0; y < 120; y++) {
        for (let x = 0; x < 2200; x++) {
          const i = (y * 2200 + x) * channels;
          buf.fill(x % 2 === 0 ? 0 : 255, i, i + 3);
          if (channels === 4) buf[i + 3] = x < 1100 ? 0 : 255;
        }
      }
      const file = path.join(dir, name);
      await sharp(buf, { raw: { width: 2200, height: 120, channels } })
        .png()
        .toFile(file);
      return file;
    }

    it("writes the crop's rectangle of the picture's own pixels at that width, its height by the crop's aspect, and reports the canvas crop", async () => {
      const dir = tmpDir();
      const imagePath = await writeStripes(dir, 3, "stripes.png");
      const outputPath = path.join(dir, "big.png");
      const crop = { x: 600, y: 10, w: 100, h: 30 };
      const r = await viewIllustrationGrid({
        imagePath,
        outputPath,
        crop,
        grid: false,
        outputWidth: 400,
      });
      expect(r).toEqual({
        ok: true,
        path: fs.realpathSync(outputPath),
        crop,
        zoom: 1,
        step: 50,
        outputWidth: 400,
        outputHeight: 120,
        canvas: { width: 1100, height: 60 },
      });
      const written = await sharp(outputPath)
        .raw()
        .toBuffer({ resolveWithObject: true });
      expect([written.info.width, written.info.height]).toEqual([400, 120]);
      // The picture's rectangle: x 1200..1400, y 20..80, as given.
      const { data } = await sharp(imagePath)
        .extract({ left: 1200, top: 20, width: 200, height: 60 })
        .resize(400, 120, { fit: "fill", kernel: "lanczos3" })
        .raw()
        .toBuffer({ resolveWithObject: true });
      expect(written.data.equals(data)).toBe(true);
      // And the stripes are in it, which the canvas's pixels do not have.
      const values = Array.from(
        { length: 40 },
        (_, x) => written.data[(60 * 400 + x + 100) * 3],
      );
      expect(Math.max(...values) - Math.min(...values)).toBeGreaterThan(200);
    });

    it("shows a transparent part over the view's backdrop", async () => {
      const dir = tmpDir();
      const imagePath = await writeStripes(dir, 4, "clear.png");
      const outputPath = path.join(dir, "clear-big.png");
      const r = await viewIllustrationGrid({
        imagePath,
        outputPath,
        crop: { x: 500, y: 0, w: 100, h: 30 },
        grid: false,
        outputWidth: 200,
      });
      expect(r.ok).toBe(true);
      const img = await pixels(outputPath);
      expect(img.at(20, 10)).toEqual(BACKDROP);
      expect(img.at(180, 10)).not.toEqual(BACKDROP);
    });

    it("holds the source rectangle and the output height to 1 px", async () => {
      const dir = tmpDir();
      // 100x100: a canvas pixel is 0.09 of a picture pixel.
      const small = path.join(dir, "small.png");
      const buf = Buffer.alloc(100 * 100 * 3);
      for (let i = 0; i < buf.length; i += 3) buf.set([10, 20, 30], i);
      buf.set([200, 100, 50], (99 * 100 + 99) * 3);
      await sharp(buf, { raw: { width: 100, height: 100, channels: 3 } })
        .png()
        .toFile(small);
      for (const [crop, want] of [
        [{ x: 0, y: 0, w: 3, h: 3 }, [10, 20, 30]],
        [{ x: 1097, y: 1097, w: 3, h: 3 }, [200, 100, 50]],
      ] as const) {
        const outputPath = path.join(dir, "tiny.png");
        const r = await viewIllustrationGrid({
          imagePath: small,
          outputPath,
          crop,
          grid: false,
          outputWidth: 16,
        });
        expect(r).toMatchObject({
          ok: true,
          outputWidth: 16,
          outputHeight: 16,
        });
        const img = await pixels(outputPath);
        expect([img.width, img.height]).toEqual([16, 16]);
        expect(img.at(8, 8)).toEqual(want);
      }

      const flat = await writePicture(dir);
      const outputPath = path.join(dir, "thin.png");
      const r = await viewIllustrationGrid({
        imagePath: flat,
        outputPath,
        crop: { x: 0, y: 0, w: 1100, h: 1 },
        grid: false,
        outputWidth: 16,
      });
      expect(r).toMatchObject({ ok: true, outputWidth: 16, outputHeight: 1 });
      const img = await pixels(outputPath);
      expect([img.width, img.height]).toEqual([16, 1]);
    });

    it("refuses outputWidth with a grid, a zoom, a bad width or an output over the limit, writing nothing", async () => {
      const dir = tmpDir();
      const imagePath = await writePicture(dir);
      const outputPath = path.join(dir, "no-big.png");
      const refuse = async (extra: object, message: RegExp) => {
        const r = await viewIllustrationGrid({
          imagePath,
          outputPath,
          grid: false,
          outputWidth: 64,
          ...extra,
        });
        expect(r.ok).toBe(false);
        if (!r.ok) expect(r.error).toMatch(message);
      };
      await refuse({ grid: true }, /outputWidth .* grid: false and zoom 1/);
      await refuse(
        { grid: undefined },
        /outputWidth .* grid: false and zoom 1/,
      );
      await refuse({ zoom: 2 }, /outputWidth .* grid: false and zoom 1/);
      await refuse(
        { outputWidth: 15 },
        /outputWidth must be an integer in 16\.\.4096, not 15/,
      );
      await refuse(
        { outputWidth: 4097 },
        /outputWidth must be an integer in 16\.\.4096/,
      );
      await refuse({ outputWidth: 64.5 }, /outputWidth must be an integer/);
      await refuse(
        { outputWidth: 4096 },
        /the view would be 4096x6144 .* over/,
      );
      expect(fs.existsSync(outputPath)).toBe(false);
    });
  });
});
