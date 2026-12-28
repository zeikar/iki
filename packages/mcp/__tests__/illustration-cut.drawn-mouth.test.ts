import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { detectAlphaBbox } from "@ikijs/editor";
import {
  cutLayersFromIllustration,
  formatCutReport,
} from "../src/illustration-cut";
import { readPictureOnCanvas } from "../src/illustration";
import {
  characterLandmarks,
  PINK_ON_PEACH,
  writeCharacter,
} from "./helpers/illustration-character";
import {
  outDir,
  tmpDir,
  removeCutDirs,
  type Ok,
  picture,
  pixelsOf,
  CUT_HOOK_TIMEOUT,
  W,
} from "./helpers/illustration-cut";
import { writeInterior, writeKeyedMouth } from "./helpers/parts";

type RGB = [number, number, number];

afterAll(removeCutDirs);
vi.setConfig({ testTimeout: CUT_HOOK_TIMEOUT });

const lumaOf = (c: ArrayLike<number>) =>
  0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];

/** The character with the mouth box below repainted skin at canvas size and
 *  `ink` painted over it at each canvas pixel it names: a mouth drawn to
 *  the pixel, which the loader leaves as it is. */
async function pictureWithMouth(
  ink: (x: number, y: number) => RGB | null,
): Promise<string> {
  const dir = tmpDir();
  const half = path.join(dir, "half.png");
  await writeCharacter(half, PINK_ON_PEACH);
  const { data, info } = await sharp(half)
    .resize(W, W, { kernel: "lanczos3" })
    .raw()
    .toBuffer({ resolveWithObject: true });
  for (let y = 540; y <= 580; y++) {
    for (let x = 480; x <= 620; x++) {
      const c = ink(x, y) ?? PINK_ON_PEACH.skin;
      data.set(c, (y * info.width + x) * info.channels);
    }
  }
  const file = path.join(dir, "character.png");
  await sharp(data, { raw: info }).png().toFile(file);
  return file;
}

