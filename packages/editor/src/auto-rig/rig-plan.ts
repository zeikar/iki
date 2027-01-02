/**
 * The rig plan: per-character tuning the auto-rig starts from the profile
 * with, validated against one catalog. `RIG_PLAN_FIELDS` is the ONE source of
 * the fields' defaults, ranges, recommended spans, steps and poses —
 * `AUTO-RIG.md`, the MCP tool and the plugin point here.
 */

import { hairSurfaced } from "./fields";
import { PROFILE_VALUES, deriveProfile, type Profile } from "./profile";
import {
  FORE_PRODUCT_MAX,
  checkedKeys,
  checkedNumber,
  type ResolvedTargets,
  type TurnFit,
} from "./solve";

/** Per-character tuning from the profile's defaults, validated against
 *  `RIG_PLAN_FIELDS`; a field not set is the profile's. */
export interface RigPlan {
  turn?: {
    /** The whole turn — plate, features and hair. */
    amount?: number;
    /** Degrees the head turns to at ParamAngleX 30 (default 34, times `amount`), as a
     *  projected rotation of a head measured off the layers. 0 is off: the
     *  profile's parallax. */
    angle?: number;
    /** How far the features lead the plate. */
    featureLead?: number;
    /** How far the eyes foreshorten as the head turns (turn only). */
    eyeForeshorten?: number;
    /** How far the nose leads the plate (turn only — the nod's nose is
     *  untouched). */
    noseLead?: number;
    /** How far the far ear's outer edge follows the face (0: it holds and
     *  the head slides over it; 1: it rides with the face and stays whole). */
    farEar?: number;
  };
  nod?: {
    /** Degrees down at ParamAngleY −30 (default 22, 0.88 of it up at 30),
     *  as the same head's projected rotation; it needs `turn.angle`. 0 is
     *  off: the profile's nod. */
    angle?: number;
  };
  body?: {
    /** Degrees the torso turns to at ParamBodyAngleX 10 (half of it follows
     *  the head at ParamAngleX 30), as a projected rotation of a chest
     *  measured off the layers; it needs a `body` layer. 0 is off: the
     *  profile's slide. */
    angle?: number;
  };
  legs?: {
    /** How far the hips move over the feet as the body turns, leans and
     *  sinks, the legs leaning and the knees bending with them: 1 is our own
     *  poses. It needs a `body` layer whose legs are drawn apart. 0 is off:
     *  the legs stand still. */
    sway?: number;
  };
  hair?: {
    /** The front hair's share of the face's turn, from just above the eyes
     *  down; above that its ride over the back hair's turn eases to `crown`
     *  of itself at the hair's top (with `surface` at 0). */
    follow?: number;
    /** Its outer edge's share, where the front hair draws the head's outline
     *  and no back hair paints behind that edge (never less than the back
     *  hair's own turn: at 0 the outline turns only as the back hair does;
     *  `follow` rides it whole, from just above the eyes down). Where back
     *  hair does, the edge rides further, as far as that back hair stays
     *  behind it through the turn and the nod, up to the front hair's follow
     *  there (over the far eye's rows, as far as that eye's outer corner
     *  goes). On the cap (the rows above the eyes) the edge follows less where
     *  the turn would otherwise carry it further outside its back hair than
     *  the nod alone does; above the eyes its ride over the back hair's turn
     *  also eases to `crown` of itself at the hair's top (with `surface` at
     *  0). */
    outlineFollow?: number;
    /** The share of its ride over the back hair's turn the front hair keeps
     *  at its top row: 1 slides the front hair with the face as one sheet, 0
     *  turns its top row as the back hair does (with `surface` at 0). */
    crown?: number;
    /** How much of the hair above the eyes turns as a dome instead: the
     *  crown's ride follows the front hair's fitted ellipse, and both hair
     *  layers roll about it. 0 is off. */
    surface?: number;
    /** Hair sway amplitude. */
    sway?: number;
  };
  eyes?: {
    /** How far the upper lid comes down, over the eye's height. */
    blink?: number;
  };
}

