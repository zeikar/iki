/**
 * The pose forearm. A second drawn forearm per side (`forearm_pose_L` /
 * `forearm_pose_R`), drawn raised: it hangs from the arm's elbow and
 * takes the hanging forearm's place as the arm is raised.
 * - One part, the role's own id, over its crop's box on `armPoseDeformer_X`,
 *   a child of `armDeformer_X` pivoting at the arm's elbow. It is not a child
 *   of `forearmDeformer_X`, so `ParamElbowX` never moves it, and the shoulder
 *   still carries it.
 * - `ParamArmPoseX` (0..1) raises it, as a forearm swung up toward the viewer
 *   looks from the front (`raiseWarp`): the hanging forearm shortens along its
 *   own line toward the elbow over the first half, and the pose forearm grows
 *   from the elbow over the second. Each is flattened onto the elbow, so
 *   drawn nowhere, in the other's half: they change places at their shortest,
 *   and but for that instant never show together. Only the elbow cap fades
 *   (`armParts`): it lies under the upper arm. The mesh is one quad, since
 *   every stop is affine.
 * - `ParamArmPoseAngleX` rocks it about the elbow, in degrees over
 *   `POSE_ANGLE_RANGE`. + tips the raised hand outward, away from the body,
 *   mirrored per side. The part points up from its pivot where the hanging
 *   forearm points down, so its rotate binding takes −side × the value; the
 *   elbow's multiplier is the same −side, which gives the shoulder's reading.
 * The composer puts the drawing's elbow end on the pivot (`measure` warns
 * when it is off), so the rig does not use the crop's own pivot
 * (`forearmPoseGeometry`).
 *
 * It draws after the hair, above the face and the front hair: a raised hand
 * passes them (`ROLE_TABLE`).
 */

import {
  StandardParameter as P,
  type IkiMatrixDeformer,
  type IkiMesh,
  type IkiPart,
  type IkiWarp,
} from "@ikijs/format";
import {
  ARM_IDS,
  endPivot,
  rotateBinding,
  type ArmGeometry,
  type ArmRole,
} from "./arms";
import {
  bh,
  boxOfLayer,
  bw,
  cx,
  cy,
  gridMesh,
  meshPoints,
  roundTo,
  type Box,
} from "./layout";
import type { LayerInput } from "./types";

export type ForearmPoseRole = "forearm_pose_L" | "forearm_pose_R";

/** The arm a pose forearm hangs from, and the pose forearm of an arm. */
export const ARM_OF_POSE: Record<ForearmPoseRole, ArmRole> = {
  forearm_pose_L: "arm_L",
  forearm_pose_R: "arm_R",
};
export const POSE_OF_ARM: Record<ArmRole, ForearmPoseRole> = {
  arm_L: "forearm_pose_L",
  arm_R: "forearm_pose_R",
};
/** Each pose forearm's raise and rock parameters. */
export const POSE_PARAMS: Record<
  ForearmPoseRole,
  { pose: string; angle: string }
> = {
  forearm_pose_L: { pose: P.ArmPoseLeft, angle: P.ArmPoseAngleLeft },
  forearm_pose_R: { pose: P.ArmPoseRight, angle: P.ArmPoseAngleRight },
};
/** Each pose forearm's deformer id. */
export const POSE_IDS: Record<ForearmPoseRole, string> = {
  forearm_pose_L: "armPoseDeformer_L",
  forearm_pose_R: "armPoseDeformer_R",
};
/** ParamArmPoseAngleX, degrees: our own, picked by eye on street;
 *  the span 30 puts 0, ±7.5 and ±15 on the playground's slider steps
 *  ((max − min) / 100 = 0.3). */
export const POSE_ANGLE_RANGE = [-15, 15] as const;

export interface ForearmPoseGeometry {
  /** The elbow end's pivot, model space: where the drawing's elbow end is
   *  centred. */
  pivot: { x: number; y: number };
  /** r_e: half the elbow end's width, px. */
  radius: number;
  /** The first painted row's model y: the raised hand's top. */
  top: number;
}

/**
 * The pose forearm's own geometry: the shoulder rule run from the bottom
 * (`endPivot`), since it is drawn standing up from its elbow, plus the top of
 * the paint.
 */
export function forearmPoseGeometry(layer: LayerInput): ForearmPoseGeometry {
  const { point, radius } = endPivot(layer, "bottom");
  const first = layer.rowRuns?.findIndex((runs) => runs.length > 0) ?? -1;
  const k = first < 0 ? 0 : first;
  return {
    pivot: point,
    radius,
    top: roundTo(layer.canvasH / 2 - (layer.bbox.y + k + 0.5), 0.01),
  };
}

