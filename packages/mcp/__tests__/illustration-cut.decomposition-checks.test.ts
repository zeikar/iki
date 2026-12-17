/**
 * `cutLayersFromIllustration` with a `decomposition`: the inputs it refuses,
 * and the registration's, the back hair's and the seeds' checks on a
 * decomposed cut.
 */

import { afterAll, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import sharp from "sharp";
import { cutLayersFromIllustration } from "../src/illustration-cut";
import {
  characterLandmarks,
  BLACK_ON_PEACH,
  writeDecomposition,
} from "./helpers/illustration-character";
import {
  check,
  CUT_HOOK_TIMEOUT,
  cut,
  layer,
  outDir,
  part,
  picture,
  removeCutDirs,
  tmpDir,
} from "./helpers/illustration-cut";
import {
  colours,
  DECOMPOSITION_CHECKS,
  decomposed,
  raw,
} from "./helpers/illustration-cut-decomposition";

afterAll(removeCutDirs);
vi.setConfig({ testTimeout: CUT_HOOK_TIMEOUT });

describe("refusing an arms layer", () => {
  const nothingNew = (out: string, before: string[]) =>
    expect(fs.readdirSync(out).sort()).toEqual(before);

  it("refuses arms drawn joined, naming the entry and the way back, and writes nothing", async () => {
    const file = await picture(colours, { arms: true });
    const input = await writeDecomposition(tmpDir(), colours, {
      arms: true,
      armsJoined: true,
    });
    const out = outDir();
    const r = await cutLayersFromIllustration({
      imagePath: file,
      landmarks: characterLandmarks({ arms: true }),
      outputDir: out,
      decomposition: input,
    });
    expect(r).toMatchObject({ ok: false });
    const { error } = r as { error: string };
    expect(error).toMatch(
      /^decomposition\.layers\[3\]: arm_[LR] gets no piece/,
    );
    expect(error).toMatch(/cut again without decomposition/);
    expect(fs.readdirSync(out)).toEqual([]);
  });

  /** A cut into a directory an earlier decomposed cut wrote, whose files
   *  must be as they were. */
  async function refusedOver(
    landmarks: Record<string, any>,
    decomposition?: unknown,
  ) {
    const file = await picture(colours, { arms: true });
    const out = outDir();
    const good = await writeDecomposition(tmpDir(), colours, { arms: true });
    const args = { imagePath: file, outputDir: out };
    const first = await cutLayersFromIllustration({
      ...args,
      landmarks: characterLandmarks({ arms: true }),
      decomposition: good,
    });
    expect(first.ok).toBe(true);
    const names = fs.readdirSync(out).sort();
    const bytes = names
      .filter((f) => f.endsWith(".png"))
      .map((f) => fs.readFileSync(`${out}/${f}`));
    const r = await cutLayersFromIllustration({
      ...args,
      landmarks,
      decomposition: decomposition ?? good,
    });
    expect(r.ok).toBe(false);
    nothingNew(out, names);
    names
      .filter((f) => f.endsWith(".png"))
      .forEach((f, k) => {
        expect(fs.readFileSync(`${out}/${f}`).equals(bytes[k]), f).toBe(true);
      });
    return (r as { error: string }).error;
  }

  it("refuses a shoulder on the canvas and outside its composed arm's box, naming the box, and leaves an earlier cut's files", async () => {
    const lm = characterLandmarks({ arms: true });
    lm.arms.R.shoulder = [100, 870];
    const error = await refusedOver(lm);
    expect(error).toMatch(
      /^landmarks\.arms\.R\.shoulder \[100, 870\] is outside the box of the composed arm_R layer \(x 29\d\.\.3\d\d, y 84\d\.\.10\d\d\)/,
    );
    expect(error).toMatch(/move the point onto the shoulder's round/);
  });

  it("refuses an arm whose layer lies wholly off the figure, naming the entry", async () => {
    const input = await writeDecomposition(tmpDir(), colours, { arms: true });
    // A speck in the backdrop beside the right arm's shoulder, nearer it than
    // the left arm's patch is: the speck is all the right arm's paint, and none
    // of it is on the figure.
    const speck = Buffer.alloc(550 * 550 * 4);
    for (let y = 450; y < 470; y++) {
      for (let x = 75; x < 95; x++) {
        speck.set([10, 20, 30, 255], (y * 550 + x) * 4);
      }
    }
    for (let y = 432; y < 440; y++) {
      for (let x = 366; x < 374; x++) {
        speck.set([10, 20, 30, 255], (y * 550 + x) * 4);
      }
    }
    const file = `${tmpDir()}/arms.png`;
    await sharp(speck, { raw: { width: 550, height: 550, channels: 4 } })
      .png()
      .toFile(file);
    const layers = input.layers.map((l) =>
      "role" in l && l.role === "arms" ? { ...l, path: file } : l,
    );
    const lm = characterLandmarks({ arms: true });
    const error = await refusedOver(lm, { layers });
    expect(error).toMatch(/^decomposition\.layers\[3\]: arm_R has no paint/);
  });

  it("does not refuse a shoulder inside the box and off the arm's paint", async () => {
    const lm = characterLandmarks({ arms: true });
    // Above the forearm, in the chest arm's box.
    lm.arms.L.shoulder = [545, 830];
    const file = await picture(colours, { arms: true });
    const input = await writeDecomposition(tmpDir(), colours, { arms: true });
    const r = await cut(file, lm, input);
    expect(r.drawnArms!.L).toEqual({ shoulder: [545, 830] });
  });
});

describe("refusing a decomposition", () => {
  it("refuses tails drawn joined, naming the entry and the part, and writes nothing", async () => {
    const input = await writeDecomposition(tmpDir(), colours, {
      tailsJoined: true,
    });
    const out = outDir();
    const r = await cutLayersFromIllustration({
      imagePath: await picture(colours),
      landmarks: characterLandmarks(),
      outputDir: out,
      decomposition: input,
    });
    expect(r).toMatchObject({ ok: false });
    expect((r as { error: string }).error).toMatch(
      /^decomposition\.layers\[1\]: tail_[LR] gets no piece/,
    );
    expect(fs.readdirSync(out)).toEqual([]);
  });

  it("keeps the features' pixels off a custom part named features", async () => {
    const file = await picture(colours);
    const base = await decomposed(file);
    const input = await writeDecomposition(tmpDir(), colours);
    const rename = (id: string) => (id === "tail_R" ? "features" : id);
    const landmarks = characterLandmarks();
    for (const c of landmarks.customParts) c.id = rename(c.id);
    const renamed = {
      layers: input.layers.map((l) =>
        "parts" in l ? { ...l, parts: l.parts.map(rename) } : l,
      ),
    };
    const r = await cut(file, landmarks, renamed);
    const was = await raw(part(base.r, "tail_R").path);
    const now = await raw(part(r, "features").path);
    expect(now.equals(was)).toBe(true);
    const face = await raw(layer(r, "face").path);
    const faceWas = await raw(layer(base.r, "face").path);
    expect(face.equals(faceWas)).toBe(true);
  });

  it("refuses an input that is no decomposition before it reads the picture's layers", async () => {
    const out = outDir();
    const r = await cutLayersFromIllustration({
      imagePath: await picture(colours),
      landmarks: characterLandmarks(),
      outputDir: out,
      decomposition: { layers: [] },
    });
    expect(r).toEqual({
      ok: false,
      error: "decomposition.layers must be a non-empty list",
    });
    expect(fs.readdirSync(out)).toEqual([]);
  });
});

describe("the registration check", () => {
  it("passes a stack laid a few px off, which the registration found and undid", async () => {
    const { r } = await decomposed(await picture(colours), { shift: [3, 2] });
    expect(r.decomposition!.registration).toMatchObject({ dx: -6, dy: -4 });
    expect(check(r, "decomposition.registration").pass).toBe(true);
  });

  it("warns when the layers are not the picture's colours, and passed stays true", async () => {
    const input = await writeDecomposition(tmpDir(), BLACK_ON_PEACH, {});
    const r = await cut(await picture(colours), characterLandmarks(), input);
    const c = check(r, "decomposition.registration");
    expect(c).toMatchObject({ level: "warn", pass: false, limit: 0.8 });
    expect(c.value).toBeLessThan(0.8);
    expect(c.hint).toMatch(/reframed or restyled/);
    expect(r.passed).toBe(true);
  });

  it("warns when the registration ended on the edge of the search, whatever the correlation", async () => {
    const { r } = await decomposed(await picture(colours), { shift: [14, 0] });
    const c = check(r, "decomposition.registration");
    expect(Math.abs(r.decomposition!.registration.dx)).toBeGreaterThanOrEqual(
      28,
    );
    expect(c.pass).toBe(false);
    expect(c.hint).toMatch(/edge of the search/);
  });
});

describe("the back hair's check below the head", () => {
  it("warns when the back hair's layer runs on below shellLower and was left out", async () => {
    const lm = characterLandmarks();
    // Higher than the face's chin, so the hair beside and below it is left out.
    lm.shellLower = [
      [300, 420],
      [330, 500],
      [420, 540],
      [550, 560],
      [680, 540],
      [770, 500],
      [800, 420],
    ];
    const { r } = await decomposed(
      await picture(colours),
      { longBack: true },
      lm,
    );
    const c = check(r, "decomposition.hair_back.below");
    expect(c).toMatchObject({ level: "warn", pass: false, limit: 0.1 });
    expect(c.value).toBeGreaterThan(0.1);
    expect(c.hint).toMatch(/lower landmarks\.shellLower/);
    expect(check(r, "decomposition.hair_back.hole").pass).toBe(true);
    expect(r.passed).toBe(true);
  });
});

describe("a decomposed cut whose seeds fail", () => {
  it("still ends CUT FAIL: the decomposition's checks never mask a fail-level one", async () => {
    const lm = characterLandmarks();
    lm.skinSeeds.push([550, 230]);
    const { r } = await decomposed(await picture(colours), {}, lm);
    expect(check(r, "seeds").pass).toBe(false);
    expect(r.passed).toBe(false);
    expect(r.checks.map((c) => c.id).slice(-5)).toEqual(DECOMPOSITION_CHECKS);
  });
});