/** A rig plan a caller passed that is malformed: a non-object, an unknown
 *  group or key, a non-number or a value out of its range. Its message
 *  starts with the field's path (`rigPlan.turn.amount …`). */
export class RigPlanError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RigPlanError";
  }
}

export interface RigPlanField {
  /** `group.key`, as a plan names it. */
  path: string;
  group: string;
  key: string;
  /** `multiplier`: a multiple of the profile's value (1 = the profile).
   *  `absolute`: replaces the profile's value. */
  kind: "multiplier" | "absolute";
  unit: string;
  default: number;
  /** What the rig accepts. */
  range: [number, number];
  /** Where a character's tuning stays: the span that still reads well. */
  recommended: [number, number];
  /** The increment a search starts its comparisons with; not a promise that one step shows on a render. */
  step: number;
  /** Parameter settings where the field shows, as `render_poses` takes them. */
  poses: Record<string, number>[];
  /** The report reading that shows the field's effect, or null. */
  cue: string | null;
  /** The `turnTargets` cue that fits the field when given, or null. */
  fitBy: string | null;
  /** Whether the numbers are planner choices not yet picked by an A/B. */
  provisional: boolean;
  /** The removed `style` knob this field replaced, or null. */
  migratedFrom: string | null;
  what: string;
}

const PROFILE = deriveProfile(PROFILE_VALUES);

const TURN_POSES = [
  { ParamAngleX: -30 },
  { ParamAngleX: 30 },
  { ParamAngleX: 15 },
];

const NOD_POSES = [
  { ParamAngleY: -30 },
  { ParamAngleY: 30 },
  { ParamAngleY: -15 },
];

const BODY_POSES: Record<string, number>[] = [
  { ParamBodyAngleX: -10 },
  { ParamBodyAngleX: 10 },
  { ParamAngleX: 30 },
];

const LEG_POSES: Record<string, number>[] = [
  { ParamBodyAngleZ: -10 },
  { ParamBodyAngleZ: 10 },
  { ParamBodyAngleX: 10 },
  { ParamBodyAngleY: -10 },
];

