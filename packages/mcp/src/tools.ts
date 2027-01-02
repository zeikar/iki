import { readFileSync } from "node:fs";
import path from "node:path";
import {
  parseIkiGenerator,
  parseIkiMeta,
  parseIkiModel,
  loadIkiModel,
  IkiFormatError,
  type IkiGenerator,
  type IkiMeta,
  StandardParameter,
  type IkiModel,
  type IkiDeformer,
  type IkiOcclusion,
  type IkiMotionClip,
  type IkiPhysics,
} from "@ikijs/format";
import {
  EditorDocument,
  packAtlas,
  uvRectFor,
  createLayerSetMeasurer,
  detectAlphaBbox,
  generateIkiFromLayerSet,
  LIP_INSIDE_ROLES,
  LIP_ROLES,
  parseLayerRoles,
  partIdsOfRole,
  BakeError,
  ClosedMouthError,
  CustomPartError,
  DrawnArmError,
  EyeSetError,
  ExtraAnimationError,
  ExtraParameterError,
  ExtraPhysicsError,
  LayerGeometryError,
  PatchError,
  RigPlanError,
  RIG_PLAN_FIELDS,
  styleRemovedMessage,
  TurnTargetError,
  type IrisStrand,
  type LayerSetMeasurer,
  type AtlasAssignment,
  type AtlasLayout,
  type BakeReport,
  type ClosedMouthReport,
  type CustomPart,
  type DrawnArms,
  type EyeSet,
  type EyeSetReport,
  type ExtraExpression,
  type ExtraParameter,
  type RigBakes,
  type PatchReport,
  type RigPatch,
  type RigPlan,
  type RigPlanField,
  type RigPlanReport,
  type TurnTargets,
  type TurnSolveReport,
} from "@ikijs/editor";
import {
  checkPhysics,
  type FoldReport,
  type PhysicsReport,
} from "@ikijs/engine";
import { checkBakes, type BakeCheck } from "./bake-report";
import { compactProjection } from "./compact-projection";
import {
  checkCustomGate,
  failedCustomGate,
  type CustomGateReport,
} from "./custom-gate";
import { checkModelFolds } from "./fold-report";
import { inkPixelCount, paintMouthInk, type MouthInkReport } from "./mouth-ink";
import { paintRuns, type PaintRuns } from "./probe";
import { BUST_SIZE, bustPadY } from "./render-poses";
import {
  LayerSetDecoder,
  cropToBuffer,
  decodePng,
  renderAtlasToDataUri,
  type AtlasCrop,
} from "./node-images";
import {
  AutoRigInputError,
  MAX_LAYERS,
  MAX_ATLAS_SIDE,
  MAX_OUTPUT_BYTES,
  resolveInputPath,
  confineToWorkingDirectory,
  resolveOutputPath,
  writeFileAtomic,
} from "./limits";

export type ValidateResult = { ok: true } | { ok: false; error: string };

export interface IkiSummary {
  name: string;
  /** What wrote the model, when it says. */
  generator?: IkiGenerator;
  /** What its owner says about it, when they do. */
  meta?: IkiMeta;
  canvas: { width: number; height: number };
  parameters: { id: string; min: number; max: number; default: number }[];
  parts: PartSummary[];
  deformers: DeformerSummary[];
  /** The `face` part's width in model px: the unit a rig patch op's `by` and `falloff` are measured in. */
  faceWidth?: number;
  /** Bust-render px per model px (`BUST_SIZE / canvas.width`). */
  bustScale: number;
  /** Each expression's id and the description a host picks it by. */
  expressions: { id: string; description: string }[];
  /** Each motion group's clip descriptions, by clip index. */
  motions: Record<string, string[]>;
  /**
   * Each loop by name: its clip count, the first clip's description a host
   * picks it by, and the parameter ids it animates (every clip of a loop
   * animates the same set, so the first clip's curves give them).
   */
  loops: Record<
    string,
    { clips: number; description: string; parameters: string[] }
  >;
}

export interface PartSummary {
  id: string;
  order: number;
  deformer?: string;
  /** Rest box in model px from the canvas top-left, y down; the frame of the fold lines and `layout.json`. */
  box: { x: number; y: number; w: number; h: number };
  /** The same box in bust-render px, including the padding above a landscape model. */
  bustBox: { x: number; y: number; w: number; h: number };
  /** The part's own warps: parameter and the keyform stop values. */
  warps?: { parameter: string; stops: number[] }[];
  /** The part's own two-parameter keyforms; shown, not a patch target. */
  keyforms2d?: {
    parameterX: string;
    parameterY: string;
    stopsX: number[];
    stopsY: number[];
  };
  /** Its further two-parameter keyforms (`warps2d`), in the same shape. */
  moreKeyforms2d?: NonNullable<PartSummary["keyforms2d"]>[];
}

export interface DeformerSummary {
  id: string;
  kind: "matrix" | "warp";
  parent?: string;
  warp?:
    | { mode: "1d"; parameters: string[] }
    | {
        mode: "2d";
        parameterX: string;
        parameterY: string;
        gridX: number;
        gridY: number;
        stopsX: number[];
        stopsY: number[];
      };
}

export type DescribeResult =
  | { ok: true; summary: IkiSummary }
  | { ok: false; error: string };

export interface StandardParameterInfo {
  id: string;
  description: string;
}

function coerceModel(
  model: unknown,
): { ok: true; model: IkiModel } | { ok: false; error: string } {
  try {
    const parsed =
      typeof model === "string" ? loadIkiModel(model) : parseIkiModel(model);
    return { ok: true, model: parsed };
  } catch (e) {
    if (e instanceof IkiFormatError) return { ok: false, error: e.message };
    throw e;
  }
}

export function validateIki(model: unknown): ValidateResult {
  const result = coerceModel(model);
  if (!result.ok) return { ok: false, error: result.error };
  return { ok: true };
}

export function describeIki(model: unknown): DescribeResult {
  const result = coerceModel(model);
  if (!result.ok) return { ok: false, error: result.error };

  const m = result.model;

  const parameters = m.parameters.map((p) => ({
    id: p.id,
    min: p.min,
    max: p.max,
    default: p.default,
  }));

  const W = m.canvas.width;
  const H = m.canvas.height;
  const bustScale = BUST_SIZE / W;
  const padY = bustPadY(W, H);
  const tenth = (n: number) => Math.round(n * 10) / 10;
  const parts = m.parts.map((p): PartSummary => {
    // The auto-rig's deformers carry no rest transform, so the part's own
    // transform places it.
    const box = {
      x: W / 2 + p.transform.x - p.width / 2,
      y: H / 2 - p.transform.y - p.height / 2,
      w: p.width,
      h: p.height,
    };
    const entry: PartSummary = {
      id: p.id,
      order: p.order,
      box,
      bustBox: {
        x: tenth(box.x * bustScale),
        y: tenth(padY + box.y * bustScale),
        w: tenth(box.w * bustScale),
        h: tenth(box.h * bustScale),
      },
    };
    if (p.deformer !== undefined) entry.deformer = p.deformer;
    if (p.warps !== undefined && p.warps.length > 0) {
      entry.warps = p.warps.map((w) => ({
        parameter: w.parameter,
        stops: w.keyforms.map((k) => k.value),
      }));
    }
    if (p.warp2d !== undefined) {
      entry.keyforms2d = {
        parameterX: p.warp2d.parameter,
        parameterY: p.warp2d.parameterY,
        stopsX: p.warp2d.valuesX,
        stopsY: p.warp2d.valuesY,
      };
    }
    if (p.warps2d !== undefined && p.warps2d.length > 0) {
      entry.moreKeyforms2d = p.warps2d.map((w) => ({
        parameterX: w.parameter,
        parameterY: w.parameterY,
        stopsX: w.valuesX,
        stopsY: w.valuesY,
      }));
    }
    return entry;
  });

  const deformers = (m.deformers ?? []).map(
    (d: IkiDeformer): DeformerSummary => {
      const kind = d.kind === "warp" ? "warp" : "matrix";
      const entry: DeformerSummary = { id: d.id, kind };
      if (d.parent !== undefined) entry.parent = d.parent;

      if (d.kind === "warp") {
        if (d.warp2d !== undefined) {
          entry.warp = {
            mode: "2d",
            parameterX: d.warp2d.parameter,
            parameterY: d.warp2d.parameterY,
            gridX: d.grid.cols,
            gridY: d.grid.rows,
            stopsX: d.warp2d.valuesX,
            stopsY: d.warp2d.valuesY,
          };
        } else if (d.warps !== undefined && d.warps.length > 0) {
          entry.warp = {
            mode: "1d",
            parameters: d.warps.map((w) => w.parameter),
          };
        }
      }

      return entry;
    },
  );

  const expressions = (m.expressions ?? []).map((e) => ({
    id: e.id,
    description: e.description,
  }));

  const motions = Object.fromEntries(
    Object.entries(m.motions ?? {}).map(([group, clips]) => [
      group,
      clips.map((c) => c.description),
    ]),
  );

  const loops = Object.fromEntries(
    Object.entries(m.loops ?? {}).map(([group, clips]) => [
      group,
      {
        clips: clips.length,
        description: clips[0].description,
        parameters: clips[0].curves.map((c) => c.parameter),
      },
    ]),
  );

  const summary: IkiSummary = {
    name: m.name,
    canvas: { width: m.canvas.width, height: m.canvas.height },
    parameters,
    parts,
    deformers,
    expressions,
    motions,
    loops,
    bustScale,
  };
  if (m.generator !== undefined) summary.generator = m.generator;
  if (m.meta !== undefined) summary.meta = m.meta;
  const face = m.parts.find((p) => p.id === "face");
  if (face !== undefined) summary.faceWidth = face.width;

  return { ok: true, summary };
}

