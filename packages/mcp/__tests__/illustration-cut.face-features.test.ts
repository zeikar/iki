/**
 * `cutLayersFromIllustration` with `faceFeatures`: the brows, whites, irises,
 * lashes and creases an image model drew from a crop of the face, used as the
 * cut's eye and brow layers where every check passes. The answers that are
 * used, the refusals and the shared pixel budget are here; the answers that
 * are not used, and `accept`, in illustration-cut.face-features-fallback.test.ts
 * (apart, vitest runs them a worker each). The synthetic character's own
 * shapes, each drawn alone on a crop twice the crop's size, are the layers.
 */

import {
  afterAll,
  beforeAll,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from "vitest";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { readLayerOnCanvas } from "../src/illustration";
import {
  cutLayersFromIllustration,
  formatCutReport,
  type CutLayersFromIllustrationResult,
} from "../src/illustration-cut";
import { warpDrawing } from "../src/merge-generated";
import { ALPHA_BBOX_THRESHOLD } from "@ikijs/editor";
import {
  characterLandmarks,
  CREASE_COLOUR,
  EYE,
  inLash,
  STRAND,
  WIDE_FRONT_BOX,
  WHITE,
  writeDecomposition,
  writeFaceFeatures,
  type FaceFeaturesOptions,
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

afterAll(removeCutDirs);
vi.setConfig({ testTimeout: CUT_HOOK_TIMEOUT });

type Written = Awaited<ReturnType<typeof writeFaceFeatures>>;
type Input = Written["input"] & {
  lashCorner?: Written["lashCorner"];
  accept?: string[];
};

async function cutWith(
  imagePath: string,
  faceFeatures: unknown,
  decomposition?: unknown,
  landmarks: Record<string, any> = characterLandmarks(),
): Promise<CutLayersFromIllustrationResult> {
  return cutLayersFromIllustration({
    imagePath,
    landmarks,
    outputDir: outDir(),
    faceFeatures,
    decomposition,
  });
}

async function cutOk(
  imagePath: string,
  faceFeatures: unknown,
  decomposition?: unknown,
): Promise<Ok> {
  const r = await cutWith(imagePath, faceFeatures, decomposition);
  if (!r.ok) throw new Error(r.error);
  return r;
}

/** Every file under `dir`, by path relative to it. */
function filesOf(dir: string, rel = ""): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
  for (const e of fs.readdirSync(path.join(dir, rel), {
    withFileTypes: true,
  })) {
    const at = path.join(rel, e.name);
    if (e.isDirectory()) {
      for (const [k, v] of filesOf(dir, at)) out.set(k, v);
    } else out.set(at, fs.readFileSync(path.join(dir, at)));
  }
  return out;
}

const raw = (file: string) => sharp(file).ensureAlpha().raw().toBuffer();
const rawOf = (r: Ok, role: string) => raw(layer(r, role).path);
const SIDES = { R: EYE.R, L: EYE.L } as const;
const FEATURE_ROLES = [
  "eye_L",
  "eye_R",
  "iris_L",
  "iris_R",
  "lash_L",
  "lash_R",
  "lash_lower_L",
  "lash_lower_R",
  "brow_L",
  "brow_R",
];
const PART_CHECKS = [
  "creases",
  "whites",
  "irises",
  "lashes_lower",
  "lashes_upper",
  "brows",
].map((p) => `faceFeatures.${p}`);

/** The roles' files of two cuts differ nowhere but in `except`. */
async function sameFilesBut(a: Ok, b: Ok, except: string[]) {
  const fa = filesOf(a.outputDir);
  const fb = filesOf(b.outputDir);
  expect([...fa.keys()].sort()).toEqual([...fb.keys()].sort());
  for (const [file, bytes] of fa) {
    if (except.includes(file.replace(/\.png$/, ""))) continue;
    expect(bytes.equals(fb.get(file)!), file).toBe(true);
  }
}

describe.each([
  ["the landmark cut", false],
  ["the decomposed cut", true],
])("%s with faceFeatures", (_name, decomposed) => {
  let file: string;
  let ff: Written;
  let without: Ok;
  let used: Ok;
  let again: Ok;
  beforeAll(async () => {
    file = await picture(colours);
    ff = await writeFaceFeatures(tmpDir(), colours);
    const decomposition = decomposed
      ? await writeDecomposition(tmpDir(), colours)
      : undefined;
    without = await cut(file, characterLandmarks(), decomposition);
    used = await cutOk(file, ff.input, decomposition);
    again = await cutOk(file, ff.input, decomposition);
  }, 4 * CUT_HOOK_TIMEOUT);

  it("passes, and the report reads used with all seven checks passing", () => {
    expect(used.passed).toBe(true);
    // Eyes and lashes drawn apart are not split from one source: the measure
    // must not ask them to share a frame.
    expect(used.measure.warnings.join("\n")).not.toMatch(
      /split from one source/,
    );
    expect(used.faceFeatures).toMatchObject({
      used: true,
      keptBack: [],
      accepted: [],
      notNeeded: [],
      couldNotOverturn: [],
    });
    const asked = [
      "faceFeatures.registration",
      ...PART_CHECKS,
      "faceFeatures.stack",
    ];
    expect(used.checks.map((c) => c.id).slice(-asked.length)).toEqual(asked);
    for (const id of asked) {
      const c = check(used, id);
      expect(c.pass, `${id} ${c.value} ${c.hint}`).toBe(true);
      expect(c.level).toBe("warn");
    }
  });

  it("writes the layers' pixels in the ten feature files", async () => {
    const at = async (role: string, x: number, y: number) =>
      (await pixelsOf(layer(used, role).path)).at(x, y);
    for (const [side, e] of Object.entries(SIDES)) {
      // The white, where neither iris nor lash is over it.
      const white = await at(`eye_${side}`, e.cx - e.outer * 20, 432);
      expect(white[3], side).toBeGreaterThan(200);
      expect(off(white, WHITE), side).toBeLessThan(NEAR);
      const iris = await at(`iris_${side}`, e.cx, 436);
      expect(iris[3], side).toBeGreaterThan(200);
      expect(off(iris, colours.pupil), side).toBeLessThan(NEAR);
      const lash = await at(`lash_${side}`, e.cx, 412);
      expect(lash[3], side).toBeGreaterThan(200);
      expect(off(lash, colours.ink), side).toBeLessThan(NEAR);
      const lid = await at(`lash_lower_${side}`, e.cx, 447);
      expect(lid[3], side).toBeGreaterThan(200);
      expect(off(lid, colours.ink), side).toBeLessThan(NEAR);
    }
    // The brow's centre, where the strand crosses the right one.
    const strandX = (STRAND.x0 + STRAND.x1) / 2;
    const brow = await at("brow_R", Math.round(strandX), 372);
    expect(brow[3]).toBeGreaterThan(200);
    expect(off(brow, colours.ink)).toBeLessThan(NEAR);
    expect((await at("brow_L", 614, 367))[3]).toBeGreaterThan(200);
  });

  it("keeps the strand in the front hair as the cut without faceFeatures has it", async () => {
    expect(
      (await rawOf(used, "hair_front")).equals(
        await rawOf(without, "hair_front"),
      ),
    ).toBe(true);
    const brow = await pixelsOf(layer(used, "brow_R").path);
    for (let y = 370; y <= 374; y++) {
      expect(
        brow.at(Math.round((STRAND.x0 + STRAND.x1) / 2), y)[3],
        y,
      ).toBeGreaterThan(200);
    }
  });

  it("writes each crease as a layer over the face's skin, and leaves the nose and the mouth", async () => {
    const face = await pixelsOf(layer(used, "face").path);
    for (const [side, { cx }] of Object.entries(SIDES)) {
      const y = EYE.creaseOuter.cy - EYE.creaseOuter.ry + 2;
      const crease = (await pixelsOf(layer(used, `crease_${side}`).path)).at(
        cx,
        y,
      );
      expect(crease[3], side).toBeGreaterThan(200);
      expect(off(crease, CREASE_COLOUR), side).toBeLessThan(NEAR);
      // The face under it, and between it and the lash's top: skin.
      expect(off(face.at(cx, y), colours.skin), side).toBeLessThan(NEAR);
      expect(off(face.at(cx, y + 8), colours.skin), side).toBeLessThan(NEAR);
    }
    // Under the eye, in the rig's order.
    const order = used.layers.map((l) => l.role);
    expect(order.indexOf("crease_L")).toBeGreaterThan(order.indexOf("face"));
    expect(order.indexOf("crease_R")).toBeLessThan(order.indexOf("eye_L"));
    for (const role of ["nose", "mouth", "hair_back", "body"]) {
      expect(
        (await rawOf(used, role)).equals(await rawOf(without, role)),
        role,
      ).toBe(true);
    }
  });

  it("leaves the generated pixels out of stack and counts them apart", () => {
    const stack = check(used, "stack");
    expect(stack.pass).toBe(true);
    expect(stack.apart!.faceFeatures).toBeGreaterThan(0);
    expect(check(without, "stack").apart!.faceFeatures).toBeUndefined();
    const own = check(used, "faceFeatures.stack");
    expect(own.limit).toBeNull();
    expect(own.value).toBe(stack.apart!.faceFeatures);
    expect(used.faceFeatures!.zone).toBeGreaterThan(0);
  });

  it("writes the same bytes on a second run", () => {
    const a = filesOf(used.outputDir);
    const b = filesOf(again.outputDir);
    expect([...a.keys()].sort()).toEqual([...b.keys()].sort());
    for (const [file, bytes] of a)
      expect(bytes.equals(b.get(file)!), file).toBe(true);
  });

  it("writes no feature role the cut without it has not", () => {
    for (const role of FEATURE_ROLES) {
      expect(
        used.layers.some((l) => l.role === role),
        role,
      ).toBe(true);
    }
    expect(without.faceFeatures).toBeUndefined();
  });
});

describe("a decomposition's front hair wider than the picture's strand", () => {
  it("keeps every hair layer as the cut without faceFeatures has it, and the face's skin under the lash", async () => {
    const file = await picture(colours);
    const ff = await writeFaceFeatures(tmpDir(), colours);
    const decomposition = await writeDecomposition(tmpDir(), colours, {
      wideFront: true,
    });
    const without = await cut(file, characterLandmarks(), decomposition);
    const used = await cutOk(file, ff.input, decomposition);
    expect(used.faceFeatures?.used).toBe(true);
    const a = filesOf(without.outputDir);
    const b = filesOf(used.outputDir);
    const hair = [...a.keys()].filter((f) => /^hair_/.test(f));
    expect(hair).toContain("hair_front.png");
    for (const f of hair) expect(a.get(f)!.equals(b.get(f)!), f).toBe(true);
    // The block is hair above the face; the face under it is still the cut's
    // own skin, the generated face never shown.
    const face = await pixelsOf(layer(used, "face").path);
    const blockless = await cutOk(
      file,
      ff.input,
      await writeDecomposition(tmpDir(), colours),
    );
    const plain = await pixelsOf(layer(blockless, "face").path);
    const { x0, y0, x1, y1 } = WIDE_FRONT_BOX;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        expect(face.at(x, y), `${x},${y}`).toEqual(plain.at(x, y));
      }
    }
  });
});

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