export const RIG_PLAN_FIELDS: readonly RigPlanField[] = [
  {
    path: "turn.amount",
    group: "turn",
    key: "amount",
    kind: "multiplier",
    unit: "× the profile's turn",
    default: 1,
    range: [0, 3],
    recommended: [0.7, 1.3],
    step: 0.1,
    poses: TURN_POSES,
    cue: "turn.achieved.eyeShift",
    fitBy: "turnTargets.eyeShift",
    provisional: false,
    migratedFrom: "turn",
    what: "the whole head turn — plate, features, hair and the eyes' foreshortening",
  },
  {
    path: "turn.angle",
    group: "turn",
    key: "angle",
    kind: "absolute",
    unit: "degrees at ParamAngleX 30",
    default: 34,
    range: [0, 45],
    recommended: [22, 34],
    step: 4,
    poses: TURN_POSES,
    cue: "turn.achieved.eyeShift",
    fitBy: null,
    provisional: false,
    migratedFrom: null,
    what: "the projected angle of the head measured from the layers. At full turn the head turns to amount × angle, at most 45 degrees. The far side narrows, the near ear comes into view and the crown keeps its outline. Paint and light hair_back in from the outline and keep hair_front edges clean and opaque. hair.follow scales the bangs' travel. Projection takes over hair.outlineFollow, hair.crown and hair.surface. Set 0 for the profile's parallax and nod",
  },
  {
    path: "turn.featureLead",
    group: "turn",
    key: "featureLead",
    kind: "multiplier",
    unit: "× the profile's feature lead",
    default: 1,
    range: [0, 3],
    recommended: [0.6, 1.4],
    step: 0.1,
    poses: TURN_POSES,
    cue: "turn.depths.eye",
    fitBy: null,
    provisional: false,
    migratedFrom: "featureLead",
    what: "how far the features lead the face plate",
  },
  {
    path: "turn.eyeForeshorten",
    group: "turn",
    key: "eyeForeshorten",
    kind: "multiplier",
    unit: "× the profile's eye foreshortening per turn",
    default: 1,
    range: [0, 2],
    recommended: [0.5, 1.5],
    step: 0.25,
    poses: TURN_POSES,
    cue: "turn.achieved.farEyeRatio",
    fitBy: "turnTargets.farEyeRatio",
    provisional: true,
    migratedFrom: null,
    what: "how much the far eye narrows (and the near one widens) as the head turns; amount × eyeForeshorten must stay ≤ 4",
  },
  {
    path: "turn.noseLead",
    group: "turn",
    key: "noseLead",
    kind: "multiplier",
    unit: "× the profile's nose lead over the plate",
    default: 1,
    range: [0, 3],
    recommended: [0.5, 1.5],
    step: 0.25,
    poses: TURN_POSES,
    cue: "turn.depths.nose",
    fitBy: "turnTargets.noseShift",
    provisional: true,
    migratedFrom: null,
    what: "how far the nose leads the face plate on the turn — turn only, the nod's nose is untouched",
  },
  {
    path: "turn.farEar",
    group: "turn",
    key: "farEar",
    kind: "absolute",
    unit: "share of the face plate's slide",
    default: PROFILE.TURN.earFar,
    range: [0, 1],
    recommended: [0, 0.5],
    step: 0.1,
    poses: TURN_POSES,
    cue: null,
    fitBy: null,
    provisional: false,
    migratedFrom: null,
    what: "how far the far ear's outer edge follows the face on the turn (0: it holds and the head slides over it, about half of a default-sized ear going under the face, all of it under turn.angle; 1: it rides with the face and stays whole)",
  },
  {
    path: "nod.angle",
    group: "nod",
    key: "angle",
    kind: "absolute",
    unit: "degrees down at ParamAngleY -30",
    default: 22,
    range: [0, 30],
    recommended: [15, 25],
    step: 5,
    poses: NOD_POSES,
    cue: null,
    fitBy: null,
    provisional: false,
    migratedFrom: null,
    what: "the projected angle down, with 0.88 of it up. Looking up keeps the drawn taper of the chin and reveals the neck and its shade where the layers supply that paint. A diagonal tips the far side up looking down, slightly down looking up. Read the fold report and the nod poses. Set 0 for the profile's nod. A zero turn.angle also disables projection on the nod",
  },
  {
    path: "hair.follow",
    group: "hair",
    key: "follow",
    kind: "absolute",
    unit: "share of the face's turn",
    default: PROFILE.TURN.hairFollow,
    range: [0, 2],
    recommended: [1, 1.2],
    step: 0.1,
    poses: TURN_POSES,
    cue: "turn.achieved.silhouetteRatio",
    fitBy: null,
    provisional: false,
    migratedFrom: "hairFollow",
    what: "the bangs' angle over the head's in projection, up to 1.2 and at most 45 degrees. In parallax this is the front hair's share of the plate's turn, at least the back hair's 0.3. With hair.surface at 0 the ride eases up to hair.crown of itself at the top",
  },
  {
    path: "hair.outlineFollow",
    group: "hair",
    key: "outlineFollow",
    kind: "absolute",
    unit: "share of the face's turn",
    default: PROFILE.TURN.outlineFollow,
    range: [0, 2],
    recommended: [0, 0],
    step: 0.1,
    poses: TURN_POSES,
    cue: null,
    fitBy: null,
    provisional: false,
    migratedFrom: "outlineFollow",
    what: "with turn.angle at 0, how far the bangs' outer edge follows the plate where it draws the outline. At 0 it follows the back hair. At hair.follow the strands ride with the face, easing toward the crown above the eyes",
  },
  {
    path: "hair.crown",
    group: "hair",
    key: "crown",
    kind: "absolute",
    unit: "share of the front hair's ride over the back hair's turn, at its top row",
    default: PROFILE.TURN.hairCrown,
    range: [0, 1],
    recommended: [0, 0.5],
    step: 0.25,
    poses: TURN_POSES,
    cue: null,
    fitBy: null,
    provisional: false,
    migratedFrom: null,
    what: "with turn.angle and hair.surface at 0, how much of the front hair's travel over the back hair the top row keeps. At 1 the front hair rides as a sheet. At 0 its top turns with the back hair",
  },
  {
    path: "hair.surface",
    group: "hair",
    key: "surface",
    kind: "absolute",
    unit: "share of the crown surface's turn, above the eyes",
    default: 0,
    range: [0, 1],
    recommended: [0, 1],
    step: 0.25,
    poses: TURN_POSES,
    cue: null,
    fitBy: null,
    provisional: false,
    migratedFrom: null,
    what: "with turn.angle at 0, how much the hair above the eyes turns around the measured crown. At 0 hair.crown controls the grade. Without rows to measure the dome this reads clamped at 0. Check folds and turn-and-nod corners",
  },
  {
    path: "hair.sway",
    group: "hair",
    key: "sway",
    kind: "multiplier",
    unit: "× the rig's own swing",
    default: 1,
    range: [0, 5],
    recommended: [0.5, 1.5],
    step: 0.25,
    // A turn's swing of the back hair eases off toward a limit the plan does not
    // move (a nod's goes with the plan), so the values are read where the head's
    // motion puts it, not at its end.
    poses: [
      { ParamHairSwayX: 20 },
      { ParamHairBackSway: 12 },
      { ParamHairBackLift: 12 },
    ],
    cue: "PHYSICS idle displacement",
    fitBy: null,
    provisional: false,
    migratedFrom: "sway",
    what: "how far all of the hair swings behind a turn, a nod and in idle: the back hair, the bangs and the side locks (past the bangs' own sway, a large swing on a turn still eases off toward the same limit)",
  },
  {
    path: "eyes.blink",
    group: "eyes",
    key: "blink",
    kind: "absolute",
    unit: "fraction of the eye's height",
    default: PROFILE.AMPLITUDE.blink,
    range: [0.1, 1],
    recommended: [0.5, 0.7],
    step: 0.05,
    poses: [{ ParamEyeLOpen: 0 }, { ParamEyeROpen: 0 }],
    cue: null,
    fitBy: null,
    provisional: false,
    migratedFrom: "blink",
    what: "how far the upper lid comes down at the eye's ends, over the eye's height (its middle lands lower, along the lower lid)",
  },
  {
    path: "body.angle",
    group: "body",
    key: "angle",
    kind: "absolute",
    unit: "degrees at ParamBodyAngleX 10",
    default: 0,
    range: [0, 15],
    recommended: [8, 12],
    step: 2,
    poses: BODY_POSES,
    cue: null,
    fitBy: null,
    provisional: false,
    migratedFrom: null,
    what: "the angle the torso turns to at ParamBodyAngleX 10, half of which follows the head at ParamAngleX 30, as a rotation of the chest projected onto the picture instead of the profile's slide: what lies down the middle of the chest (a bow, the buttons) travels further than the outline, its far half narrows and its near half opens, the shoulders only draw in, and the turn eases out toward the hips (0: off, the profile's slide). It needs a body layer (reported clamped at 0 without one), and it is held where the far side of a chest narrow for its depth would fold. An arm drawn over the body stays in front, so on the far side the chest slides under it: a hand on the chest, a drawstring beside the sleeve (armsBehind lets the chest cover the arm instead)",
  },
  {
    path: "legs.sway",
    group: "legs",
    key: "sway",
    kind: "absolute",
    unit: "our own poses = 1",
    default: 0,
    range: [0, 1.5],
    recommended: [0.6, 1.2],
    step: 0.2,
    poses: LEG_POSES,
    cue: null,
    fitBy: null,
    provisional: false,
    migratedFrom: null,
    what: "how far the hips move over the planted feet, everything above them riding along and the legs leaning from the ankles: at ParamBodyAngleX they shift the way the body turns (and turn after the chest under body.angle), at ParamBodyAngleZ they shift and tilt against the lean, over one leg while the other's knee comes in, at ParamBodyAngleY -10 they sink and the knees go out; the head's turn and tilt take a share of the first two (0: off, everything under the leg split stands still). It needs a body layer whose legs are drawn apart (reported clamped at 0 without them: a bust, a long dress), a body the picture cuts is held at the cut with its knees straight, and it is held where the body would fold",
  },
];