/** The least of its length a forearm shows, where the two change places: a
 *  forearm pointing at the viewer still shows its hand. Our own value, picked
 *  by eye on ember. */
const SHORTEST = 0.2;
/** How much of the raise, from its middle, the two take to change places. */
const SWAP = 0.01;

/**
 * A forearm's keyforms on `parameter`, the raise turned at an even pace: `v`
 * of the way up it shows |cos(πv)| of its length, never under `SHORTEST`,
 * measured from `pivot` along `axis` (never level). The hanging one is as
 * drawn at 0 and the raised one at 1; on the other's half it is flattened
 * onto the pivot. At the middle itself the hanging one shows.
 */
export function raiseWarp(
  mesh: IkiMesh,
  box: Box,
  pivot: { x: number; y: number },
  axis: [number, number],
  parameter: string,
  which: "hanging" | "raised",
): IkiWarp {
  const points = meshPoints(mesh, box);
  const keyform = (
    value: number,
    move: (x: number, y: number) => number[],
  ) => ({
    value,
    offsets: points.flatMap(([x, y]) => {
      const [dx, dy] = move(x - pivot.x, y - pivot.y);
      return [roundTo(dx / bw(box), 1e-5), roundTo(dy / bh(box), 1e-5)];
    }),
  });
  const shortened = (v: number) => {
    const length = Math.max(Math.abs(Math.cos(Math.PI * v)), SHORTEST);
    // Down or up the drawing's rows, sliding along the line as they go: the
    // elbow's own row stays whole, so the seam with the upper arm never opens.
    return (_x: number, y: number) => {
      const dy = y * (length - 1);
      return [(dy * axis[0]) / axis[1], dy];
    };
  };
  const gone = (x: number, y: number) => [-x, -y];
  const stops = [0, 0.125, 0.25, 0.375, 0.5];
  return {
    parameter,
    keyforms:
      which === "hanging"
        ? [
            ...stops.map((v) => keyform(v, shortened(v))),
            keyform(0.5 + SWAP, gone),
          ]
        : [
            keyform(0.5, gone),
            keyform(0.5 + SWAP, shortened(0.5 + SWAP)),
            ...stops.slice(1).map((v) => keyform(0.5 + v, shortened(0.5 + v))),
          ],
  };
}

/** The hanging forearm's line: from the elbow to the middle of its paint, px. */
export function hangingAxis(
  layer: LayerInput,
  elbow: { x: number; y: number },
): [number, number] {
  let [sx, sy, n] = [0, 0, 0];
  layer.rowRuns?.forEach((runs, k) => {
    const y = layer.canvasH / 2 - (layer.bbox.y + k + 0.5);
    if (y >= elbow.y) return;
    for (let i = 0; i < runs.length; i += 2) {
      const [s, e] = [runs[i], runs[i + 1]];
      sx += (e - s) * ((s + e) / 2 - layer.canvasW / 2 - elbow.x);
      sy += (e - s) * (y - elbow.y);
      n += e - s;
    }
  });
  return n === 0 ? [0, -1] : [sx / n, sy / n];
}

/** The pose forearm's part over its crop's box, at `order`, growing from its
 *  arm's elbow on its switch (`raiseWarp`), along the upright it is drawn on. */
export function forearmPosePart(
  role: ForearmPoseRole,
  layer: LayerInput,
  arm: ArmGeometry,
  order: number,
): IkiPart {
  const b = boxOfLayer(layer);
  const mesh = gridMesh(1, 1);
  return {
    id: role,
    color: [1, 1, 1, 1],
    width: bw(b),
    height: bh(b),
    transform: { x: cx(b), y: cy(b) },
    order,
    deformer: POSE_IDS[role],
    mesh,
    warps: [
      raiseWarp(mesh, b, arm.elbow, [0, 1], POSE_PARAMS[role].pose, "raised"),
    ],
  };
}

/** `armPoseDeformer_X`: hung from the arm's deformer at its elbow, turning
 *  by −side × `ParamArmPoseAngleX`. */
export function forearmPoseDeformer(
  role: ForearmPoseRole,
  arm: ArmGeometry,
): IkiMatrixDeformer {
  return {
    id: POSE_IDS[role],
    parent: ARM_IDS[ARM_OF_POSE[role]].armDeformer,
    pivot: { ...arm.elbow },
    bindings: [
      rotateBinding(POSE_PARAMS[role].angle, POSE_ANGLE_RANGE, -arm.side),
    ],
  };
}