/**
 * `describeIki` on a written model, read from `modelPath` (confined to the
 * working directory like `renderPoses`), so a large model never crosses an
 * agent's context inline.
 */
export function describeIkiAt(modelPath: string): DescribeResult {
  try {
    const modelFile = confineToWorkingDirectory(
      process.cwd(),
      resolveInputPath(modelPath, "model"),
      "model path",
      modelPath,
    );
    return describeIki(readFileSync(modelFile, "utf8"));
  } catch (e) {
    if (e instanceof AutoRigInputError) return { ok: false, error: e.message };
    throw e;
  }
}

// Static map of standard parameter ids to human-readable descriptions,
// sourced from JSDoc comments in parameters.ts (including range hints).
const STANDARD_PARAMETER_INFO: StandardParameterInfo[] = [
  {
    id: StandardParameter.MouthOpen,
    description: "Mouth open amount for lip-sync (0 closed .. 1 open).",
  },
  {
    id: StandardParameter.MouthForm,
    description: "Mouth form / smile (-1 .. 1).",
  },
  {
    id: StandardParameter.MouthWidth,
    description:
      'Mouth width (-1 .. 1): -1 the lips pursed to a small round "o", +1 pulled apart for an "ee". With MouthOpen it makes the vowels\' shapes.',
  },
  {
    id: StandardParameter.MouthX,
    description:
      "The mouth to one side (-1 .. 1). Positive toward the viewer's right.",
  },
  {
    id: StandardParameter.MouthCorner,
    description:
      "One corner of the mouth up, a smirk (-1 .. 1): the character's left one above 0, the right one below.",
  },
  {
    id: StandardParameter.EyeOpenLeft,
    description:
      "Left eye open (0 closed .. 1 open). Drive with the right eye for a blink.",
  },
  {
    id: StandardParameter.EyeOpenRight,
    description: "Right eye open (0 closed .. 1 open).",
  },
  {
    id: StandardParameter.EyeSmileLeft,
    description:
      "Left eye's smile (0 .. 1): the shape the eye shuts into, from the downward curve of a resting shut eye at 0 to the upward arch of a laughing one at 1. An open eye looks the same at either.",
  },
  {
    id: StandardParameter.EyeSmileRight,
    description: "Right eye's smile (0 .. 1).",
  },
  {
    id: StandardParameter.EyeFormLeft,
    description:
      "Left eye's upper lid slant (-1 .. 1): -1 brings its inner end down (a glare), +1 its outer end (sad, worried). The same sign means the same look on both eyes. A shut eye looks the same at any value.",
  },
  {
    id: StandardParameter.EyeFormRight,
    description: "Right eye's upper lid slant (-1 .. 1).",
  },
  {
    id: StandardParameter.EyeballX,
    description: "Eyeball gaze, horizontal (-1 .. 1).",
  },
  {
    id: StandardParameter.EyeballY,
    description: "Eyeball gaze, vertical (-1 .. 1).",
  },
  {
    id: StandardParameter.AngleX,
    description: "Head angle, horizontal degrees.",
  },
  {
    id: StandardParameter.AngleY,
    description: "Head angle, vertical degrees.",
  },
  {
    id: StandardParameter.AngleZ,
    description:
      "Head tilt / roll degrees; positive tilts the top of the head toward the viewer's right (clockwise), as in Live2D.",
  },
  {
    id: StandardParameter.BodyAngleX,
    description:
      "Body turn, degrees (-10 .. 10); positive turns the body toward the viewer's right, as AngleX does the head.",
  },
  {
    id: StandardParameter.BodyAngleY,
    description:
      "Body lean, degrees (-10 .. 10); positive moves the upper body up, negative bows.",
  },
  {
    id: StandardParameter.BodyAngleZ,
    description:
      "Body tilt, degrees (-10 .. 10); positive tilts the top toward the viewer's right (clockwise), as AngleZ does the head.",
  },
  {
    id: StandardParameter.Breath,
    description: "Idle breath (0 .. 1), cycled by the host.",
  },
  {
    id: StandardParameter.AmbientSway,
    description:
      "Ambient sway (-1 .. 1): a slow zero-mean drift the idle writes for physics rigs to follow (the auto-rig's hair in idle). Not a wind: no bias. Stays procedural under a loop, as Breath does.",
  },
  {
    id: StandardParameter.BrowLeftY,
    description: "Left brow raise/lower (-1 .. 1).",
  },
  {
    id: StandardParameter.BrowRightY,
    description: "Right brow raise/lower (-1 .. 1).",
  },
  {
    id: StandardParameter.BrowLeftAngle,
    description: "Left brow tilt/angle (-1 .. 1).",
  },
  {
    id: StandardParameter.BrowRightAngle,
    description: "Right brow tilt/angle (-1 .. 1).",
  },
  {
    id: StandardParameter.Cheek,
    description: "Cheek blush strength (0 .. 1), raised by an expression.",
  },
  {
    id: StandardParameter.HairSwayX,
    description:
      "Front hair's horizontal sway driver. Physics OUTPUT — driven by the spring, hosts should not set it directly.",
  },
  {
    id: StandardParameter.HairSwayZ,
    description:
      "Front hair's sway driver behind a head tilt. Physics OUTPUT — driven by the spring, hosts should not set it directly.",
  },
  {
    id: StandardParameter.HairBackSway,
    description:
      "Back hair's sway behind the head's and the body's turn and tilt and the ambient drift: a strand swinging from its root, as slow as it is long. Physics OUTPUT — driven by the spring, hosts should not set it directly.",
  },
  {
    id: StandardParameter.HairBackWave,
    description:
      "Back hair's second bend, an S that carries its tips behind its middle. Physics OUTPUT — driven by the spring, hosts should not set it directly.",
  },
  {
    id: StandardParameter.HairBackLift,
    description:
      "Back hair on a nod: apart, and its tips up. Physics OUTPUT — driven by the spring, hosts should not set it directly.",
  },
  {
    id: StandardParameter.HairBackLiftWave,
    description:
      "Back hair's second bend on a nod, which spreads its tips after its middle. Physics OUTPUT — driven by the spring, hosts should not set it directly.",
  },
  {
    id: StandardParameter.HairFrontLift,
    description:
      "Bangs on a nod: apart and up, with ParamHairFrontLiftB on the strands between. Physics OUTPUT — driven by the spring, hosts should not set it directly.",
  },
  {
    id: StandardParameter.HairFrontLiftB,
    description:
      "The bangs' other strands on a nod, a little faster than ParamHairFrontLift's. Physics OUTPUT — driven by the spring, hosts should not set it directly.",
  },
  {
    id: StandardParameter.HairSideWave,
    description:
      "Side locks' curl behind the head's and the body's turn and tilt. Physics OUTPUT — driven by the spring, hosts should not set it directly.",
  },
  {
    id: StandardParameter.HairSideLift,
    description:
      "Side locks on a nod: their tips aside and up. Physics OUTPUT — driven by the spring, hosts should not set it directly.",
  },
  {
    id: StandardParameter.ArmLeft,
    description:
      "Left shoulder, degrees; positive raises the arm outward (mirrored on the right).",
  },
  {
    id: StandardParameter.ArmRight,
    description:
      "Right shoulder, degrees; positive raises the arm outward (mirrored on the left).",
  },
  {
    id: StandardParameter.ElbowLeft,
    description:
      "Left elbow, degrees; positive bends the forearm toward the body (the flexion of a hanging arm), negative a little outward (mirrored on the right).",
  },
  {
    id: StandardParameter.ElbowRight,
    description:
      "Right elbow, degrees; positive bends the forearm toward the body (the flexion of a hanging arm), negative a little outward (mirrored on the left).",
  },
  {
    id: StandardParameter.ArmPoseLeft,
    description:
      "Left pose-forearm switch, 0..1; 0 the hanging forearm, 1 the drawn pose forearm, between them the arm swinging up: the hanging one shortens to the elbow over the first half, the drawn one grows from it over the second. Declared by auto-rigged models with a pose forearm.",
  },
  {
    id: StandardParameter.ArmPoseRight,
    description:
      "Right pose-forearm switch, 0..1; 0 the hanging forearm, 1 the drawn pose forearm, between them the arm swinging up: the hanging one shortens to the elbow over the first half, the drawn one grows from it over the second. Declared by auto-rigged models with a pose forearm.",
  },
  {
    id: StandardParameter.ArmPoseAngleLeft,
    description:
      "Left pose forearm's own small rotation about the elbow, degrees; positive tips the raised hand outward, away from the body (mirrored on the right).",
  },
  {
    id: StandardParameter.ArmPoseAngleRight,
    description:
      "Right pose forearm's own small rotation about the elbow, degrees; positive tips the raised hand outward, away from the body (mirrored on the left).",
  },
];