export interface ResolvedRigPlan {
  turn: {
    amount: number;
    angle: number;
    featureLead: number;
    eyeForeshorten: number;
    noseLead: number;
    farEar: number;
  };
  nod: { angle: number };
  body: { angle: number };
  legs: { sway: number };
  hair: {
    follow: number;
    outlineFollow: number;
    crown: number;
    surface: number;
    sway: number;
  };
  eyes: { blink: number };
  /** The profile, derived once per rig. Its `TURN` reaches `buildTurn` and
   *  its `AMPLITUDE` reaches `buildPart` through here; `fields.ts`,
   *  `drivers.ts`, `body.ts`, `face-mesh.ts` and `types.ts` still read the
   *  module profile (`TURN.earNear`/`mouthTiltDeg`, every `NOD.*`,
   *  `AMPLITUDE.hiddenNeck`, `ROLL_DEG`, `BODY`). */
  profile: Profile;
}

const GROUPS = [...new Set(RIG_PLAN_FIELDS.map((f) => f.group))];
const keysOf = (group: string) =>
  RIG_PLAN_FIELDS.filter((f) => f.group === group).map((f) => f.key);

const span = ([lo, hi]: [number, number]) =>
  lo === hi ? `${lo}` : `${lo}–${hi}`;

/** The plan's fields as the rig reads them: no profile. */
export type RigPlanValues = Omit<ResolvedRigPlan, "profile">;

