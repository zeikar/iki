/**
 * The roles a layer set may carry, in draw order (back to front), and the
 * file-name → role parse every host runs before measuring.
 */

import { StandardParameter as P } from "@ikijs/format";
import type { LayerInput } from "./types";

/** Which turn family a role rides: each family is baked on its own grid. */
export type Family =
  | "face"
  | "ear"
  | "eye_L"
  | "eye_R"
  | "brow_L"
  | "brow_R"
  | "nose"
  | "mouth"
  | "hair_front"
  | "hair_side"
  | "hair_back"
  | "body"
  | "arm"
  | "forearm_bent"
  | "forearm_pose";

export interface RoleSpec {
  role: string;
  family: Family;
  required?: true;
  /** The part ids the role's layer becomes, back to front; absent, the
   *  role's own id. */
  parts?: readonly string[];
}

/** The lip set's roles, back to front (`mouth.ts`). */
export const LIP_ROLES = ["mouth_inner", "lip_lower", "lip_upper"] as const;
export type LipRole = (typeof LIP_ROLES)[number];

export const isLipRole = (role: string): role is LipRole =>
  (LIP_ROLES as readonly string[]).includes(role);

/** The lip set's optional inside parts, back to front: cut from the interior
 *  and clipped to `mouth_inner` (`mouth.ts`). */
export const LIP_INSIDE_ROLES = ["mouth_tongue", "mouth_teeth"] as const;
export type LipInsideRole = (typeof LIP_INSIDE_ROLES)[number];

export const isLipInsideRole = (role: string): role is LipInsideRole =>
  (LIP_INSIDE_ROLES as readonly string[]).includes(role);

/**
 * The parts the auto-rig flattens on purpose, each with the parameter that
 * shuts it at 0: an eye's sclera, lower lid and drawn upper lash as ITS OWN
 * lid closes (the shut lashes are what show then), and the lip set with its
 * tongue and teeth as the mouth shuts. A fold check exempts
 * these closures (the lip set's at every opening: a mouth's cells flatten as
 * it closes, purses or hides its teeth); a patch may not land on them.
 */
export const SHUT_BY: ReadonlyMap<string, string> = new Map([
  ["eye_L", P.EyeOpenLeft],
  ["lash_lower_L", P.EyeOpenLeft],
  ["lash_L", P.EyeOpenLeft],
  ["eye_R", P.EyeOpenRight],
  ["lash_lower_R", P.EyeOpenRight],
  ["lash_R", P.EyeOpenRight],
  ...[...LIP_ROLES, ...LIP_INSIDE_ROLES].map((id): [string, string] => [
    id,
    P.MouthOpen,
  ]),
]);

/**
 * The forearms a raise flattens on purpose (`forearm-pose.ts`), each with its
 * switch and the end of it, 0 or 1, where the part is as drawn. Off that end
 * it is shortened toward the elbow, then gone. Only a model with the pose
 * forearm declares the switch.
 */
export const RAISED_BY: ReadonlyMap<
  string,
  { parameter: string; drawnAt: 0 | 1 }
> = new Map([
  ["forearm_L", { parameter: P.ArmPoseLeft, drawnAt: 0 }],
  ["forearm_R", { parameter: P.ArmPoseRight, drawnAt: 0 }],
  ["forearm_bent_L", { parameter: P.ArmPoseLeft, drawnAt: 0 }],
  ["forearm_bent_R", { parameter: P.ArmPoseRight, drawnAt: 0 }],
  ["forearm_pose_L", { parameter: P.ArmPoseLeft, drawnAt: 1 }],
  ["forearm_pose_R", { parameter: P.ArmPoseRight, drawnAt: 1 }],
]);

/** The elbow's value, degrees, past which a bent forearm takes the hanging
 *  one's place (`forearm-bent.ts`), and how much further it takes: no slider
 *  or motion rests inside it. Idle motion and a relaxed bend stay under
 *  `BENT_FROM`, a hand on the hip is well past it. Our own values. */
export const BENT_FROM = 30;
export const BENT_STEP = 0.01;

/** The forearms the elbow swaps, each with its elbow's parameter and the side
 *  of `BENT_FROM` it shows on. Only on a model with that side's bent forearm. */
export const BENT_BY: ReadonlyMap<
  string,
  { parameter: string; shows: "below" | "above"; bent: string }