describe("cutLayersFromIllustration keepDrawnLine", () => {
  let pink: string;
  let lipDir: string;
  const lipInputs = () => ({
    mouthKeyed: path.join(lipDir, "mouth_keyed.png"),
    mouthInterior: path.join(lipDir, "mouth_interior.png"),
  });
  /** Corners a little wider than the drawn mouth's, so the set's outline
   *  closes at the size it lands at. */
  const landmarks = () => ({
    ...characterLandmarks(),
    mouth: {
      box: [480, 540, 620, 580],
      cornerL: [490, 561],
      cornerR: [610, 561],
    },
  });
  async function cutKeeping(imagePath: string, outputDir = outDir()) {
    return cutLayersFromIllustration({
      imagePath,
      landmarks: landmarks(),
      outputDir,
      ...lipInputs(),
      keepDrawnLine: true,
    });
  }
  beforeAll(async () => {
    pink = await picture(PINK_ON_PEACH);
    lipDir = tmpDir();
    await writeKeyedMouth(lipDir);
    await writeInterior(lipDir);
  });

  it("refuses keepDrawnLine without the lip set, before reading the picture", async () => {
    const outputDir = outDir();
    const r = await cutLayersFromIllustration({
      imagePath: path.join(tmpDir(), "none.png"),
      landmarks: landmarks(),
      outputDir,
      keepDrawnLine: true,
    });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toMatch(
      /^keepDrawnLine needs the lip set: give mouthKeyed and mouthInterior/,
    );
    expect(fs.readdirSync(outputDir)).toEqual([]);
  });

  describe("on the character's straight drawn mouth", () => {
    let r: Ok;
    let dir: string;
    beforeAll(async () => {
      dir = outDir();
      const got = await cutKeeping(pink, dir);
      if (!got.ok) throw new Error(got.error);
      r = got;
    }, CUT_HOOK_TIMEOUT);

    it("measures the line in continuous canvas coordinates, sampled every 4 px with both ends", () => {
      const { line } = r.closedMouth!;
      const { span, columns, residual } = r.mouthLine!;
      // The loader's resize lands the drawn mouth symmetric about pixel
      // column 550 and row 560 (row 556 reads as row 564, column 520 as
      // 580), so its line lies at y = 560.5, its ends' columns summing to
      // 1100 (a column's centre at +0.5).
      expect(span[0]).toBeGreaterThanOrEqual(518);
      expect(span[0]).toBeLessThanOrEqual(521);
      expect(span[0] + span[1]).toBe(1100);
      expect(columns).toBe(span[1] - span[0] + 1);
      expect(line[0][0]).toBe(span[0] + 0.5);
      expect(line.at(-1)![0]).toBe(span[1] + 0.5);
      for (let k = 1; k < line.length - 1; k++) {
        expect(line[k][0] - line[k - 1][0]).toBe(4);
      }
      expect(line.at(-1)![0] - line.at(-2)![0]).toBeGreaterThan(0);
      expect(line.at(-1)![0] - line.at(-2)![0]).toBeLessThanOrEqual(4);
      // Off by half a pixel this would be 560 or 561.
      for (const [, y] of line) expect(Math.abs(y - 560.5)).toBeLessThan(0.15);
      expect(residual).toBeLessThan(0.15);
      expect(r.checks.find((c) => c.id === "mouthLine")).toMatchObject({
        level: "warn",
        pass: true,
        value: residual,
        limit: 1,
      });
    });

    it("writes the corner ink canvas-sized and opaque: the picture's dark mouth paint within a sixth of the dark span of either end, nothing between", async () => {
      const inkPath = r.closedMouth!.inkPath;
      expect(inkPath).toBe(
        path.join(fs.realpathSync(dir), "drawn", "mouth_ink.png"),
      );
      const ink = await pixelsOf(inkPath);
      expect([ink.info.width, ink.info.height]).toEqual([
        r.canvas.width,
        r.canvas.height,
      ]);
      const pic = await readPictureOnCanvas(pink);
      const picAt = (x: number, y: number) => {
        const i = (y * pic.width + x) * 4;
        return [...pic.rgba.subarray(i, i + 3)];
      };
      const { span } = r.mouthLine!;
      // The dark span the ink reads (luma under 190) lies within the line's.
      const reach = (span[1] - span[0]) / 6;
      let inked = 0;
      for (let y = 0; y < ink.info.height; y++) {
        for (let x = 0; x < ink.info.width; x++) {
          const p = ink.at(x, y);
          if (p[3] === 0) continue;
          inked++;
          expect(p[3]).toBe(255);
          expect(x < span[0] + reach + 1 || x > span[1] - reach - 1).toBe(true);
          expect(lumaOf(picAt(x, y))).toBeLessThan(190);
          for (let c = 0; c < 3; c++) {
            expect(Math.abs(p[c] - picAt(x, y)[c])).toBeLessThanOrEqual(1);
          }
        }
      }
      // Every clearly dark pixel near an end is inked; none in the middle.
      for (let y = 552; y <= 568; y++) {
        for (let x = 515; x <= 585; x++) {
          const dark = lumaOf(picAt(x, y)) < 150;
          const nearEnd = x <= span[0] + reach - 1 || x >= span[1] - reach + 1;
          if (dark && nearEnd) expect(ink.at(x, y)[3]).toBe(255);
          if (x >= 540 && x <= 560) expect(ink.at(x, y)[3]).toBe(0);
        }
      }
      expect(inked).toBeGreaterThan(0);
    });

    it("prints the ink among the files and MOUTHLINE and CLOSEDMOUTH right before the last line", () => {
      const lines = formatCutReport(r).split("\n");
      const inkPath = r.closedMouth!.inkPath;
      expect(lines.indexOf(inkPath)).toBeLessThan(
        lines.indexOf(r.previews.labels),
      );
      expect(lines.indexOf(inkPath)).toBeGreaterThan(-1);
      const { span, columns, residual } = r.mouthLine!;
      expect(lines.at(-3)).toBe(
        `MOUTHLINE: ${columns} dark columns x ${span[0]}..${span[1]}, fit residual mean ${residual} px`,
      );
      expect(lines.at(-2)).toMatch(/^CLOSEDMOUTH \{/);
      expect(JSON.parse(lines.at(-2)!.slice("CLOSEDMOUTH ".length))).toEqual(
        r.closedMouth,
      );
      expect(Object.keys(r.closedMouth!)).toEqual(["line", "inkPath"]);
      expect(lines.at(-1)).toMatch(/^CUT /);
    });

    it("removes the ink on a cut into the same dir without keepDrawnLine", async () => {
      const inkPath = r.closedMouth!.inkPath;
      expect(fs.existsSync(inkPath)).toBe(true);
      const again = await cutLayersFromIllustration({
        imagePath: pink,
        landmarks: landmarks(),
        outputDir: dir,
        ...lipInputs(),
      });
      if (!again.ok) throw new Error(again.error);
      expect(again.closedMouth).toBeUndefined();
      expect(again.mouthLine).toBeUndefined();
      expect(fs.existsSync(inkPath)).toBe(false);
      const lines = formatCutReport(again).split("\n");
      expect(lines.some((l) => /^(MOUTHLINE|CLOSEDMOUTH)\b/.test(l))).toBe(
        false,
      );
    });
  });

  it("fits a curved drawn mouth with a quartic", async () => {
    // Two rows of ink per column, their middle on the parabola
    // y = 557 + 6 ((x - 550) / 30)^2 rounded to a row edge.
    const curve = (x: number) => 557 + 6 * ((x - 550) / 30) ** 2;
    const imagePath = await pictureWithMouth((x, y) => {
      if (x < 520 || x > 579) return null;
      const top = Math.round(curve(x + 0.5)) - 1;
      return y === top || y === top + 1 ? PINK_ON_PEACH.ink : null;
    });
    const r = await cutKeeping(imagePath);
    if (!r.ok) throw new Error(r.error);
    expect(r.mouthLine!.span).toEqual([520, 579]);
    expect(r.mouthLine!.residual).toBeLessThan(0.5);
    const { line } = r.closedMouth!;
    expect(line[0][0]).toBe(520.5);
    expect(line.at(-1)![0]).toBe(579.5);
    let sum = 0;
    for (const [x, y] of line) {
      expect(Math.abs(y - curve(x))).toBeLessThan(0.5);
      sum += y - curve(x);
    }
    // Rounding to rows wobbles each point; a half-pixel slip would not
    // average out.
    expect(Math.abs(sum / line.length)).toBeLessThan(0.15);
  });

  /** Two rows of ink, 559 and 560 (the line at y = 560), over columns
   *  520..579, where `colour` gives no other colour. */
  const lineAt560 =
    (colour: (x: number, y: number) => RGB | null = () => null) =>
    (x: number, y: number): RGB | null =>
      colour(x, y) ??
      (x >= 520 && x <= 579 && (y === 559 || y === 560)
        ? PINK_ON_PEACH.ink
        : null);

  it("reads the line off the run nearest the corners' chord, passing over a dark mark above it", async () => {
    // An 8 px tick 16 rows above the line.
    const imagePath = await pictureWithMouth(
      lineAt560((x, y) =>
        x >= 540 && x <= 547 && (y === 543 || y === 544)
          ? PINK_ON_PEACH.ink
          : null,
      ),
    );
    const r = await cutKeeping(imagePath);
    if (!r.ok) throw new Error(r.error);
    expect(r.mouthLine!.span).toEqual([520, 579]);
    for (const [, y] of r.closedMouth!.line) {
      expect(Math.abs(y - 560)).toBeLessThan(0.15);
    }
    expect(r.checks.find((c) => c.id === "mouthLine")!.pass).toBe(true);
    // The tick is no ink either.
    const ink = await pixelsOf(r.closedMouth!.inkPath);
    for (let x = 540; x <= 547; x++) {
      expect(ink.at(x, 543)[3]).toBe(0);
      expect(ink.at(x, 544)[3]).toBe(0);
    }
  });

  it("bridges a 10-column pale gap mid-line and a faded corner", async () => {
    const imagePath = await pictureWithMouth(
      lineAt560((x, y) => {
        if (y !== 559 && y !== 560) return null;
        if (x >= 545 && x <= 554) return [245, 195, 190];
        if (x >= 572 && x <= 579) return [190, 160, 160];
        return null;
      }),
    );
    const r = await cutKeeping(imagePath);
    if (!r.ok) throw new Error(r.error);
    expect(r.mouthLine!.span).toEqual([520, 579]);
    expect(r.mouthLine!.columns).toBe(50);
    for (const [, y] of r.closedMouth!.line) {
      expect(Math.abs(y - 560)).toBeLessThan(0.3);
    }
  });

  it("warns on mouthLine when the line zigzags, which no quartic follows", async () => {
    const imagePath = await pictureWithMouth((x, y) => {
      if (x < 520 || x > 579) return null;
      const top = Math.floor((x - 520) / 6) % 2 ? 562 : 556;
      return y === top || y === top + 1 ? PINK_ON_PEACH.ink : null;
    });
    const r = await cutKeeping(imagePath);
    if (!r.ok) throw new Error(r.error);
    const c = r.checks.find((c) => c.id === "mouthLine")!;
    expect(c).toMatchObject({ level: "warn", pass: false, limit: 1 });
    expect(c.value).toBeGreaterThan(1);
    expect(formatCutReport(r).split("\n")).toContain(
      `CHECK mouthLine: WARN ${c.value} (limit 1) ${c.hint}`,
    );
  });

  it("refuses an open drawn mouth, naming keepDrawnLine to leave out, writing nothing", async () => {
    // Lips at rows 552-553 and 570-571, teeth under the upper one, a dark
    // red cavity down to the lower one: dark from 558 to 571.
    const imagePath = await pictureWithMouth((x, y) => {
      if (x < 520 || x > 579 || y < 552 || y > 571) return null;
      if (y <= 553 || y >= 570) return PINK_ON_PEACH.ink;
      return y <= 557 ? [250, 250, 250] : [120, 30, 40];
    });
    const outputDir = outDir();
    const r = await cutKeeping(imagePath, outputDir);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toMatch(
      /^keepDrawnLine: \d+ of the drawn mouth's \d+ columns/,
    );
    expect(r.error).toMatch(/Leave keepDrawnLine out/);
    expect(fs.readdirSync(outputDir)).toEqual([]);
  });

  it("refuses keepDrawnLine when drawn is a file, writing nothing, and leaves the file alone without it", async () => {
    const outputDir = outDir();
    const file = path.join(outputDir, "drawn");
    fs.writeFileSync(file, "not a dir");
    const r = await cutKeeping(pink, outputDir);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toMatch(
      /^keepDrawnLine writes drawn\/mouth_ink\.png, but .* is not a directory/,
    );
    expect(fs.readdirSync(outputDir)).toEqual(["drawn"]);
    const plain = await cutLayersFromIllustration({
      imagePath: pink,
      landmarks: landmarks(),
      outputDir,
    });
    if (!plain.ok) throw new Error(plain.error);
    expect(fs.readFileSync(file, "utf8")).toBe("not a dir");
  });

  it("refuses a pale drawn mouth, naming keepDrawnLine to leave out, writing nothing", async () => {
    const imagePath = await pictureWithMouth((x, y) =>
      x >= 520 && x <= 579 && y >= 559 && y <= 560 ? [245, 195, 190] : null,
    );
    const outputDir = outDir();
    const r = await cutKeeping(imagePath, outputDir);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toMatch(/^keepDrawnLine: /);
    expect(r.error).toMatch(/Leave keepDrawnLine out/);
    expect(fs.readdirSync(outputDir)).toEqual([]);
  });

  it("refuses a drawn dir symlinked out of the output dir, with keepDrawnLine or without, and touches nothing through it", async () => {
    const outside = tmpDir();
    const sentinel = path.join(outside, "mouth_ink.png");
    fs.writeFileSync(sentinel, "not ours");
    const outputDir = outDir();
    fs.symlinkSync(outside, path.join(outputDir, "drawn"));
    for (const r of [
      await cutKeeping(pink, outputDir),
      await cutLayersFromIllustration({
        imagePath: pink,
        landmarks: landmarks(),
        outputDir,
      }),
    ]) {
      expect(r.ok).toBe(false);
      if (r.ok) return;
      expect(r.error).toMatch(/^drawn mouth dir escapes the working directory/);
      expect(fs.readdirSync(outputDir)).toEqual(["drawn"]);
      expect(fs.readdirSync(outside)).toEqual(["mouth_ink.png"]);
      expect(fs.readFileSync(sentinel, "utf8")).toBe("not ours");
    }
  });

  it("writes the lip layers' crops at twice the pixels of a larger drawing, and drops them with the set", async () => {
    const large = tmpDir();
    for (const name of ["mouth_keyed.png", "mouth_interior.png"])
      await sharp(path.join(lipDir, name))
        .resize({ width: 480, kernel: "nearest" })
        .toFile(path.join(large, name));
    const outputDir = outDir();
    const cut = (lips: object) =>
      cutLayersFromIllustration({
        imagePath: pink,
        landmarks: landmarks(),
        outputDir,
        ...lips,
      });
    const r = await cut({
      mouthKeyed: path.join(large, "mouth_keyed.png"),
      mouthInterior: path.join(large, "mouth_interior.png"),
    });
    if (!r.ok) throw new Error(r.error);
    expect(r.detailLayers!.map((d) => d.role)).toEqual([
      "mouth_inner",
      "mouth_tongue",
      "mouth_teeth",
      "lip_lower",
      "lip_upper",
    ]);
    for (const { role, path: file } of r.detailLayers!) {
      const box = await sharp(r.layers.find((l) => l.role === role)!.path)
        .raw()
        .toBuffer({ resolveWithObject: true })
        .then(({ data, info }) =>
          detectAlphaBbox(data, info.width, info.height),
        );
      const crop = await sharp(file).metadata();
      expect([crop.width, crop.height], role).toEqual([2 * box!.w, 2 * box!.h]);
    }
    const line = formatCutReport(r)
      .split("\n")
      .find((l) => l.startsWith("DETAILLAYERS "))!;
    expect(JSON.parse(line.slice("DETAILLAYERS ".length))).toEqual(
      r.detailLayers,
    );

    const without = await cut({});
    if (!without.ok) throw new Error(without.error);
    expect(without).not.toHaveProperty("detailLayers");
    expect(formatCutReport(without)).not.toMatch(/DETAILLAYERS/);
    expect(fs.readdirSync(path.join(outputDir, "detail"))).toEqual([]);
  });
});