export function listStandardParameters(): StandardParameterInfo[] {
  return STANDARD_PARAMETER_INFO.map((p) => ({ ...p }));
}

/** The rig plan's field catalog: the one source of the fields' defaults,
 *  ranges, recommended spans, steps and poses. */
export function describeRigPlan(): { fields: RigPlanField[] } {
  return { fields: [...RIG_PLAN_FIELDS] };
}

/** The `RIGPLAN:` line: every field's effective value, with the requested one
 *  and the bound when the art's room cut it, the cue that fitted it, or the
 *  plan field that leaves it without effect. */
export function formatRigPlanReport(r: RigPlanReport): string {
  const fields = RIG_PLAN_FIELDS.map((f) => {
    const value = `${f.path}=${r.effective[f.path]}`;
    const clamp = r.clamped.find((c) => c.field === f.path);
    if (clamp !== undefined) {
      const asked =
        (r.requested as Record<string, Record<string, number>>)[f.group]?.[
          f.key
        ] ?? f.default;
      return `${value} (requested ${asked}, clamped at ${clamp.bound})`;
    }
    const cue = r.overriddenBy[f.path];
    if (cue === undefined) return value;
    return cue.startsWith("rigPlan.")
      ? `${value} (no effect under ${cue})`
      : `${value} (fitted by ${cue})`;
  });
  return `RIGPLAN: ${fields.join(" ")}`;
}

// ── auto_rig_from_layers ──────────────────────────────────────────────────────

/** One role-named PNG layer; role is derived from `fileName ?? basename(path)`. */
export interface AutoRigLayerInput {
  fileName?: string;
  path: string;
}

export interface AutoRigInput {
  layers: AutoRigLayerInput[];
  /** Crops with more pixels than the layers of their roles have
   *  (`cut_layers_from_illustration`'s and `compose_layers_from_parts`'
   *  `detailLayers`): each a PNG exactly 2, 3 or 4 times its layer's own alpha
   *  box, whose pixels go on the atlas in the layer's place. The rig is
   *  measured off the layers alone. */
  detailLayers?: AutoRigLayerInput[];
  /** The model's name; absent, `auto-rigged`. */
  name?: string;
  /** Written as the model's `generator`. The MCP tool passes its own
   *  (`toolGenerator`) and takes only its `models` from its caller; absent,
   *  the model carries none, so the same layers give the same bytes across
   *  releases. */
  generator?: IkiGenerator;
  /** Written as the model's `meta`; absent, the model carries none. */
  meta?: IkiMeta;
  /** Output `.iki` path (relative paths resolve against the process cwd). */
  outputPath?: string;
  /** Palette-quantize the atlas to this many colours (integer, 2..256).
   *  Omitted = lossless. See renderAtlasToDataUri for the size/quality trade.
   *  A `nose` layer, the lip set and the lid creases are left out of the
   *  quantized page, on a second, lossless page of their own, because the
   *  palette rims a soft-shaded nose's feather and a lip's soft shade and
   *  greys a crease's soft line. */
  quantizeColors?: number;
  /** Head-turn cues to fit the rig to, as `measure_turn_reference` reports
   *  them. */
  turnTargets?: AutoRigTurnTargets;
  /** Per-character tuning from the profile's defaults, validated against
   *  `RIG_PLAN_FIELDS` (see @ikijs/editor's `RigPlan`; `describe_rig_plan`
   *  lists the fields). */
  rigPlan?: RigPlan;
  /** Removed in 0.30.0: any value is refused with the field map. */
  style?: unknown;
  /** Displacements added to existing keyform stops of the freshly generated
   *  rig, replayed on every rig of these inputs (see @ikijs/editor's
   *  `RigPatch`). */
  patches?: RigPatch[];
  /** Parts the auto-rigger has no role for (a twin tail, a hairpin), each from
   *  a canvas-sized PNG of its own, put in the model unrigged on `headDeformer`
   *  or `bodyWarp` (see @ikijs/editor's `CustomPart`). Their pixels never reach the role
   *  parse or the measurements the head's width and turn are fitted to. */
  customParts?: AutoRigCustomPartInput[];
  /** Parameters of the caller's own, appended to the model's list for a host
   *  or a spring of `extraPhysics` to drive (see @ikijs/editor's
   *  `ExtraParameter`); a `bakes` target may move the hair and the body on
   *  one. */
  extraParameters?: ExtraParameter[];
  /** Springs of the caller's own, each driving a declared `extraParameters`
   *  parameter, appended to the model's physics after the rig's own (see
   *  @ikijs/editor's `GenerateOptions.extraPhysics`). */
  extraPhysics?: IkiPhysics[];
  /** Expressions of the caller's own, each merged into the rig's of its id or
   *  appended as a new one (see @ikijs/editor's `ExtraExpression`). */
  extraExpressions?: ExtraExpression[];
  /** Motion groups of the caller's own: a group the rig emits is replaced
   *  whole, any other added (see @ikijs/editor's
   *  `GenerateOptions.extraMotions`). */
  extraMotions?: Record<string, IkiMotionClip[]>;
  /** Loop groups of the caller's own, merged as `extraMotions` is (see
   *  @ikijs/editor's `GenerateOptions.extraLoops`). */
  extraLoops?: Record<string, IkiMotionClip[]>;
  /** Lattices that move the custom parts, and on a declared `extraParameters`
   *  parameter the hair and the body, when a parameter does (see
   *  @ikijs/editor's `RigBakes`); needs custom parts or declared parameters.
   *  The written model is landed through the engine and refused (`BAKE ERROR`,
   *  nothing written) when a stop is off by 0.1 px or more. */
  bakes?: RigBakes;
  /** The picture's drawn closed mouth, for a lip set: `line` is @ikijs/editor's
   *  `ClosedMouth.line` (the lip set shuts on it), and `inkPath` an optional
   *  PNG the size of the layers whose pixels over alpha 128 are painted,
   *  opaque, on `lip_upper`'s texels that land on them at rest, once the rig
   *  is built (see ./mouth-ink). */
  closedMouth?: { line: [number, number][]; inkPath?: string };
  /** Eyes an image model drew for an expression, shown instead of the normal
   *  eyes while it plays (see @ikijs/editor's `EyeSet`), each layer a PNG the
   *  size of the role layers. The set's crops go on the atlas under the ids of
   *  the parts that carry them, on the lossless page under `quantizeColors`. */
  eyeSets?: AutoRigEyeSetInput[];
  /** Arms the picture drew away from the body, each given side rigged as one
   *  rigid part turning about its shoulder (see @ikijs/editor's
   *  `DrawnArms`); a side left out rigs as the hanging arm. */
  drawnArms?: DrawnArms;
  /** The sides whose upper arm is hidden where the body covers it (see
   *  @ikijs/editor's `GenerateOptions.armsBehind`). */
  armsBehind?: ("L" | "R")[];
}

