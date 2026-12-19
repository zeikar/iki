/**
 * The `extraExpressions`, `extraMotions` and `extraLoops` inputs: checked
 * before any rigging, then merged into the default animations.
 *
 * The format's rules for a term and a clip are not restated here: each input
 * runs through `parseIkiModel` on a minimal model (the rig's declared
 * parameters, no parts), and a refusal at that field's path is rethrown at
 * the input's. Only what the format does not say is checked here: a key it
 * would drop without a word, a parameter physics writes, an eye set's term or curve, a hole in an array,
 * and an expression's id against the rig's.
 */

import {
  IKI_FORMAT_VERSION,
  IkiFormatError,
  parseIkiModel,
  type IkiExpression,
  type IkiModel,
  type IkiMotionClip,
  type IkiParameter,
  type IkiPhysics,
} from "@ikijs/format";
import { checkedKeys } from "./solve";
import { ExtraAnimationError, type ExtraExpression } from "./types";

/** What a caller's animation is checked against. */
export interface AnimationRig {
  canvas: { width: number; height: number };
  /** Every parameter the model declares. */
  parameters: readonly IkiParameter[];
  /** Each physics output, and the spring that writes it. */
  physicsWriters: ReadonlyMap<string, string>;
  /** The parameters this call's eye sets declare. */
  eyeSetParameters: ReadonlySet<string>;
}

const ENTRY_KEYS = ["id", "description", "parameters"] as const;
const TERM_KEYS = ["parameter", "value", "blend"] as const;
const CLIP_KEYS = [
  "description",
  "duration",
  "fadeIn",
  "fadeOut",
  "curves",
] as const;
const CURVE_KEYS = ["parameter", "keys", "interpolation"] as const;

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** The rig's springs and `extraPhysics`, by the parameter each writes. */
export function physicsWriters(
  rigSprings: readonly IkiPhysics[],
  extraPhysics: readonly IkiPhysics[],
): Map<string, string> {
  return new Map([
    ...rigSprings.map(
      (r) => [r.output.parameter, `the rig's spring "${r.id}"`] as const,
    ),
    ...extraPhysics.map(
      (r, j) => [r.output.parameter, `extraPhysics[${j}]`] as const,
    ),
  ]);
}

/** `value` as the model's `field`, through the format; a refusal starting at
 *  `from` is rethrown starting at `to`. */
