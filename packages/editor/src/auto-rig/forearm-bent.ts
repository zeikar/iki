/**
 * The bent forearm. A second drawing of the forearm per side (`forearm_bent_L`
 * / `forearm_bent_R`), in the hanging one's place on the canvas, with the hand
 * as it is held once the elbow bends (its back to the viewer on a hip, where a
 * hanging hand shows its thumb side).
 * - One part, the role's own id, on the hanging forearm's deformer: the band
 *   of its crop below the elbow, so the shoulder and the elbow carry both
 *   alike and the sleeve does not move as they change places.
 * - `ParamElbowX` chooses: up to `BENT_FROM` the hanging one shows, past it
 *   this one. Neither fades: the hidden one is flattened onto the elbow, as a
 *   raised arm's is (`forearm-pose.ts`).
 * - With a pose forearm on the same arm, the raise shortens whichever of the
 *   two shows. Two warps on one mesh would add up and turn it inside out, so
 *   the pair is one two-parameter warp there.
 */

import type { IkiMesh, IkiPart, IkiWarp } from "@ikijs/format";
import { ARM_IDS, ARM_PARAMS, bandMesh, type ArmGeometry } from "./arms";
import type { ArmRole } from "./arms";
import { bh, boxOfLayer, bw, cx, cy, meshPoints, roundTo } from "./layout";
import { BENT_FROM, BENT_STEP } from "./roles";
import { LayerGeometryError, type LayerInput } from "./types";
import type { Box } from "./layout";

export type ForearmBentRole = "forearm_bent_L" | "forearm_bent_R";

/** The arm a bent forearm belongs to, and the bent forearm of an arm. */
export const ARM_OF_BENT: Record<ForearmBentRole, ArmRole> = {
  forearm_bent_L: "arm_L",
  forearm_bent_R: "arm_R",
};
export const BENT_OF_ARM: Record<ArmRole, ForearmBentRole> = {
  arm_L: "forearm_bent_L",
  arm_R: "forearm_bent_R",
};

/** The bent forearm's part, at `order`, without its warps (`bentSwap`).
 *  Throws when the layer does not cross the arm's elbow row: its top would
 *  not meet the upper arm. */
export function forearmBentPart(
  role: ForearmBentRole,
  layer: LayerInput,
  arm: ArmGeometry,
  order: number,
): IkiPart & { mesh: IkiMesh } {
  const b = boxOfLayer(layer);
  if (b.y1 < arm.elbow.y || b.y0 >= arm.elbow.y) {
    const row = Math.round(layer.canvasH / 2 - arm.elbow.y - 0.5);
    throw new LayerGeometryError(
      `auto-rig: layer "${layer.fileName}": its paint (rows ${layer.bbox.y}..${layer.bbox.y + layer.bbox.h - 1}) does not cross the arm's elbow at row ${row} (draw the forearm in place over the hanging one, from the elbow or above it down to the hand)`,
    );
  }
  return {
    id: role,
    color: [1, 1, 1, 1],
    width: bw(b),
    height: bh(b),
    transform: { x: cx(b), y: cy(b) },
    order,
    deformer: ARM_IDS[ARM_OF_BENT[role]].forearmDeformer,
    mesh: bandMesh(roundTo((arm.elbow.y - cy(b)) / bh(b), 1e-5), -0.5),
  };
}

/**
 * A forearm's warp on its arm's elbow, `which` side of `BENT_FROM` it shows
 * on: as drawn there and flattened onto the elbow on the other. `raise` is the
 * warp a pose forearm gives it (`raiseWarp`); the two then share one
 * two-parameter warp.
 */
export function bentSwap(
  arm: ArmRole,
  mesh: IkiMesh,
  box: Box,
  elbow: { x: number; y: number },
  which: "hanging" | "bent",
  raise?: IkiWarp,
): Pick<IkiPart, "warps" | "warp2d"> {
  const parameter = ARM_PARAMS[arm].elbow;
  const gone = meshPoints(mesh, box).flatMap(([x, y]) => [
    roundTo((elbow.x - x) / bw(box), 1e-5),
    roundTo((elbow.y - y) / bh(box), 1e-5),
  ]);
  const values = [BENT_FROM, BENT_FROM + BENT_STEP];
  const shows = (i: number) => (which === "hanging" ? i === 0 : i === 1);
  if (raise === undefined) {
    return {
      warps: [
        {
          parameter,
          keyforms: values.map((value, i) => ({
            value,
            offsets: shows(i) ? gone.map(() => 0) : gone,
          })),
        },
      ],
    };
  }
  return {
    warp2d: {
      parameter: raise.parameter,
      parameterY: parameter,
      valuesX: raise.keyforms.map((k) => k.value),
      valuesY: values,
      keyforms2d: values.flatMap((_, i) =>
        raise.keyforms.map((k) => ({ offsets: shows(i) ? k.offsets : gone })),
      ),
    },
  };
}