/** One `eyeSets` entry: an `EyeSet` whose layers are read off PNG paths. */
export interface AutoRigEyeSetInput {
  expression: string;
  eyes: { L: string; R: string };
  covers?: { L: string; R: string };
}

/** One `customParts` entry: a `CustomPart` whose `layer` is read off `path`
 *  (a PNG the size of the role layers) instead of given. */
export interface AutoRigCustomPartInput extends Omit<CustomPart, "layer"> {
  path: string;
}

/** The turn cues a caller may pass, which is every one but `headHalfWidth`:
 *  the pixels the shift fractions are fractions of are measured off the layers
 *  themselves, not accepted from the caller. */
export type AutoRigTurnTargets = Omit<TurnTargets, "headHalfWidth">;

export type AutoRigResult =
  | {
      ok: true;
      path: string;
      canvas: { width: number; height: number };
      partCount: number;
      /** The atlas's embedded size: its data URI's length, summed over
       *  every page: the nose's and the lip set's under `quantizeColors`, and
       *  the custom parts' page. */
      atlasBytes: number;
      /** The head's half-width at the eye row, measured off the layers.
       *  Absent when the opaque (alpha >= 128) union has no span there — a
       *  layer set painted translucent below that threshold — in which case
       *  the face plate stands in for it, same as a span that measures
       *  narrower than the plate. */
      headHalfWidth?: number;
      /** Whether the measured value was handed to the generator; the
       *  face-half fallback applies otherwise, which is what happens when it
       *  is no wider than the face plate, or absent entirely. */
      headHalfWidthApplied: boolean;
      /** Every role with an opaque pixel in the same eye-row band as
       *  `headHalfWidth`, per side, each with its own rest x there (canvas px)
       *  — present only when `headHalfWidthApplied` is true, since the
       *  fallback path has no measured edge to report at all. Passed to the
       *  generator so it can land each candidate through its OWN motion
       *  (hair_front's silhouette hold, a turn group's grid for the face and
       *  its features, a side lock's own shear, the body's own turn
       *  translate; `hair_back` holds the outline and lands where it rests,
       *  and a role outside that table is refused) and take the outermost
       *  LANDING, not just the outermost REST pixel. */
      headEdges?: {
        left: { role: string; x: number }[];
        right: { role: string; x: number }[];
      };
      /** Each side's iris and the `hair_front` run it would slide under on
       *  the turn, as pixel edges on the row holding that iris's centre, in
       *  model coordinates (`IrisStrand`: canvas x minus half the canvas
       *  width) — measured whenever the layer set has `hair_front`, `iris_L`
       *  and `iris_R`, and passed to the generator as `options.strandEdges`.
       *  A run narrower than half that iris's painted width on the row is
       *  hair detail, not a strand, and is skipped as if clear. A side is
       *  absent only when its iris has no opaque pixel on that row, or when no
       *  run it keeps covers the pixel on that side of the iris's centre or
       *  lies outward of it; the whole field only when neither side has one. */
      strandEdges?: { left?: IrisStrand; right?: IrisStrand };
      /** The nose's dense core, canvas px — its pixels at alpha >= 128, not
       *  grown — the box handed to the generator as the nose layer's
       *  `denseCore` and, there, its turn landmark. Absent without a `nose`
       *  layer, when the nose has no pixel at that threshold (painted wholly
       *  translucent), or when its core is a speck of its crop
       *  (`isSpeckCore`: a lone nostril mark or highlight); the crop stands
       *  in for it in both cases. */
      noseCore?: { x: number; y: number; w: number; h: number };
      /** What the turn solve settled on — the cues the rig reaches, the
       *  targets it had to cut down (`clamped`) and, per side whose far iris
       *  the bangs' run still covers at some far stop, how much of it
       *  (`strandOverlap`) and, per side lock, how it keeps its room on the turn
       *  (`hairSide`, report-only, printed as `HAIRSIDE` lines). Absent for a
       *  layer set with no nose, which solves no turn at all. */
      turn?: TurnSolveReport;
      /** The written model's folds over the engine's pose set, its eyes and
       *  mouth shutting on purpose set apart as `expected`. Report-only: a
       *  fold never refuses the rig. */
      folds: FoldReport;
      /** The written model's physics rigs, each output excited through the
       *  engine's real drivers — a step held at the input's far end and the
       *  procedural idle — and read as ok, frozen or unstable with both
       *  windows' amplitudes. Report-only: it never refuses the rig. */
      physics: PhysicsReport;
      /** What each of `input.patches` moved on this rig, in order — present
       *  whenever `patches` was passed, `[]` included, so a caller can tell
       *  this server from one that drops the field. */
      patches?: PatchReport[];
      /** What the rig built with next to what `input.rigPlan` asked, and the
       *  fields the art's room cut or a `turnTargets` cue fitted instead.
       *  Always present on a rigged model; absent only from a server before
       *  0.30.0. */
      rigPlan: RigPlanReport;
      /** Where each of `input.customParts` landed — present whenever
       *  `customParts` was passed, `[]` included, so a caller can tell this
       *  server from one that drops the field. `box` is the layer's alpha box
       *  in canvas px; `page` is the atlas page, the last one. `gate` is the per-part gate over
       *  the written model (`ok`, the limits, each part's measures); the model is written either way,
       *  a failing one is not to be kept. Absent from a server before 0.34.0. */
      customParts?: {
        parts: CustomPartReport[];
        gate: CustomGateReport;
      };
      /** Present only when `bakes` was passed: one entry per baked part and
       *  parameter, as the engine lands it, custom or role part alike. */
      bakes?: BakeCheck[];
      /** What `input.closedMouth` moved (@ikijs/editor's report, canvas px,
       *  y down) — present whenever `closedMouth` was passed. */
      closedMouth?: ClosedMouthReport;
      /** What each of `input.eyeSets` added (@ikijs/editor's report) — present
       *  whenever `eyeSets` was passed, `[]` included. */
      eyeSets?: EyeSetReport[];
      /** Each side of `input.drawnArms`: its shoulder as given and the declared
       *  range of the parameter the arm turns on, read from the model —
       *  present whenever `drawnArms` was passed, `{}` included. */
      drawnArms?: Partial<Record<"L" | "R", DrawnArmReport>>;
      /** What `closedMouth.inkPath` painted — present whenever it was passed. */
      mouthInk?: MouthInkReport;
    }
  | { ok: false; error: string };

export interface DrawnArmReport {
  shoulder: [number, number];
  parameter: string;
  range: [number, number];
}

export interface CustomPartReport {
  id: string;
  box: { x: number; y: number; w: number; h: number };
  mesh: { vertices: number; triangles: number };
  order: number;
  page: number;
  /** What hides the part, as written on the model; only for a part that
   *  declares it. */
  occlusion?: IkiOcclusion;
}

export type { TurnSolveReport, BakeCheck, CustomGateReport, EyeSetReport };

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Run a fallible input/environment-boundary call, re-tagging any throw as an
 * AutoRigInputError with context so the tool reports it as `{ ok:false }` rather
 * than an unexpected `isError`. Use ONLY around true caller-input / filesystem
 * boundaries — never around internal pipeline math (a throw there is a bug).
 */
function expectInput<T>(label: string, fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    throw new AutoRigInputError(
      `${label}: ${e instanceof Error ? e.message : String(e)}`,
    );
  }
}