/** The plan resolved against the catalog: an absent or empty plan is the
 *  catalog's defaults; anything malformed throws `RigPlanError`. The product
 *  rule `amount × eyeForeshorten ≤ 4` is checked on the plan's structure
 *  before any target is read, so it also refuses a plan whose `amount` an
 *  `eyeShift` target would then override. */
export function resolveRigPlanValues(plan: unknown): RigPlanValues {
  checkedKeys("rigPlan", plan, GROUPS, RigPlanError);
  const given = (plan ?? {}) as Record<string, unknown>;
  const out: Record<string, Record<string, number>> = {};
  for (const group of GROUPS) {
    checkedKeys(`rigPlan.${group}`, given[group], keysOf(group), RigPlanError);
    const g = (given[group] ?? {}) as Record<string, unknown>;
    out[group] = {};
    for (const f of RIG_PLAN_FIELDS.filter((x) => x.group === group)) {
      const v = g[f.key];
      out[group][f.key] =
        v === undefined
          ? f.default
          : checkedNumber(
              `rigPlan.${f.path}`,
              v,
              f.range[0],
              f.range[1],
              false,
              RigPlanError,
              ` (recommended ${span(f.recommended)})`,
            );
    }
  }
  const { amount, eyeForeshorten } = out.turn;
  if (amount * eyeForeshorten > FORE_PRODUCT_MAX) {
    throw new RigPlanError(
      `rigPlan.turn.eyeForeshorten ${eyeForeshorten} with turn.amount ${amount}: amount × eyeForeshorten must stay ≤ ${FORE_PRODUCT_MAX} (the fit's foreshortening bound)`,
    );
  }
  return out as unknown as RigPlanValues;
}

/** The plan's fields with the profile derived once for the rig. */
export function resolveRigPlan(plan: unknown): ResolvedRigPlan {
  return {
    ...resolveRigPlanValues(plan),
    profile: deriveProfile(PROFILE_VALUES),
  };
}

/** The message for a caller still passing the removed `style` input: the
 *  field map, built from the catalog. */
export function styleRemovedMessage(where: string): string {
  const map = RIG_PLAN_FIELDS.filter((f) => f.migratedFrom !== null)
    .map((f) => `style.${f.migratedFrom} is rigPlan.${f.path}`)
    .join(", ");
  return `${where} was removed: pass rigPlan — ${map}`;
}

/** What the rig built with, next to what was asked. */
export interface RigPlanReport {
  /** The plan as passed (`{}` for none). */
  requested: RigPlan;
  /** Every catalog path → the value the rig built with. */
  effective: Record<string, number>;
  /** Plan-owned fields the art's room or the plan's own limits cut, with the
   *  value they stopped at. */
  clamped: { field: string; bound: number }[];
  /** Fields something else decided: path → the `turnTargets` cue that fitted
   *  it, or the plan field that leaves it nothing to do. */
  overriddenBy: Record<string, string>;
}

