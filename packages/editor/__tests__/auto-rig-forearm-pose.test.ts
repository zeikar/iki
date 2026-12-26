import { describe, expect, it } from "vitest";
import type { Affine } from "@ikijs/engine";
import { StandardParameter as P } from "@ikijs/format";
import {
  generateIkiFromLayerSet,
  parseLayerRoles,
  partIdsOfRole,
  type LayerInput,
} from "@ikijs/editor";
import {
  ARM_IDS,
  ELBOW_RANGE,
  armGeometry,
  endPivot,
  type ArmRole,
} from "../src/auto-rig/arms";
import {
  POSE_ANGLE_RANGE,
  POSE_IDS,
  POSE_PARAMS,
  forearmPoseGeometry,
  hangingAxis,
  type ForearmPoseRole,
} from "../src/auto-rig/forearm-pose";
import { boxOfLayer, cx } from "../src/auto-rig/layout";
import {
  ARM_RADIUS,
  POSE_L_BOX,
  POSE_R_BOX,
  fullBody,
} from "./helpers/full-body";
import * as oracle from "./helpers/render-oracle";

const withPoses = fullBody({ arms: true, poses: true });
const layerOf = (role: string): LayerInput =>
  withPoses.layers.find((l) => l.role === role)!;
const AXIS = cx(boxOfLayer(layerOf("body")));
const rowY = (row: number) => withPoses.canvas.height / 2 - (row + 0.5);

const apply = (w: Affine, p: { x: number; y: number }) => ({
  x: w[0] * p.x + w[2] * p.y + w[4],
  y: w[1] * p.x + w[3] * p.y + w[5],
});

describe("forearm-pose.ts: geometry", () => {
  it("puts the pivot ARM_RADIUS above the last painted row, at the run centre", () => {
    const g = forearmPoseGeometry(layerOf("forearm_pose_R"));
    const box = POSE_R_BOX;
    const last = box.y + box.h - 1;
    expect(g.radius).toBe(ARM_RADIUS);
    expect(g.pivot.x).toBe(box.x + box.w / 2 - withPoses.canvas.width / 2);
    expect(g.pivot.y).toBeCloseTo(rowY(last - ARM_RADIUS), 2);
    expect(g.top).toBeCloseTo(rowY(box.y), 2);
  });

  it("lands the pivot on the arm's elbow", () => {
    for (const side of ["L", "R"] as const) {
      const pose = forearmPoseGeometry(layerOf(`forearm_pose_${side}`));
      const arm = armGeometry(layerOf(`arm_${side}`), AXIS);
      expect(pose.pivot.x).toBeCloseTo(arm.elbow.x, 2);
      expect(pose.pivot.y).toBeCloseTo(arm.elbow.y, 2);
    }
  });

  it("endPivot(top) is the arm's shoulder and its radius", () => {
    const arm = layerOf("arm_R");
    const g = armGeometry(arm, AXIS);
    const top = endPivot(arm, "top");
    expect(top.point).toEqual(g.shoulder);
    expect(top.radius).toBe(g.shoulderRadius);
  });

  it("reads a slanted crop's pivot on the bottom rows' centre", () => {
    const pose = layerOf("forearm_pose_R");
    const bottom = pose.bbox.y + pose.bbox.h;
    // Every 4 rows up from the bottom, the runs shift 1 px toward +x.
    const shifted: LayerInput = {
      ...pose,
      rowRuns: pose.rowRuns!.map(([s, e], k) => {
        const d = Math.floor((bottom - (pose.bbox.y + k) - 1) / 4);
        return [s + d, e + d];
      }),
    };
    const { point, radius } = endPivot(shifted, "bottom");
    const flat = endPivot(pose, "bottom");
    expect(radius).toBe(flat.radius);
    const k = Math.round(pose.bbox.h - 1 - ARM_RADIUS);
    const [s, e] = shifted.rowRuns![k];
    expect(point.x).toBe((s + e) / 2 - pose.canvasW / 2);
  });
});

