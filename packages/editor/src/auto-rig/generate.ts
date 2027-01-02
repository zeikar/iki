/**
 * `generateIkiFromLayerSet`: role layers in, a rigged `.iki` out.
 *
 * The rig's shape is a 2D head rig's usual one (`profile.ts`): a body warp
 * (`body.ts`) that breathes, follows the head's turn and tilt a little and
 * turns on BodyAngleX/Y/Z, its legs planted (its feet alone under the plan's
 * `legs.sway`, `legs.ts`); a head deformer hung from it
 * that rolls about the chin and breathes; each arm hung from it too, as an
 * upper arm, a forearm and an elbow cap turning about the shoulder and the
 * elbow (`arms.ts`; a side given in `drawnArms` is one rigid part turning
 * about its shoulder alone), and with a drawn pose forearm a switch that swaps
 * it in for the hanging one (`forearm-pose.ts`); one small warp grid per feature
 * (each eye, each brow, the nose, the mouth), translating and foreshortening
 * it by its own lead over the plate; and the plate, the hair and the blush
 * moved by per-vertex keyforms of their own — the plate as up to four
 * islands of one drawing: a head that slides, a neck that stays on the torso
 * and two ears that lag. Blink, gaze, brows, mouth, breath and
 * hair sway are part warps and bindings under those. The model also declares
 * the default expressions, motions and loops, and with a pose forearm the
 * Wave (`../animations.ts`). The mouth has two paths,
 * chosen by the layers: `mouth` alone stretches, with `mouth_open` it
 * crossfades; the lip set folds open like the eyelid (`mouth.ts`), its
 * optional `mouth_tongue` and `mouth_teeth` clipped to its interior.
 */

import {
  IKI_FORMAT_VERSION,
  StandardParameter as P,
  parseIkiModel,
  type IkiBinding,
  type IkiDeformer,
  type IkiMesh,
  type IkiModel,
  type IkiParameter,
  type IkiPart,
  type IkiGrid2DWarp,
  type IkiWarp,
  type IkiWarpDeformer,
} from "@ikijs/format";
import {
  defaultExpressions,
  defaultLoops,
  defaultMotions,
  eyeSetParameter,
  withEyeSets,
} from "../animations";
import {
  ARM_IDS,
  ARM_RANGE,
  ELBOW_RANGE,
  DRAWN_ARM_RANGE,
  armDeformers,
  armGeometry,
  armParts,
  behindBody,
  checkArmsBehind,
  checkDrawnArms,
  drawnArmDeformer,
  drawnArmGeometry,
  drawnArmPart,
  type ArmGeometry,
  type DrawnArmGeometry,
  type ArmRole,
} from "./arms";
import {
  ARM_OF_BENT,
  BENT_OF_ARM,
  bentSwap,
  forearmBentPart,
  type ForearmBentRole,
} from "./forearm-bent";
import {
  ARM_OF_POSE,
  POSE_ANGLE_RANGE,
  POSE_OF_ARM,
  POSE_PARAMS,
  forearmPoseDeformer,
  forearmPosePart,
  hangingAxis,
  raiseWarp,
  type ForearmPoseRole,
} from "./forearm-pose";
import {
  BODY_STOPS,
  BODY_WARP_ID,
  bodyLean,
  buildBodyWarp,
  legSplit,
  headOwnBreath,
  headOwnRoll,
} from "./body";
import {
  checkExtraParameters,
  checkExtraPhysics,
  checkHeadEdges,
  checkLayers,
  checkStrandEdges,
} from "./checks";
import { renderedLander, sideIrises, solveContext } from "./context";
import { buildHeadFrame, fitCrown, type HeadFrame } from "./head";
import { buildFaceMesh, type Region } from "./face-mesh";
import { applyPatches } from "./patches";
import {
  measureHead,
  PROJECTED_NECK,
  projectedNod,
  type HeadShape,
} from "./projection";
import { ROLL_DEG } from "./profile";
import { nodLayer } from "./nod-layer";
import { applyBakes, bakedReach, parseBakes } from "./bakes";
import {
  backHairSwing,
  bangsLift,
  hairPhysics,
  measureHair,
  sideLockSwing,
  type HairSwing,
} from "./hair";
import {
  buildCustomParts,
  checkCustomParts,
  writeOcclusion,
} from "./custom-parts";
import { buildEyeSetParts, checkEyeSets, hideBindings } from "./eye-sets";
import {
  checkExtraClips,
  checkExtraExpressions,
  mergeClipGroups,
  mergeExpressions,
  physicsWriters,
} from "./extra-animations";
import {
  bh,
  boxOfLayer,
  boxOfPixels,
  bw,
  cellsFor,
  cx,
  cy,
  columnMesh,
  gridMesh,
  meshPoints,
  roundTo,
  smoothstep,
  unionBoxes,
  type Box,
  type Cells,
} from "./layout";
import {
  clipMaskOf,
  isLipInsideRole,
  isLipRole,
  partIdsOfRole,
  roleOfPart,
  roleSpec,
  ROLE_TABLE,
  type Family,
  type RoleSpec,
} from "./roles";
import {
  buildMouthRig,
  checkClosedMouth,
  isLipSet,
  type MouthRig,
} from "./mouth";
import { chinDrop, mouthPart, type MouthPart } from "./mouth-shape";
import {
  angleArc,
  bake,
  GRID_X,
  lattice,
  PROJECTED_STEP,
  X_STOPS,
  Y_STOPS,
  type Lattice,
} from "./grid";
import {
  blushField,
  chinSlide,
  earField,
  FACE_CELL_PX,
  faceCellPx,
  familyField,
  hairFrontBends,
  neckField,
  sideRootBlend,
  type Field,
  type HairFrontGrid,
  type TurnModel,
} from "./fields";
import {
  buildTurn,
  checkedKeys,
  fitTurn,
  resolveTurnTargets,
  TURN_TARGET_KEYS,
  turnReport,
  type ResolvedTargets,
  type TurnFit,
} from "./solve";
import { projectTorso } from "./torso";
import {
  blinkFold,
  closedLash,
  creaseFold,
  CREASE_SHUT,
  browBindings,
  browReach,
  gazeBindings,
  gazeReach,
  hairHang,
  hairSway,
  lashFold,
  lashShape,
  localWarp,
  lockHangWeight,
  lockSway,
  motionReach,
  shutLashFades,
  smileBend,
  slantBend,
  lidSlant,
  closedLine,
  smileLashFold,
  mouthForm,
  mouthOpenGrow,
  mouthWiden,
  SWAY_RANGE,
  tiltHang,
  Z_STOPS,
  type LashShape,
  type Reach,
} from "./drivers";
import {
  RigPlanError,
  resolveRigPlan,
  rigPlanReport,
  styleRemovedMessage,
  type ResolvedRigPlan,
} from "./rig-plan";
import {
  EyeSetError,
  type BakeReport,
  type EyeSetReport,
  type GenerateOptions,
  type LayerInput,
} from "./types";

/** Mesh cells per role. The plate's head island carries the chin's lead and
 *  the jaw's narrowing; the hair only sways and hangs. */
const MESH_CELLS: Record<string, Cells> = {
  face: { px: FACE_CELL_PX, min: 4, max: 24 },
  // The front hair eases from riding the face to holding the outline.
  hair_front: { px: 32, min: 3, max: 24 },
  // A side lock's rows come from `sideLockGrid`: even ones, plus the root
  // band's (`sideRootBlend`), which a long lock's coarse cells would straddle.
  hair_side_L: { px: 20, min: 3, max: 24 },
  hair_side_R: { px: 20, min: 3, max: 24 },
  hair_back: { px: 56, min: 3, max: 18 },
  // As fine as an ear island's (`buildFaceMesh`): its field bends at the root.
  ear_L: { px: 12, min: 3, max: 10 },
  ear_R: { px: 12, min: 3, max: 10 },
};
/** The hair's cells under a projected turn (`projection.ts`): a row's motion
 *  bends near the hair's outline, which a coarser mesh draws as facets. */
const PROJECTED_CELLS: Record<string, Cells> = {
  hair_front: { px: 24, min: 3, max: 32 },
  hair_back: { px: 28, min: 3, max: 36 },
};
const NECK_CELLS: Cells = { px: 20, min: 3, max: 12 };
const FEATURE_MESH_CELLS: Cells = { px: 14, min: 2, max: 12 };

type GridFamily = "eye_L" | "eye_R" | "brow_L" | "brow_R" | "nose" | "mouth";

