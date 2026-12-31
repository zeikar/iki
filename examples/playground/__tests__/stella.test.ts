import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkFolds, landParts, type FoldPose } from "@ikijs/engine";
import { parseIkiModel } from "@ikijs/format";

function nearest(points: Float32Array, x: number, y: number) {
  let index = 0;
  let distance = Infinity;
  for (let i = 0; i < points.length; i += 2) {
    const d = Math.hypot(points[i] - x, points[i + 1] - y);
    if (d < distance) {
      index = i;
      distance = d;
    }
  }
  return index;
}

// A format change that rejects Stella would otherwise show only as the page
// falling back to Viola.
describe("playground's starting model", () => {
  const raw: unknown = JSON.parse(
    readFileSync(new URL("../public/stella.iki", import.meta.url), "utf8"),
  );

  it("is a valid .iki model", () => {
    expect(() => parseIkiModel(raw)).not.toThrow();
  });

  it("moves the lid creases with the eyes and hides them on a drawn expression", () => {
    const model = parseIkiModel(raw);
    const ids = model.parts.map((p) => p.id);
    for (const side of ["L", "R"]) {
      const crease = model.parts.find((part) => part.id === `crease_${side}`)!;
      expect(crease.deformer).toBe(`eyeWarp_${side}`);
      const fades = crease
        .bindings!.filter((b) => b.channel === "opacity")
        .map((b) => b.parameter);
      expect(new Set(fades)).toEqual(
        new Set([
          `ParamEye${side}Open`,
          "ParamEyeSetSqueeze",
          "ParamEyeSetLaugh",
          "ParamEyeSetSurprised",
        ]),
      );
      // The short locks expose old temple ink on the skin covers. The
      // creases fade on their own, so each expression needs only the eye.
      for (const expression of ["squeeze", "laugh", "surprised"]) {
        expect(ids).toContain(`eyes_${expression}_${side}`);
        expect(ids).not.toContain(`eyes_${expression}_cover_${side}`);
      }
    }
  });

  it("keeps the painted chin tip at its original width", () => {
    const model = parseIkiModel(raw);
    const face = model.parts.find((part) => part.id === "face")!;
    const rest = landParts(model, {}, ["face"]).get("face")!;
    const { uvs } = face.mesh!;
    const { uv } = face.texture!;
    const tip = nearest(rest, 3, -3);
    expect(uvs[tip + 1]).toBeCloseTo(uv.y + uv.height, 5);
    for (const x of [-14, 14]) {
      const i = nearest(rest, x, 0);
      const painted = ((uvs[i] - uvs[tip]) * face.width) / uv.width;
      expect(rest[i] - rest[tip]).toBeCloseTo(painted, 2);
    }
  });

  it("keeps both sides of the raised jaw sloping up from the tip", () => {
    const model = parseIkiModel(raw);
    const rest = landParts(model, {}, ["face"]).get("face")!;
    const tip = nearest(rest, 3, 0);
    for (const ParamAngleX of [-30, 0, 30]) {
      const pose = { ParamAngleX, ParamAngleY: 30 };
      const up = landParts(model, pose, ["face"]).get("face")!;
      for (const sign of [-1, 1]) {
        // Halfway to the corner, losing most of the rise turns the tip
        // into a flat shelf even when the curve is still convex.
        const side = nearest(rest, sign * 68, 30);
        const rise = (v: Float32Array) => v[side + 1] - v[tip + 1];
        expect(rise(up)).toBeGreaterThan(0.4 * rise(rest));
        expect(rise(up)).toBeLessThan(0.85 * rise(rest));
      }
    }
  });

  it("keeps the jaw convex through the cheek on both upward diagonals", () => {
    const model = parseIkiModel(raw);
    const rest = landParts(model, {}, ["face"]).get("face")!;
    for (const ParamAngleX of [-30, 30]) {
      const pose = { ParamAngleX, ParamAngleY: 30 };
      const face = landParts(model, pose, ["face"]).get("face")!;
      // The cut sits in transparent padding. Read the actual stroke
      // between the bottom two vertices of each column it crosses.
      const stroke = (x: number, y: number) => {
        const i = nearest(rest, x, y);
        const j = nearest(rest, x, y + 26);
        expect(rest[i]).toBe(rest[j]);
        const t = (y - rest[i + 1]) / (rest[j + 1] - rest[i + 1]);
        expect(t).toBeGreaterThanOrEqual(0);
        expect(t).toBeLessThanOrEqual(1);
        return [0, 1].map((k) => face[i + k] + t * (face[j + k] - face[i + k]));
      };
      const slope = (a: number[], b: number[]) =>
        (b[1] - a[1]) / Math.abs(b[0] - a[0]);
      for (const [a, b, c, d, e, f] of [
        [
          stroke(-9, 2.3),
          stroke(-33, 13.7),
          stroke(-60, 27.8),
          stroke(-84, 43.2),
          stroke(-108, 64.3),
          stroke(-132, 103),
        ],
        [
          stroke(15, 2.3),
          stroke(39, 13.7),
          stroke(62, 26),
          stroke(86, 41.5),
          stroke(110, 62.1),
          stroke(135, 103),
        ],
      ]) {
        expect(slope(a, b)).toBeLessThan(slope(b, c));
        expect(slope(b, c)).toBeLessThan(slope(c, d));
        expect(slope(c, d)).toBeLessThan(slope(d, e));
        expect(slope(d, e)).toBeLessThan(slope(e, f));
      }
    }
  });

  it("reveals the painted neck under the jaw without stretching it", () => {
    const model = parseIkiModel(raw);
    for (const ParamAngleX of [-30, 0, 30]) {
      const body = (ParamAngleY: number) =>
        landParts(model, { ParamAngleX, ParamAngleY }, ["body"]).get("body")!;
      const base = body(0);
      for (const y of [5, 10, 20, 30]) expect(body(y)).toEqual(base);
    }
  });

  it("turns the new front drawing over the back without splitting the crown", () => {
    const model = parseIkiModel(raw);
    const hair = ["hair_back", "hair_front"];
    expect(
      model.parts
        .map((p) => p.id)
        .filter((id) => /^(hair_|fringe|temple|wisp)/.test(id)),
    ).toEqual(hair);
    const rest = landParts(model, {}, hair);
    for (const sign of [-1, 1]) {
      const turn = landParts(model, { ParamAngleX: sign * 30 }, hair);
      const travel = (id: string, x: number, y: number) => {
        const points = rest.get(id)!;
        const i = nearest(points, x, y);
        return sign * (turn.get(id)![i] - points[i]);
      };
      const parting = travel("hair_front", 0, 495);
      expect(parting).toBeGreaterThan(55);
      expect(travel("hair_back", -sign * 276, 183)).toBeLessThan(0.3 * parting);
      // Both drawings trace the upper arc. Below it the temple locks
      // belong to the front drawing and must be free to cross the back.
      for (const [x, y] of [
        [-208, 417],
        [-154, 495],
        [0, 538],
        [154, 495],
        [208, 417],
      ]) {
        const front = travel("hair_front", x, y);
        const back = travel("hair_back", x, y);
        expect(Math.abs(front - back)).toBeLessThan(11);
      }
    }
  });

  it("keeps the length of the bangs and temple locks through a nod", () => {
    const model = parseIkiModel(raw);
    const front = (ParamAngleX: number, ParamAngleY: number) =>
      landParts(model, { ParamAngleX, ParamAngleY }, ["hair_front"]).get(
        "hair_front",
      )!;
    const rest = front(0, 0);
    // Parting to centre tip, then each lock from the eye to the cheek.
    const strands = [
      [0, 495, 9, 261],
      [-183, 260, -132, 108],
      [183, 260, 132, 108],
    ].map(([x, y, u, v]) => [nearest(rest, x, y), nearest(rest, u, v)]);
    const angles = [-30, -15, 0, 15, 30];
    for (const x of angles) {
      for (const y of angles) {
        const moved = front(x, y);
        for (const [a, b] of strands) {
          const length = (p: Float32Array) =>
            Math.hypot(p[a] - p[b], p[a + 1] - p[b + 1]);
          const ratio = length(moved) / length(rest);
          expect(ratio).toBeGreaterThan(0.84);
          expect(ratio).toBeLessThan(1.06);
        }
      }
    }
  });

  it("carries the star pin on the front hair without bending it", () => {
    const model = parseIkiModel(raw);
    const ids = ["star", "hair_front"];
    const rest = landParts(model, {}, ids);
    const pin = rest.get("star")!;
    const { x, y } = model.parts.find((p) => p.id === "star")!.transform;
    const middle = nearest(pin, x, y);
    const hair = rest.get("hair_front")!;
    const under = nearest(hair, pin[middle], pin[middle + 1]);
    for (const pose of [
      { ParamAngleX: -30 },
      { ParamAngleX: 30 },
      { ParamAngleY: -30 },
      { ParamAngleY: 30 },
      { ParamAngleX: 30, ParamAngleY: 30 },
      { ParamAngleX: -30, ParamAngleY: -30 },
      { ParamAngleX: -30, ParamHairSwayX: 13 },
      { ParamHairSwayZ: 20 },
    ]) {
      const posed = landParts(model, pose, ids);
      const landed = posed.get("star")!;
      const dx = landed[middle] - pin[middle];
      const dy = landed[middle + 1] - pin[middle + 1];
      for (let i = 0; i < pin.length; i += 2) {
        expect(landed[i] - pin[i]).toBeCloseTo(dx, 1);
        expect(landed[i + 1] - pin[i + 1]).toBeCloseTo(dy, 1);
      }
      const bangs = posed.get("hair_front")!;
      const slip = Math.hypot(
        bangs[under] - hair[under] - dx,
        bangs[under + 1] - hair[under + 1] - dy,
      );
      expect(slip).toBeLessThan(1);
    }
  });

  it("keeps the tuned meshes unfolded when both springs swing together", () => {
    // The two springs add to the turn on the same vertices around the pin.
    const poses: FoldPose[] = [];
    for (const x of [-30, 30]) {
      for (const y of [-30, 30]) {
        for (const z of [-30, 30]) {
          for (const sway of [-20, -13, -4, 4, 13, 20]) {
            poses.push({
              name: `turn ${x} nod ${y} roll ${z} sway ${sway}`,
              values: {
                ParamAngleX: x,
                ParamAngleY: y,
                ParamAngleZ: z,
                ParamHairSwayX: sway,
                ParamHairSwayZ: sway,
                ParamHairBackSway: sway,
              },
            });
          }
        }
      }
    }
    const { targets } = checkFolds(parseIkiModel(raw), { poses });
    for (const id of ["face", "body", "hair_front", "hair_back", "star"]) {
      expect(targets.find((t) => t.target.id === id)?.kind, id).toBe("ok");
    }
  });
});
