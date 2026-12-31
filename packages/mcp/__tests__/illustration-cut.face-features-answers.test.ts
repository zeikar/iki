/**
 * `faceFeatures` answers the cut uses that lay the lash corner or one part
 * another way. See illustration-cut.face-features.test.ts.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import path from "node:path";
import sharp from "sharp";
import {
  cutLayersFromIllustration,
  formatCutReport,
} from "../src/illustration-cut";
import {
  characterLandmarks,
  CREASE_COLOUR,
  EYE,
  inLash,
  writeFaceFeatures,
} from "./helpers/illustration-character";
import {
  check,
  CUT_HOOK_TIMEOUT,
  cut,
  layer,
  NEAR,
  off,
  outDir,
  type Ok,
  picture,
  pixelsOf,
  removeCutDirs,
  tmpDir,
  W,
} from "./helpers/illustration-cut";
import { colours } from "./helpers/illustration-cut-decomposition";
import {
  FEATURE_ROLES,
  type Written,
  cutOk,
  raw,
  rawOf,
  SIDES,
  PART_CHECKS,
  sameFilesBut,
} from "./helpers/illustration-cut-face-features";

afterAll(removeCutDirs);
vi.setConfig({ testTimeout: CUT_HOOK_TIMEOUT });

describe("the lash corner", () => {
  let file: string;
  let ff: Written;
  let plain: Ok;
  let corner: Ok;
  beforeAll(async () => {
    file = await picture(colours);
    ff = await writeFaceFeatures(tmpDir(), colours);
    plain = await cutOk(file, ff.input);
    // Its creases as the web app returns them, starred at the bottom right: the
    // tests below find the same pixels as without it.
    corner = await cutOk(file, {
      ...ff.input,
      layers: await Promise.all(
        ff.input.layers.map(async (l) =>
          l.part === "creases" ? { ...l, path: await starred(l.path) } : l,
        ),
      ),
      lashCorner: ff.lashCorner,
    });
  }, 2 * CUT_HOOK_TIMEOUT);

  /** A copy with the app's mark: 96 px, 64 px off the corner, at 2048 px. */
  async function starred(from: string) {
    const { width: w, height: h } = await sharp(from).metadata();
    const rgba = await raw(from);
    const at = (v: number) => (v * Math.min(w!, h!)) / 2048;
    for (let y = 0; y < h!; y++) {
      for (let x = 0; x < w!; x++) {
        const dx = Math.abs(x + 0.5 - (w! - at(112))) / at(48);
        const dy = Math.abs(y + 0.5 - (h! - at(112))) / at(48);
        if (dx ** 0.8 + dy ** 0.8 < 1) {
          rgba.writeUInt32LE(0x80ffffff, (y * w! + x) * 4);
        }
      }
    }
    const to = path.join(tmpDir(), "starred.png");
    await sharp(rgba, { raw: { width: w!, height: h!, channels: 4 } })
      .png()
      .toFile(to);
    return to;
  }

  const inBox = (box: number[], i: number) => {
    const x = i % W;
    const y = Math.floor(i / W);
    return x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3];
  };

  it("keeps the wing's corner in the upper lash without a box", async () => {
    for (const side of ["L", "R"] as const) {
      const lash = await rawOf(plain, `lash_${side}`);
      let n = 0;
      for (let i = 0; i < W * W; i++) {
        if (inBox(ff.lashCorner[side], i) && lash[i * 4 + 3] > 0) n++;
      }
      expect(n, side).toBeGreaterThan(20);
      expect(plain.faceFeatures!.lashCorner).toEqual({});
    }
  });

  it("writes that paint in the lower lash with a box, clear in the upper", async () => {
    for (const side of ["L", "R"] as const) {
      const before = await rawOf(plain, `lash_${side}`);
      const after = await rawOf(corner, `lash_${side}`);
      const lower = await rawOf(corner, `lash_lower_${side}`);
      let moved = 0;
      let outside: number | null = null;
      let notMoved: number | null = null;
      for (let i = 0; i < W * W; i++) {
        if (!inBox(ff.lashCorner[side], i)) {
          if (outside === null && after[i * 4 + 3] !== before[i * 4 + 3]) {
            outside = i;
          }
          continue;
        }
        if (before[i * 4 + 3] === 0) continue;
        moved++;
        if (
          notMoved === null &&
          (after[i * 4 + 3] !== 0 || lower[i * 4 + 3] === 0)
        ) {
          notMoved = i;
        }
      }
      expect(
        outside,
        `${side}: first pixel outside the box that changed`,
      ).toBeNull();
      expect(notMoved, `${side}: first pixel in the box not moved`).toBeNull();
      const report = corner.faceFeatures!.lashCorner[side]!;
      expect(report).toMatchObject({ applied: true, moved });
      expect(report.left).toBe(
        corner.faceFeatures!.paint.lashes_upper[side] - moved,
      );
      expect(report.left).toBeGreaterThan(0);
    }
  });

  it("shows the same pixels with the two lash files laid in the rig's order", async () => {
    const laid = async (r: Ok, side: string) => {
      const lower = await rawOf(r, `lash_lower_${side}`);
      const upper = await rawOf(r, `lash_${side}`);
      const out = Buffer.from(lower);
      for (let i = 0; i < W * W; i++) {
        const a = upper[i * 4 + 3] / 255;
        if (a === 0) continue;
        const b = out[i * 4 + 3] / 255;
        const t = a + b * (1 - a);
        for (let c = 0; c < 3; c++) {
          out[i * 4 + c] = Math.round(
            (upper[i * 4 + c] * a + out[i * 4 + c] * b * (1 - a)) / t,
          );
        }
        out[i * 4 + 3] = Math.round(t * 255);
      }
      return out;
    };
    for (const side of ["L", "R"]) {
      const a = await laid(plain, side);
      const b = await laid(corner, side);
      let worst = 0;
      for (let i = 0; i < a.length; i++) {
        worst = Math.max(worst, Math.abs(a[i] - b[i]));
      }
      expect(worst, side).toBeLessThanOrEqual(2);
    }
  });

  it("prints the FACEFEATURES lines before the last line, and none without the key", async () => {
    const lines = formatCutReport(corner).split("\n");
    const ff = lines.filter((l) => l.startsWith("FACEFEATURES"));
    const report = corner.faceFeatures!;
    expect(ff).toEqual([
      expect.stringMatching(
        /^FACEFEATURES registration scale [\d.]+ shift \(-?\d+, -?\d+\), correlation 0\.\d{3}$/,
      ),
      "FACEFEATURES used",
      expect.stringMatching(
        /^FACEFEATURES white shift L \(-?[\d.]+, -?[\d.]+, -?[\d.]+\) R \(-?[\d.]+, -?[\d.]+, -?[\d.]+\)$/,
      ),
      `FACEFEATURES lash corner L ${report.lashCorner.L!.moved} px to the lower lash, ${report.lashCorner.L!.left} px left; R ${report.lashCorner.R!.moved} px to the lower lash, ${report.lashCorner.R!.left} px left`,
      "FACEFEATURES mark cleared: creases (the image tool's star, bottom right)",
    ]);
    expect(lines.indexOf(ff[0])).toBeGreaterThan(
      lines.findIndex((l) => l.startsWith("CHECK ")),
    );
    expect(lines.at(-1)).toBe("CUT pass");
    expect(lines.at(-2)).toBe(ff.at(-1));
    expect(formatCutReport(plain)).not.toMatch(/lash corner/);
    expect(report.markCleared).toEqual(["creases"]);
    expect(plain.faceFeatures!.markCleared).toBeUndefined();
    expect(formatCutReport(await cutOk(file, undefined as never))).not.toMatch(
      /FACEFEATURES/,
    );
  });

  it("changes no other file, and no part check's reading", async () => {
    await sameFilesBut(plain, corner, [
      "lash_L",
      "lash_R",
      "lash_lower_L",
      "lash_lower_R",
    ]);
    for (const id of PART_CHECKS) {
      expect(check(corner, id).value, id).toBe(check(plain, id).value);
      expect(check(corner, id).pass, id).toBe(check(plain, id).pass);
    }
  });
});

