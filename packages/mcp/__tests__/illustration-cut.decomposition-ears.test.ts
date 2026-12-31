/**
 * `cutLayersFromIllustration` with a `decomposition` that has an ears layer:
 * which pixels each ear owns, the face without them, and the ears' checks.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { formatCutReport } from "../src/illustration-cut";
import {
  characterLandmarks,
  sideLockLandmarks,
} from "./helpers/illustration-character";
import {
  check,
  CUT_HOOK_TIMEOUT,
  layer,
  NEAR,
  off,
  type Ok,
  picture,
  pixelsOf,
  removeCutDirs,
  W,
} from "./helpers/illustration-cut";
import {
  colours,
  DECOMPOSITION_CHECKS,
  decomposed,
  raw,
} from "./helpers/illustration-cut-decomposition";

afterAll(removeCutDirs);
vi.setConfig({ testTimeout: CUT_HOOK_TIMEOUT });

/** On the viewer's left ear, clear of the face's outline (x 350 there). */
const EAR: [number, number] = [328, 450];

describe("cutting from a decomposition with an ears layer", () => {
  let r: Ok;
  let joined: Ok;
  beforeAll(async () => {
    const file = await picture(colours);
    [r, joined] = await Promise.all([
      decomposed(file, { ears: true }).then((d) => d.r),
      decomposed(file).then((d) => d.r),
    ]);
  }, CUT_HOOK_TIMEOUT);

  it("passes the checks and writes ear_L and ear_R right under the face", () => {
    expect(r.passed).toBe(true);
    expect(check(r, "stack").value).toBeLessThan(0.003);
    const roles = r.layers.map((l) => l.role);
    expect(roles.slice(0, 5)).toEqual([
      "hair_back",
      "body",
      "ear_L",
      "ear_R",
      "face",
    ]);
    expect(joined.layers.map((l) => l.role)).toEqual(
      roles.filter((role) => !role.startsWith("ear_")),
    );
    const ids = formatCutReport(r)
      .split("\n")
      .filter((l) => l.startsWith("DECOMPOSITION ") && l.includes(": picture"))
      .map((l) => l.slice("DECOMPOSITION ".length).split(":")[0]);
    expect(ids.slice(-4)).toEqual(["ear_L", "ear_R", "face", "hair_front"]);
  });

  it("puts each ear on its own layer and off the face, whole with its root", async () => {
    const [face, R, L, was] = await Promise.all([
      pixelsOf(layer(r, "face").path),
      pixelsOf(layer(r, "ear_R").path),
      pixelsOf(layer(r, "ear_L").path),
      pixelsOf(layer(joined, "face").path),
    ]);
    const [x, y] = EAR;
    expect(was.at(x, y)[3]).toBe(255);
    expect(face.at(x, y)[3]).toBe(0);
    expect(R.at(x, y)[3]).toBe(255);
    expect(off(R.at(x, y), colours.skin)).toBeLessThan(NEAR);
    expect(L.at(x, y)[3]).toBe(0);
    expect(L.at(W - x, y)[3]).toBe(255);
    // The root under the cheek is the ear layer's; the cheek stays the face's.
    expect(face.at(365, y)[3]).toBe(255);
    expect(R.at(365, y)[3]).toBe(255);
  });

  it("leaves none of an ear's outline on the face or the back hair", async () => {
    const [face, back, was] = await Promise.all(
      [layer(r, "face"), layer(r, "hair_back"), layer(joined, "face")].map(
        (l) => raw(l.path),
      ),
    );
    let ear = 0;
    let ink = 0;
    for (let y = 400; y <= 500; y++) {
      for (let x = 300; x <= 342; x++) {
        const i = (y * W + x) * 4;
        if (was[i + 3] > 0) ear++;
        expect(face[i + 3], `${x},${y}`).toBe(0);
        if (back[i + 3] === 255 && off(back.subarray(i), colours.ink) < 60) {
          ink++;
        }
      }
    }
    expect(ear).toBeGreaterThan(1500);
    expect(ink).toBe(0);
  });

  it("adds a root check per ear after the five, and none without an ears entry", () => {
    const ids = r.checks
      .map((c) => c.id)
      .filter((id) => id.startsWith("decomposition."));
    expect(ids).toEqual([
      ...DECOMPOSITION_CHECKS,
      "decomposition.ear_L.root",
      "decomposition.ear_R.root",
    ]);
    for (const id of ids.slice(-2)) {
      expect(check(r, id)).toMatchObject({ level: "warn", pass: true });
      expect(check(r, id).value).toBeGreaterThan(0.1);
    }
    expect(joined.checks.some((c) => /ear_/.test(c.id))).toBe(false);
  });

  it("measures the front hair against the head with its ears either way", () => {
    const [a, b] = [r, joined].map((c) => check(c, "frontHairWidth").value!);
    // The ear's layer holds its own rim, a few px the joined face leaves out.
    expect(Math.abs(a - b)).toBeLessThan(0.02);
  });

  it("warns of a face layer that kept its ears", async () => {
    const { r: kept } = await decomposed(await picture(colours), {
      ears: "kept",
    });
    const c = check(kept, "decomposition.ear_R.root");
    expect(c).toMatchObject({ level: "warn", pass: false });
    expect(c.hint).toMatch(/drawn with its ears/);
  });
});

it("lays no skin of the ear on the face under a side lock that crosses it", async () => {
  const file = await picture(colours, { sideLocks: true });
  const lm = { ...characterLandmarks(), ...sideLockLandmarks() };
  const [apart, joined] = await Promise.all(
    [true, undefined].map(
      async (ears) => (await decomposed(file, { ears, sideLocks: true }, lm)).r,
    ),
  );
  expect(apart.passed).toBe(true);
  const [face, ear, lock, was] = await Promise.all(
    [
      layer(apart, "face"),
      layer(apart, "ear_R"),
      layer(apart, "hair_side_R"),
      layer(joined, "face"),
    ].map((l) => raw(l.path)),
  );
  // Between the lock's outer edge and the cheek's, over the ear.
  let under = 0;
  for (let y = 480; y <= 494; y++) {
    for (let x = 340; x <= 348; x++) {
      const i = (y * W + x) * 4 + 3;
      if (lock[i] !== 255 || ear[i] !== 255 || was[i] !== 255) continue;
      under++;
      expect(face[i], `${x},${y}`).toBe(0);
    }
  }
  expect(under).toBeGreaterThan(10);
});
