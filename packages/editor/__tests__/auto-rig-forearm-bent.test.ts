import { describe, expect, it } from "vitest";
import { StandardParameter as P, parseIkiModel } from "@ikijs/format";
import {
  BENT_BY,
  bentAway,
  generateIkiFromLayerSet,
  parseLayerRoles,
  type LayerInput,
  type RigPatch,
} from "@ikijs/editor";
import { ARM_IDS, armGeometry } from "../src/auto-rig/arms";
import { BENT_FROM, BENT_STEP } from "../src/auto-rig/roles";
import { boxOfLayer, cx } from "../src/auto-rig/layout";
import { fullBody } from "./helpers/full-body";
import * as oracle from "./helpers/render-oracle";

const SIDES = ["L", "R"] as const;
const ELBOW = { L: P.ElbowLeft, R: P.ElbowRight };
const POSE = { L: P.ArmPoseLeft, R: P.ArmPoseRight };

/** The full body with a bent forearm per side: its arm's lower rows, a little
 *  shorter than the hanging one, from `from` px above the elbow. */
function figure({ poses = false, from = 20 } = {}) {
  const set = fullBody({ arms: true, poses });
  const axis = cx(boxOfLayer(set.layers.find((l) => l.role === "body")!));
  const elbows = {} as Record<"L" | "R", { x: number; y: number }>;
  const bent = SIDES.map((side): LayerInput => {
    const arm = set.layers.find((l) => l.role === `arm_${side}`)!;
    elbows[side] = armGeometry(arm, axis).elbow;
    const y = Math.round(set.canvas.height / 2 - elbows[side].y) - from;
    const h = arm.bbox.y + arm.bbox.h - 60 - y;
    return {
      ...arm,
      role: `forearm_bent_${side}`,
      fileName: `forearm_bent_${side}.png`,
      bbox: { ...arm.bbox, y, h },
      cropH: h,
      rowRuns: undefined,
    };
  });
  return { ...set, layers: [...set.layers, ...bent], bent, elbows };
}
const rig = (f: ReturnType<typeof figure>) =>
  generateIkiFromLayerSet(f.layers, f.canvas, f.options);
/** A part's height as drawn: 0 when it is flat. */
const height = (
  model: ReturnType<typeof rig>,
  id: string,
  values: Record<string, number>,
) => {
  // Straightened: the elbow turns both forearms alike.
  const v = oracle.landVertices(model, id, values);
  return Math.hypot(v[4] - v[0], v[5] - v[1]);
};

