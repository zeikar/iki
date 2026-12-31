/**
 * `cutLayersFromIllustration` with `faceFeatures`: the brows, whites, irises,
 * lashes and creases an image model drew from a crop of the face, used as the
 * cut's eye and brow layers where every check passes. A whole set of answers
 * is here; answers used that lay the lash or one part another way in
 * illustration-cut.face-features-answers.test.ts; what the files are made of,
 * the refusals and the shared pixel budget in
 * illustration-cut.face-features-files.test.ts; the answers not used, and
 * `accept`, in illustration-cut.face-features-fallback.test.ts (apart, vitest
 * runs them a worker each). The synthetic character's own shapes, each drawn
 * alone on a crop twice the crop's size, are the layers.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  characterLandmarks,
  CREASE_COLOUR,
  EYE,
  STRAND,
  WIDE_FRONT_BOX,
  WHITE,
  writeDecomposition,
  writeFaceFeatures,
} from "./helpers/illustration-character";
import {
  check,
  CUT_HOOK_TIMEOUT,
  cut,
  layer,
  NEAR,
  off,
  type Ok,
  picture,
  pixelsOf,
  removeCutDirs,
  tmpDir,
} from "./helpers/illustration-cut";
import { colours } from "./helpers/illustration-cut-decomposition";
import {
  PART_CHECKS,
  type Written,
  cutOk,
  filesOf,
  rawOf,
  SIDES,
  FEATURE_ROLES,
} from "./helpers/illustration-cut-face-features";

afterAll(removeCutDirs);
vi.setConfig({ testTimeout: CUT_HOOK_TIMEOUT });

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