/** Grid cells per feature: each only translates, foreshortens and tilts, so a
 *  few cells carry it; they mostly hold the room its own motions need. */
const GRID_CELLS: Record<GridFamily, Cells> = {
  eye_L: { px: 24, min: 2, max: 8 },
  eye_R: { px: 24, min: 2, max: 8 },
  brow_L: { px: 32, min: 2, max: 6 },
  brow_R: { px: 32, min: 2, max: 6 },
  nose: { px: 16, min: 2, max: 8 },
  mouth: { px: 16, min: 2, max: 8 },
};
const WARP_ID: Record<GridFamily, string> = {
  eye_L: "eyeWarp_L",
  eye_R: "eyeWarp_R",
  brow_L: "browWarp_L",
  brow_R: "browWarp_R",
  nose: "noseWarp",
  mouth: "mouthWarp",
};
const isGridFamily = (f: Family): f is GridFamily => f in WARP_ID;
/** An arm's spec: the `arm` family, whose roles `arms.ts` rigs. */
const isArm = (spec: RoleSpec): spec is RoleSpec & { role: ArmRole } =>
  spec.family === "arm";
/** A pose forearm's spec: the `forearm_pose` family, whose roles
 *  `forearm-pose.ts` rigs. */
const isPose = (spec: RoleSpec): spec is RoleSpec & { role: ForearmPoseRole } =>
  spec.family === "forearm_pose";
/** A bent forearm's spec: the `forearm_bent` family, whose roles
 *  `forearm-bent.ts` rigs. */
const isBent = (spec: RoleSpec): spec is RoleSpec & { role: ForearmBentRole } =>
  spec.family === "forearm_bent";
const GRID_PAD = 6;

type Grids = Map<Family, { lattice: Lattice; keyforms: number[][] }>;