> = new Map([
  [
    "forearm_L",
    { parameter: P.ElbowLeft, shows: "below", bent: "forearm_bent_L" },
  ],
  [
    "forearm_R",
    { parameter: P.ElbowRight, shows: "below", bent: "forearm_bent_R" },
  ],
  [
    "forearm_bent_L",
    { parameter: P.ElbowLeft, shows: "above", bent: "forearm_bent_L" },
  ],
  [
    "forearm_bent_R",
    { parameter: P.ElbowRight, shows: "above", bent: "forearm_bent_R" },
  ],
]);

/** Whether the elbow at `value` hides the part `id` behind its other drawing
 *  (`BENT_BY`), on a model whose part ids `has` tells. */
export function bentAway(
  id: string,
  value: (parameter: string) => number,
  has: (id: string) => boolean,
): boolean {
  const swap = BENT_BY.get(id);
  if (swap === undefined || !has(swap.bent)) return false;
  return value(swap.parameter) > BENT_FROM === (swap.shows === "below");
}

/** Back to front. `@ikijs/mcp`'s composer draws in the same order. */
export const ROLE_TABLE: readonly RoleSpec[] = [
  { role: "hair_back", family: "hair_back" },
  { role: "body", family: "body" },
  // Under its upper arm, as the hanging forearm it takes turns with is.
  { role: "forearm_bent_L", family: "forearm_bent" },
  { role: "arm_L", family: "arm", parts: ["elbow_L", "forearm_L", "arm_L"] },
  { role: "forearm_bent_R", family: "forearm_bent" },
  { role: "arm_R", family: "arm", parts: ["elbow_R", "forearm_R", "arm_R"] },
  // The ears drawn apart from the face, which hides their roots.
  { role: "ear_L", family: "ear" },
  { role: "ear_R", family: "ear" },
  { role: "face", family: "face", required: true },
  { role: "blush_L", family: "face" },
  { role: "blush_R", family: "face" },
  { role: "nose", family: "nose" },
  { role: "mouth", family: "mouth" },
  { role: "mouth_open", family: "mouth" },
  // The lip set, back to front: the interior, the tongue and the teeth clipped
  // to it, the lower lip's skin, the upper lip and its line over both. It
  // folds open instead of crossfading (`mouth.ts`), so it stands in for
  // `mouth`, never beside it.
  { role: "mouth_inner", family: "mouth" },
  { role: "mouth_tongue", family: "mouth" },
  { role: "mouth_teeth", family: "mouth" },
  { role: "lip_lower", family: "mouth" },
  { role: "lip_upper", family: "mouth" },
  // The eyelid's crease, drawn apart from the skin: it goes with the eye and
  // comes down with the upper lash (`creaseFold`). Under the eye, whose lash
  // passes over it.
  { role: "crease_L", family: "eye_L" },
  { role: "crease_R", family: "eye_R" },
  { role: "eye_L", family: "eye_L", required: true },
  { role: "eye_R", family: "eye_R", required: true },
  { role: "iris_L", family: "eye_L" },
  { role: "iris_R", family: "eye_R" },
  { role: "pupil_L", family: "eye_L" },
  { role: "pupil_R", family: "eye_R" },
  { role: "highlight_L", family: "eye_L" },
  { role: "highlight_R", family: "eye_R" },
  { role: "lash_lower_L", family: "eye_L" },
  { role: "lash_lower_R", family: "eye_R" },
  // Each upper lash is three parts on its one crop: the lash as drawn, and
  // over it the two shut lashes that fade in as the eye shuts, the closed
  // lash (`closedLash`) and under EyeSmile the smiling one (`smileLashFold`).
  {
    role: "lash_L",
    family: "eye_L",
    parts: ["lash_L", "lash_closed_L", "lash_smile_L"],
  },
  {
    role: "lash_R",
    family: "eye_R",
    parts: ["lash_R", "lash_closed_R", "lash_smile_R"],
  },
  { role: "brow_L", family: "brow_L" },
  { role: "brow_R", family: "brow_R" },
  // The front side locks: over the brows and lashes, under the bangs, which
  // hide their roots.
  { role: "hair_side_L", family: "hair_side" },
  { role: "hair_side_R", family: "hair_side" },
  { role: "hair_front", family: "hair_front" },
  // Drawn above the face and the hair: a raised hand passes them.
  { role: "forearm_pose_L", family: "forearm_pose" },
  { role: "forearm_pose_R", family: "forearm_pose" },
];