describe("what the written files are made of", () => {
  const answers: [string, FaceFeaturesOptions, boolean, boolean][] = [
    ["the plain answer", {}, false, false],
    ["the plain answer with the lash corner", {}, true, false],
    ["no crease drawn", { noCreases: true }, false, false],
    ["the creases 6 px low", { creasesDy: 6 }, false, false],
    ["whites lighter than the picture's", {}, false, true],
    ["the stack 4 px off", { offset: [4, 0] }, true, false],
  ];
  let file: string;
  let grey: string;
  beforeAll(async () => {
    file = await picture(colours);
    grey = await picture(colours, {
      eyes: { L: "greyWhite", R: "greyWhite" },
    });
  });

  /** The layer's pixels over the paint floor on the canvas as registered, by
   *  side: the set a written file is to hold. */
  async function painted(
    r: Ok,
    ff: Written,
    part: string,
  ): Promise<Record<"L" | "R", Set<number>>> {
    const { crop } = ff.input;
    const entry = ff.input.layers.find((l) => l.part === part)!;
    const read = await readLayerOnCanvas(entry.path, {
      width: crop.w,
      height: crop.h,
    });
    let rgba = Buffer.alloc(W * W * 4);
    for (let y = 0; y < crop.h; y++) {
      read.copy(
        rgba,
        ((crop.y + y) * W + crop.x) * 4,
        y * crop.w * 4,
        (y + 1) * crop.w * 4,
      );
    }
    const { scale, dx, dy } = r.faceFeatures!.registration!;
    if (!(scale === 1 && dx === 0 && dy === 0)) {
      rgba = warpDrawing(
        { width: W, height: W, rgba },
        { width: W, height: W },
        { scale, dx, dy },
      ).rgba;
    }
    // Midway between the landmarks' eye boxes.
    const column = Math.floor((508 + 592) / 2);
    const out = { L: new Set<number>(), R: new Set<number>() };
    for (let i = 0; i < W * W; i++) {
      if (rgba[i * 4 + 3] < ALPHA_BBOX_THRESHOLD) continue;
      const x = i % W;
      if (x !== column) out[x < column ? "R" : "L"].add(i);
    }
    return out;
  }

  const paintOf = async (r: Ok, role: string) => {
    const data = await rawOf(r, role);
    const out = new Set<number>();
    for (let i = 0; i < W * W; i++) if (data[i * 4 + 3] > 0) out.add(i);
    return out;
  };
  const same = (a: Set<number>, b: Set<number>, what: string) => {
    expect(
      [...a].filter((i) => !b.has(i)).length,
      `${what}: in the file, not the layer`,
    ).toBe(0);
    expect(
      [...b].filter((i) => !a.has(i)).length,
      `${what}: in the layer, not the file`,
    ).toBe(0);
  };

  it.each(answers)(
    "holds, for %s, the layers' paint over the floor and none else",
    async (_name, options, corner, greyPicture) => {
      const ff = await writeFaceFeatures(tmpDir(), colours, options);
      const r = await cutOk(
        greyPicture ? grey : file,
        corner ? { ...ff.input, lashCorner: ff.lashCorner } : ff.input,
      );
      expect(r.faceFeatures!.used).toBe(true);
      const whites = await painted(r, ff, "whites");
      const irises = await painted(r, ff, "irises");
      const upper = await painted(r, ff, "lashes_upper");
      const lower = await painted(r, ff, "lashes_lower");
      const brows = await painted(r, ff, "brows");
      for (const side of ["L", "R"] as const) {
        same(await paintOf(r, `eye_${side}`), whites[side], `eye_${side}`);
        same(await paintOf(r, `iris_${side}`), irises[side], `iris_${side}`);
        same(await paintOf(r, `brow_${side}`), brows[side], `brow_${side}`);
        if (corner) {
          // The box moves paint from the upper file to the lower one.
          const lashes = new Set([...upper[side], ...lower[side]]);
          const written = new Set([
            ...(await paintOf(r, `lash_${side}`)),
            ...(await paintOf(r, `lash_lower_${side}`)),
          ]);
          same(written, lashes, `lash_${side} with lash_lower_${side}`);
        } else {
          same(await paintOf(r, `lash_${side}`), upper[side], `lash_${side}`);
          same(
            await paintOf(r, `lash_lower_${side}`),
            lower[side],
            `lash_lower_${side}`,
          );
        }
      }
    },
  );
});