export function generateIkiFromLayerSet(
  layers: LayerInput[],
  canvas: { width: number; height: number },
  options: GenerateOptions = {},
): IkiModel {
  checkLayers(layers, canvas);
  const byRole = new Map(layers.map((l) => [l.role, l]));
  const has = (role: string) => byRole.has(role);
  const box = (role: string) => boxOfLayer(byRole.get(role)!);
  const hasNose = has("nose");
  const plateHalf = byRole.get("face")!.cropW / 2;

  checkHeadEdges(options.headEdges, byRole);
  // Checked before any rigging, as `closedMouth` is below; the parameters
  // need to know which arms are drawn.
  const drawnShoulders = checkDrawnArms(options.drawnArms, byRole, canvas);
  const armsBehind = checkArmsBehind(
    options.armsBehind,
    byRole,
    drawnShoulders,
  );
  const roles = new Set(byRole.keys());
  const parameters = declareParameters(roles, drawnShoulders);
  const rigIds = new Set(parameters.map((p) => p.id));
  // The checks below read its ids and outputs; the constants come with the
  // measured hair.
  let physics = has("hair_front") ? hairPhysics(roles, rigIds) : undefined;
  // An empty list runs nothing; a non-array still reaches the check.
  const entries =
    options.customParts !== undefined &&
    !(Array.isArray(options.customParts) && options.customParts.length === 0)
      ? checkCustomParts(
          options.customParts,
          byRole,
          canvas,
          parameters,
          new Set((physics ?? []).map((r) => r.output.parameter)),
        )
      : [];
  // Checked here as `customParts` is; the parameters are added after that
  // check, so an occlusion cannot be keyed on one.
  const eyeSets =
    options.eyeSets !== undefined &&
    !(Array.isArray(options.eyeSets) && options.eyeSets.length === 0)
      ? checkEyeSets(
          options.eyeSets,
          byRole,
          canvas,
          new Set(entries.map((e) => e.id)),
        )
      : [];
  for (const { expression } of eyeSets) {
    parameters.push({
      id: eyeSetParameter(expression),
      name: `Eye Set ${expression.charAt(0).toUpperCase()}${expression.slice(1)}`,
      min: 0,
      max: 1,
      default: 0,
    });
  }
  const eyeSetExpressions = eyeSets.map((set) => set.expression);
  // After the eye-set parameters, so an id they take is refused; a bake target
  // names one with `param`. An empty list runs nothing.
  const extraParameters =
    options.extraParameters === undefined
      ? []
      : checkExtraParameters(options.extraParameters, parameters);
  parameters.push(...extraParameters);
  // After the declared parameters exist and before any rigging, as the bakes.
  const extraPhysics =
    options.extraPhysics === undefined
      ? []
      : checkExtraPhysics(
          options.extraPhysics,
          parameters,
          new Set(extraParameters.map((p) => p.id)),
          physics ?? [],
        );
  // Once every parameter and spring is known and before any rigging: a term
  // names a declared parameter no spring writes, a curve any declared one.
  // Absent runs nothing.
  const animationRig = {
    canvas,
    parameters,
    physicsWriters: physicsWriters(physics ?? [], extraPhysics),
    eyeSetParameters: new Set(eyeSetExpressions.map(eyeSetParameter)),
  };
  const declaredIds = new Set(parameters.map((p) => p.id));
  const rigExpressions = defaultExpressions(declaredIds, eyeSetExpressions);
  const expressions =
    options.extraExpressions === undefined
      ? rigExpressions
      : mergeExpressions(
          rigExpressions,
          checkExtraExpressions(
            options.extraExpressions,
            rigExpressions,
            animationRig,
          ),
        );
  const motions =
    options.extraMotions === undefined
      ? defaultMotions(declaredIds)
      : mergeClipGroups(
          defaultMotions(declaredIds),
          checkExtraClips("extraMotions", options.extraMotions, animationRig),
        );
  const loops =
    options.extraLoops === undefined
      ? defaultLoops(declaredIds)
      : mergeClipGroups(
          defaultLoops(declaredIds),
          checkExtraClips("extraLoops", options.extraLoops, animationRig),
        );
  // Before any rigging: a set belongs to an expression of the final model.
  eyeSets.forEach((set, i) => {
    if (!expressions.some((e) => e.id === set.expression)) {
      throw new EyeSetError(
        `eyeSets[${i}].expression ${JSON.stringify(set.expression)} is not an expression of this model (it has ${expressions.map((e) => e.id).join(", ")})`,
      );
    }
  });
  // Parsed here so a bad input fails before any rigging, as `customParts` does.
  const bakes =
    options.bakes === undefined
      ? undefined
      : parseBakes(
          options.bakes,
          entries,
          parameters,
          byRole,
          new Set(extraParameters.map((p) => p.id)),
        );
  checkStrandEdges(
    options.strandEdges,
    sideIrises(byRole),
    has("hair_front") ? box("hair_front") : undefined,
  );
  // Checked before any rigging, as `customParts` is.
  const closedMouth =
    options.closedMouth === undefined
      ? undefined
      : checkClosedMouth(options.closedMouth, byRole, canvas);
  if (options.style !== undefined) {
    throw new RigPlanError(styleRemovedMessage("options.style"));
  }
  const plan = resolveRigPlan(options.rigPlan);

  // Without a nose there is no turn to fit: the face turns on the profile,
  // inside its own outline. Every turn option — the cues, the measured head,
  // its edges and strands — is then inert; the edges and strands are still
  // checked against the layers, and the cues' object for a misspelt field.
  checkedKeys("turnTargets", options.turnTargets, TURN_TARGET_KEYS);
  const targets: ResolvedTargets = hasNose
    ? resolveTurnTargets(options.turnTargets, plateHalf)
    : { given: new Set() };
  const turnOptions: GenerateOptions = hasNose ? options : {};
  const frameOptions = {
    projected: plan.turn.angle > 0,
    headHalfWidth: targets.headHalfWidth,
    headEdges:
      targets.headHalfWidth !== undefined ? options.headEdges : undefined,
  };
  const solveFrame = buildHeadFrame(layers, frameOptions);

  // --- the turn ---
  const ctx = solveContext(solveFrame, byRole, turnOptions, hasNose);
  const boxes: TurnModel["boxes"] = Object.fromEntries(
    (
      [
        "eye_L",
        "eye_R",
        "iris_L",
        "iris_R",
        "brow_L",
        "brow_R",
        "hair_side_L",
        "hair_side_R",
        "lash_L",
        "lash_R",
      ] as const
    )
      .filter(has)
      .map((r) => [r, box(r)]),
  );
  const hairTop = has("hair_front") ? box("hair_front").y1 : solveFrame.face.y1;
  const shape =
    plan.turn.angle > 0
      ? measureHead(solveFrame, hairTop, has("hair_front"))
      : undefined;
  const landmarks: Pick<
    TurnModel,
    | "boxes"
    | "noseAt"
    | "noseTopY"
    | "mouthAt"
    | "hairTop"
    | "hairFrontGrid"
    | "crown"
    | "hairBackRows"
  > & { shape?: HeadShape } = {
    boxes,
    noseAt: ctx.noseAt,
    noseTopY: ctx.noseBox?.y1,
    mouthAt: ctx.mouthAt,
    hairTop,
    // The field reads the grid the mesh is built on (the rebuilt frame below
    // differs only in the jaw's cut, which the grid does not read).
    hairFrontGrid: has("hair_front")
      ? hairFrontGrid(
          box("hair_front"),
          solveFrame,
          boxes,
          cellsOf("hair_front", plan)!,
          shape,
        )
      : undefined,
    crown:
      has("hair_front") && plan.hair.surface > 0
        ? fitCrown(solveFrame, box("hair_front"))
        : undefined,
    // The parting's roll, the nape's lift and the optional surface use these rows.
    hairBackRows: has("hair_back")
      ? backHairRows(box("hair_back"), solveFrame, plan, shape)
      : undefined,
    shape,
  };
  const build = (q: Parameters<typeof buildTurn>[2]) =>
    buildTurn(solveFrame, landmarks, q, plan.profile.TURN);
  // Without a nose there are no targets, but the art's room still bounds
  // the profile's turn.
  const fit: TurnFit = fitTurn(ctx, targets, plan, build);

  // The jaw's cut takes the chin's shade only as far as the solved turn
  // keeps it inside the neck, so the frame is rebuilt with the chin's slide;
  // the two differ only in the cut, which the solve does not read.
  const frame = buildHeadFrame(layers, {
    ...frameOptions,
    chinSlide: chinSlide(fit.model),
  });
  const turn: TurnModel = { ...fit.model, frame };
  turn.nod = projectedNod(turn, plan.nod.angle);

  // --- the body warp the head and the arms hang from ---
  // An arm implies a body (`checkLayers`); its side is read off the body's
  // axis, and its shoulder is a pivot the body warp's band A must hold.
  const arms = new Map<ArmRole, ArmGeometry>();
  const drawnArms = new Map<ArmRole, DrawnArmGeometry>();
  for (const spec of ROLE_TABLE) {
    const layer = byRole.get(spec.role);
    if (layer === undefined || !isArm(spec)) continue;
    const shoulder = drawnShoulders.get(spec.role);
    if (shoulder !== undefined) {
      drawnArms.set(
        spec.role,
        drawnArmGeometry(layer, shoulder, cx(box("body"))),
      );
    } else {
      arms.set(spec.role, armGeometry(layer, cx(box("body"))));
    }
  }
  const bodyLayer = byRole.get("body");
  const shoulderOf = (role: ArmRole) => drawnArms.get(role)?.shoulder.x;
  const hanging = (role: ArmRole) =>
    arms.has(role) ? byRole.get(role) : undefined;
  const torso =
    bodyLayer !== undefined && plan.body.angle > 0
      ? projectTorso({
          angle: plan.body.angle,
          body: bodyLayer,
          // The character's left arm is on the viewer's right.
          arms: { left: hanging("arm_R"), right: hanging("arm_L") },
          shoulders: { left: shoulderOf("arm_R"), right: shoulderOf("arm_L") },
          axisX: frame.axisX,
          chinY: frame.chinY,
          hh: frame.hh,
          legsY: legSplit(bodyLayer),
        })
      : undefined;
  const bodyWarp = has("body")
    ? buildBodyWarp({
        torso,
        sway: plan.legs.sway,
        worn: entries
          .filter((e) => e.deformer === BODY_WARP_ID)
          .map((e) => {
            const reach = bakedReach(e.id, e.layer.bbox, bakes);
            return boxOfPixels(reach, canvas.width, canvas.height);
          }),
        body: byRole.get("body")!,
        chin: { x: frame.axisX, y: frame.chinY },
        hh: frame.hh,
        neckSlide:
          frame.neck !== undefined
            ? undefined
            : turn.projection === undefined
              ? (t) => turn.face * t ** 2
              : (t) => PROJECTED_NECK * turn.face * smoothstep(0, 1, t),
        pivots: [...arms.values(), ...drawnArms.values()].map(
          (g) => g.shoulder,
        ),
      })
    : undefined;

  // --- parts, with the warps and bindings that are not the turn's ---
  // The anchor (`mouthAnchor`) reads the unshifted seam: the drawn line moves
  // the lips' closed key, not where the head's frame finds the mouth.
  const lips = isLipSet(byRole)
    ? buildMouthRig(byRole, closedMouth)
    : undefined;
  // The springs swing what is baked on the back hair's sway (twin tails) too.
  const swung = new Set(
    (bakes?.targets ?? [])
      .filter((t) => t.param === P.HairBackSway)
      .flatMap((t) => t.parts),
  );
  const hair = has("hair_front")
    ? measureHair(
        frame,
        byRole,
        entries
          .filter((e) => swung.has(e.id))
          .map((e) => boxOfPixels(e.layer.bbox, canvas.width, canvas.height)),
        turn.projection?.cos,
      )
    : undefined;
  if (hair !== undefined) physics = hairPhysics(roles, rigIds, hair);
  const parts: IkiPart[] = [];
  // What takes a forearm that hangs from the elbow away: the arm's raise, with
  // a pose forearm, and the elbow, with a bent one.
  const forearmWarps = (
    role: ArmRole,
    mesh: IkiMesh,
    layer: LayerInput,
    which: "hanging" | "bent",
  ): Pick<IkiPart, "warps" | "warp2d"> => {
    const pose = POSE_OF_ARM[role];
    const { elbow } = arms.get(role)!;
    const b = boxOfLayer(layer);
    const raise = has(pose)
      ? raiseWarp(
          mesh,
          b,
          elbow,
          hangingAxis(byRole.get(role)!, elbow),
          POSE_PARAMS[pose].pose,
          "hanging",
        )
      : undefined;
    if (has(BENT_OF_ARM[role])) {
      return bentSwap(role, mesh, b, elbow, which, raise);
    }
    return raise === undefined ? {} : { warps: [raise] };
  };
  const reach = new Map<string, Reach>();
  let regionOf: Region[] = [];
  let headStart = 0;
  for (const spec of ROLE_TABLE) {
    const layer = byRole.get(spec.role);
    if (layer === undefined) continue;
    if (isArm(spec) && drawnArms.has(spec.role)) {
      parts.push(drawnArmPart(spec.role, layer, parts.length));
      continue;
    }
    if (isArm(spec)) {
      // Three parts cut from the one crop, on the arm's two deformers; with a
      // pose forearm, the forearm and the cap make way for it.
      const pose = POSE_OF_ARM[spec.role];
      const arm = armParts(
        spec.role,
        layer,
        arms.get(spec.role)!,
        parts.length,
        has(pose) ? POSE_PARAMS[pose].pose : undefined,
      );
      const forearm = arm.find((p) => p.id === ARM_IDS[spec.role].forearm)!;
      Object.assign(
        forearm,
        forearmWarps(spec.role, forearm.mesh!, layer, "hanging"),
      );
      if (armsBehind.has(spec.role)) {
        arm.find((p) => p.id === spec.role)!.occlusion = behindBody(spec.role);
      }
      parts.push(...arm);
      continue;
    }
    if (isBent(spec)) {
      const role = ARM_OF_BENT[spec.role];
      const part = forearmBentPart(
        spec.role,
        layer,
        arms.get(role)!,
        parts.length,
      );
      parts.push({ ...part, ...forearmWarps(role, part.mesh, layer, "bent") });
      continue;
    }
    if (isPose(spec)) {
      const arm = arms.get(ARM_OF_POSE[spec.role])!;
      parts.push(forearmPosePart(spec.role, layer, arm, parts.length));
      continue;
    }
    const built = buildPart(
      spec,
      boxOfLayer(layer),
      parts.length,
      frame,
      byRole,
      plan,
      landmarks,
      lips,
      hair,
      bodyWarp && bodyLean(bodyWarp.sway),
    );
    if (built.region !== undefined) {
      regionOf = built.region;
      headStart = built.headStart;
    }
    reach.set(spec.role, built.reach);
    parts.push(built.part);
    if (spec.role === "lash_L" || spec.role === "lash_R") {
      for (const extra of shutLashParts(
        spec.role,
        built.part,
        boxOfLayer(layer),
        box(spec.role === "lash_L" ? "eye_L" : "eye_R"),
        lashShape(layer, boxOfLayer(layer)),
        plan.eyes.blink,
        parts.length,
      )) {
        reach.set(extra.part.id, extra.reach);
        parts.push(extra.part);
      }
    }
  }

  // --- the features' grids ---
  const grids: Grids = new Map();
  // Each eye lattice's area before the sets' eyes are added, for the report.
  const restAreas = new Map<GridFamily, Box>();
  for (const family of Object.keys(WARP_ID) as GridFamily[]) {
    const members = parts.filter(
      (p) => roleSpec(roleOfPart(p.id)).family === family,
    );
    if (members.length === 0) continue;
    const rest = unionBoxes(
      members.map((p) => {
        const r = reach.get(p.id)!;
        const b = box(roleOfPart(p.id));
        return {
          x0: b.x0 - r.left - GRID_PAD,
          x1: b.x1 + r.right + GRID_PAD,
          y0: b.y0 - r.bottom - GRID_PAD,
          y1: b.y1 + r.top + GRID_PAD,
        };
      }),
    );
    restAreas.set(family, rest);
    // A warp clamps points outside its rest grid, and a drawn eye can be
    // larger than the picture's: the lattice holds each set's eye too.
    const side =
      family === "eye_L" ? "L" : family === "eye_R" ? "R" : undefined;
    const area =
      side === undefined || eyeSets.length === 0
        ? rest
        : unionBoxes([
            rest,
            ...eyeSets.map((set) => paddedEyeBox(set.eyes[side].bbox, canvas)),
          ]);
    const cells = GRID_CELLS[family];
    const l = lattice(
      area,
      cells.px,
      cells.min,
      cells.max,
      turn.projection ? PROJECTED_STEP : 0.1,
    );
    grids.set(family, {
      lattice: l,
      keyforms: bake(l, familyField(turn, family)),
    });
  }

  // --- the plate, the blush and the hair: their own turn keyforms ---
  const plate = parts.find((p) => p.id === "face")!.mesh!;
  for (const part of parts) {
    const family = roleSpec(roleOfPart(part.id)).family;
    if (isGridFamily(family)) {
      part.deformer = WARP_ID[family];
      continue;
    }
    if (family === "body") {
      // Its mesh is cut on the body warp's lattice lines (`bodyMesh`), and
      // the warp is its whole motion.
      part.deformer = BODY_WARP_ID;
      part.mesh = bodyWarp!.mesh;
      continue;
    }
    // `armParts`, `forearmBentPart` and `forearmPosePart` hung each on its own
    // deformer.
    if (
      family === "arm" ||
      family === "forearm_bent" ||
      family === "forearm_pose"
    )
      continue;
    part.deformer = "headDeformer";
    if (part.mesh === undefined) continue;
    const mesh = part.mesh;
    const fieldsOf = (asNear: boolean): ((i: number) => Field) => {
      const own =
        part.id === "blush_L" || part.id === "blush_R"
          ? blushField(turn, box(part.id))
          : family === "ear"
            ? earField(turn, plate, headStart, asNear)
            : familyField(turn, family);
      return part.id === "face"
        ? plateFields(turn, regionOf, own, mesh, headStart, asNear)
        : () => own;
    };
    part.warps = [
      ...turnWarps(
        mesh,
        box(part.id),
        fieldsOf(false),
        turn.projection !== undefined,
        part.id === "face" || family === "ear" ? fieldsOf(true) : undefined,
      ),
      ...(part.warps ?? []),
    ];
  }

  // Built before the model literal: the bake solves through the head's chain.
  // Its grids hold the arrays the patches edit.
  const deformerList = deformers(
    frame,
    grids,
    bodyWarp?.deformer,
    arms,
    drawnArms,
    byRole,
  );
  const layNod = turn.nod && nodLayer(turn.nod, parts, deformerList);

  // Every keyform is baked by now, and the model and the turn report below
  // read these same arrays, so both describe the patched rig.
  const reports =
    options.patches === undefined
      ? undefined
      : applyPatches(options.patches, {
          grids: new Map(
            [...grids].map(([family, g]) => [WARP_ID[family as GridFamily], g]),
          ),
          parts,
          boxOf: (role) => (has(role) ? box(role) : undefined),
          faceWidth: byRole.get("face")!.cropW,
          parameters,
        });
  let bakeReports: BakeReport[] | undefined;
  // Like the custom parts below, built after the patch replay and the role
  // loops, which look every part up by role.
  const eyeSetReports: EyeSetReport[] = [];
  if (eyeSets.length > 0) {
    const eyeFamily = (p: IkiPart) =>
      roleSpec(roleOfPart(p.id)).family.startsWith("eye_");
    const face = familyField(turn, "face");
    const eyeParts: IkiPart[] = [];
    const coverParts: IkiPart[] = [];
    for (const set of eyeSets) {
      const built = buildEyeSetParts(set, canvas, FEATURE_MESH_CELLS);
      for (const side of ["L", "R"] as const) {
        built.eyes[side].deformer = WARP_ID[`eye_${side}`];
        eyeParts.push(built.eyes[side]);
        const cover = built.covers?.[side];
        if (cover !== undefined) {
          const b = boxOfPixels(
            set.covers![side].bbox,
            canvas.width,
            canvas.height,
          );
          cover.deformer = "headDeformer";
          cover.warps = turnWarps(
            cover.mesh!,
            b,
            () => face,
            turn.projection !== undefined,
          );
          coverParts.push(cover);
        }
      }
      const rest = (side: "L" | "R") => restAreas.get(`eye_${side}`)!;
      eyeSetReports.push({
        expression: set.expression,
        parameter: eyeSetParameter(set.expression),
        parts: [
          built.eyes.L.id,
          built.eyes.R.id,
          ...(built.covers ? [built.covers.L.id, built.covers.R.id] : []),
        ],
        eyes: { L: set.eyes.L.bbox, R: set.eyes.R.bbox },
        ...(set.covers
          ? { covers: { L: set.covers.L.bbox, R: set.covers.R.bbox } }
          : {}),
        grown: {
          L: growth(rest("L"), paddedEyeBox(set.eyes.L.bbox, canvas)),
          R: growth(rest("R"), paddedEyeBox(set.eyes.R.bbox, canvas)),
        },
      });
    }
    // Every normal eye part fades out with each set's parameter.
    for (const part of parts.filter(eyeFamily)) {
      part.bindings = [
        ...(part.bindings ?? []),
        ...eyeSets.flatMap((set) => hideBindings(set.expression, part.id)),
      ];
    }
    // The eyes go after the last eye-family part: under the brows, the side
    // locks and the bangs. The covers go right after the face.
    const lastEye = parts.map(eyeFamily).lastIndexOf(true);
    parts.splice(lastEye + 1, 0, ...eyeParts);
    const faceAt = parts.findIndex((p) => p.id === "face");
    parts.splice(faceAt + 1, 0, ...coverParts);
  }
  // Built after the patch replay and the role loops above: they look every
  // part up by role, and a custom part has none.
  const built = buildCustomParts(entries, canvas);
  entries.forEach((entry, i) => {
    const group = new Set(partIdsOfRole(entry.after));
    for (let j = 0; j < i; j++) {
      if (entries[j].after === entry.after) group.add(entries[j].id);
    }
    const last = parts.map((p) => group.has(p.id)).lastIndexOf(true);
    parts.splice(last + 1, 0, built[i]);
  });
  if (entries.length > 0) writeOcclusion(entries, built, parts);
  if (bakes !== undefined) {
    bakeReports = applyBakes(bakes, parts, entries, {
      canvas,
      deformers: deformerList,
      parameters,
      faceWidth: byRole.get("face")!.cropW,
    });
  }
  layNod?.({ canvas, axisX: frame.axisX, box, regionOf, entries });
  if (eyeSets.length > 0 || entries.length > 0) {
    parts.forEach((p, i) => {
      p.order = i;
    });
  }
  const model: IkiModel = {
    version: IKI_FORMAT_VERSION,
    name: "auto-rigged",
    canvas: { width: canvas.width, height: canvas.height },
    parameters,
    parts,
    deformers: deformerList,
    ...(physics !== undefined || extraPhysics.length > 0
      ? { physics: [...(physics ?? []), ...extraPhysics] }
      : {}),
    expressions: withEyeSets(expressions, eyeSetExpressions),
    motions,
    loops,
  };

  // Reported only for a model that validates.
  const valid = parseIkiModel(model);
  if (reports !== undefined) options.onPatchesApplied?.(reports);
  if (bakeReports !== undefined) options.onBakesApplied?.(bakeReports);
  if (eyeSets.length > 0) options.onEyeSetsApplied?.(eyeSetReports);
  if (lips?.shift !== undefined)
    options.onClosedMouthApplied?.(lips.shift.report);
  options.onRigPlanResolved?.(
    rigPlanReport(
      options.rigPlan ?? {},
      plan,
      targets,
      fit,
      bodyWarp ?? { angle: 0, sway: 0 },
    ),
  );
  if (hasNose && options.onTurnSolved) {
    options.onTurnSolved(
      turnReport(
        ctx,
        fit,
        renderedLander(turn, parts, grids, new Map([["face", headStart]])),
      ),
    );
  }
  return valid;
}