/**
 * The roles that keep a lossless atlas page of their own under
 * `quantizeColors`. At 256 colours a soft nose's feather took the hair edge's
 * lavender palette entries and drew a rim around the nose; changing the
 * dither, the effort, the alpha floor or the alpha curve did not fix it. A
 * lossless page for the nose alone did. The lip set's soft
 * lower-lip shade took the same lavender on a picture with lavender hair (a
 * line of it under the mouth at every opening), and a lid crease, a thin line
 * soft along its whole length, was left two or three colours and went from red
 * to grey (Stella's). They share that page: they are small crops, so the page
 * stays small.
 */
const LOSSLESS_PAGE_ROLES: ReadonlySet<string> = new Set([
  "nose",
  ...LIP_ROLES,
  ...LIP_INSIDE_ROLES,
  "crease_L",
  "crease_R",
]);

/** The parts a crop is sampled by: every part of a role the model holds (a
 *  drawn arm has no forearm or elbow), or the one eye-set part whose id the
 *  crop carries. */
const partsOfCrop = (
  id: string,
  eyeSetPartIds: ReadonlySet<string>,
  held: ReadonlySet<string>,
): readonly string[] => {
  if (eyeSetPartIds.has(id)) return [id];
  const parts = partIdsOfRole(id).filter((partId) => held.has(partId));
  if (parts.length === 0) {
    throw new Error(`auto-rig: no part of "${id}" in the model`);
  }
  return parts;
};

/** Each given side of `drawnArms` with the declared range of its parameter. */
function drawnArmReports(
  drawn: DrawnArms,
  model: IkiModel,
): Partial<Record<"L" | "R", DrawnArmReport>> {
  const reports: Partial<Record<"L" | "R", DrawnArmReport>> = {};
  for (const side of ["L", "R"] as const) {
    const arm = drawn[side];
    if (arm === undefined) continue;
    const parameter =
      side === "L" ? StandardParameter.ArmLeft : StandardParameter.ArmRight;
    const declared = model.parameters.find((p) => p.id === parameter)!;
    reports[side] = {
      shoulder: arm.shoulder,
      parameter,
      range: [declared.min, declared.max],
    };
  }
  return reports;
}

/** Pack `crops` onto one atlas page and render it — palette-quantized to
 *  `quantizeColors` when that is set. A page over MAX_ATLAS_SIDE on either side
 *  is refused before rendering, naming its widest (or tallest) crop — after
 *  every shelf attempt up to and including the max side overflowed. */
async function renderAtlasPage(
  crops: AtlasCrop[],
  quantizeColors: number | undefined,
): Promise<{ crops: AtlasCrop[]; layout: AtlasLayout; dataUri: string }> {
  const layout = packAtlas(
    crops.map((c) => ({ id: c.id, width: c.width, height: c.height })),
    undefined,
    MAX_ATLAS_SIDE,
  );
  const over =
    layout.pageWidth > MAX_ATLAS_SIDE
      ? ({ side: "width", crop: "widest" } as const)
      : layout.pageHeight > MAX_ATLAS_SIDE
        ? ({ side: "height", crop: "tallest" } as const)
        : undefined;
  if (over !== undefined) {
    const crop = layout.placements.reduce((a, b) =>
      b[over.side] > a[over.side] ? b : a,
    );
    throw new AutoRigInputError(
      `atlas page ${layout.pageWidth}x${layout.pageHeight} exceeds max side ${MAX_ATLAS_SIDE} (its ${over.crop} crop: "${crop.id}" ${crop.width}x${crop.height})`,
    );
  }
  const dataUri = await renderAtlasToDataUri(crops, layout, quantizeColors);
  return { crops, layout, dataUri };
}

/**
 * Decode role-named PNG file paths, auto-rig a model from them, atlas + embed
 * the textures (Node sharp), validate, and write the renderable `.iki` to disk.
 * Returns the output path + summary stats (the multi-MB model is never inlined).
 *
 * The head turn is fitted to `input.turnTargets`, on what @ikijs/editor's
 * `createLayerSetMeasurer` measures off the decoded layers (the head
 * half-width, `headEdges`, `strandEdges`, the face's `rowHalfWidths`, the
 * face's and hair layers' opaque runs and the nose's dense core, returned as
 * `noseCore`); what the solve settled on comes back in `turn`. Under
 * `quantizeColors` the nose, the lip set, the lid creases and the eye sets are
 * atlased on a second, lossless page, which the palette would otherwise rim or
 * discolour; `atlasBytes` sums every page,
 * the custom page included. The generator replays `input.patches` on the fresh
 * rig before it validates and reports the turn, and what each op moved comes
 * back in `patches`; a refused op writes nothing.
 *
 * Re-host of examples/editor/src/store.ts `importLayerSet` with the three DOM
 * pixel functions swapped for the sharp-backed ./node-images helpers; the pure
 * model math is reused from @ikijs/editor.
 *
 * Error boundary: ONLY AutoRigInputError (caller input / filesystem) → `{ ok:false }`;
 * any other throw (invariant break, programmer bug) propagates to `isError`.
 */
export async function autoRigFromLayers(
  input: AutoRigInput,
): Promise<AutoRigResult> {
  return writeLayerRig(input, "compact");
}

