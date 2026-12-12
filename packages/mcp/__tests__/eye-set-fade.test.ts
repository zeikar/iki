import { describe, expect, it } from "vitest";
import { generateIkiFromLayerSet, type EyeSet } from "@ikijs/editor";
import { IkiMotion } from "@ikijs/engine";
import { CANVAS, character } from "../../editor/__tests__/helpers/character";

// A rig with a drawn eye set is switched by the engine's own player, which
// fades by the incoming expression's fadeIn.

const FRAME_MS = 1000 / 60;
const box = (x: number) => ({
  fileName: "x.png",
  bbox: { x, y: 380, w: 160, h: 110 },
});
const squeeze: EyeSet = {
  expression: "squeeze",
  eyes: { L: box(525), R: box(315) },
};

const { layers, options } = character({ extras: true });
const model = generateIkiFromLayerSet(layers, CANVAS, {
  ...options,
  eyeSets: [squeeze],
});

describe("switching away from a drawn eye set", () => {
  it("takes the drawn eyes out within about 0.2 s when the next expression is plain", () => {
    const values = new Map(model.parameters.map((p) => [p.id, p.default]));
    const motion = new IkiMotion(
      model,
      (id) => values.get(id) ?? 0,
      (id, v) => values.set(id, v),
    );
    let now = 0;
    const run = (ms: number) => {
      for (let t = 0; t < ms; t += FRAME_MS) {
        motion.update(now);
        now += FRAME_MS;
      }
    };
    expect(motion.playExpression("squeeze")).toBe(true);
    run(400);
    expect(values.get("ParamEyeSetSqueeze")).toBeCloseTo(1, 2);
    expect(motion.playExpression("smile")).toBe(true);
    run(200);
    expect(values.get("ParamEyeSetSqueeze")!).toBeLessThan(0.05);
  });
});