/** A set's eye box (canvas px) in model space, padded as the lattice's area is. */
function paddedEyeBox(
  bbox: { x: number; y: number; w: number; h: number },
  canvas: { width: number; height: number },
): Box {
  const b = boxOfPixels(bbox, canvas.width, canvas.height);
  return {
    x0: b.x0 - GRID_PAD,
    x1: b.x1 + GRID_PAD,
    y0: b.y0 - GRID_PAD,
    y1: b.y1 + GRID_PAD,
  };
}

/** How far `held` takes a lattice past its `rest` area, per edge. */
function growth(rest: Box, held: Box) {
  const g = (v: number) => roundTo(Math.max(0, v), 0.01);
  return {
    left: g(rest.x0 - held.x0),
    right: g(held.x1 - rest.x1),
    up: g(held.y1 - rest.y1),
    down: g(rest.y0 - held.y0),
  };
}

/** A part's own turn and nod keyforms off its vertices' fields — split into
 *  AngleX and AngleY, which add as the fields do. `leadOf` is the field whose
 *  way through the front view a vertex takes, when it is not its own. */
function turnWarps(
  mesh: IkiMesh,
  b: Box,
  fieldOf: (i: number) => Field,
  projected: boolean,
  leadOf?: (i: number) => Field,
): IkiWarp[] {
  const ends = (of: (i: number) => Field) =>
    localWarp(P.AngleX, mesh, b, X_STOPS, ([x, y], v, i) => {
      if (v === 0) return [0, 0];
      return of(i)(x, y, v, 0);
    });
  const turn = ends(fieldOf);
  // The two sides travel different distances. Like the eyes, carry the
  // narrowing on the square of the angle, so the skin, ears and hair don't
  // change speed abruptly as they pass through the front view.
  // An ear is two different things on the two sides: on the cheek when near,
  // going in under it when far. One arc through both ends would pull the near
  // ear off the cheek between them, so it keeps the near ear's arc both ways,
  // and what the far one goes further than that grows with the square too.
  if (projected) {
    const [left, , right] = turn.keyforms;
    const [from, , to] = (leadOf ? ends(leadOf) : turn).keyforms;
    turn.keyforms = GRID_X.map((value) => {
      const [own, led] = value < 0 ? [left, from] : [right, to];
      const square = (value / 30) ** 2;
      return {
        value,
        offsets: left.offsets.map((_, i) =>
          roundTo(
            angleArc(from.offsets[i], to.offsets[i], value) +
              (own.offsets[i] - led.offsets[i]) * square,
            1e-4,
          ),
        ),
      };
    });
  }
  return [
    turn,
    localWarp(P.AngleY, mesh, b, Y_STOPS, ([x, y], v, i) =>
      v === 0 ? [0, 0] : [0, fieldOf(i)(x, y, 0, v)[1]],
    ),
  ];
}