// Internal to the build: the corpus retextures some parts after rigging.
// Those drawings need the full mesh until their final atlas is in place.
export { compactProjection };
export async function writeLayerRig(
  input: AutoRigInput,
  output: "editable" | "compact",
): Promise<AutoRigResult> {
  try {
    if (
      input.name !== undefined &&
      (typeof input.name !== "string" || input.name.trim() === "")
    ) {
      throw new AutoRigInputError("name must be a non-blank string");
    }
    try {
      if (input.generator !== undefined) parseIkiGenerator(input.generator);
      if (input.meta !== undefined) parseIkiMeta(input.meta);
    } catch (e) {
      if (e instanceof IkiFormatError) throw new AutoRigInputError(e.message);
      throw e;
    }
    const layers = input.layers;
    if (!Array.isArray(layers) || layers.length === 0) {
      throw new AutoRigInputError("layers must be a non-empty array");
    }
    // Only the path is read here, by resolveInputPath below; every other field
    // of an entry is the generator's to check, after the layers.
    const customInputs: unknown = input.customParts;
    if (customInputs !== undefined && !Array.isArray(customInputs)) {
      throw new AutoRigInputError("customParts must be an array");
    }
    const customEntries: AutoRigCustomPartInput[] = customInputs ?? [];
    customEntries.forEach((entry: unknown, i) => {
      const at = `customParts[${i}]`;
      if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
        throw new AutoRigInputError(`${at} must be a plain object`);
      }
    });
    // As for the custom parts: only the paths are read here, the rest of an
    // entry is the generator's to check, once the layers give it their boxes.
    const eyeSetInputs: unknown = input.eyeSets;
    if (eyeSetInputs !== undefined && !Array.isArray(eyeSetInputs)) {
      throw new AutoRigInputError("eyeSets must be an array");
    }
    const eyeSetEntries: AutoRigEyeSetInput[] = eyeSetInputs ?? [];
    const eyeFiles: {
      set: number;
      group: "eyes" | "covers";
      side: "L" | "R";
      at: string;
      path: unknown;
    }[] = [];
    eyeSetEntries.forEach((entry: unknown, i) => {
      const at = `eyeSets[${i}]`;
      if (!isPlainObject(entry)) {
        throw new AutoRigInputError(`${at} must be a plain object`);
      }
      for (const group of ["eyes", "covers"] as const) {
        const files: unknown = entry[group];
        if (files === undefined && group === "covers") continue;
        if (!isPlainObject(files)) {
          throw new AutoRigInputError(`${at}.${group} must be a plain object`);
        }
        for (const side of ["L", "R"] as const) {
          // A covers side left out is the generator's to name, as one-sided.
          if (files[side] === undefined && group === "covers") continue;
          eyeFiles.push({
            set: i,
            group,
            side,
            at: `${at}.${group}.${side}`,
            path: files[side],
          });
        }
      }
    });
    const detailInputs: unknown = input.detailLayers;
    if (detailInputs !== undefined && !Array.isArray(detailInputs)) {
      throw new AutoRigInputError("detailLayers must be an array");
    }
    const detailEntries: AutoRigLayerInput[] = detailInputs ?? [];
    detailEntries.forEach((entry: unknown, i) => {
      if (!isPlainObject(entry)) {
        throw new AutoRigInputError(
          `detailLayers[${i}] must be a plain object`,
        );
      }
    });
    const layerCount =
      layers.length +
      customEntries.length +
      eyeFiles.length +
      detailEntries.length;
    if (layerCount > MAX_LAYERS) {
      throw new AutoRigInputError(
        `too many layers: ${layerCount} > ${MAX_LAYERS}`,
      );
    }

    // Resolve the output path FIRST (fail-fast): reject a bad/escaping/non-.iki
    // target before spending the image-decode budget on a request that can't
    // be written anyway.
    const outPath = resolveOutputPath(
      input.outputPath ?? "auto-rigged-model.iki",
    );
    const quantizeColors = input.quantizeColors;
    if (
      quantizeColors !== undefined &&
      (!Number.isInteger(quantizeColors) ||
        quantizeColors < 2 ||
        quantizeColors > 256)
    ) {
      throw new AutoRigInputError(
        `quantizeColors must be an integer in 2..256, got ${String(quantizeColors)}`,
      );
    }
    // Removed with no alias: undeclared keys are stripped by the schema, so
    // the tool keeps a tombstone for it and refuses here, before decoding.
    if (input.style !== undefined) {
      throw new AutoRigInputError(styleRemovedMessage("style"));
    }
    // Checked before the generator call spreads it: a spread turns null or an
    // array into {}, which would rig on the defaults instead of refusing.
    const turnTargets: unknown = input.turnTargets;
    if (turnTargets !== undefined) {
      if (
        typeof turnTargets !== "object" ||
        turnTargets === null ||
        Array.isArray(turnTargets)
      ) {
        throw new AutoRigInputError("turnTargets must be a plain object");
      }
      // Excluded from AutoRigTurnTargets, but a JS caller can still pass one:
      // the half-width is measured off the layers below, so a caller's own is
      // refused rather than silently dropped.
      if ((turnTargets as TurnTargets).headHalfWidth !== undefined) {
        throw new AutoRigInputError(
          "turnTargets.headHalfWidth is measured off the layers, not accepted as input",
        );
      }
    }
    // Its keys are checked here: the generator is handed `line` alone, so it
    // would name a misspelt key against `line` only.
    const closedMouth: unknown = input.closedMouth;
    if (closedMouth !== undefined) {
      if (
        typeof closedMouth !== "object" ||
        closedMouth === null ||
        Array.isArray(closedMouth)
      ) {
        throw new AutoRigInputError("closedMouth must be a plain object");
      }
      for (const key of Object.keys(closedMouth)) {
        if (key !== "line" && key !== "inkPath") {
          throw new AutoRigInputError(
            `closedMouth.${key} is not one of line, inkPath`,
          );
        }
      }
    }

    // Resolve paths + role-map up front (input boundary; no decode needed).
    // parseLayerRoles throws on unknown/duplicate/missing-required roles.
    const resolvedLayers = layers.map((layer) => {
      const resolved = resolveInputPath(layer.path);
      return { resolved, fileName: layer.fileName ?? path.basename(resolved) };
    });
    const detailFiles = detailEntries.map((entry, i) => {
      const resolved = resolveInputPath(entry.path, `detailLayers[${i}].path`);
      return { resolved, fileName: entry.fileName ?? path.basename(resolved) };
    });
    const customPaths = customEntries.map((entry, i) =>
      resolveInputPath(entry.path, `customParts[${i}].path`),
    );
    const eyeFilePaths = eyeFiles.map((f) =>
      resolveInputPath(f.path as string, f.at),
    );
    const inkPath =
      input.closedMouth?.inkPath === undefined
        ? undefined
        : resolveInputPath(input.closedMouth.inkPath, "closedMouth.inkPath");
    const rolePairs = expectInput("role parsing", () =>
      parseLayerRoles(resolvedLayers.map((r) => r.fileName)),
    );
    const roleByFileName = new Map(rolePairs.map((p) => [p.fileName, p.role]));

    // Decode + alpha-bbox + crop SEQUENTIALLY: only ONE full-canvas RGBA buffer
    // is live at a time (a Promise.all over all layers would hold every decoded
    // buffer at once, allowing a multi-GB spike on inputs that each pass
    // MAX_LAYER_DIM). MAX_TOTAL_PIXELS bounds the aggregate work. Canvas size =
    // the first layer's full PNG dims (parity with buildLayerInputs in
    // examples/editor/src/auto-rig-image.ts); all layers must match it.
    let canvasW = 0;
    let canvasH = 0;
    const decoder = new LayerSetDecoder();
    // Measures each layer while its decoded pixels are live, keeping none of
    // them (see createLayerSetMeasurer). Created once the first layer gives the
    // canvas.
    let measurer: LayerSetMeasurer | undefined;
    const crops: AtlasCrop[] = [];
    // The opaque runs of each custom part's anchor layer and of each custom
    // layer, read while they are decoded, for the custom gate.
    const paints = new Map<string, PaintRuns>();
    // Anchor roles, and the roles that hide a custom part: the gate reads the
    // paint of both.
    const anchorRoles = new Set(
      customEntries.flatMap((e) => [e.anchor, ...(e.occlusion?.by ?? [])]),
    );
    for (let i = 0; i < resolvedLayers.length; i++) {
      const { resolved, fileName } = resolvedLayers[i];
      const png = await decoder.decode(resolved, {
        dim: `layer ${resolved}`,
        size: `layer "${fileName}"`,
      });
      if (i === 0) {
        canvasW = png.width;
        canvasH = png.height;
        measurer = createLayerSetMeasurer({ width: canvasW, height: canvasH });
      }

      const role = roleByFileName.get(fileName);
      if (role === undefined) {
        throw new AutoRigInputError(`no role resolved for "${fileName}"`);
      }
      // Created at i === 0 above.
      const layer = measurer!.add({ role, fileName, rgba: png.rgba });
      if (layer === null) {
        throw new AutoRigInputError(
          `role "${role}" file "${fileName}": layer is empty after alpha threshold`,
        );
      }
      const { bbox } = layer;
      if (anchorRoles.has(role)) paints.set(role, paintRuns(png));
      const buffer = await cropToBuffer(png.rgba, png.width, png.height, bbox);
      // png.rgba (full-canvas) is dropped at the next iteration — GC reclaims it
      // before the next decode, so peak memory stays ~one canvas + the crops.
      crops.push({ id: role, buffer, width: bbox.w, height: bbox.h });
    }

    const detailed = new Set<string>();
    for (const [i, { resolved, fileName }] of detailFiles.entries()) {
      const at = `detailLayers[${i}] "${fileName}"`;
      const role = path.basename(fileName, path.extname(fileName));
      const k = crops.findIndex((c) => c.id === role);
      if (k < 0) {
        throw new AutoRigInputError(
          `${at} names no layer of this set (roles: ${crops.map((c) => c.id).join(", ")})`,
        );
      }
      if (detailed.has(role)) {
        throw new AutoRigInputError(`${at}: role "${role}" is given twice`);
      }
      detailed.add(role);
      const { width: w, height: h } = crops[k];
      const { rgba, width, height } = await decodePng(resolved);
      const scale = width / w;
      if (![2, 3, 4].includes(scale) || height !== scale * h) {
        throw new AutoRigInputError(
          `${at} is ${width}x${height}, not 2, 3 or 4 times its layer's own box, ${w}x${h}: it is a crop of another drawing of the layer. Cut the layers again, or leave detailLayers out after changing a layer by hand`,
        );
      }
      const all = { x: 0, y: 0, w: width, h: height };
      const buffer = await cropToBuffer(rgba, width, height, all);
      crops[k] = { id: role, buffer, width, height };
    }

    // The custom layers come after the role layers, on the canvas they gave,
    // and never reach the role parse or the measurer: an unknown name would be
    // refused there, and a tail across the eye row would widen the head the
    // turn is fitted to.
    const customLayers: {
      fileName: string;
      bbox: { x: number; y: number; w: number; h: number };
    }[] = [];
    const customCrops: AtlasCrop[] = [];
    for (let i = 0; i < customEntries.length; i++) {
      const at = `customParts[${i}]`;
      const { id } = customEntries[i];
      const resolved = customPaths[i];
      const png = await decoder.decode(resolved, {
        dim: `${at}.path ${resolved}`,
        size: `${at}.path`,
      });
      const bbox = detectAlphaBbox(png.rgba, png.width, png.height);
      if (bbox === null) {
        throw new AutoRigInputError(
          `${at}.path "${path.basename(resolved)}": layer is empty after alpha threshold`,
        );
      }
      customLayers.push({ fileName: path.basename(resolved), bbox });
      paints.set(id, paintRuns(png));
      customCrops.push({
        id,
        buffer: await cropToBuffer(png.rgba, png.width, png.height, bbox),
        width: bbox.w,
        height: bbox.h,
      });
    }
    // The eye sets' layers, after the custom ones, on the same canvas. Their
    // crops wait for the rig's report, which names the part each belongs to.
    const eyeLayers = new Map<
      string,
      { fileName: string; bbox: { x: number; y: number; w: number; h: number } }
    >();
    const eyeCrops = new Map<string, AtlasCrop>();
    for (let k = 0; k < eyeFiles.length; k++) {
      const { set, group, side, at } = eyeFiles[k];
      const resolved = eyeFilePaths[k];
      const png = await decoder.decode(resolved, {
        dim: `${at} ${resolved}`,
        size: at,
      });
      const bbox = detectAlphaBbox(png.rgba, png.width, png.height);
      if (bbox === null) {
        throw new AutoRigInputError(
          `${at} "${path.basename(resolved)}": layer is empty after alpha threshold`,
        );
      }
      const key = `${set}.${group}.${side}`;
      eyeLayers.set(key, { fileName: path.basename(resolved), bbox });
      eyeCrops.set(key, {
        id: key,
        buffer: await cropToBuffer(png.rgba, png.width, png.height, bbox),
        width: bbox.w,
        height: bbox.h,
      });
    }
    // Decoded before the rig so a wrong-size or empty ink is refused before
    // any rigging; painted after it, on the crop (see ./mouth-ink).
    const ink =
      inkPath === undefined
        ? undefined
        : await decoder.decode(inkPath, {
            dim: `closedMouth.inkPath ${inkPath}`,
            size: "closedMouth.inkPath",
          });
    if (ink !== undefined && inkPixelCount(ink.rgba) === 0) {
      throw new AutoRigInputError(
        `closedMouth.inkPath ${inkPath} has no pixel over alpha 128`,
      );
    }
    // `layers` is non-empty (checked above), so the loop created the measurer.
    const measurement = measurer!.finish();
    const { headHalfWidth, headHalfWidthApplied, turnOptions } = measurement;
    const { headEdges, strandEdges } = turnOptions;

    // The nose layer's own denseCore, for the result — undefined without a
    // `nose` layer, or when the measurer's denseCoreOf found no pixel at
    // ALPHA_OPAQUE or a speck of the crop.
    const noseCore = measurement.layers.find(
      (l) => l.role === "nose",
    )?.denseCore;

    // Internal pipeline — direct calls. By here roles + bboxes are validated, so
    // a throw is an invariant break / bug and must propagate to `isError` —
    // except for the generator's four input errors, each a fact about the
    // request, not a bug: the turn solve, which reads CALLER input, throws
    // TurnTargetError (a field that is not a number, a target this layer set
    // cannot reach); the patch replay, which reads the caller's `patches`,
    // throws PatchError (a malformed op, or one that misses this rig); the rig
    // plan, which reads the caller's `rigPlan`, throws RigPlanError; and
    // art geometry the rig cannot build on (a body's hips with no room under
    // its pivots, an arm too short for its pivots, a lip set whose
    // mouth_inner has no opaque pixel) throws LayerGeometryError. The custom
    // parts, the bakes, `closedMouth.line`, the arm inputs and the extra
    // expressions, motions and loops are caller input too.
    let turn: TurnSolveReport | undefined;
    let patches: PatchReport[] | undefined;
    let rigPlan: RigPlanReport | undefined;
    let bakeReports: BakeReport[] | undefined;
    let closedMouthReport: ClosedMouthReport | undefined;
    let eyeSetReports: EyeSetReport[] | undefined;
    let model: IkiModel;
    try {
      // The caller's fields cross as passed (a headHalfWidth was refused
      // above), so the generator refuses a misspelt one; the measured
      // headHalfWidth, when applied, is merged in after them.
      model = generateIkiFromLayerSet(
        measurement.layers,
        { width: canvasW, height: canvasH },
        {
          turnTargets: {
            ...input.turnTargets,
            ...turnOptions.turnTargets,
          },
          onTurnSolved: (report) => {
            turn = report;
          },
          ...(input.rigPlan === undefined ? {} : { rigPlan: input.rigPlan }),
          onRigPlanResolved: (report) => {
            rigPlan = report;
          },
          ...(input.patches === undefined
            ? {}
            : {
                patches: input.patches,
                onPatchesApplied: (reports: PatchReport[]) => {
                  patches = reports;
                },
              }),
          ...(headEdges === undefined ? {} : { headEdges }),
          ...(strandEdges === undefined ? {} : { strandEdges }),
          ...(input.customParts === undefined
            ? {}
            : {
                customParts: customEntries.map(
                  ({ path: _path, ...rest }, i) => ({
                    ...rest,
                    layer: customLayers[i],
                  }),
                ),
              }),
          ...(input.extraParameters === undefined
            ? {}
            : { extraParameters: input.extraParameters }),
          ...(input.extraPhysics === undefined
            ? {}
            : { extraPhysics: input.extraPhysics }),
          ...(input.extraExpressions === undefined
            ? {}
            : { extraExpressions: input.extraExpressions }),
          ...(input.extraMotions === undefined
            ? {}
            : { extraMotions: input.extraMotions }),
          ...(input.extraLoops === undefined
            ? {}
            : { extraLoops: input.extraLoops }),
          ...(input.bakes === undefined
            ? {}
            : {
                bakes: input.bakes,
                onBakesApplied: (reports: BakeReport[]) => {
                  bakeReports = reports;
                },
              }),
          ...(input.eyeSets === undefined
            ? {}
            : {
                eyeSets: eyeSetEntries.map((entry, i) => {
                  const layersOf = (group: "eyes" | "covers") => ({
                    ...entry[group],
                    L: eyeLayers.get(`${i}.${group}.L`),
                    R: eyeLayers.get(`${i}.${group}.R`),
                  });
                  return {
                    ...entry,
                    eyes: layersOf("eyes"),
                    ...(entry.covers === undefined
                      ? {}
                      : { covers: layersOf("covers") }),
                  };
                }) as unknown as EyeSet[],
                onEyeSetsApplied: (reports: EyeSetReport[]) => {
                  eyeSetReports = reports;
                },
              }),
          ...(input.drawnArms === undefined
            ? {}
            : { drawnArms: input.drawnArms }),
          ...(input.armsBehind === undefined
            ? {}
            : { armsBehind: input.armsBehind }),
          ...(input.closedMouth === undefined
            ? {}
            : {
                closedMouth: { line: input.closedMouth.line },
                onClosedMouthApplied: (report: ClosedMouthReport) => {
                  closedMouthReport = report;
                },
              }),
        },
      );
    } catch (e) {
      if (
        !(
          e instanceof TurnTargetError ||
          e instanceof LayerGeometryError ||
          e instanceof PatchError ||
          e instanceof RigPlanError ||
          e instanceof CustomPartError ||
          e instanceof BakeError ||
          e instanceof ClosedMouthError ||
          e instanceof DrawnArmError ||
          e instanceof EyeSetError ||
          e instanceof ExtraParameterError ||
          e instanceof ExtraPhysicsError ||
          e instanceof ExtraAnimationError
        )
      ) {
        throw e;
      }
      throw new AutoRigInputError(e.message);
    }
    const doc = new EditorDocument(model);
    const heldPartIds = new Set(model.parts.map((p) => p.id));

    // After the rig, so its geometry was read off the unpainted layer.
    let mouthInk: MouthInkReport | undefined;
    if (ink !== undefined) {
      const at = crops.findIndex((c) => c.id === "lip_upper");
      const painted = await paintMouthInk(
        crops[at],
        measurement.layers.find((l) => l.role === "lip_upper")!.bbox,
        ink,
        new Map(measurement.layers.map((l) => [l.role, l])),
        { line: input.closedMouth!.line },
      );
      crops[at] = painted.crop;
      mouthInk = painted.report;
    }

    // Each eye-set layer is atlased under the id of the part that carries it,
    // in the order the report lists a set's parts (eyes L, R, covers L, R).
    const eyeSetPartIds = new Set<string>();
    (eyeSetReports ?? []).forEach((report, i) => {
      const keys = [
        `${i}.eyes.L`,
        `${i}.eyes.R`,
        `${i}.covers.L`,
        `${i}.covers.R`,
      ];
      report.parts.forEach((id, j) => {
        eyeSetPartIds.add(id);
        crops.push({ ...eyeCrops.get(keys[j])!, id });
      });
    });

    // Under quantizeColors LOSSLESS_PAGE_ROLES and the eye sets are page 1,
    // lossless, and page 0 every other crop; otherwise one page.
    const losslessCrops =
      quantizeColors === undefined
        ? []
        : crops.filter(
            (c) => LOSSLESS_PAGE_ROLES.has(c.id) || eyeSetPartIds.has(c.id),
          );
    const pages =
      losslessCrops.length === 0
        ? [await renderAtlasPage(crops, quantizeColors)]
        : [
            await renderAtlasPage(
              crops.filter((c) => !losslessCrops.includes(c)),
              quantizeColors,
            ),
            await renderAtlasPage(losslessCrops, undefined),
          ];
    // The custom parts' page is the last, quantized on a palette of its own,
    // so adding one leaves the bytes of the pages above untouched.
    const customPage =
      customCrops.length === 0
        ? undefined
        : await renderAtlasPage(customCrops, quantizeColors);
    const allPages = customPage === undefined ? pages : [...pages, customPage];
    const atlasBytes = allPages.reduce((sum, p) => sum + p.dataUri.length, 0);
    if (atlasBytes > MAX_OUTPUT_BYTES) {
      throw new AutoRigInputError(
        `atlas data URI ${atlasBytes} bytes exceeds ${MAX_OUTPUT_BYTES}`,
      );
    }

    // Each crop's uv is on its own page, normalised to that page's size.
    const partTextureAssignments: AtlasAssignment[] = pages.flatMap(
      ({ crops: pageCrops, layout }) =>
        pageCrops.flatMap((crop) => {
          const placement = layout.placements.find((p) => p.id === crop.id);
          if (placement === undefined) {
            throw new Error(`auto-rig: no atlas placement for "${crop.id}"`);
          }
          const uv = uvRectFor(placement, {
            width: layout.pageWidth,
            height: layout.pageHeight,
          });
          // Every part of a role samples its crop: a forearm shares its arm's.
          return partsOfCrop(crop.id, eyeSetPartIds, heldPartIds).map(
            (partId) => ({
              partId,
              uv,
            }),
          );
        }),
    );

    if (customPage !== undefined) {
      partTextureAssignments.push(
        ...customPage.crops.map((crop) => {
          const placement = customPage.layout.placements.find(
            (p) => p.id === crop.id,
          )!;
          return {
            partId: crop.id,
            uv: uvRectFor(placement, {
              width: customPage.layout.pageWidth,
              height: customPage.layout.pageHeight,
            }),
          };
        }),
      );
    }

    // applyAtlas takes a single page: it sets every part's index to 0 and
    // remaps each mesh's uvs into its rect, which for page 1's parts is
    // already in that page's space — so they only need their index, set on a
    // clone because getModel() hands back the document's live model, read-only.
    doc.applyAtlas({
      textures: [{ source: pages[0].dataUri }],
      partTextureAssignments,
    });
    let patched = doc.getModel();
    // Custom parts without bakes: the rig their bakes are measured on. Keep
    // its gaps between strands, where a bake lattice has points too.
    const measuring = customEntries.length > 0 && input.bakes === undefined;
    const compact =
      output === "compact" && !measuring && rigPlan!.effective["nod.angle"] > 0;
    if (losslessCrops.length > 0 || customPage !== undefined || compact) {
      patched = structuredClone(patched);
      patched.textures = allPages.map((p) => ({ source: p.dataUri }));
      for (const crop of losslessCrops) {
        for (const partId of partsOfCrop(crop.id, eyeSetPartIds, heldPartIds)) {
          patched.parts.find((p) => p.id === partId)!.texture!.index = 1;
        }
      }
      for (const crop of customCrops) {
        patched.parts.find((p) => p.id === crop.id)!.texture!.index =
          pages.length;
      }
    }
    if (compact)
      await compactProjection(patched, customEntries, patches, bakeReports);
    // Validate the patched model before writing — never persist an invalid model.
    const finalModel = parseIkiModel({
      ...patched,
      name: input.name ?? patched.name,
      generator: input.generator,
      meta: input.meta,
    });
    // Landed through the engine before the write: a bake the player does not
    // reproduce is refused, not shipped.
    const bakes =
      bakeReports === undefined
        ? undefined
        : checkBakes(finalModel, bakeReports);

    // Write to a fresh temp file in the verified directory, then atomically
    // rename over the target — see writeFileAtomic for why an existing `.iki`
    // symlink at outPath cannot redirect the write outside the working tree.
    writeFileAtomic(outPath, JSON.stringify(finalModel));

    // Report-only, and after the write so a throw here — an engine bug,
    // surfacing as a tool error, never an input refusal — keeps the rig.
    const folds = checkModelFolds(finalModel);
    const physics = checkPhysics(finalModel);
    // A throw here is an engine or gate bug after the file is on disk: report
    // it as a failed gate, keeping the path, rather than as a tool error.
    let gate: CustomGateReport | undefined;
    if (input.customParts !== undefined) {
      try {
        gate = checkCustomGate(
          finalModel,
          customEntries.map(({ id, anchor, tie, rigid, occlusion }) => ({
            id,
            anchor,
            tie,
            ...(rigid === undefined ? {} : { rigid }),
            ...(occlusion === undefined ? {} : { occludedBy: occlusion.by }),
          })),
          paints,
        );
      } catch (e) {
        gate = failedCustomGate(finalModel, e);
      }
    }

    return {
      ok: true,
      path: outPath,
      canvas: { width: canvasW, height: canvasH },
      partCount: finalModel.parts.length,
      atlasBytes,
      ...(headHalfWidth === undefined ? {} : { headHalfWidth }),
      headHalfWidthApplied,
      ...(headEdges === undefined ? {} : { headEdges }),
      ...(strandEdges === undefined ? {} : { strandEdges }),
      ...(noseCore === undefined ? {} : { noseCore }),
      ...(turn === undefined ? {} : { turn }),
      folds,
      physics,
      ...(patches === undefined ? {} : { patches }),
      rigPlan: rigPlan!,
      ...(input.customParts === undefined
        ? {}
        : {
            customParts: {
              parts: customCrops.map((crop, i): CustomPartReport => {
                const part = finalModel.parts.find((p) => p.id === crop.id)!;
                return {
                  id: crop.id,
                  box: customLayers[i].bbox,
                  mesh: {
                    vertices: part.mesh!.vertices.length / 2,
                    triangles: part.mesh!.indices.length / 3,
                  },
                  order: part.order,
                  page: part.texture!.index,
                  ...(part.occlusion === undefined
                    ? {}
                    : { occlusion: part.occlusion }),
                };
              }),
              gate: gate!,
            },
          }),
      ...(bakes === undefined ? {} : { bakes }),
      ...(closedMouthReport === undefined
        ? {}
        : { closedMouth: closedMouthReport }),
      ...(input.eyeSets === undefined ? {} : { eyeSets: eyeSetReports ?? [] }),
      ...(input.drawnArms === undefined
        ? {}
        : { drawnArms: drawnArmReports(input.drawnArms, finalModel) }),
      ...(mouthInk === undefined ? {} : { mouthInk }),
    };
  } catch (err) {
    if (err instanceof AutoRigInputError)
      return { ok: false, error: err.message };
    throw err;
  }
}