describe("the bent forearm", () => {
  const f = figure();
  const model = rig(f);

  it("is a valid part under the upper arm, on the forearm's own deformer", () => {
    expect(() => parseIkiModel(model)).not.toThrow();
    const order = (id: string) => model.parts.find((p) => p.id === id)!.order;
    for (const side of SIDES) {
      const part = model.parts.find((p) => p.id === `forearm_bent_${side}`)!;
      expect(part.deformer).toBe(ARM_IDS[`arm_${side}`].forearmDeformer);
      expect(part.order).toBeLessThan(order(`arm_${side}`));
      expect(part.order).toBeGreaterThan(order("body"));
    }
  });

  it("changes places with the hanging one as the elbow bends, never both or neither", () => {
    for (const side of SIDES) {
      const [hanging, bent] = [`forearm_${side}`, `forearm_bent_${side}`];
      for (const v of [-10, 0, BENT_FROM, BENT_FROM + BENT_STEP, 60, 90]) {
        const values = { [ELBOW[side]]: v };
        const shown = [hanging, bent].map(
          (id) => height(model, id, values) > 1,
        );
        expect(shown, `${side} ${v}`).toEqual([v <= BENT_FROM, v > BENT_FROM]);
        const away = [hanging, bent].map((id) =>
          bentAway(
            id,
            (p) => values[p] ?? 0,
            (o) => model.parts.some((q) => q.id === o),
          ),
        );
        expect(away, `${side} ${v}`).toEqual(shown.map((s) => !s));
      }
    }
  });

  it("meets the upper arm at the elbow, and is flat on it when hidden", () => {
    for (const side of SIDES) {
      const { x, y } = f.elbows[side];
      const id = `forearm_bent_${side}`;
      const b = boxOfLayer(f.bent.find((l) => l.role === id)!);
      // Unturned by the elbow, the band runs from its row to the crop's bottom.
      const part = model.parts.find((p) => p.id === id)!;
      const ys = part.mesh!.vertices.filter((_, i) => i % 2 === 1);
      expect(part.transform.y + Math.max(...ys) * part.height).toBeCloseTo(y);
      expect(part.transform.y + Math.min(...ys) * part.height).toBe(b.y0);
      const gone = oracle.landVertices(model, id, {});
      for (let i = 0; i < gone.length; i += 2) {
        expect(gone[i]).toBeCloseTo(x, 1);
        expect(gone[i + 1]).toBeCloseTo(y, 1);
      }
    }
  });

  it("adds no parameter, and nothing to a figure without one", () => {
    const { layers, canvas, options } = fullBody({ arms: true });
    const bare = generateIkiFromLayerSet(layers, canvas, options);
    expect(model.parameters).toEqual(bare.parameters);
    const kept = model.parts.filter((p) => !p.id.startsWith("forearm_"));
    const same = bare.parts.filter((p) => !p.id.startsWith("forearm_"));
    expect(kept.map((p) => ({ ...p, order: 0 }))).toEqual(
      same.map((p) => ({ ...p, order: 0 })),
    );
    expect(bare.parts.find((p) => p.id === "forearm_L")!.warps).toBeUndefined();
    expect(
      bentAway(
        "forearm_L",
        () => 90,
        () => false,
      ),
    ).toBe(false);
    expect([...BENT_BY.keys()]).toHaveLength(4);
  });

  it("raises whichever of the two shows, with a pose forearm on the arm", () => {
    const posed = rig(figure({ poses: true }));
    expect(() => parseIkiModel(posed)).not.toThrow();
    for (const side of SIDES) {
      const ids = [`forearm_${side}`, `forearm_bent_${side}`];
      for (const [elbow, shows] of [
        [0, 0],
        [90, 1],
      ]) {
        const at = (id: string, v: number) =>
          height(posed, id, { [ELBOW[side]]: elbow, [POSE[side]]: v });
        const whole = at(ids[shows], 0);
        expect(whole).toBeGreaterThan(100);
        expect(at(ids[shows], 0.25) / whole).toBeCloseTo(Math.SQRT1_2, 2);
        expect(at(ids[shows], 1)).toBeLessThan(0.1);
        for (const v of [0, 0.25, 0.5, 1]) {
          expect(at(ids[1 - shows], v), `${ids[1 - shows]} ${v}`).toBeLessThan(
            0.1,
          );
        }
      }
    }
  });

  it("refuses one without its arm, on a drawn arm, or off the elbow", () => {
    const names = ["face", "eye_L", "eye_R", "mouth", "body"];
    expect(() =>
      parseLayerRoles([...names, "forearm_bent_L"].map((n) => `${n}.png`)),
    ).toThrow("forearm_bent_L needs an arm_L layer");
    const { x, y, w } = f.layers.find((l) => l.role === "arm_L")!.bbox;
    expect(() =>
      generateIkiFromLayerSet(f.layers, f.canvas, {
        ...f.options,
        drawnArms: { L: { shoulder: [x + w / 2, y + 50] } },
      }),
    ).toThrow("drawnArms.L cannot have a forearm_bent_L layer");
    expect(() => rig(figure({ from: -30 }))).toThrow(
      /"forearm_bent_[LR]\.png": its paint .* does not cross the arm's elbow at row \d+/,
    );
  });

  it("refuses a patch at either stop of the swap", () => {
    const role = "forearm_bent_L";
    for (const at of [BENT_FROM, BENT_FROM + BENT_STEP]) {
      const patches: RigPatch[] = [
        {
          target: role,
          at: { [P.ElbowLeft]: at },
          region: { role, x: [0, 1], y: [0, 1] },
          by: { dx: 0, dy: 0.01 },
        },
      ];
      expect(() =>
        generateIkiFromLayerSet(f.layers, f.canvas, { ...f.options, patches }),
      ).toThrow(`ParamElbowL=${at} is where the rig shuts ${role} on purpose`);
    }
  });
});