/** The plate's islands each on their own motion: the head on the plate's
 *  field, the ears lagging it, the neck planted at the collar. */
function plateFields(
  turn: TurnModel,
  region: Region[],
  head: Field,
  mesh: IkiMesh,
  headStart: number,
  asNear: boolean,
): (i: number) => Field {
  const ear = earField(turn, mesh, headStart, asNear);
  const neck = neckField(turn);
  return (i) =>
    region[i] === "ear" ? ear : region[i] === "neck" ? neck : head;
}

// --- parts ----------------------------------------------------------------------

/**
 * The two parts an upper lash's layer becomes besides the lash, on its box and
 * crop and drawn over it: the two shut lashes, which show as the eye shuts
 * and the drawn lash thins away (`shutLashFades`). EyeSmile says which: the
 * closed lash (`closedLash`) at 0, the smiling lash (`smileLashFold`) at 1.
 * The two shut lashes, the white, the lower lash and the drawn lash all shut
 * onto one line, the closed line bent toward the arch by the smile
 * (`smileBend`).
 */
function shutLashParts(
  role: "lash_L" | "lash_R",
  lash: IkiPart,
  b: Box,
  eye: Box,
  shape: LashShape,
  travel: number,
  order: number,
): { part: IkiPart; reach: Reach }[] {
  const left = role === "lash_L";
  const eyeOpen = left ? P.EyeOpenLeft : P.EyeOpenRight;
  const eyeSmile = left ? P.EyeSmileLeft : P.EyeSmileRight;
  const eyeForm = left ? P.EyeFormLeft : P.EyeFormRight;
  const [, closedId, smileId] = partIdsOfRole(role);
  const own = {
    color: lash.color,
    width: lash.width,
    height: lash.height,
    transform: { ...lash.transform },
  };
  const closed = closedLash(eyeOpen, b, eye, travel, shape);
  const smile = smileLashFold(eyeOpen, lash.mesh!, b, eye, travel, shape);
  const bend = (mesh: IkiMesh, shutsOn: "closed" | "arch") =>
    smileBend(eyeOpen, eyeSmile, mesh, b, eye, travel, shutsOn);
  const arch = bend(lash.mesh!, "arch");
  const slant = lidSlant(eye, travel, shape, left ? -1 : 1);
  const closedSlant = slantBend(eyeOpen, eyeForm, closed.mesh, b, slant);
  const smileSlant = slantBend(eyeOpen, eyeForm, lash.mesh!, b, slant);
  return [
    {
      part: {
        id: closedId,
        ...own,
        order,
        mesh: closed.mesh,
        warps: [closed.warp],
        warp2d: bend(closed.mesh, "closed"),
        warps2d: [closedSlant],
        bindings: shutLashFades(eyeOpen, eyeSmile, false),
      },
      reach: motionReach([closed.warp], closed.mesh, b, [0, 0], [closedSlant]),
    },
    {
      part: {
        id: smileId,
        ...own,
        order: order + 1,
        mesh: structuredClone(lash.mesh!),
        warps: [smile],
        warp2d: arch,
        warps2d: [smileSlant],
        bindings: shutLashFades(eyeOpen, eyeSmile, true),
      },
      // At open 0, smile 0 the arch drops to the closed line: that corner is
      // in the reach, so the eye lattice never clamps a fading lash.
      reach: motionReach([smile], lash.mesh!, b, [0, 0], [arch, smileSlant]),
    },
  ];
}

/** Where both layers draw the crown, sample the bend into its rim at
 *  the same heights. Independent, evenly spaced rows put two different
 *  chords across the bend and make a second outline on a deep nod. */
function crownRows(ys: number[], shape?: HeadShape): number[] {
  if (!shape) return ys;
  const {
    eyeY,
    dome: { ry },
  } = shape;
  const top = eyeY + ry;
  const gap = 0.015 * ry;
  const band = [0.025, 0.06, 0.1]
    .map((h) => top - h * ry)
    .filter((y) => y < ys[0] - gap && y > ys[ys.length - 1] + gap);
  if (!band.length) return ys;
  const below = band[band.length - 1] - gap;
  const rest = ys.filter((y, i) => i === 0 || y > top - gap || y < below);
  return [...rest, ...band].sort((a, b) => b - a);
}

/** The back hair mesh's vertex rows, model y, top to bottom. */
function backHairRows(
  b: Box,
  frame: HeadFrame,
  plan: ResolvedRigPlan,
  shape?: HeadShape,
): number[] {
  const { cols, rows } = gridCells("hair_back", b, frame, plan);
  const ys = meshPoints(gridMesh(cols, rows), b)
    .filter((_, i) => i % (cols + 1) === 0)
    .map(([, y]) => y);
  return crownRows(ys, shape);
}

/** A role's own cells under the plan's turn, where it has any. */
const cellsOf = (role: string, plan: ResolvedRigPlan): Cells | undefined =>
  (plan.turn.angle > 0 ? PROJECTED_CELLS[role] : undefined) ?? MESH_CELLS[role];

