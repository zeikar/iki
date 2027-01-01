/**
 * `cutLayersFromIllustration` on a picture with arms: the checks of a
 * `decomposition`'s arms layer, and the cut without that layer. See
 * illustration-cut.decomposition-arms.test.ts.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import { cutLayersFromIllustration } from "../src/illustration-cut";
import {
  ARMS,
  characterLandmarks,
  writeDecomposition,
  type DecompositionOptions,
} from "./helpers/illustration-character";
import {
  check,
  CUT_HOOK_TIMEOUT,
  cut,
  layer,
  outDir,
  picture,
  pixelsOf,
  removeCutDirs,
  tmpDir,
} from "./helpers/illustration-cut";
import {
  colours,
  DECOMPOSITION_CHECKS,
  decomposed,
} from "./helpers/illustration-cut-decomposition";

afterAll(removeCutDirs);
vi.setConfig({ testTimeout: CUT_HOOK_TIMEOUT });

describe("the arms' checks", () => {
  const ARMS_CHECKS = [
    "decomposition.arm_L.shoulder",
    "decomposition.arm_R.shoulder",
    "decomposition.body.underArms",
  ];
  let file: string;
  beforeAll(async () => {
    file = await picture(colours, { arms: true });
  }, CUT_HOOK_TIMEOUT);

  /** The arms character's decomposed cut, with the landmarks and layers
   *  `change` and `options` give. */
  async function armsCut(
    change: (lm: Record<string, any>) => void = () => {},
    options: DecompositionOptions = {},
  ) {
    const lm = characterLandmarks({ arms: true });
    change(lm);
    const layers = await writeDecomposition(tmpDir(), colours, {
      arms: true,
      ...options,
    });
    return cut(file, lm, layers);
  }

  it("lists them after the decomposition's five, only with an arms entry, and leaves passed alone", async () => {
    const r = await armsCut((lm) => {
      lm.arms.L.shoulder = [545, 830];
    });
    expect(r.checks.map((c) => c.id).slice(-8)).toEqual([
      ...DECOMPOSITION_CHECKS,
      ...ARMS_CHECKS,
    ]);
    expect(check(r, "decomposition.arm_L.shoulder").pass).toBe(false);
    expect(check(r, "decomposition.arm_L.shoulder").level).toBe("warn");
    expect(r.passed).toBe(true);
    const plain = await decomposed(await picture(colours));
    for (const id of ARMS_CHECKS) {
      expect(plain.r.checks.some((c) => c.id === id)).toBe(false);
    }
  });

  it("reads 0 for a shoulder on its arm's paint and on the body", async () => {
    const r = await armsCut((lm) => {
      lm.arms.R.shoulder = [345.9, 900.9];
    });
    for (const side of ["L", "R"]) {
      expect(check(r, `decomposition.arm_${side}.shoulder`)).toMatchObject({
        level: "warn",
        pass: true,
        value: 0,
        limit: 0,
      });
    }
  });

  it("misses the arm's paint for a shoulder inside its box and off the arm, and says to move the point", async () => {
    const r = await armsCut((lm) => {
      lm.arms.L.shoulder = [545, 830];
    });
    const c = check(r, "decomposition.arm_L.shoulder");
    expect(c).toMatchObject({ pass: false, value: 1, limit: 0 });
    expect(c.hint).toMatch(
      /move landmarks\.arms\.L\.shoulder onto the shoulder's round/,
    );
    expect(check(r, "decomposition.arm_R.shoulder").value).toBeLessThanOrEqual(
      1,
    );
  });

  it("misses the body for a shoulder on the arm beside the torso, and says to look at the arm poses", async () => {
    const r = await armsCut((lm) => {
      lm.arms.R.shoulder = [310, 870];
    });
    const c = check(r, "decomposition.arm_R.shoulder");
    expect(c).toMatchObject({ pass: false, value: 1, limit: 0 });
    expect(c.hint).toMatch(/stops short of the pivot/);
    expect(c.hint).toMatch(/arm poses in the renders/);
    expect(c.hint).not.toMatch(/move landmarks/);
    expect(r.passed).toBe(true);
  });

  it("tells a fractional shoulder's pixel as the rig does, the pixel its pivot (point plus a half) lies in", async () => {
    // On row 870 the body's paint starts at pixel 329 and the arm's reaches
    // past it. The pivot of 328.9 is 329.4, in 329; that of 328.4, 328.9, in
    // 328.
    const at = async (x: number) => {
      const r = await armsCut((lm) => {
        lm.arms.R.shoulder = [x, 870];
      });
      return check(r, "decomposition.arm_R.shoulder");
    };
    expect((await at(328.9)).value).toBe(0);
    const off = await at(328.4);
    expect(off.value).toBe(1);
    expect(off.hint).toMatch(/not on the body's paint/);
  });

  it("reads 2 for a shoulder inside the arm's box and off both its paint and the body's, naming both", async () => {
    const r = await armsCut((lm) => {
      lm.arms.L.shoulder = [778, 830];
    });
    const c = check(r, "decomposition.arm_L.shoulder");
    expect(c).toMatchObject({ pass: false, value: 2, limit: 0 });
    expect(c.hint).toMatch(
      /^landmarks\.arms\.L\.shoulder is not on arm_L's paint: move .*; landmarks\.arms\.L\.shoulder is not on the body's paint: .*arm poses in the renders$/,
    );
  });

  it("refuses an arms entry with one shoulder declared, naming the missing one, and writes nothing", async () => {
    for (const [given, missing] of [
      ["L", "R"],
      ["R", "L"],
    ]) {
      const lm = characterLandmarks({ arms: true });
      delete lm.arms[missing];
      const out = outDir();
      const layers = await writeDecomposition(tmpDir(), colours, {
        arms: true,
      });
      const r = await cutLayersFromIllustration({
        imagePath: file,
        landmarks: lm,
        outputDir: out,
        decomposition: layers,
      });
      expect(r).toMatchObject({ ok: false });
      expect((r as { error: string }).error).toMatch(
        new RegExp(
          `^decomposition\\.layers\\[\\d+\\]\\.role arms needs landmarks\\.arms\\.${missing}\\.shoulder: `,
        ),
      );
      expect(Object.keys(lm.arms)).toEqual([given]);
      expect(fs.readdirSync(out)).toEqual([]);
    }
  });

  it("reads the share of the arms' pixels over a hole the body's layer left, and warns when it is over the limit", async () => {
    const clean = await armsCut();
    // The hanging arm lies over the backdrop only at its top (from about
    // y 940 it lies over the torso), open to the canvas's edge there; the body
    // layer is whole under both arms, so nothing reads as enclosed.
    expect(check(clean, "decomposition.body.underArms")).toMatchObject({
      level: "warn",
      pass: true,
      limit: 0.1,
    });
    expect(check(clean, "decomposition.body.underArms").value).toBe(0);
    // The helper's small hole reads, under the limit.
    const small = await armsCut(undefined, { bodyHole: true });
    expect(check(small, "decomposition.body.underArms").pass).toBe(true);
    expect(check(small, "decomposition.body.underArms").value).toBeGreaterThan(
      0.005,
    );
    const holed = await armsCut(undefined, { bodyHole: "forearm" });
    const c = check(holed, "decomposition.body.underArms");
    expect(c).toMatchObject({ level: "warn", pass: false, limit: 0.1 });
    expect(c.value).toBeGreaterThan(0.1);
    expect(c.hint).toMatch(/hole/);
    expect(c.hint).toMatch(/nothing stands in for it/);
    expect(c.hint).toMatch(/without decomposition/);
    expect(holed.passed).toBe(true);
  });
});