describe("the pose forearm on the full body", () => {
  const { layers, options, canvas } = withPoses;
  const model = generateIkiFromLayerSet(layers, canvas, options);
  const roles: ForearmPoseRole[] = ["forearm_pose_L", "forearm_pose_R"];
  const armOf = (r: ForearmPoseRole) => `arm_${r.slice(-1)}` as ArmRole;
  const part = (id: string) => model.parts.find((p) => p.id === id)!;

  it("ends the draw order on the two pose forearms, and parses", () => {
    expect(model.parts.map((p) => p.id).slice(-3)).toEqual([
      "hair_front",
      "forearm_pose_L",
      "forearm_pose_R",
    ]);
    expect(() => parseLayerRoles(layers.map((l) => l.fileName))).not.toThrow();
  });

  it("draws each as one quad over its crop's box, as drawn once raised", () => {
    for (const role of roles) {
      const p = part(role);
      const box = role === "forearm_pose_L" ? POSE_L_BOX : POSE_R_BOX;
      expect(p.mesh!.vertices).toHaveLength(8);
      expect([p.width, p.height]).toEqual([box.w, box.h]);
      const b = boxOfLayer(layerOf(role));
      expect(p.transform).toEqual({
        x: (b.x0 + b.x1) / 2,
        y: (b.y0 + b.y1) / 2,
      });
      const v = oracle.landVertices(model, role, {
        [POSE_PARAMS[role].pose]: 1,
      });
      expect([v[0], v[1], v[6], v[7]]).toEqual([b.x0, b.y1, b.x1, b.y0]);
    }
  });

  it("hangs each from its arm's deformer at A's elbow", () => {
    for (const role of roles) {
      const d = model.deformers!.find((x) => x.id === POSE_IDS[role])!;
      expect(part(role).deformer).toBe(POSE_IDS[role]);
      expect(d.parent).toBe(ARM_IDS[armOf(role)].armDeformer);
      expect(d.pivot).toEqual(armGeometry(layerOf(armOf(role)), AXIS).elbow);
    }
    expect(partIdsOfRole("forearm_pose_L")).toEqual(["forearm_pose_L"]);
  });

  // How long a forearm is drawn at `v` of the raise, as a share of its drawing:
  // its corners' spread along the upright (the fixture's arms hang straight).
  const lengthAt = (role: ForearmPoseRole, id: string, v: number) => {
    const spread = (at: number) => {
      const c = oracle.landVertices(model, id, {
        [POSE_PARAMS[role].pose]: at,
      });
      const ys = Array.from(c).filter((_, i) => i % 2 === 1);
      return Math.max(...ys) - Math.min(...ys);
    };
    return spread(v) / spread(id === role ? 1 : 0);
  };

  it("raises the arm by shortening one forearm, then growing the other", () => {
    for (const role of roles) {
      const hanging = ARM_IDS[armOf(role)].forearm;
      for (const [v, h, r] of [
        [0, 1, 0],
        [0.25, Math.SQRT1_2, 0],
        [0.5, 0.2, 0],
        [0.51, 0, 0.2],
        [0.75, 0, Math.SQRT1_2],
        [1, 0, 1],
      ]) {
        expect(lengthAt(role, hanging, v), `${hanging} ${v}`).toBeCloseTo(h, 3);
        expect(lengthAt(role, role, v), `${role} ${v}`).toBeCloseTo(r, 3);
      }
    }
  });

  it("keeps the joint: a shortened forearm holds the elbow, a gone one is on it", () => {
    for (const role of roles) {
      const { elbow } = armGeometry(layerOf(armOf(role)), AXIS);
      const { pose } = POSE_PARAMS[role];
      const hanging = ARM_IDS[armOf(role)].forearm;
      // The hanging band's top edge is the elbow's row.
      const v = oracle.landVertices(model, hanging, { [pose]: 0.375 });
      expect(v[1]).toBeCloseTo(elbow.y, 1);
      for (const [id, at] of [
        [hanging, 1],
        [role, 0],
      ] as const) {
        const gone = oracle.landVertices(model, id, { [pose]: at });
        for (let i = 0; i < gone.length; i += 2) {
          expect(gone[i]).toBeCloseTo(elbow.x, 1);
          expect(gone[i + 1]).toBeCloseTo(elbow.y, 1);
        }
      }
    }
  });

  it("fades the elbow cap alone", () => {
    for (const role of roles) {
      const ids = ARM_IDS[armOf(role)];
      expect(part(ids.cap).bindings).toEqual([
        {
          parameter: POSE_PARAMS[role].pose,
          channel: "opacity",
          from: 1,
          to: 0,
        },
      ]);
      for (const id of [ids.forearm, armOf(role), role]) {
        expect(part(id).bindings, id).toBeUndefined();
      }
    }
  });

  // The right arm, its runs shifted 1 px inward every 3 rows, as a picture's
  // hanging arm leans.
  const slanted = layers.map((l): LayerInput => {
    if (l.role !== "arm_R") return l;
    const shift = Math.ceil(l.bbox.h / 3);
    return {
      ...l,
      bbox: { ...l.bbox, w: l.bbox.w + shift },
      cropW: l.cropW + shift,
      rowRuns: l.rowRuns!.map((runs, k) =>
        runs.map((c) => c + Math.floor(k / 3)),
      ),
    };
  });
  const lean = slanted.find((l) => l.role === "arm_R")!;

  it("reads a slanted forearm's line off its paint", () => {
    const { elbow } = armGeometry(lean, AXIS);
    const [x, y] = hangingAxis(lean, elbow);
    expect(y).toBeLessThan(0);
    // One px inward (+x) for every three down.
    expect(x / y).toBeCloseTo(-1 / 3, 1);
    expect(hangingAxis({ ...lean, rowRuns: undefined }, elbow)).toEqual([
      0, -1,
    ]);
  });

  it("keeps a slanted forearm's seam whole and its hand on the line as it shortens", () => {
    const leaning = generateIkiFromLayerSet(slanted, canvas, options);
    const { elbow } = armGeometry(lean, AXIS);
    const [ax, ay] = hangingAxis(lean, elbow);
    const at = (v: number) =>
      oracle.landVertices(leaning, "forearm_R", { [P.ArmPoseRight]: v });
    const rest = at(0);
    for (const v of [0.125, 0.25, 0.375, 0.5]) {
      const c = at(v);
      // Both top corners: the elbow's row, where the upper arm ends.
      for (let i = 0; i < 4; i++) {
        expect(Math.abs(c[i] - rest[i]), `${v} #${i}`).toBeLessThan(0.1);
      }
      // The bottom corners slide along the line.
      const [dx, dy] = [c[4] - rest[4], c[5] - rest[5]];
      expect(dy).toBeGreaterThan(0);
      expect(dx / dy).toBeCloseTo(ax / ay, 2);
    }
  });

  it("rocks by -side x the value and ignores the elbow", () => {
    for (const role of roles) {
      const arm = armGeometry(layerOf(armOf(role)), AXIS);
      const pose = forearmPoseGeometry(layerOf(role));
      const max = POSE_ANGLE_RANGE[1];
      const rocked = oracle.deformerWorld(model, POSE_IDS[role], {
        [POSE_PARAMS[role].angle]: max,
      });
      const hand = apply(rocked, { x: pose.pivot.x, y: pose.top });
      // The pivot holds; the hand tips away from the body's axis.
      const p = apply(rocked, arm.elbow);
      expect(p.x).toBeCloseTo(arm.elbow.x, 3);
      expect(p.y).toBeCloseTo(arm.elbow.y, 3);
      expect(Math.sign(hand.x - pose.pivot.x)).toBe(arm.side);
      // ParamArmPoseAngle + and the matching turn: -side x max, CCW-positive.
      const deg = Math.atan2(rocked[1], rocked[0]) * (180 / Math.PI);
      expect(deg).toBeCloseTo(-arm.side * max, 3);

      const rest = oracle.deformerWorld(model, POSE_IDS[role]);
      const bent = oracle.deformerWorld(model, POSE_IDS[role], {
        [role === "forearm_pose_L" ? P.ElbowLeft : P.ElbowRight]:
          ELBOW_RANGE[1],
      });
      expect(Array.from(bent)).toEqual(Array.from(rest));
    }
  });

  it("declares the switch and the angle right after the elbow", () => {
    const ids = model.parameters.map((p) => p.id);
    for (const [side, elbow] of [
      ["L", P.ElbowLeft],
      ["R", P.ElbowRight],
    ] as const) {
      const at = ids.indexOf(elbow);
      expect(ids.slice(at + 1, at + 3)).toEqual([
        `ParamArmPose${side}`,
        `ParamArmPoseAngle${side}`,
      ]);
    }
    const byId = (id: string) => model.parameters.find((p) => p.id === id)!;
    expect(byId(P.ArmPoseLeft)).toMatchObject({ min: 0, max: 1, default: 0 });
    expect(byId(P.ArmPoseAngleRight)).toMatchObject({
      min: POSE_ANGLE_RANGE[0],
      max: POSE_ANGLE_RANGE[1],
      default: 0,
    });
  });

  it("keeps every opacity binding within 0..1", () => {
    for (const p of model.parts) {
      for (const b of p.bindings ?? []) {
        if (b.channel !== "opacity") continue;
        expect(Math.min(b.from, b.to)).toBeGreaterThanOrEqual(0);
        expect(Math.max(b.from, b.to)).toBeLessThanOrEqual(1);
      }
    }
  });

  it("changes nothing without a pose forearm", () => {
    const bare = fullBody({ arms: true });
    const m = generateIkiFromLayerSet(bare.layers, bare.canvas, bare.options);
    const ids = m.parameters.map((p) => p.id);
    for (const id of [
      P.ArmPoseLeft,
      P.ArmPoseRight,
      P.ArmPoseAngleLeft,
      P.ArmPoseAngleRight,
    ]) {
      expect(ids).not.toContain(id);
    }
    expect(
      m.parts.some((p) =>
        p.bindings?.some(
          (b) => b.channel === "opacity" && /arm|elbow/.test(p.id),
        ),
      ),
    ).toBe(false);
    expect(m.deformers!.some((d) => d.id.startsWith("armPose"))).toBe(false);
  });

  it("refuses a pose forearm without its arm", () => {
    const noArm = layers.filter((l) => l.role !== "arm_L");
    expect(() => generateIkiFromLayerSet(noArm, canvas, options)).toThrow(
      /forearm_pose_L needs an arm_L layer/,
    );
    expect(() => parseLayerRoles(noArm.map((l) => l.fileName))).toThrow(
      /forearm_pose_L needs an arm_L layer/,
    );
  });
});