/**
 * Whether every opaque pixel of `layer` lies on `under`'s, by their
 * `rowRuns`. A layer measured without them reads as not: clipped to `under`,
 * a part drawn past it would lose at rest what the artist drew there.
 */
function drawnOn(layer: LayerInput, under: LayerInput): boolean {
  if (layer.rowRuns === undefined || under.rowRuns === undefined) return false;
  return layer.rowRuns.every((runs, k) => {
    const on = under.rowRuns![layer.bbox.y + k - under.bbox.y] ?? [];
    for (let i = 0; i < runs.length; i += 2) {
      let inside = false;
      for (let j = 0; j < on.length; j += 2) {
        if (on[j] <= runs[i] && runs[i + 1] <= on[j + 1]) inside = true;
      }
      if (!inside) return false;
    }
    return true;
  });
}

/**
 * The role a role's part is clipped to, or none: the iris, the pupil and the
 * highlight to their eye white, the lip set's inside parts to its interior,
 * and a brow to the face when it is drawn on it (a brow slides farther on the
 * turn than the face's edge does: past it, it would show over the hair beside
 * the face). `byRole` holds the set's measured layers; a host that reads the
 * picture at rest needs only the face and the brows in it.
 */
export function clipMaskOf(
  role: string,
  byRole: ReadonlyMap<string, LayerInput>,
): string | undefined {
  const gaze = /^(?:iris|pupil|highlight)_([LR])$/.exec(role);
  if (gaze) return `eye_${gaze[1]}`;
  if (isLipInsideRole(role)) return "mouth_inner";
  if (role === "brow_L" || role === "brow_R") {
    const brow = byRole.get(role);
    const face = byRole.get("face");
    return brow && face && drawnOn(brow, face) ? "face" : undefined;
  }
  return undefined;
}

export const REQUIRED_ROLES: readonly string[] = ROLE_TABLE.filter(
  (r) => r.required,
).map((r) => r.role);

const SPEC_BY_ROLE = new Map(ROLE_TABLE.map((r, i) => [r.role, { ...r, i }]));

export function roleSpec(role: string): RoleSpec & { i: number } {
  const spec = SPEC_BY_ROLE.get(role);
  if (spec === undefined) throw new Error(`auto-rig: unknown role "${role}"`);
  return spec;
}

/** The part ids a `role`'s layer can become, back to front: each one the model
 *  holds takes its texture from the layer's crop. A drawn arm (`drawnArms`)
 *  becomes the role's own id alone. Throws on an unknown role. */
export function partIdsOfRole(role: string): readonly string[] {
  return roleSpec(role).parts ?? [role];
}

const ROLE_BY_PART = new Map(
  ROLE_TABLE.flatMap((r) => (r.parts ?? []).map((p) => [p, r.role] as const)),
);

/** The role whose layer a part comes from; an id no role lists as a part is
 *  its own role. */
export function roleOfPart(partId: string): string {
  return ROLE_BY_PART.get(partId) ?? partId;
}

/** Spelling variants seen on real layer sets, after the case and separator
 *  normalisation below. */
const ALIASES: Record<string, string> = {
  eyebrow_L: "brow_L",
  eyebrow_R: "brow_R",
  eye_white_L: "eye_L",
  eye_white_R: "eye_R",
};

/** The role a file name names: without its extension, lower-cased, hyphens
 *  and spaces as underscores, a trailing `_l` / `_r` side upper-cased, then
 *  the aliases ("Eye-L.png" → "eye_L", "eyebrow_R.png" → "brow_R"). A PSD
 *  layer name (no extension) names its role the same way. */
function roleOf(fileName: string): string {
  const role = fileName
    .replace(/\.[^.]+$/, "")
    .toLowerCase()
    .replace(/[-\s]+/g, "_")
    .replace(/_([lr])$/, (_, s: string) => `_${s.toUpperCase()}`);
  return ALIASES[role] ?? role;
}

/** An arm hangs from the body's shoulder (`arms.ts`): throws on an arm role
 *  among `roles` without a `body`. */
export function checkArmsHaveBody(roles: Iterable<string>): void {
  const has = new Set(roles);
  if (has.has("body")) return;
  const arm = ROLE_TABLE.find((r) => r.family === "arm" && has.has(r.role));
  if (arm !== undefined) {
    throw new Error(
      `auto-rig: ${arm.role} needs a body layer (an arm hangs from the body's shoulder)`,
    );
  }
}