describe("cutting a picture with arms without the arms layer", () => {
  it("moves nothing with landmarks.arms alone: no arm file, no drawnArms, the same bytes as without it", async () => {
    const file = await picture(colours, { arms: true });
    const input = await writeDecomposition(tmpDir(), colours);
    const [a, b] = [
      await cut(file, characterLandmarks({ arms: true }), input),
      await cut(file, characterLandmarks(), input),
    ];
    expect(a.layers.map((l) => l.role)).toEqual(b.layers.map((l) => l.role));
    expect(a.layers.some((l) => l.role.startsWith("arm_"))).toBe(false);
    expect(a.drawnArms).toBeUndefined();
    for (const l of a.layers) {
      const twin = b.layers.find((m) => m.role === l.role)!;
      expect(fs.readFileSync(l.path).equals(fs.readFileSync(twin.path))).toBe(
        true,
      );
    }
  });

  it("falls back to the landmark cut, the arms on body.png and an earlier cut's arm files removed", async () => {
    const file = await picture(colours, { arms: true });
    const lm = characterLandmarks({ arms: true });
    const out = outDir();
    const input = await writeDecomposition(tmpDir(), colours, { arms: true });
    const first = await cutLayersFromIllustration({
      imagePath: file,
      landmarks: lm,
      outputDir: out,
      decomposition: input,
    });
    expect(first.ok).toBe(true);
    expect(fs.existsSync(`${out}/arm_L.png`)).toBe(true);
    const second = await cutLayersFromIllustration({
      imagePath: file,
      landmarks: lm,
      outputDir: out,
    });
    if (!second.ok) throw new Error(second.error);
    expect(second.drawnArms).toBeUndefined();
    expect(second.layers.some((l) => l.role.startsWith("arm_"))).toBe(false);
    expect(fs.existsSync(`${out}/arm_L.png`)).toBe(false);
    expect(fs.existsSync(`${out}/arm_R.png`)).toBe(false);
    const body = await pixelsOf(layer(second, "body").path);
    expect(body.at(...ARMS.hanging)[3]).toBe(255);
  });
});
