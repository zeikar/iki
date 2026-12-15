import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseIkiModel } from "@ikijs/format";
import { faceIn, gazeAt } from "../src/gaze";

const box = { left: 100, top: 50, width: 400, height: 400 } as DOMRect;

describe("the gaze", () => {
  it("is measured from between Stella's eyes", () => {
    const stella = parseIkiModel(
      JSON.parse(
        readFileSync(new URL("../public/stella.iki", import.meta.url), "utf8"),
      ),
    );
    const face = faceIn(stella, { x: 0, y: 0, width: 1100, height: 1100 });
    // Where Charivo's playground puts her face by hand: (0.5, 0.321).
    expect(face.x).toBeCloseTo(0.5, 1);
    expect(face.y).toBeGreaterThan(0.28);
    expect(face.y).toBeLessThan(0.42);
  });

  it("is straight ahead on the face, up and to the side of it, and clamped", () => {
    const face = { x: 0.5, y: 0.25 };
    const at = (x: number, y: number) => gazeAt({ x, y }, face, box, box);
    expect(at(300, 150)).toEqual({ x: 0, y: 0 });
    expect(at(400, 50)).toEqual({ x: 0.5, y: 0.5 });
    expect(at(5000, 5000)).toEqual({ x: 1, y: -1 });
  });
});