/** A side lock's root hides under the bangs (`fields.ts`): throws on a
 *  `hair_side_*` role among `roles` without a `hair_front`. */
export function checkSidesHaveFront(roles: Iterable<string>): void {
  const has = new Set(roles);
  if (has.has("hair_front")) return;
  const side = ROLE_TABLE.find(
    (r) => r.family === "hair_side" && has.has(r.role),
  );
  if (side !== undefined) {
    throw new Error(
      `auto-rig: ${side.role} needs a hair_front layer (a side lock's root hides under the bangs)`,
    );
  }
}

/** The mouth is `mouth` (with an optional `mouth_open`) or the whole lip set
 *  (`mouth.ts`): throws on neither, on part of the set, on both, or on an
 *  inside part without the whole set. */
export function checkMouth(roles: Iterable<string>): void {
  const has = new Set(roles);
  const present = LIP_ROLES.filter((r) => has.has(r));
  const inside = LIP_INSIDE_ROLES.filter((r) => has.has(r));
  if (inside.length > 0 && present.length === 0) {
    throw new Error(
      `auto-rig: ${inside[0]} needs the lip set ${LIP_ROLES.join(", ")} (it is cut from the interior and clipped to it)`,
    );
  }
  if (present.length === 0) {
    if (!has.has("mouth")) {
      throw new Error(
        `auto-rig: missing required role mouth (or the lip set ${LIP_ROLES.join(", ")})`,
      );
    }
    return;
  }
  if (present.length < LIP_ROLES.length) {
    throw new Error(
      `auto-rig: the lip set is partial: missing ${LIP_ROLES.filter((r) => !has.has(r)).join(", ")}`,
    );
  }
  const mixed = ["mouth", "mouth_open"].filter((r) => has.has(r));
  if (mixed.length > 0) {
    throw new Error(
      `auto-rig: the lip set cannot be mixed with ${mixed.join(", ")} (the lip set replaces the mouth drawings; use one or the other)`,
    );
  }
}

/** A pose forearm hangs from its arm's elbow (`forearm-pose.ts`), and a bent
 *  one turns on it (`forearm-bent.ts`): throws on either among `roles` without
 *  its arm. */
export function checkPosesHaveArms(roles: Iterable<string>): void {
  const has = new Set(roles);
  for (const side of ["L", "R"]) {
    if (has.has(`forearm_pose_${side}`) && !has.has(`arm_${side}`)) {
      throw new Error(
        `auto-rig: forearm_pose_${side} needs an arm_${side} layer (a pose forearm hangs from its arm's elbow)`,
      );
    }
    if (has.has(`forearm_bent_${side}`) && !has.has(`arm_${side}`)) {
      throw new Error(
        `auto-rig: forearm_bent_${side} needs an arm_${side} layer (a bent forearm takes the arm's own forearm's place)`,
      );
    }
  }
}

/**
 * Map file names to roles. Throws on an unknown role, a role named twice, a
 * required role (`face`, `eye_L`, `eye_R`) missing, no mouth (`mouth`, or the
 * lip set) or a partial or mixed one, a lip set's inside part without the set,
 * an arm without a body, a pose or bent forearm without its arm, or a side
 * lock without the front hair.
 */
export function parseLayerRoles(
  fileNames: string[],
): { role: string; fileName: string }[] {
  const seen = new Map<string, string>();
  const out: { role: string; fileName: string }[] = [];
  for (const fileName of fileNames) {
    const role = roleOf(fileName);
    if (!SPEC_BY_ROLE.has(role)) {
      throw new Error(
        `auto-rig: "${fileName}" names no known role (expected one of ${ROLE_TABLE.map((r) => r.role).join(", ")})`,
      );
    }
    const prior = seen.get(role);
    if (prior !== undefined) {
      throw new Error(
        `auto-rig: role "${role}" is named twice ("${prior}" and "${fileName}")`,
      );
    }
    seen.set(role, fileName);
    out.push({ role, fileName });
  }
  const missing = REQUIRED_ROLES.filter((r) => !seen.has(r));
  if (missing.length > 0) {
    throw new Error(
      `auto-rig: missing required role${missing.length > 1 ? "s" : ""} ${missing.join(", ")}`,
    );
  }
  checkMouth(seen.keys());
  checkArmsHaveBody(seen.keys());
  checkPosesHaveArms(seen.keys());
  checkSidesHaveFront(seen.keys());
  return out;
}