/** The cell counts of a role's even grid mesh over `b`. */
function gridCells(
  role: string,
  b: Box,
  frame: HeadFrame,
  plan: ResolvedRigPlan,
): { cols: number; rows: number } {
  const cells = cellsOf(role, plan) ?? FEATURE_MESH_CELLS;
  // No coarser than a fraction of the head, whatever its size.
  const px = Math.min(cells.px, meshScale(role, frame));
  return {
    cols: cellsFor(bw(b), px, cells.min, cells.max),
    rows: cellsFor(bh(b), px, cells.min, cells.max),
  };
}

function buildPart(
  spec: RoleSpec,
  b: Box,
  order: number,
  frame: HeadFrame,
  byRole: Map<string, LayerInput>,
  plan: ResolvedRigPlan,
  {
    hairFrontGrid,
    hairBackRows,
  }: Pick<TurnModel, "hairFrontGrid" | "hairBackRows">,
  lips: MouthRig | undefined,
  hair: HairSwing | undefined,
  lean: number | undefined,
): { part: IkiPart; reach: Reach; region?: Region[]; headStart: number } {
  const box = (role: string) => boxOfLayer(byRole.get(role)!);
  const part: IkiPart = {
    id: spec.role,
    color: [1, 1, 1, 1],
    width: bw(b),
    height: bh(b),
    transform: { x: cx(b), y: cy(b) },
    order,
  };
  const pivot: [number, number] = [frame.axisX, frame.chinY];
  const warps: IkiWarp[] = [];
  const bindings: IkiBinding[] = [];
  let extra: [number, number] = [0, 0];
  // The two-parameter warps that carry the part past where its warps do.
  const bends: IkiGrid2DWarp[] = [];
  let mesh: IkiMesh | undefined;
  let lipPart: MouthPart | undefined;
  let region: Region[] | undefined;
  let headStart = 0;
  if (spec.role === "face") {
    const px = faceCellPx(frame);
    const fm = buildFaceMesh(
      frame,
      b,
      { ...MESH_CELLS.face, px },
      NECK_CELLS,
      plan.turn.angle > 0,
    );
    mesh = fm.mesh;
    region = fm.region;
    headStart = fm.headStart;
  } else if (spec.role === "hair_front") {
    mesh = columnMesh(b, hairFrontGrid!);
  } else if (spec.role === "hair_back" && plan.turn.angle > 0) {
    const { cols } = gridCells(spec.role, b, frame, plan);
    const xs = Array.from(
      { length: cols + 1 },
      (_, i) => b.x0 + (bw(b) * i) / cols,
    );
    mesh = columnMesh(b, { xs, ys: hairBackRows! });
  } else if (spec.role === "hair_side_L" || spec.role === "hair_side_R") {
    mesh = columnMesh(
      b,
      sideLockGrid(b, frame, spec.role, plan.turn.angle > 0),
    );
  } else if (
    lips !== undefined &&
    (isLipRole(spec.role) || isLipInsideRole(spec.role))
  ) {
    lipPart = mouthPart(spec.role, byRole.get(spec.role)!, lips);
    mesh = lipPart.mesh;
  } else if (spec.family !== "body") {
    const { cols, rows } = gridCells(spec.role, b, frame, plan);
    mesh = gridMesh(cols, rows);
  }
  if (mesh !== undefined) part.mesh = mesh;
  const side = spec.role.endsWith("_L") ? "L" : "R";
  const eyeOpen = side === "L" ? P.EyeOpenLeft : P.EyeOpenRight;
  const eyeSmile = side === "L" ? P.EyeSmileLeft : P.EyeSmileRight;
  // The shut line bends with the smile for every part that shuts onto it, and
  // EyeSmile is declared only with an upper lash.
  const bendWithSmile = (lowerLid = false) => {
    if (!byRole.has(`lash_${side}`)) return;
    part.warp2d = smileBend(
      eyeOpen,
      eyeSmile,
      mesh!,
      b,
      box(`eye_${side}`),
      plan.eyes.blink,
      "closed",
      lowerLid,
    );
  };
  const upperLash = () => {
    const lash = byRole.get(`lash_${side}`);
    return lash && lashShape(lash, boxOfLayer(lash));
  };
  // The slant is the upper lash's, so EyeForm too is declared with one alone.
  const slantWithForm = () => {
    const shape = upperLash();
    if (shape === undefined) return;
    const eye = box(`eye_${side}`);
    const slant = lidSlant(eye, plan.eyes.blink, shape, side === "L" ? -1 : 1);
    const eyeForm = side === "L" ? P.EyeFormLeft : P.EyeFormRight;
    const rows =
      spec.role === `lash_${side}` || spec.role === `crease_${side}`
        ? undefined
        : { line: closedLine(eye, plan.eyes.blink), lashMid: shape.mid };
    const bend = slantBend(eyeOpen, eyeForm, mesh!, b, slant, rows);
    part.warps2d = [bend];
    bends.push(bend);
  };
  const hh = frame.hh;
  const swayAmp = plan.hair.sway * plan.profile.AMPLITUDE.sway * hh;
  switch (spec.role) {
    case "face":
      if (region?.some((r) => r === "neck")) {
        const isNeck = region.map((r) => r === "neck");
        // The neck stays on the shoulders through the roll, undoing the
        // head's own roll only, and rises with them on a breath (the head
        // rises less).
        warps.push(
          tiltHang(
            mesh!,
            b,
            pivot,
            (_y, i) => (isNeck[i] ? 1 : 0),
            headOwnRoll(byRole.has("body")),
          ),
          localWarp(P.Breath, mesh!, b, [0, 1], (_p, v, i) =>
            v === 1 && isNeck[i]
              ? [
                  0,
                  (plan.profile.AMPLITUDE.breathBody -
                    plan.profile.AMPLITUDE.breathHead) *
                    hh,
                ]
              : [0, 0],
          ),
        );
      }
      if (lips !== undefined) {
        warps.push(
          chinDrop(mesh!, b, lips, frame.chinY, (i) => region?.[i] !== "neck"),
        );
      }
      break;
    case "eye_L":
    case "eye_R":
      warps.push(
        blinkFold(eyeOpen, mesh!, b, plan.eyes.blink, b, upperLash()?.mid),
      );
      bendWithSmile(true);
      slantWithForm();
      break;
    case "crease_L":
    case "crease_R":
      warps.push(
        creaseFold(
          eyeOpen,
          mesh!,
          byRole.get(spec.role)!,
          b,
          box(`eye_${side}`),
          plan.eyes.blink,
          upperLash()?.mid ?? (() => box(`eye_${side}`).y1),
        ),
      );
      bindings.push({
        parameter: eyeOpen,
        channel: "opacity",
        from: CREASE_SHUT,
        to: 1,
      });
      bendWithSmile();
      slantWithForm();
      break;
    case "lash_lower_L":
    case "lash_lower_R":
      warps.push(
        blinkFold(eyeOpen, mesh!, b, plan.eyes.blink, box(`eye_${side}`)),
      );
      bendWithSmile(true);
      slantWithForm();
      break;
    case "lash_L":
    case "lash_R":
      warps.push(
        lashFold(
          eyeOpen,
          mesh!,
          b,
          box(`eye_${side}`),
          plan.eyes.blink,
          lashShape(byRole.get(spec.role)!, b),
        ),
      );
      bendWithSmile();
      slantWithForm();
      break;
    case "iris_L":
    case "iris_R":
    case "pupil_L":
    case "pupil_R":
    case "highlight_L":
    case "highlight_R": {
      // A highlight is a reflection: it travels half as far.
      const share = spec.role.startsWith("highlight") ? 0.5 : 1;
      const iris = byRole.get(`iris_${side}`);
      const irisW =
        iris !== undefined ? iris.cropW : 0.46 * bw(box(`eye_${side}`));
      bindings.push(...gazeBindings(irisW, share));
      extra = gazeReach(irisW, share);
      break;
    }
    case "brow_L":
    case "brow_R": {
      const r = browReach(hh);
      bindings.push(...browBindings(side, r));
      extra = [0.15 * bw(b), r + 0.15 * bw(b)];
      break;
    }
    case "mouth":
      warps.push(mouthForm(mesh!, b));
      if (byRole.has("mouth_open")) {
        warps.push(mouthWiden(mesh!, b));
        // Two multiplying fades: the closed lips are gone by the time the
        // open drawing is half grown.
        bindings.push(
          { parameter: P.MouthOpen, channel: "opacity", from: 1, to: 0 },
          { parameter: P.MouthOpen, channel: "opacity", from: 1, to: 0 },
        );
        extra = [(plan.profile.AMPLITUDE.mouthOpenWidth - 1) * (bw(b) / 2), 0];
      } else {
        // One drawing only: stretch it open downward from its top lip, to
        // the profile's open height, and wider.
        const grow = Math.max(
          0,
          (plan.profile.AMPLITUDE.mouthOpenHeight * bw(b)) / bh(b) - 1,
        );
        bindings.push(
          {
            parameter: P.MouthOpen,
            channel: "scaleY",
            from: 0,
            to: roundTo(grow, 0.01),
          },
          {
            parameter: P.MouthOpen,
            channel: "scaleX",
            from: 0,
            to: roundTo(plan.profile.AMPLITUDE.mouthOpenWidth - 1, 0.01),
          },
          {
            parameter: P.MouthOpen,
            channel: "translateY",
            from: 0,
            to: -roundTo((grow * bh(b)) / 2, 0.01),
          },
        );
        extra = [
          (plan.profile.AMPLITUDE.mouthOpenWidth - 1) * (bw(b) / 2),
          grow * bh(b),
        ];
      }
      break;
    case "mouth_open":
      warps.push(mouthForm(mesh!, b), mouthOpenGrow(mesh!, b));
      bindings.push({
        parameter: P.MouthOpen,
        channel: "opacity",
        from: 0,
        to: 1,
      });
      extra = [(plan.profile.AMPLITUDE.mouthOpenWidth - 1) * (bw(b) / 2), 0];
      break;
    case "mouth_inner":
    case "mouth_tongue":
    case "mouth_teeth":
    case "lip_lower":
    case "lip_upper":
      // Every travel is a warp, so `extra` stays 0 and `motionReach` sees it.
      warps.push(...lipPart!.warps);
      part.warps2d = lipPart!.warps2d;
      bends.push(...lipPart!.warps2d);
      break;
    case "blush_L":
    case "blush_R":
      bindings.push({
        parameter: P.Cheek,
        channel: "opacity",
        from: plan.profile.AMPLITUDE.blushRest,
        to: 1,
      });
      break;
    case "hair_front":
    case "hair_back":
      if (hair !== undefined) {
        if (spec.role === "hair_front") {
          warps.push(
            hairSway(P.HairSwayX, mesh!, b, swayAmp),
            hairSway(P.HairSwayZ, mesh!, b, swayAmp),
            ...bangsLift(mesh!, b, hair, plan.hair.sway),
          );
        } else {
          warps.push(...backHairSwing(mesh!, b, hair, plan.hair.sway));
        }
      }
      warps.push(
        hairHang(P.AngleZ, mesh!, b, Z_STOPS, ROLL_DEG, frame.eyeY, hh, pivot),
      );
      if (lean !== undefined && b.y0 < frame.eyeY) {
        warps.push(
          hairHang(P.BodyAngleZ, mesh!, b, BODY_STOPS, lean, frame.eyeY, hh),
        );
      }
      break;
    case "hair_side_L":
    case "hair_side_R": {
      // On the bangs' springs and amplitude, attached where they hide its
      // root (`checkLayers` refuses a lock without them).
      const { rootEnd, weight } = sideRootBlend(
        frame,
        spec.role,
        b,
        plan.turn.angle > 0,
      );
      const attach = { box: box("hair_front"), rootEnd };
      warps.push(
        lockSway(P.HairSwayX, mesh!, b, swayAmp, attach),
        lockSway(P.HairSwayZ, mesh!, b, swayAmp, attach),
        ...sideLockSwing(mesh!, b, hair!, rootEnd, plan.hair.sway),
        // Under a roll it swings about its root, where it leaves the bangs.
        tiltHang(
          mesh!,
          b,
          [(b.x0 + b.x1) / 2, rootEnd],
          lockHangWeight(weight),
        ),
      );
      break;
    }
  }
  const mask = clipMaskOf(spec.role, byRole);
  if (mask !== undefined) part.clip = { masks: [mask] };
  if (warps.length > 0) part.warps = warps;
  if (bindings.length > 0) part.bindings = bindings;
  return {
    part,
    reach: motionReach(part.warps, mesh, b, extra, bends),
    region,
    headStart,
  };
}

