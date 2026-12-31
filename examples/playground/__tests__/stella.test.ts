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
      for (const [a, b, c, d, e] of [
        [
          stroke(-11, 3),
          stroke(-38, 16),
          stroke(-68, 33),
          stroke(-96, 52),
          stroke(-123, 85),
        ],
        [
          stroke(17, 3),
          stroke(44, 16),
          stroke(68, 30),
          stroke(96, 49),
          stroke(123, 79),
        ],
      ]) {
        expect(slope(a, b)).toBeLessThan(slope(b, c));
        expect(slope(b, c)).toBeLessThan(slope(c, d));
        expect(slope(c, d)).toBeLessThan(slope(d, e));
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

  it("turns the bangs over the back hair and keeps the crown one outline", () => {
    const model = parseIkiModel(raw);
    const hair = ["hair_front", "hair_back", "fringe"];
    const rest = landParts(model, {}, hair);
    for (const sign of [-1, 1]) {
      const turn = landParts(model, { ParamAngleX: sign * 30 }, hair);
      const travel = (id: string, x: number, y: number) => {
        const points = rest.get(id)!;
        const i = nearest(points, x, y);
        return sign * (turn.get(id)![i] - points[i]);
      };
      // The parting follows the nose and leaves the wave behind the near ear
      // in place, which opens up that side.
      const parting = travel("fringe", 0, 505);
      expect(parting).toBeGreaterThan(70);
      expect(Math.abs(travel("hair_front", 0, 542))).toBeLessThan(
        0.3 * parting,
      );
      expect(travel("hair_back", -sign * 276, 183)).toBeLessThan(0.3 * parting);
      // Both layers draw the crown's outline: apart, it shows twice. The star
      // sits right beside it on her left.
      for (const side of [-1, 1]) {
        for (const [x, y] of [
          [234, 334],
          [208, 417],
          [154, 495],
        ]) {
          const front = travel("hair_front", side * x, y);
          const back = travel("hair_back", side * x, y);
          expect(Math.abs(front - back)).toBeLessThan(9);
        }
      }
    }
  });

  it("keeps the parting turning with the fringe through a nod", () => {
    const model = parseIkiModel(raw);
    const hair = ["fringe"];
    const rest = landParts(model, {}, hair).get(hair[0])!;
    const parting = nearest(rest, 0, 505);
    const fringe = nearest(rest, 0, 263);
    for (const sign of [-1, 1]) {
      for (const ParamAngleY of [-30, -15, 0, 15, 30]) {
        const pose = { ParamAngleX: sign * 30, ParamAngleY };
        const points = landParts(model, pose, hair).get(hair[0])!;
        const travel = (i: number) => sign * (points[i] - rest[i]);
        expect(Math.abs(travel(parting) - travel(fringe))).toBeLessThan(
          0.25 * travel(fringe),
        );
      }
    }
  });

  it("opens the near temple by uncovering hair without stretching the lock", () => {
    const model = parseIkiModel(raw);
    for (const side of [-1, 1]) {
      const id = side < 0 ? "temple_R" : "temple_L";
      const rest = landParts(model, {}, [id]).get(id)!;
      const a = nearest(rest, side * 182, 310);
      const b = nearest(rest, side * 155, 310);
      const width = (v: Float32Array) =>
        Math.hypot(v[a] - v[b], v[a + 1] - v[b + 1]);
      for (const ParamAngleX of [-30, 30]) {
        for (const ParamAngleY of [-30, -15, 0, 15, 30]) {
          const pose = { ParamAngleX, ParamAngleY };
          const landed = landParts(model, pose, [id]).get(id)!;
          const scale = width(landed) / width(rest);
          expect(scale).toBeGreaterThan(0.8);
          expect(scale).toBeLessThan(1.2);
        }
      }
    }
  });

  it("joins each long lock to the temple where their roots overlap", () => {
    const model = parseIkiModel(raw);
    for (const [side, x, y] of [
      ["R", -112, 405],
      ["L", 141, 427],
    ] as const) {
      const ids = [`hair_side_${side}`, `temple_${side}`];
      const rest = landParts(model, {}, ids);
      const [a, b] = ids.map((id) => rest.get(id)!);
      const i = nearest(a, x, y);
      const j = nearest(b, x, y);
      for (const ParamAngleX of [-30, 30]) {
        for (const ParamAngleY of [-30, 30]) {
          const pose = { ParamAngleX, ParamAngleY, ParamHairSwayX: 13 };
          const moved = landParts(model, pose, ids);
          const [p, q] = ids.map((id) => moved.get(id)!);
          const slip = (k: number) =>
            p[i + k] - a[i + k] - (q[j + k] - b[j + k]);
          expect(Math.hypot(slip(0), slip(1))).toBeLessThan(2);
        }
      }
    }
  });

  it("carries the star pin on the temple lock without bending it", () => {
    const model = parseIkiModel(raw);
    const ids = ["star", "temple_L"];
    const rest = landParts(model, {}, ids);
    const pin = rest.get("star")!;
    const { x, y } = model.parts.find((p) => p.id === "star")!.transform;
    const middle = nearest(pin, x, y);
    const hair = rest.get("temple_L")!;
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
      const bangs = posed.get("temple_L")!;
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
    for (const id of [
      "face",
      "body",
      "hair_front",
      "hair_side_L",
      "hair_side_R",
      "hair_back",
      "temple_L",
      "temple_R",
      "fringe",
      "fringe_L",
      "fringe_R",
      "wisp",
      "star",
    ]) {
      expect(targets.find((t) => t.target.id === id)?.kind, id).toBe("ok");
    }
  });
});
