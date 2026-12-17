/**
 * `cutLayersFromIllustration` with a `decomposition` that has an arms layer:
 * which pixels each arm owns, the body under it, and the arms' checks.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import sharp from "sharp";
import {
  cutLayersFromIllustration,
  formatCutReport,
} from "../src/illustration-cut";
import {
  ARMS,
  ARMS_HALO_ALPHA,
  BODY_HOLE,
  BODY_SOFT,
  BODY_SOFT_ALPHA,
  characterLandmarks,
  writeDecomposition,
  type DecompositionOptions,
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
  stackOf,
  tmpDir,
  W,
} from "./helpers/illustration-cut";
import {
  colours,
  DECOMPOSITION_CHECKS,
  N,
  decomposed,
  raw,
  topmost,
} from "./helpers/illustration-cut-decomposition";

afterAll(removeCutDirs);
vi.setConfig({ testTimeout: CUT_HOOK_TIMEOUT });

describe("cutting from a decomposition with an arms layer", () => {
  const BODY_AT = 2;
  const ARMS_AT = 3;
  let file: string;
  let lm: Record<string, any>;
  let input: Awaited<ReturnType<typeof writeDecomposition>>;
  let r: Ok;
  let again: Ok;
  let without: Ok;
  beforeAll(async () => {
    file = await picture(colours, { arms: true });
    lm = characterLandmarks({ arms: true });
    input = await writeDecomposition(tmpDir(), colours, { arms: true });
    r = await cut(file, lm, input);
    again = await cut(file, lm, input);
    without = await cut(await picture(colours), characterLandmarks());
  }, CUT_HOOK_TIMEOUT);

  /** The picture's RGB as the canvas holds it. */
  const source = async () =>
    sharp(file).resize(W, W).removeAlpha().raw().toBuffer();

  it("passes the checks, writes arm_L and arm_R after the body and reports what each took", () => {
    expect(r.passed).toBe(true);
    expect(check(r, "stack")).toMatchObject({ level: "fail", pass: true });
    expect(check(r, "stack").value).toBeLessThan(0.003);
    expect(r.layers.map((l) => l.role).slice(0, 5)).toEqual([
      "hair_back",
      "body",
      "arm_L",
      "arm_R",
      "face",
    ]);
    expect(fs.existsSync(layer(r, "arm_L").path)).toBe(true);
    expect(r.decomposition!.layers.map((l) => l.id)).toEqual([
      "hair_back",
      "tail_R",
      "tail_L",
      "body",
      "arm_L",
      "arm_R",
      "face",
      "hair_front",
    ]);
    for (const id of ["arm_L", "arm_R"]) {
      expect(r.decomposition!.layers.find((l) => l.id === id)).toMatchObject({
        generated: 0,
        fill: 0,
      });
    }
    expect(r.decomposition!.uncovered).toBeLessThan(0.05);
  });

  it("hands on the landmarks' shoulders as drawnArms", () => {
    expect(r.drawnArms).toEqual({
      L: { shoulder: ARMS.shoulder.L },
      R: { shoulder: ARMS.shoulder.R },
    });
    expect(without.drawnArms).toBeUndefined();
  });

  it("prints the arms' lines after the body's and a DRAWNARMS line after the DECOMPOSITION lines, before the verdict, and none without an arms entry", () => {
    const lines = formatCutReport(r).split("\n");
    const ids = lines
      .filter((l) => l.startsWith("DECOMPOSITION ") && l.includes(": picture"))
      .map((l) => l.slice("DECOMPOSITION ".length).split(":")[0]);
    expect(ids.slice(ids.indexOf("body"), ids.indexOf("body") + 3)).toEqual([
      "body",
      "arm_L",
      "arm_R",
    ]);
    const last = lines
      .map((l) => l.startsWith("DECOMPOSITION "))
      .lastIndexOf(true);
    expect(lines[last + 1]).toBe(`DRAWNARMS ${JSON.stringify(r.drawnArms)}`);
    expect(lines.at(-1)).toBe("CUT pass");
    expect(lines).toHaveLength(last + 3);
    expect(
      formatCutReport(without)
        .split("\n")
        .some((l) => l.startsWith("DRAWNARMS")),
    ).toBe(false);
  });

  it("puts each arm on its own layer: the hanging arm on arm_R, the chest arm and its hand on arm_L", async () => {
    const [L, R] = await Promise.all(
      ["arm_L", "arm_R"].map((role) => pixelsOf(layer(r, role).path)),
    );
    expect(R.at(...ARMS.hanging)[3]).toBe(255);
    expect(L.at(...ARMS.hanging)[3]).toBe(0);
    for (const at of [ARMS.chest, ARMS.hand]) {
      expect(L.at(...at)[3], `${at}`).toBe(255);
      expect(R.at(...at)[3], `${at}`).toBe(0);
    }
    // The hand is skin, as the picture draws it, and the arm's.
    expect(off(L.at(...ARMS.hand), colours.skin)).toBeLessThan(NEAR);
  });

  it("gives each arm the picture's pixels it owns, and no pixel to both arms", async () => {
    const pic = await source();
    const [body, L, R] = await Promise.all(
      ["body", "arm_L", "arm_R"].map(async (role) => raw(layer(r, role).path)),
    );
    let owned = 0;
    for (let i = 0; i < N; i++) {
      expect(
        L[i * 4 + 3] > 0 && R[i * 4 + 3] > 0,
        `${i % W},${Math.floor(i / W)}`,
      ).toBe(false);
      for (const arm of [L, R]) {
        if (arm[i * 4 + 3] !== 255) continue;
        owned++;
        expect(
          off(arm.subarray(i * 4), [...pic.subarray(i * 3, i * 3 + 3)]),
        ).toBeLessThan(3);
      }
    }
    expect(owned).toBeGreaterThan(20000);
    // Beside the torso the arm is alone: no body paint under the hanging arm.
    for (const [x, y] of [ARMS.hanging, [315, 860], [305, 870]]) {
      expect(body[(y * W + x) * 4 + 3], `${x},${y}`).toBe(0);
    }
  });

  it("takes the body's paint under an arm from the body layer's pixel as it is, the arm's colour in none of it", async () => {
    const layerPixel = (await pixelsOf(input.layers[BODY_AT].path)).at(
      ARMS.chest[0] >> 1,
      ARMS.chest[1] >> 1,
    );
    const body = await pixelsOf(layer(r, "body").path);
    expect(body.at(...ARMS.chest)).toEqual(layerPixel);
    expect(layerPixel[3]).toBe(255);
    // Not the sleeve the picture shows there.
    expect(
      off(
        body.at(...ARMS.chest),
        (await pixelsOf(layer(r, "arm_L").path)).at(...ARMS.chest),
      ),
    ).toBeGreaterThan(40);
  });

  it("keeps a half-opaque pixel of the body layer under an arm as the layer drew it, colour and alpha", async () => {
    const soft = await decomposedArms({ bodySoft: true });
    const layerFile = (
      await pixelsOf(soft.layers.find((l) => l.role === "body")!.path)
    ).at(BODY_SOFT.cx, BODY_SOFT.cy);
    expect(layerFile[3]).toBe(BODY_SOFT_ALPHA);
    // Under the chest arm, so the arm's sleeve is what the picture shows.
    const arm = (await pixelsOf(layer(soft, "arm_L").path)).at(
      BODY_SOFT.cx,
      BODY_SOFT.cy,
    );
    expect(arm[3]).toBe(255);
    expect(off(layerFile, arm)).toBeGreaterThan(40);
    expect(off(layerFile, colours.torso)).toBeLessThan(4);
  });

  it("leaves the body clear on an arm's soft edge over the backdrop", async () => {
    const body = await raw(layer(r, "body").path);
    const R = await raw(layer(r, "arm_R").path);
    let soft = 0;
    for (let x = 270; x < 330; x++) {
      const a = R[(880 * W + x) * 4 + 3];
      if (a > 0 && a < 255) {
        soft++;
        expect(body[(880 * W + x) * 4 + 3], `${x}`).toBe(0);
      }
    }
    expect(soft).toBeGreaterThan(0);
  });

  it("takes the arm's rim over the torso with the arm: the body 1 to 2 px outside the chest arm's paint is the body layer's pixel, not the outline's blend", async () => {
    const [body, L] = await Promise.all(
      ["body", "arm_L"].map(async (role) => raw(layer(r, role).path)),
    );
    const owned = (x: number, y: number) => L[(y * W + x) * 4 + 3] >= 128;
    let rim = 0;
    for (let y = 925; y < 1015; y++) {
      for (let x = 610; x < 710; x++) {
        if (owned(x, y)) continue;
        let near = false;
        for (let d = -2; d <= 2; d++) {
          for (let e = -2; e <= 2; e++) near ||= owned(x + d, y + e);
        }
        if (!near) continue;
        rim++;
        const i = (y * W + x) * 4;
        expect(
          off([...body.subarray(i, i + 3)], [...colours.torso]),
          `${x},${y}`,
        ).toBeLessThan(3);
        expect(body[i + 3], `${x},${y}`).toBe(255);
      }
    }
    expect(rim).toBeGreaterThan(200);
  });

  it("takes the arm's rim and the matte's soft edge round it with the arm: the body is clear on a ring of 1 to 6 px over the backdrop", async () => {
    const halo = await decomposedArms(
      { arms: true },
      { arms: true, transparent: true, armsHalo: true },
    );
    const [body, R] = await Promise.all(
      ["body", "arm_R"].map((role) => raw(layer(halo, role).path)),
    );
    const left = (y: number) => {
      for (let x = 0; x < W; x++) if (R[(y * W + x) * 4 + 3] >= 128) return x;
      return -1;
    };
    let edge = 0;
    // Rows where the torso's edge is well to the right of the arm's.
    for (let y = 880; y <= 910; y += 5) {
      const x0 = left(y);
      expect(x0, `${y}`).toBeGreaterThan(20);
      for (let d = 1; d <= 6; d++) {
        const i = (y * W + x0 - d) * 4;
        expect(body[i + 3], `${x0 - d},${y}`).toBe(0);
        // The arm holds the picture's soft pixel: its colour and alpha.
        if (R[i + 3] > 0 && R[i + 3] < 128) edge++;
      }
    }
    expect(edge).toBeGreaterThan(20);
    expect(R[(900 * W + left(900) - 3) * 4 + 3]).toBeGreaterThan(
      ARMS_HALO_ALPHA - 20,
    );
    expect(check(halo, "stack").pass).toBe(true);
    expect(check(halo, "stack").value).toBeLessThan(0.003);
  });

  it("paints every figure pixel in the stack, in the picture's colours", async () => {
    const pic = await source();
    const stack = await stackOf(r);
    let missing = 0;
    let wrong = 0;
    for (let i = 0; i < N; i++) {
      const rgb = [...pic.subarray(i * 3, i * 3 + 3)];
      const q = topmost(stack, i);
      if (off(rgb, [...colours.backdrop]) < 40) continue;
      if (!q) missing++;
      // A soft edge is the picture's colour blended with the backdrop.
      else if (q[3] === 255 && off(q, rgb) > 24) wrong++;
    }
    expect(missing).toBe(0);
    expect(wrong / N).toBeLessThan(0.0005);
  });

  it("tints the arms apart from the body in the labels preview, both alike", async () => {
    const labels = await raw(r.previews.labels);
    const pic = await source();
    const tint = (x: number, y: number) => [
      ...labels.subarray((y * W + x) * 4, (y * W + x) * 4 + 3),
    ];
    const hanging = tint(...ARMS.hanging);
    const chest = tint(...ARMS.chest);
    // The same label colour over the picture: 0.6 of it, 0.4 the picture's.
    const unmixed = (t: number[], [x, y]: number[]) =>
      t.map((v, k) => (v - 0.4 * pic[(y * W + x) * 3 + k]) / 0.6);
    const a = unmixed(hanging, ARMS.hanging);
    const b = unmixed(chest, ARMS.chest);
    expect(off(a, b)).toBeLessThan(4);
    expect(off(a, [40, 100, 240])).toBeGreaterThan(60);
  });

  it("draws the shoulders on the landmarks preview", async () => {
    const [x, y] = ARMS.shoulder.L;
    const a = await raw(r.previews.landmarks);
    const b = await raw(without.previews.landmarks);
    expect(
      Buffer.compare(
        a.subarray((y * W + x) * 4, (y * W + x) * 4 + 4),
        b.subarray((y * W + x) * 4, (y * W + x) * 4 + 4),
      ),
    ).not.toBe(0);
  });

  it("writes identical bytes on a second run", () => {
    const files = (x: Ok) => [
      ...x.layers.map((l) => l.path),
      ...x.customParts.map((p) => p.path),
      x.previews.labels,
    ];
    const a = files(r);
    const b = files(again);
    expect(a.length).toBe(b.length);
    a.forEach((f, k) => {
      expect(fs.readFileSync(f).equals(fs.readFileSync(b[k])), f).toBe(true);
    });
    expect(again.drawnArms).toEqual(r.drawnArms);
  });

  it("leaves a clear pixel of the body layer under an arm clear", async () => {
    const holed = await decomposedArms({ bodyHole: true });
    const body = await pixelsOf(layer(holed, "body").path);
    expect(body.at(BODY_HOLE.cx, BODY_HOLE.cy)[3]).toBe(0);
    expect(body.at(BODY_HOLE.cx + 3, BODY_HOLE.cy - 3)[3]).toBe(0);
    // Round it the body layer's paint stands.
    expect(body.at(BODY_HOLE.cx + 40, BODY_HOLE.cy)[3]).toBe(255);
  });

  /** The arms character's decomposed cut, `options` more. */
  async function decomposedArms(
    options: DecompositionOptions,
    drawn?: Parameters<typeof picture>[1],
  ) {
    const layers = await writeDecomposition(tmpDir(), colours, {
      arms: true,
      ...options,
    });
    return cut(drawn ? await picture(colours, drawn) : file, lm, layers);
  }
});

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