/** Vertex rows between the cap's limit and the irises' top the ramp wants. */
const RAMP_ROWS = 3;
/** The smallest cell a ramp row may leave, px. */
const MIN_RAMP_CELL = 4;

/** The front hair's mesh grid over its box `b`: even cells no coarser than a
 *  fraction of the head, plus columns where its follow bends, so the mesh
 *  carries the bends exactly, plus rows between the cap and the irises where
 *  it has fewer than `RAMP_ROWS`, which the cap's blend ramps out over. */
function hairFrontGrid(
  b: Box,
  frame: HeadFrame,
  boxes: TurnModel["boxes"],
  cells: Cells,
  shape?: HeadShape,
): HairFrontGrid {
  const px = Math.min(cells.px, meshScale("hair_front", frame));
  const cols = cellsFor(bw(b), px, cells.min, cells.max);
  const rows = cellsFor(bh(b), px, cells.min, cells.max);
  const { inner, left, right } = hairFrontBends(frame, boxes);
  const step = bw(b) / cols;
  const xs = Array.from({ length: cols + 1 }, (_, c) => b.x0 + c * step);
  for (const x of [
    frame.axisX - left,
    frame.axisX - inner,
    frame.axisX + inner,
    frame.axisX + right,
  ]) {
    if (x <= b.x0 + 0.25 || x >= b.x1 - 0.25) continue;
    const near = xs.findIndex((v) => Math.abs(v - x) < 0.3 * step);
    if (near > 0 && near < xs.length - 1) xs[near] = x;
    else if (near < 0) xs.push(x);
  }
  xs.sort((p, q) => p - q);
  const ys = crownRows(
    Array.from({ length: rows + 1 }, (_, r) => b.y1 - (bh(b) * r) / rows),
    shape,
  );
  // The cap's blend ramps out over the rows between its limit and the irises'
  // top pixel row's centre, so a coarse mesh gets rows strictly between them
  // (and inside the box, so the cap's rows never change): the widest segment
  // is halved until three rows lie there, or none is 8 px, so no cell under
  // 4 px is made.
  const eyes = [boxes.eye_L, boxes.eye_R].filter((e) => e !== undefined);
  const irises = [boxes.iris_L, boxes.iris_R].filter((e) => e !== undefined);
  if (eyes.length > 0 && irises.length > 0) {
    const eyeY = eyes.reduce((t, e) => t + (e.y0 + e.y1) / 2, 0) / eyes.length;
    const eyeH = eyes.reduce((t, e) => t + (e.y1 - e.y0), 0) / eyes.length;
    const hi = Math.min(eyeY + 1.5 * eyeH, b.y1);
    const lo = Math.max(Math.max(...irises.map((e) => e.y1)) - 0.5, b.y0);
    for (;;) {
      const edges = [hi, ...ys.filter((y) => y < hi && y > lo), lo];
      if (edges.length - 2 >= RAMP_ROWS) break;
      let gap = 0;
      for (let i = 1; i + 1 < edges.length; i++)
        if (edges[i] - edges[i + 1] > edges[gap] - edges[gap + 1]) gap = i;
      if (edges[gap] - edges[gap + 1] < 2 * MIN_RAMP_CELL) break;
      ys.push((edges[gap] + edges[gap + 1]) / 2);
      ys.sort((p, q) => q - p);
    }
  }
  return { xs, ys };
}

/** A side lock's mesh grid over its box `b`: even cells, plus rows at the
 *  bangs' attachment (`rootEnd`) and the blend's end, with `BLEND_ROWS` more
 *  between, so no cell straddles the attachment and the smoothstep is sampled
 *  at any lock length. */
const BLEND_ROWS = 3;
function sideLockGrid(
  b: Box,
  frame: HeadFrame,
  role: "hair_side_L" | "hair_side_R",
  projected: boolean,
): { xs: number[]; ys: number[] } {
  const cells = MESH_CELLS[role];
  const px = Math.min(cells.px, meshScale(role, frame));
  const cols = cellsFor(bw(b), px, cells.min, cells.max);
  const rows = cellsFor(bh(b), px, cells.min, cells.max);
  const xs = Array.from(
    { length: cols + 1 },
    (_, c) => b.x0 + (bw(b) * c) / cols,
  );
  const ys = Array.from(
    { length: rows + 1 },
    (_, r) => b.y1 - (bh(b) * r) / rows,
  );
  const { rootEnd, end } = sideRootBlend(frame, role, b, projected);
  for (let i = 0; i <= BLEND_ROWS + 1; i++) {
    const y = rootEnd + ((end - rootEnd) * i) / (BLEND_ROWS + 1);
    if (
      y > b.y0 + 0.25 &&
      y < b.y1 - 0.25 &&
      ys.every((v) => Math.abs(v - y) > 0.25)
    )
      ys.push(y);
  }
  return { xs, ys: ys.sort((p, q) => q - p) };
}