describe("a malformed faceFeatures", () => {
  let file: string;
  let ff: Written;
  beforeAll(async () => {
    file = await picture(colours);
    ff = await writeFaceFeatures(tmpDir(), colours);
  });

  const refused = async (faceFeatures: unknown, pattern: RegExp) => {
    const dir = outDir();
    const r = await cutLayersFromIllustration({
      imagePath: file,
      landmarks: characterLandmarks(),
      outputDir: dir,
      faceFeatures,
    });
    expect(r.ok).toBe(false);
    expect(r.ok === false && r.error).toMatch(pattern);
    expect(fs.readdirSync(dir)).toEqual([]);
  };

  it("refuses a bad entry, naming its path, and writes nothing", async () => {
    await refused(
      { ...ff.input, layers: [{ path: ff.input.layers[0].path }] },
      /^faceFeatures\.layers\[0\]/,
    );
  });

  it("refuses a bad lashCorner box and an unknown part in accept", async () => {
    await refused(
      { ...ff.input, lashCorner: { L: [700, 418, 690, 432] } },
      /^faceFeatures\.lashCorner\.L/,
    );
    await refused(
      { ...ff.input, accept: ["lids"] },
      /^faceFeatures\.accept\[0\]/,
    );
  });

  it("refuses the request's opaque layer 0 passed as a part", async () => {
    const layers = ff.input.layers.map((l) =>
      l.part === "brows" ? { ...l, path: ff.layer0 } : l,
    );
    await refused(
      { ...ff.input, layers },
      /^faceFeatures\.layers\[5\]\.path: the layer has no clear pixel/,
    );
  });

  it("still ends the cut not passed when seeds fails", async () => {
    const lm = characterLandmarks();
    lm.skinSeeds.push([550, 230]);
    const r = await cutWith(file, ff.input, undefined, lm);
    if (!r.ok) throw new Error(r.error);
    expect(check(r, "seeds").pass).toBe(false);
    expect(r.passed).toBe(false);
    expect(r.faceFeatures).toBeDefined();
  });
});