export function rigPlanReport(
  requested: RigPlan,
  plan: ResolvedRigPlan,
  targets: ResolvedTargets,
  fit: TurnFit,
  /** The torso's angle and the legs' sway as rigged: 0 without a body. */
  body: { angle: number; sway: number },
): RigPlanReport {
  const effective: Record<string, number> = {};
  for (const f of RIG_PLAN_FIELDS) {
    effective[f.path] = (
      plan as unknown as Record<string, Record<string, number>>
    )[f.group][f.key];
  }
  const { params } = fit;
  const { projection } = fit.model;
  effective["turn.amount"] = params.turn;
  // The fit and the room clamp rescale `fore` to keep the eyes' own
  // narrowing, so the final `fore` is not the field's value: it is the
  // requested one unless farEyeRatio fitted it.
  if (targets.given.has("farEyeRatio")) {
    const start = targets.given.has("eyeShift") ? 1 : plan.turn.amount;
    if (start !== 0) {
      effective["turn.eyeForeshorten"] =
        projection === undefined
          ? (params.fore * params.turn) / start
          : params.fore;
    }
  }
  if (params.nose === undefined) {
    effective["turn.noseLead"] = params.noseLead ?? 1;
  } else {
    const { TURN } = plan.profile;
    const lead =
      projection === undefined
        ? params.turn *
          params.lead *
          fit.model.frame.hh *
          (TURN.nose - TURN.face)
        : params.lead * (projection.nose - fit.model.face);
    if (lead !== 0) {
      effective["turn.noseLead"] = (params.nose - fit.model.face) / lead;
    }
  }
  const clamped: RigPlanReport["clamped"] = [];
  const overriddenBy: Record<string, string> = {};
  if (projection !== undefined) {
    for (const key of ["outlineFollow", "crown", "surface"] as const)
      if (requested.hair?.[key] !== undefined)
        overriddenBy[`hair.${key}`] = "rigPlan.turn.angle";
    if (projection.follow < plan.hair.follow) {
      effective["hair.follow"] = projection.follow;
      clamped.push({ field: "hair.follow", bound: projection.follow });
    }
  }
  // The nod turns the head the turn measured.
  if (projection === undefined && plan.nod.angle > 0) {
    effective["nod.angle"] = 0;
    if (requested.nod?.angle !== undefined)
      clamped.push({ field: "nod.angle", bound: 0 });
  }
  // No body to turn, or a chest too deep for its width to turn as far.
  if (body.angle < plan.body.angle) {
    effective["body.angle"] = body.angle;
    clamped.push({ field: "body.angle", bound: body.angle });
  }
  // No legs drawn apart, or a body their motion would fold.
  if (body.sway < plan.legs.sway) {
    effective["legs.sway"] = body.sway;
    clamped.push({ field: "legs.sway", bound: body.sway });
  }
  // A field with no dome to draw, or no row above the start row, does nothing.
  if (
    projection === undefined &&
    plan.hair.surface > 0 &&
    !hairSurfaced(fit.model)
  ) {
    effective["hair.surface"] = 0;
    clamped.push({ field: "hair.surface", bound: 0 });
  }
  const owned = [
    ["eyeShift", "turn.amount"],
    // The head turns to their product, so the cue leaves neither a say.
    ...(projection === undefined
      ? []
      : ([["eyeShift", "turn.angle"]] as const)),
    ["farEyeRatio", "turn.eyeForeshorten"],
    ["noseShift", "turn.noseLead"],
  ] as const;
  for (const [cue, path] of owned) {
    if (targets.given.has(cue)) {
      overriddenBy[path] = `turnTargets.${cue}`;
    } else if (
      (fit.clamped as string[]).includes(cue) &&
      path !== "turn.angle"
    ) {
      clamped.push({ field: path, bound: effective[path] });
    }
  }
  return { requested, effective, clamped, overriddenBy };
}