function formatPass(
  rig: AnimationRig,
  field: "expressions" | "motions" | "loops",
  value: unknown,
  from: string,
  to: string,
): IkiModel {
  try {
    return parseIkiModel({
      version: IKI_FORMAT_VERSION,
      name: "extra-animations",
      canvas: rig.canvas,
      parameters: rig.parameters,
      parts: [],
      [field]: value,
    });
  } catch (e) {
    if (!(e instanceof IkiFormatError) || !e.message.startsWith(from)) throw e;
    let message = to + e.message.slice(from.length);
    // The Idle refusal names where it belongs: the caller's loops.
    if (field === "motions") {
      message = message.replace(
        /^(extraMotions\["Idle"\] is the loop .*: declare it under) loops\[/,
        "$1 extraLoops[",
      );
    }
    throw new ExtraAnimationError(message);
  }
}

/** Refuses a hole in `list` (when it is an array): the format's `.map()` skips
 *  it and serializing turns it into `null`, so the model would not reload. */
function noHoles(list: unknown, at: string): void {
  if (!Array.isArray(list)) return;
  for (let i = 0; i < list.length; i++) {
    if (!(i in list)) {
      throw new ExtraAnimationError(
        `${at}[${i}] is missing (a hole in the array)`,
      );
    }
  }
}

/** A parameter a term or a curve may not name: physics writes it after every
 *  expression and clip, so the value would never show. */
function checkWritten(at: string, parameter: string, rig: AnimationRig): void {
  const writer = rig.physicsWriters.get(parameter);
  if (writer !== undefined) {
    throw new ExtraAnimationError(
      `${at}.parameter "${parameter}" is the output of ${writer}: physics writes it after every expression and clip, so this value would never show`,
    );
  }
}

/**
 * A caller's `extraExpressions`, checked against the expressions the rig
 * emits for this model (`emitted`). Returns each entry with the format's
 * terms, `description` only where given.
 */
export function checkExtraExpressions(
  list: unknown,
  emitted: readonly IkiExpression[],
  rig: AnimationRig,
): ExtraExpression[] {
  if (!Array.isArray(list)) {
    throw new ExtraAnimationError(
      `extraExpressions must be an array, got ${JSON.stringify(list)}`,
    );
  }
  const ids = new Set<unknown>();
  // Array.from, not map: a hole in a sparse list reaches the object check.
  return Array.from(list, (entry: unknown, i): ExtraExpression => {
    const at = `extraExpressions[${i}]`;
    if (!isObject(entry)) {
      throw new ExtraAnimationError(`${at} must be a plain object`);
    }
    checkedKeys(at, entry, ENTRY_KEYS, ExtraAnimationError);
    const { id, description } = entry;
    if (ids.has(id)) {
      throw new ExtraAnimationError(
        `${at}.id ${JSON.stringify(id)} repeats an earlier entry`,
      );
    }
    ids.add(id);
    const own = emitted.find((e) => e.id === id);
    // A non-string id is the format's to refuse, before any description.
    if (
      typeof id === "string" &&
      own === undefined &&
      description === undefined
    ) {
      throw new ExtraAnimationError(
        `${at}.description is required: "${id}" is not an expression the rig emits for this model, so the entry is a new expression (the rig emits ${emitted.map((e) => e.id).join(", ")})`,
      );
    }
    noHoles(entry.parameters, `${at}.parameters`);
    const parsed = formatPass(
      rig,
      "expressions",
      [
        {
          id,
          description:
            description === undefined ? own?.description : description,
          parameters: entry.parameters,
        },
      ],
      "expressions[0]",
      at,
    ).expressions![0];
    (entry.parameters as unknown[]).forEach((term, k) => {
      const where = `${at}.parameters[${k}]`;
      checkedKeys(where, term, TERM_KEYS, ExtraAnimationError);
      const { parameter } = parsed.parameters[k];
      checkWritten(where, parameter, rig);
      if (rig.eyeSetParameters.has(parameter)) {
        throw new ExtraAnimationError(
          `${where}.parameter "${parameter}" is an eye set's parameter: the rig writes that term, so name the expression in eyeSets`,
        );
      }
    });
    return {
      id: parsed.id,
      ...(description !== undefined ? { description: parsed.description } : {}),
      parameters: parsed.parameters,
    };
  });
}

/**
 * A caller's `extraMotions` or `extraLoops` (`field`), through the format as
 * the model's `motions` or `loops`, which refuses `Idle` among motions before
 * any clip. Returns the format's groups.
 */
export function checkExtraClips(
  field: "extraMotions" | "extraLoops",
  value: unknown,
  rig: AnimationRig,
): Record<string, IkiMotionClip[]> {
  const own = field === "extraMotions" ? "motions" : "loops";
  if (isObject(value)) {
    for (const group of Object.keys(value)) {
      const gAt = `${field}[${JSON.stringify(group)}]`;
      const clips = value[group];
      noHoles(clips, gAt);
      if (!Array.isArray(clips)) continue;
      clips.forEach((clip, k) => {
        if (!isObject(clip)) return;
        noHoles(clip.curves, `${gAt}[${k}].curves`);
        if (!Array.isArray(clip.curves)) return;
        clip.curves.forEach((curve, c) => {
          if (isObject(curve)) {
            noHoles(curve.keys, `${gAt}[${k}].curves[${c}].keys`);
          }
        });
      });
    }
  }
  const parsed = formatPass(rig, own, value, own, field)[own]!;
  const groups = value as Record<string, unknown[]>;
  for (const group of Object.keys(groups)) {
    groups[group].forEach((clip, k) => {
      const at = `${field}[${JSON.stringify(group)}][${k}]`;
      checkedKeys(at, clip, CLIP_KEYS, ExtraAnimationError);
      (clip as { curves: unknown[] }).curves.forEach((curve, c) => {
        const where = `${at}.curves[${c}]`;
        checkedKeys(where, curve, CURVE_KEYS, ExtraAnimationError);
        const parameter = parsed[group][k].curves[c].parameter;
        checkWritten(where, parameter, rig);
        if (rig.eyeSetParameters.has(parameter)) {
          throw new ExtraAnimationError(
            `${where}.parameter "${parameter}" is an eye set's parameter: the rig writes it, and a clip that holds it would keep a second pair of eyes drawn, so name the expression in eyeSets`,
          );
        }
      });
    });
  }
  return parsed;
}

/**
 * The rig's expressions with the caller's merged in: an id the rig emits takes
 * the entry's terms (one on a parameter it has replaces that term in place,
 * any other is appended) and its description if given; any other id is
 * appended, in list order.
 */
export function mergeExpressions(
  emitted: readonly IkiExpression[],
  extra: readonly ExtraExpression[],
): IkiExpression[] {
  const merged = emitted.map((e): IkiExpression => {
    const x = extra.find((x) => x.id === e.id);
    if (x === undefined) return e;
    const has = new Set(e.parameters.map((t) => t.parameter));
    return {
      ...e,
      ...(x.description !== undefined ? { description: x.description } : {}),
      parameters: [
        ...e.parameters.map(
          (t) => x.parameters.find((u) => u.parameter === t.parameter) ?? t,
        ),
        ...x.parameters.filter((u) => !has.has(u.parameter)),
      ],
    };
  });
  const added = extra
    .filter((x) => !emitted.some((e) => e.id === x.id))
    // A new entry carries a description: `checkExtraExpressions` refused one without.
    .map((x) => ({ ...x, description: x.description! }));
  return [...merged, ...added];
}

/**
 * The rig's clip groups with the caller's: a group the rig emits is replaced
 * whole in its slot, any other added after. Built with own keys
 * (`Object.fromEntries`), so a `__proto__` group survives as the format keeps
 * it; the record enumerates in JavaScript's own-key order, an integer-like
 * name (`"1"`) first.
 */
export function mergeClipGroups(
  rig: Record<string, IkiMotionClip[]>,
  extra: Record<string, IkiMotionClip[]>,
): Record<string, IkiMotionClip[]> {
  return Object.fromEntries([
    ...Object.keys(rig).map(
      (g) => [g, Object.hasOwn(extra, g) ? extra[g] : rig[g]] as const,
    ),
    ...Object.keys(extra)
      .filter((g) => !Object.hasOwn(rig, g))
      .map((g) => [g, extra[g]] as const),
  ]);
}