describe("the pixel budget shared with the decomposition", () => {
  it("refuses layers that cross the total only together, writing nothing", async () => {
    const dir = tmpDir();
    const side = 1024;
    // Eleven layers of the real budget's size no longer pass it: the same crossing,
    // on a budget of 8 of these.
    const total = 8 * side * side;
    vi.resetModules();
    vi.doMock("../src/limits", async (original) => ({
      ...(await original<typeof import("../src/limits")>()),
      MAX_TOTAL_PIXELS: total,
    }));
    onTestFinished(() => {
      vi.doUnmock("../src/limits");
      vi.resetModules();
    });
    const { cutLayersFromIllustration } =
      await import("../src/illustration-cut");
    const big = async (name: string) => {
      const file = path.join(dir, `${name}.png`);
      await sharp({
        create: {
          width: side,
          height: side,
          channels: 4,
          background: { r: 0, g: 0, b: 0, alpha: 0 },
        },
      })
        .composite([
          {
            input: await sharp({
              create: {
                width: 8,
                height: 8,
                channels: 4,
                background: { r: 9, g: 9, b: 9, alpha: 1 },
              },
            })
              .png()
              .toBuffer(),
            left: 100,
            top: 100,
          },
        ])
        .png({ compressionLevel: 1 })
        .toFile(file);
      return file;
    };
    const roles = ["hair_back", "body", "face", "hair_front"] as const;
    const decomposition = {
      layers: [
        ...(await Promise.all(
          roles.map(async (role) => ({ path: await big(role), role })),
        )),
        { path: await big("tails"), parts: ["tail_R", "tail_L"] },
      ],
    };
    const faceFeatures = {
      crop: { x: 400, y: 340, w: 300, h: 300 },
      layers: await Promise.all(
        (
          [
            "creases",
            "whites",
            "irises",
            "lashes_lower",
            "lashes_upper",
            "brows",
          ] as const
        ).map(async (part) => ({ path: await big(`face_${part}`), part })),
      ),
    };
    // 5 + 6 layers: each input is under the total, the two over it.
    const file = await picture(colours);
    const out = outDir();
    const r = await cutLayersFromIllustration({
      imagePath: file,
      landmarks: characterLandmarks(),
      outputDir: out,
      decomposition,
      faceFeatures,
    });
    expect(r).toEqual({
      ok: false,
      error: `faceFeatures: total decoded pixels exceed ${total}`,
    });
    expect(fs.readdirSync(out)).toEqual([]);
  }, 120_000);
});