function meshScale(role: string, frame: HeadFrame): number {
  switch (role) {
    case "hair_front":
    case "hair_side_L":
    case "hair_side_R":
    case "hair_back":
      // It only sways and hangs: smooth bends a coarse mesh carries.
      return Math.max(2, (frame.shellRight - frame.shellLeft) / 9);
    default:
      return Infinity;
  }
}

// --- deformers, parameters, physics ---------------------------------------------

function deformers(
  frame: HeadFrame,
  grids: Grids,
  bodyWarp: IkiWarpDeformer | undefined,
  arms: Map<ArmRole, ArmGeometry>,
  drawnArms: Map<ArmRole, DrawnArmGeometry>,
  byRole: Map<string, LayerInput>,
): IkiDeformer[] {
  const out: IkiDeformer[] = [];
  if (bodyWarp !== undefined) out.push(bodyWarp);
  for (const [role, g] of arms) out.push(...armDeformers(role, g));
  for (const [role, g] of drawnArms) out.push(drawnArmDeformer(role, g));
  for (const [role, arm] of arms) {
    const pose = POSE_OF_ARM[role];
    if (byRole.has(pose)) out.push(forearmPoseDeformer(pose, arm));
  }
  // On a body, the head's roll and breath are its own, on top of what the
  // body warp already gives the chin (`headOwnRoll`, `headOwnBreath`).
  const hasBody = bodyWarp !== undefined;
  const roll = headOwnRoll(hasBody);
  out.push({
    id: "headDeformer",
    ...(hasBody ? { parent: BODY_WARP_ID } : {}),
    pivot: { x: roundTo(frame.axisX, 0.01), y: roundTo(frame.chinY, 0.01) },
    bindings: [
      // AngleZ is clockwise-positive (Live2D's); a rotation is CCW-positive.
      { parameter: P.AngleZ, channel: "rotate", from: roll, to: -roll },
      {
        parameter: P.Breath,
        channel: "translateY",
        from: 0,
        to: roundTo(headOwnBreath(hasBody) * frame.hh, 0.01),
      },
    ],
  });
  for (const [family, g] of grids) {
    out.push({
      kind: "warp",
      id: WARP_ID[family as GridFamily],
      parent: "headDeformer",
      grid: {
        cols: g.lattice.cols,
        rows: g.lattice.rows,
        points: g.lattice.points,
      },
      warp2d: {
        parameter: P.AngleX,
        parameterY: P.AngleY,
        valuesX: GRID_X,
        valuesY: Y_STOPS,
        keyforms2d: g.keyforms.map((offsets) => ({ offsets })),
      },
    });
  }
  return out;
}

function declareParameters(
  roles: Set<string>,
  drawn: Map<string, unknown>,
): IkiParameter[] {
  const out: IkiParameter[] = [];
  const add = (
    id: string,
    name: string,
    min: number,
    max: number,
    def: number,
  ) => out.push({ id, name, min, max, default: def });
  add(P.AngleX, "Head Angle", -30, 30, 0);
  add(P.AngleY, "Head Angle Y", -30, 30, 0);
  add(P.AngleZ, "Head Angle Z", -30, 30, 0);
  if (roles.has("body")) {
    add(P.BodyAngleX, "Body Angle X", -10, 10, 0);
    add(P.BodyAngleY, "Body Angle Y", -10, 10, 0);
    add(P.BodyAngleZ, "Body Angle Z", -10, 10, 0);
  }
  const addPose = (side: string, pose: string, angle: string) => {
    add(pose, `Arm Pose ${side}`, 0, 1, 0);
    add(angle, `Arm Pose Angle ${side}`, ...POSE_ANGLE_RANGE, 0);
  };
  const [elbowMin, elbowMax] = ELBOW_RANGE;
  const armRange = (role: string): readonly [number, number] =>
    drawn.has(role) ? DRAWN_ARM_RANGE : ARM_RANGE;
  if (roles.has("arm_L")) {
    add(P.ArmLeft, "Arm L", ...armRange("arm_L"), 0);
    if (!drawn.has("arm_L")) add(P.ElbowLeft, "Elbow L", elbowMin, elbowMax, 0);
    if (roles.has("forearm_pose_L"))
      addPose("L", P.ArmPoseLeft, P.ArmPoseAngleLeft);
  }
  if (roles.has("arm_R")) {
    add(P.ArmRight, "Arm R", ...armRange("arm_R"), 0);
    if (!drawn.has("arm_R"))
      add(P.ElbowRight, "Elbow R", elbowMin, elbowMax, 0);
    if (roles.has("forearm_pose_R"))
      addPose("R", P.ArmPoseRight, P.ArmPoseAngleRight);
  }
  add(P.EyeOpenLeft, "Eye L", 0, 1, 1);
  add(P.EyeOpenRight, "Eye R", 0, 1, 1);
  // The shape an eye shuts into is its upper lash's (`shutLashParts`), and so
  // is the lid's slant (`lidSlant`).
  if (roles.has("lash_L")) add(P.EyeSmileLeft, "Eye L Smile", 0, 1, 0);
  if (roles.has("lash_R")) add(P.EyeSmileRight, "Eye R Smile", 0, 1, 0);
  if (roles.has("lash_L")) add(P.EyeFormLeft, "Eye L Form", -1, 1, 0);
  if (roles.has("lash_R")) add(P.EyeFormRight, "Eye R Form", -1, 1, 0);
  if ([...roles].some((r) => /^(iris|pupil|highlight)_/.test(r))) {
    add(P.EyeballX, "Gaze X", -1, 1, 0);
    add(P.EyeballY, "Gaze Y", -1, 1, 0);
  }
  add(P.MouthOpen, "Mouth Open", 0, 1, 0);
  add(P.MouthForm, "Mouth Form", -1, 1, 0);
  if (roles.has("lip_upper")) {
    add(P.MouthWidth, "Mouth Width", -1, 1, 0);
    add(P.MouthX, "Mouth X", -1, 1, 0);
    add(P.MouthCorner, "Mouth Corner", -1, 1, 0);
  }
  if (roles.has("brow_L")) {
    add(P.BrowLeftY, "Brow L Y", -1, 1, 0);
    add(P.BrowLeftAngle, "Brow L Angle", -1, 1, 0);
  }
  if (roles.has("brow_R")) {
    add(P.BrowRightY, "Brow R Y", -1, 1, 0);
    add(P.BrowRightAngle, "Brow R Angle", -1, 1, 0);
  }
  if (roles.has("blush_L") || roles.has("blush_R")) {
    add(P.Cheek, "Cheek", 0, 1, 0);
  }
  add(P.Breath, "Breath", 0, 1, 0);
  if (roles.has("hair_front")) {
    add(P.HairSwayX, "Hair Sway X", -SWAY_RANGE, SWAY_RANGE, 0);
    add(P.HairSwayZ, "Hair Sway Z", -SWAY_RANGE, SWAY_RANGE, 0);
    if (roles.has("hair_back")) {
      add(P.HairBackSway, "Hair Back Sway", -SWAY_RANGE, SWAY_RANGE, 0);
      add(P.HairBackWave, "Hair Back Wave", -SWAY_RANGE, SWAY_RANGE, 0);
      add(P.HairBackLift, "Hair Back Lift", -SWAY_RANGE, SWAY_RANGE, 0);
      add(
        P.HairBackLiftWave,
        "Hair Back Lift Wave",
        -SWAY_RANGE,
        SWAY_RANGE,
        0,
      );
    }
    add(P.HairFrontLift, "Hair Front Lift", -SWAY_RANGE, SWAY_RANGE, 0);
    add(P.HairFrontLiftB, "Hair Front Lift B", -SWAY_RANGE, SWAY_RANGE, 0);
    if (roles.has("hair_side_L") || roles.has("hair_side_R")) {
      add(P.HairSideWave, "Hair Side Wave", -SWAY_RANGE, SWAY_RANGE, 0);
      add(P.HairSideLift, "Hair Side Lift", -SWAY_RANGE, SWAY_RANGE, 0);
    }
    add(P.AmbientSway, "Ambient Sway", -1, 1, 0);
  }
  return out;
}
