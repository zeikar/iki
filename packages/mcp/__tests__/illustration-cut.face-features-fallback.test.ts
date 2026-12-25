/**
 * `cutLayersFromIllustration` with `faceFeatures` the cut does not use: a
 * part at fault, a registration lost, and the caller's `accept`. A set not
 * used leaves every file the cut without `faceFeatures` writes. The answers
 * that are used are in illustration-cut.face-features.test.ts.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  cutLayersFromIllustration,
  formatCutReport,
} from "../src/illustration-cut";
import {
  characterLandmarks,
  CHEEK_PATCH,
  CREASE_COLOUR,
  EYE,
  FACE_CROP,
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
} from "./helpers/illustration-cut";
import { colours } from "./helpers/illustration-cut-decomposition";

afterAll(removeCutDirs);
vi.setConfig({ testTimeout: CUT_HOOK_TIMEOUT });

type Written = Awaited<ReturnType<typeof writeFaceFeatures>>;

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

describe("face-feature layers the cut does not use", () => {
  let file: string;
  let without: Ok;
  beforeAll(async () => {
    file = await picture(colours);
    without = await cut(file);
  }, CUT_HOOK_TIMEOUT);

  async function cutWith(
    options: FaceFeaturesOptions,
    extra: { accept?: string[] } = {},
  ): Promise<{ r: Ok; ff: Written }> {
    const ff = await writeFaceFeatures(tmpDir(), colours, options);
    const r = await cutLayersFromIllustration({
      imagePath: file,
      landmarks: characterLandmarks(),
      outputDir: outDir(),
      faceFeatures: { ...ff.input, ...extra },
    });
    if (!r.ok) throw new Error(r.error);
    return { r, ff };
  }

  /** Every file the cut wrote is the cut without `faceFeatures`'s. */
  function expectFallback(r: Ok) {
    const a = filesOf(r.outputDir);
    const b = filesOf(without.outputDir);
    expect([...a.keys()].sort()).toEqual([...b.keys()].sort());
    for (const [name, bytes] of a) {
      expect(bytes.equals(b.get(name)!), name).toBe(true);
    }
  }

  /** Not used, kept back by `id`, the cut passed all the same. */
  function expectKeptBackBy(r: Ok, id: string) {
    expect(check(r, id).pass, id).toBe(false);
    expect(check(r, id).level).toBe("warn");
    expect(r.faceFeatures!.used).toBe(false);
    expect(r.faceFeatures!.keptBack).toContain(id);
    expect(r.passed).toBe(true);
    expect(check(r, "faceFeatures.stack").value).toBeNull();
  }

  /** The locator a piece's hint gives, in the layer file as passed. */
  function locator(hint: string): [number, number, number, number] {
    const m = /about \[(\d+), (\d+), (\d+), (\d+)\] in the file as passed/.exec(
      hint,
    )!;
    return m.slice(1).map(Number) as [number, number, number, number];
  }
  /** The cheek patch in the layer file's own pixels. */
  function patchInFile(): [number, number, number, number] {
    const k = 2;
    const { cx, cy, r } = CHEEK_PATCH;
    return [
      k * (cx - r - FACE_CROP.x),
      k * (cy - r - FACE_CROP.y),
      k * (cx + r - FACE_CROP.x),
      k * (cy + r - FACE_CROP.y),
    ];
  }
  const overlap = (a: number[], b: number[]) =>
    a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];

  it("leaves the cut's own when the lid is drawn into the upper lashes and the lower layer is left clear", async () => {
    const { r } = await cutWith({ lidInUpper: "alone" });
    expectKeptBackBy(r, "faceFeatures.lashes_lower");
    expect(check(r, "faceFeatures.lashes_lower").hint).toMatch(/no paint/);
    expectFallback(r);
  });

  it("leaves the cut's own when the lid is drawn into both lash layers", async () => {
    const { r } = await cutWith({ lidInUpper: "both" });
    expectKeptBackBy(r, "faceFeatures.lashes_upper");
    expectFallback(r);
  });

  it.each([
    [
      "the lower-lash layer empty",
      { noLower: true },
      "lashes_lower",
      /R has no paint in the lashes_lower layer.*L has no paint/,
    ],
    [
      "the lower lashes 20 px down",
      { lowerDy: 20 },
      "lashes_lower",
      /more than 4 px outside or more than 6 px inside the edge of the landmark cut's eye/,
    ],
    [
      "the irises left drawn in the whites",
      { irisInWhite: true },
      "whites",
      /within 24 levels of the iris layer there: the iris is left drawn in the white/,
    ],
    [
      "the right white missing beside the iris",
      { whiteBesideIris: "R" },
      "whites",
      /of the landmark cut's visible white on R lies more than 2 px from the paint of the whites and lash layers: the whites lack the white the cut found/,
    ],
    [
      "both whites missing beside the irises",
      { whiteBesideIris: "both" },
      "whites",
      /visible white on R lies.*visible white on L lies/,
    ],
    [
      "the right white nearly transparent",
      { faintWhite: "R" },
      "whites",
      /visible white on R lies more than 2 px/,
    ],
    [
      "both upper lashes nearly transparent",
      { faintUpper: true },
      "lashes_upper",
      /the layer lacks the lash the cut found/,
    ],
    [
      "a noisy whites layer of thousands of faint specks",
      { specks: "whites" },
      "whites",
      /R's whites: \d+ more pieces stand wholly clear of its part/,
    ],
    [
      "the two lash layers swapped",
      { swapLashes: true },
      "lashes_upper",
      /the layer lacks the lash the cut found/,
    ],
    [
      "a stroke across the middle of the whites",
      { stroke: "whites" },
      "whites",
      /6 px on the split column 550 belong to neither eye's side/,
    ],
    [
      "the creases 20 px down",
      { creasesDy: 20 },
      "creases",
      /on or under the upper lash's top edge in its column/,
    ],
  ] as [string, FaceFeaturesOptions, string, RegExp][])(
    "leaves the cut's own with %s",
    async (_name, options, part, rule) => {
      const { r } = await cutWith(options);
      const id = `faceFeatures.${part}`;
      expectKeptBackBy(r, id);
      expect(check(r, id).hint).toMatch(rule);
      expectFallback(r);
    },
  );

  it.each([["whites"], ["creases"]] as const)(
    "names the patch on the cheek in the %s layer and leaves the cut's own",
    async (part) => {
      const { r } = await cutWith({ patch: part });
      const id = `faceFeatures.${part}`;
      expectKeptBackBy(r, id);
      const { hint } = check(r, id);
      expect(hint).toMatch(/a piece of \d+ px at \[\d+, \d+, \d+, \d+\]/);
      expect(overlap(locator(hint), patchInFile()), hint).toBe(true);
      expectFallback(r);
    },
  );

  it("leaves the cut's own when the registration is lost, and with every part accepted", async () => {
    const parts = [
      "creases",
      "whites",
      "irises",
      "lashes_lower",
      "lashes_upper",
      "brows",
    ];
    for (const accept of [undefined, parts]) {
      const { r } = await cutWith(
        { offset: [0, 60] },
        accept ? { accept } : {},
      );
      expectKeptBackBy(r, "faceFeatures.registration");
      expectFallback(r);
      if (accept) {
        expect(r.faceFeatures!.couldNotOverturn).toContain(
          "faceFeatures.registration",
        );
      }
    }
  });

  describe("accept", () => {
    it("uses creases laid 20 px down when the caller names them, the check still failing", async () => {
      const { r } = await cutWith({ creasesDy: 20 }, { accept: ["creases"] });
      expect(check(r, "faceFeatures.creases").pass).toBe(false);
      expect(r.faceFeatures!.used).toBe(true);
      expect(r.faceFeatures!.accepted.map((a) => a.id)).toEqual([
        "faceFeatures.creases",
      ]);
      expect(r.faceFeatures!.notNeeded).toEqual([]);
      const y = EYE.creaseOuter.cy - EYE.creaseOuter.ry + 2 + 20;
      for (const side of ["L", "R"] as const) {
        const crease = await pixelsOf(layer(r, `crease_${side}`).path);
        const px = crease.at(EYE[side].cx, y);
        expect(px[3], side).toBeGreaterThan(200);
        expect(off(px, CREASE_COLOUR), side).toBeLessThan(NEAR);
      }
    });

    it("does not use them when the caller names the brows, and says brows were not needed", async () => {
      const { r } = await cutWith({ creasesDy: 20 }, { accept: ["brows"] });
      expectKeptBackBy(r, "faceFeatures.creases");
      expect(r.faceFeatures!.notNeeded).toEqual(["brows"]);
      expectFallback(r);
    });

    it("uses the cheek patch in the whites when the caller names them, and writes it", async () => {
      const { r } = await cutWith({ patch: "whites" }, { accept: ["whites"] });
      expect(check(r, "faceFeatures.whites").pass).toBe(false);
      expect(r.faceFeatures!.used).toBe(true);
      expect(r.faceFeatures!.accepted.map((a) => a.id)).toEqual([
        "faceFeatures.whites",
      ]);
      const eye = await pixelsOf(layer(r, "eye_R").path);
      const px = eye.at(CHEEK_PATCH.cx, CHEEK_PATCH.cy);
      expect(px[3]).toBeGreaterThan(0);
      // The patch is white; the whites' tone shift moves every pixel of the
      // side's white, the patch with it.
      const shift = r.faceFeatures!.whitesShift.R ?? [0, 0, 0];
      const want = shift.map((d) => Math.max(0, Math.min(255, 255 + d)));
      expect(off(px, want)).toBeLessThanOrEqual(3);
    });

    it("prints what was used on the caller's word, with the rule that did not pass and no value pair", async () => {
      const { r } = await cutWith({ creasesDy: 20 }, { accept: ["creases"] });
      const lines = formatCutReport(r)
        .split("\n")
        .filter((l) => l.startsWith("FACEFEATURES"));
      expect(lines[1]).toBe(
        `FACEFEATURES used on the caller's word, although: faceFeatures.creases (${r.faceFeatures!.accepted[0].rule})`,
      );
      expect(lines[1]).toMatch(/on or under the upper lash's top edge/);
      expect(lines[1]).not.toMatch(/\(limit 0\.3\) \(limit/);
    });

    it("prints not used with the checks, and what accept cannot overturn", async () => {
      const kept = formatCutReport((await cutWith({ lowerDy: 20 })).r);
      expect(kept).toMatch(
        /^FACEFEATURES not used, the landmark cut's eyes and brows stand: faceFeatures\.lashes_lower$/m,
      );
      expect(kept).not.toMatch(/white shift|lash corner/);
      const { r } = await cutWith({ noIris: "R" }, { accept: ["irises"] });
      expect(formatCutReport(r)).toMatch(
        /^FACEFEATURES not used, the landmark cut's eyes and brows stand: .*faceFeatures\.irises; accept cannot overturn .*faceFeatures\.irises$/m,
      );
    });

    it("prints that accept was not needed beside a set that is used", async () => {
      const { r } = await cutWith({}, { accept: ["brows"] });
      const lines = formatCutReport(r)
        .split("\n")
        .filter((l) => l.startsWith("FACEFEATURES"));
      expect(lines[1]).toBe("FACEFEATURES used");
      expect(lines[2]).toBe("FACEFEATURES accept not needed: brows");
    });

    it("prints registration: none found when the search finds nothing", () => {
      const f = { ...without } as Ok;
      f.faceFeatures = {
        crop: { x: 0, y: 0, w: 1, h: 1 },
        registration: null,
        used: false,
        keptBack: ["faceFeatures.registration"],
        accepted: [],
        notNeeded: [],
        couldNotOverturn: [],
        paint: {} as never,
        whitesShift: { R: null, L: null },
        lashCorner: {},
        zone: 0,
      };
      expect(formatCutReport(f)).toMatch(
        /^FACEFEATURES registration: none found\nFACEFEATURES not used/m,
      );
    });

    it("does not use a set with one side of the irises missing, whatever is named", async () => {
      const { r } = await cutWith({ noIris: "R" }, { accept: ["irises"] });
      expectKeptBackBy(r, "faceFeatures.irises");
      expect(r.faceFeatures!.couldNotOverturn).toContain("faceFeatures.irises");
      expectFallback(r);
    });
  });
});