describe("the other answers that are used", () => {
  let file: string;
  let without: Ok;
  beforeAll(async () => {
    file = await picture(colours);
    without = await cut(file);
  }, CUT_HOOK_TIMEOUT);

  /** The row the pictures test reads the picture's crease at. */
  const creaseY = EYE.creaseOuter.cy - EYE.creaseOuter.ry + 2;

  it("keeps the picture's own crease where no crease is drawn", async () => {
    const ff = await writeFaceFeatures(tmpDir(), colours, { noCreases: true });
    const r = await cutOk(file, ff.input);
    expect(r.faceFeatures!.used).toBe(true);
    expect(r.faceFeatures!.paint.creases).toEqual({ R: 0, L: 0 });
    expect(check(r, "faceFeatures.creases").hint).toMatch(/none was drawn/);
    const face = await pixelsOf(layer(r, "face").path);
    const plain = await pixelsOf(layer(without, "face").path);
    expect(r.layers.some((l) => /^crease_/.test(l.role))).toBe(false);
    for (const { cx } of Object.values(SIDES)) {
      expect(face.at(cx, creaseY)).toEqual(plain.at(cx, creaseY));
      expect(off(face.at(cx, creaseY), colours.ink)).toBeLessThan(NEAR);
    }
  });

  it("writes a crease laid 6 px low there, and leaves skin where the picture's was", async () => {
    const ff = await writeFaceFeatures(tmpDir(), colours, { creasesDy: 6 });
    const r = await cutOk(file, ff.input);
    expect(r.faceFeatures!.used).toBe(true);
    const face = await pixelsOf(layer(r, "face").path);
    for (const [side, { cx }] of Object.entries(SIDES)) {
      const crease = await pixelsOf(layer(r, `crease_${side}`).path);
      expect(
        off(face.at(cx, creaseY), colours.skin),
        "the picture's",
      ).toBeLessThan(NEAR);
      expect(
        off(crease.at(cx, creaseY + 6), CREASE_COLOUR),
        "the layer's",
      ).toBeLessThan(NEAR);
    }
  });

  it("writes whites drawn lighter than the picture's at the picture's tone", async () => {
    const grey = await picture(colours, {
      eyes: { L: "greyWhite", R: "greyWhite" },
    });
    const ff = await writeFaceFeatures(tmpDir(), colours);
    const r = await cutOk(grey, ff.input);
    expect(r.faceFeatures!.used).toBe(true);
    const shift = r.faceFeatures!.whitesShift;
    for (const [side, e] of Object.entries(SIDES)) {
      // The grey is (228, 222, 222), the layer's white 255.
      expect(shift[side as "L" | "R"], side).not.toBeNull();
      expect(shift[side as "L" | "R"]![1], side).toBeLessThan(-25);
      const px = (await pixelsOf(layer(r, `eye_${side}`).path)).at(
        e.cx - e.outer * 20,
        432,
      );
      expect(off(px, EYE.greyWhite), side).toBeLessThan(8);
    }
  });

  it("clears the picture's lash ink from the face where only the layers' lash reaches it", async () => {
    // The eye boxes drawn 10 px short on the outer side leave the wing's tip
    // outside the landmark cut's holes (its `opening` check then warns, not
    // asserted here); the lash layer draws the whole wing.
    const short = () => {
      const lm = characterLandmarks();
      lm.eyes.R.box[0] += 10;
      lm.eyes.L.box[2] -= 10;
      return lm;
    };
    const ff = await writeFaceFeatures(tmpDir(), colours);
    const plain = await cut(file, short());
    const r = await cutLayersFromIllustration({
      imagePath: file,
      landmarks: short(),
      outputDir: outDir(),
      faceFeatures: ff.input,
    });
    if (!r.ok) throw new Error(r.error);
    expect(r.faceFeatures!.used).toBe(true);
    const pic = await pixelsOf(file);
    const scale = W / pic.info.width;
    const before = await pixelsOf(layer(plain, "face").path);
    const after = await pixelsOf(layer(r, "face").path);
    for (const [side, e] of Object.entries(SIDES)) {
      let cleared = 0;
      let stillInk: string | null = null;
      for (let y = 380; y < 440; y++) {
        for (let x = e.cx - 45; x < e.cx + 45; x++) {
          const ink = pic.at(Math.floor(x / scale), Math.floor(y / scale));
          if (!inLash(e.cx, e.outer, x, y) || off(ink, colours.ink) >= NEAR) {
            continue;
          }
          if (off(before.at(x, y), colours.skin) <= 60) continue;
          cleared++;
          if (stillInk === null && off(after.at(x, y), colours.skin) >= NEAR) {
            stillInk = `${x},${y}`;
          }
        }
      }
      expect(
        stillInk,
        `${side}: first lash pixel still on the face`,
      ).toBeNull();
      expect(cleared, side).toBeGreaterThan(10);
    }
  });

  it("lays a stack found 4 px off back, and writes the plain run's files", async () => {
    const ff = await writeFaceFeatures(tmpDir(), colours);
    const plain = await cutOk(file, ff.input);
    const moved = await writeFaceFeatures(tmpDir(), colours, {
      offset: [4, 0],
    });
    const r = await cutOk(file, moved.input);
    expect(r.faceFeatures!.used).toBe(true);
    expect(r.faceFeatures!.registration!.dx).toBe(-4);
    // A tolerance, not byte equality: the stack registers at scale 0.995 on
    // this character, so the laid-back stack is resampled and its edges
    // differ from the plain run's by a fraction of a pixel.
    for (const role of [...FEATURE_ROLES, "face"]) {
      const a = await rawOf(plain, role);
      const b = await rawOf(r, role);
      let differ = 0;
      let painted = 0;
      let both = 0;
      let colourOff = 0;
      for (let i = 0; i < W * W; i++) {
        if (a[i * 4 + 3] > 0) painted++;
        if (Math.abs(a[i * 4 + 3] - b[i * 4 + 3]) > 128) differ++;
        if (a[i * 4 + 3] >= 128 && b[i * 4 + 3] >= 128) {
          both++;
          if (
            off(a.subarray(i * 4, i * 4 + 3), b.subarray(i * 4, i * 4 + 3)) > 24
          )
            colourOff++;
        }
      }
      expect(differ / painted, role).toBeLessThan(0.05);
      expect(colourOff / both, `${role} colour`).toBeLessThan(0.02);
    }
  });
});
