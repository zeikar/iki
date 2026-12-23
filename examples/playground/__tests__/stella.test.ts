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
// falling back to the vector sample.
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

  it("shows the full chin stroke and spreads its rounded tip", () => {
    const model = parseIkiModel(raw);
    const face = model.parts.find((part) => part.id === "face")!;
    const rest = landParts(model, {}, ["face"]).get("face")!;
    const left = nearest(rest, -14, 0);
    const right = nearest(rest, 14, 0);
    const { uvs } = face.mesh!;
    const { uv } = face.texture!;
    // The bottom of the drawing carries the outline between these vertices.
    for (const i of [left, right]) {
      expect(uvs[i + 1]).toBeCloseTo(uv.y + uv.height, 5);
    }
    const sourceWidth = ((uvs[right] - uvs[left]) * face.width) / uv.width;
    expect(sourceWidth).toBeGreaterThan(0);
    expect(rest[right] - rest[left]).toBeGreaterThan(sourceWidth);
  });

  it("keeps the near jaw convex on an upward diagonal", () => {
    const model = parseIkiModel(raw);
    const rest = landParts(model, {}, ["face"]).get("face")!;
    for (const sign of [-1, 1]) {
      const pose = { ParamAngleX: sign * 30, ParamAngleY: 30 };
      const face = landParts(model, pose, ["face"]).get("face")!;
      // From the chin towards the cheek, the outline should get steeper.
      const a = nearest(rest, -sign * 14, 1);
      const b = nearest(rest, -sign * 41, 14);
      const c = nearest(rest, -sign * 68, 30);
      const d = nearest(rest, -sign * 96, 49);
      const slope = (i: number, j: number) =>
        (face[j + 1] - face[i + 1]) / Math.abs(face[j] - face[i]);
      expect(slope(a, b)).toBeLessThan(slope(b, c));
      expect(slope(b, c)).toBeLessThan(slope(c, d));
    }
  });

  it("opens up the near side of the hair even with the springs at rest", () => {
    const model = parseIkiModel(raw);
    const hair = ["hair_front", "hair_back"];
    const rest = landParts(model, {}, hair);
    for (const sign of [-1, 1]) {
      const turn = landParts(model, { ParamAngleX: sign * 30 }, hair);
      const travel = (id: string, x: number, y: number) => {
        const points = rest.get(id)!;
        const i = nearest(points, x, y);
        return sign * (turn.get(id)![i] - points[i]);
      };
      // The parting follows the nose. The wave behind the near ear
      // should move the other way, even when the head has stopped.
      expect(travel("hair_front", 0, 505)).toBeGreaterThan(0);
      expect(travel("hair_back", -sign * 276, 183)).toBeLessThan(0);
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
    ]) {
      expect(targets.find((t) => t.target.id === id)?.kind, id).toBe("ok");
    }
  });
});
