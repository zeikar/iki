// Validation for the animation fields of a model (expressions, motions).
// Kept apart from validate.ts: they share only the declared-parameter set.
import { StandardParameter } from "./parameters";
import {
  DEFAULT_LOOP,
  type IkiExpression,
  type IkiExpressionBlend,
  type IkiExpressionParameter,
  type IkiMotionClip,
  type IkiMotionCurve,
  type IkiMotionInterpolation,
} from "./animations";
import { IkiFormatError, isObject, num, str } from "./validate-primitives";

const EXPRESSION_BLENDS: ReadonlySet<string> = new Set([
  "add",
  "multiply",
  "overwrite",
]);

const INTERPOLATIONS: ReadonlySet<string> = new Set(["linear", "smooth"]);

// A loop takes over only the head and gaze parameters it animates and is
// written after the procedural idle, so a loop curve on these would overwrite
// the blink, breath or ambient sway on every frame.
const IDLE_PROCEDURAL: ReadonlySet<string> = new Set([
  StandardParameter.EyeOpenLeft,
  StandardParameter.EyeOpenRight,
  StandardParameter.Breath,
  StandardParameter.AmbientSway,
]);

// A host (or an LLM) picks an entry by its description, so it needs real text.
function parseDescription(value: unknown, path: string): string {
  const description = str(value, path);
  if (description.trim() === "") {
    throw new IkiFormatError(`${path} must contain a non-whitespace character`);
  }
  return description;
}

function parseFadeSeconds(value: unknown, path: string): number {
  const seconds = num(value, path);
  if (seconds < 0) {
    throw new IkiFormatError(`${path} must be >= 0`);
  }
  return seconds;
}

function parseExpressionParameter(
  value: unknown,
  path: string,
  declaredIds: ReadonlySet<string>,
): IkiExpressionParameter {
  if (!isObject(value)) {
    throw new IkiFormatError(`${path} must be an object`);
  }
  const parameter = str(value.parameter, `${path}.parameter`);
  if (!declaredIds.has(parameter)) {
    throw new IkiFormatError(
      `${path}.parameter "${parameter}" is not a declared parameter`,
    );
  }
  const result: IkiExpressionParameter = {
    parameter,
    value: num(value.value, `${path}.value`),
  };
  if (value.blend !== undefined) {
    if (
      typeof value.blend !== "string" ||
      !EXPRESSION_BLENDS.has(value.blend)
    ) {
      throw new IkiFormatError(
        `${path}.blend must be one of ${[...EXPRESSION_BLENDS].join(", ")}`,
      );
    }
    result.blend = value.blend as IkiExpressionBlend;
  }
  return result;
}

function parseExpression(
  value: unknown,
  path: string,
  declaredIds: ReadonlySet<string>,
): IkiExpression {
  if (!isObject(value)) {
    throw new IkiFormatError(`${path} must be an object`);
  }
  const expression: IkiExpression = {
    id: str(value.id, `${path}.id`),
    description: parseDescription(value.description, `${path}.description`),
    parameters: [],
  };
  if (value.fadeIn !== undefined) {
    expression.fadeIn = parseFadeSeconds(value.fadeIn, `${path}.fadeIn`);
  }
  if (value.fadeOut !== undefined) {
    expression.fadeOut = parseFadeSeconds(value.fadeOut, `${path}.fadeOut`);
  }
  if (!Array.isArray(value.parameters) || value.parameters.length === 0) {
    throw new IkiFormatError(`${path}.parameters must be a non-empty array`);
  }
  const seen = new Set<string>();
  expression.parameters = value.parameters.map((p, i) => {
    const at = `${path}.parameters[${i}]`;
    const parsed = parseExpressionParameter(p, at, declaredIds);
    if (seen.has(parsed.parameter)) {
      throw new IkiFormatError(
        `${at}.parameter "${parsed.parameter}" duplicates an earlier parameter in this expression`,
      );
    }
    seen.add(parsed.parameter);
    return parsed;
  });
  return expression;
}

/** Parse the model's `expressions` array. */
export function parseExpressions(
  value: unknown,
  declaredIds: ReadonlySet<string>,
): IkiExpression[] {
  if (!Array.isArray(value)) {
    throw new IkiFormatError("expressions must be an array");
  }
  const ids = new Set<string>();
  return value.map((e, i) => {
    const expression = parseExpression(e, `expressions[${i}]`, declaredIds);
    if (ids.has(expression.id)) {
      throw new IkiFormatError(
        `expressions[${i}].id "${expression.id}" duplicates an earlier expression id`,
      );
    }
    ids.add(expression.id);
    return expression;
  });
}

function parseMotionKeys(
  value: unknown,
  path: string,
  duration: number,
): [number, number][] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new IkiFormatError(`${path} must be a non-empty array`);
  }
  let previous = -Infinity;
  return value.map((k, i) => {
    const at = `${path}[${i}]`;
    if (!Array.isArray(k) || k.length !== 2) {
      throw new IkiFormatError(`${at} must be a [t, value] pair`);
    }
    const t = num(k[0], `${at}[0]`);
    const v = num(k[1], `${at}[1]`);
    if (t < 0 || t > duration) {
      throw new IkiFormatError(`${at}[0] must be within [0, duration]`);
    }
    if (t <= previous) {
      throw new IkiFormatError(
        `${at}[0] must be greater than the previous key's t`,
      );
    }
    previous = t;
    return [t, v];
  });
}

function parseMotionClip(
  value: unknown,
  path: string,
  declaredIds: ReadonlySet<string>,
  loop: boolean,
): IkiMotionClip {
  if (!isObject(value)) {
    throw new IkiFormatError(`${path} must be an object`);
  }
  const description = parseDescription(
    value.description,
    `${path}.description`,
  );
  const duration = num(value.duration, `${path}.duration`);
  if (duration <= 0) {
    throw new IkiFormatError(`${path}.duration must be > 0`);
  }
  const clip: IkiMotionClip = { description, duration, curves: [] };
  // A one-shot clip's fade is bounded by the clip; their sum is not (overlap
  // is valid). A loop's fades time a switch and never fade the clip, so only
  // `>= 0` bounds them.
  for (const field of ["fadeIn", "fadeOut"] as const) {
    if (value[field] === undefined) continue;
    const seconds = parseFadeSeconds(value[field], `${path}.${field}`);
    if (!loop && seconds > duration) {
      throw new IkiFormatError(`${path}.${field} must not exceed duration`);
    }
    clip[field] = seconds;
  }
  if (!Array.isArray(value.curves) || value.curves.length === 0) {
    throw new IkiFormatError(`${path}.curves must be a non-empty array`);
  }
  const seen = new Set<string>();
  clip.curves = value.curves.map((c, i): IkiMotionCurve => {
    const at = `${path}.curves[${i}]`;
    if (!isObject(c)) {
      throw new IkiFormatError(`${at} must be an object`);
    }
    const parameter = str(c.parameter, `${at}.parameter`);
    if (!declaredIds.has(parameter)) {
      throw new IkiFormatError(
        `${at}.parameter "${parameter}" is not a declared parameter`,
      );
    }
    if (loop && IDLE_PROCEDURAL.has(parameter)) {
      throw new IkiFormatError(
        `${at}.parameter "${parameter}" stays procedural: a loop clip may not animate blink, breath or the ambient sway`,
      );
    }
    if (seen.has(parameter)) {
      throw new IkiFormatError(
        `${at}.parameter "${parameter}" duplicates an earlier curve in this clip`,
      );
    }
    seen.add(parameter);
    const curve: IkiMotionCurve = {
      parameter,
      keys: parseMotionKeys(c.keys, `${at}.keys`, duration),
    };
    if (c.interpolation !== undefined) {
      if (
        typeof c.interpolation !== "string" ||
        !INTERPOLATIONS.has(c.interpolation)
      ) {
        throw new IkiFormatError(
          `${at}.interpolation must be one of ${[...INTERPOLATIONS].join(", ")}`,
        );
      }
      curve.interpolation = c.interpolation as IkiMotionInterpolation;
    }
    return curve;
  });
  return clip;
}

const SAME_SET_FIX =
  "every clip of a loop animates the same parameters, so key it at a constant (one key) in the clips that lack it";

// A loop's clips all animate the first clip's parameters.
function checkSameSet(clips: IkiMotionClip[], at: string): void {
  const first = new Set(clips[0].curves.map((c) => c.parameter));
  for (let i = 1; i < clips.length; i++) {
    const own = new Set(clips[i].curves.map((c) => c.parameter));
    for (const id of first) {
      if (!own.has(id)) {
        throw new IkiFormatError(
          `${at}[${i}] does not animate "${id}", which the group's first clip animates: ${SAME_SET_FIX}`,
        );
      }
    }
    for (const id of own) {
      if (!first.has(id)) {
        throw new IkiFormatError(
          `${at}[${i}] animates "${id}", which the group's first clip does not: ${SAME_SET_FIX}`,
        );
      }
    }
  }
}

// One record of clip groups, shared by `motions` and `loops`; `field` names it
// in error paths. Only loops take the procedural ban and the same-set rule.
function parseClipGroups(
  value: unknown,
  declaredIds: ReadonlySet<string>,
  field: "motions" | "loops",
): Record<string, IkiMotionClip[]> {
  if (!isObject(value)) {
    throw new IkiFormatError(`${field} must be an object`);
  }
  const loop = field === "loops";
  // Before any clip parses, so an old model's Idle gets the migration message
  // whatever else is wrong with it.
  if (!loop && Object.hasOwn(value, DEFAULT_LOOP)) {
    throw new IkiFormatError(
      `motions[${JSON.stringify(DEFAULT_LOOP)}] is the loop a model starts on: declare it under loops[${JSON.stringify(DEFAULT_LOOP)}]`,
    );
  }
  // fromEntries defines own keys, so a group named "__proto__" is kept.
  return Object.fromEntries(
    Object.keys(value).map((group) => {
      const at = `${field}[${JSON.stringify(group)}]`;
      if (group === "") {
        throw new IkiFormatError(`${at} group name must be non-empty`);
      }
      const clips = value[group];
      if (!Array.isArray(clips) || clips.length === 0) {
        throw new IkiFormatError(`${at} must be a non-empty array`);
      }
      const parsed = clips.map((c, i) =>
        parseMotionClip(c, `${at}[${i}]`, declaredIds, loop),
      );
      if (loop) checkSameSet(parsed, at);
      return [group, parsed];
    }),
  );
}

/** Parse the model's `motions` record (group name -> clips). */
export function parseMotions(
  value: unknown,
  declaredIds: ReadonlySet<string>,
): Record<string, IkiMotionClip[]> {
  return parseClipGroups(value, declaredIds, "motions");
}

/**
 * Parse the model's `loops` record (group name -> clips). Every clip of a
 * group animates the same parameters as the group's first clip.
 */
export function parseLoops(
  value: unknown,
  declaredIds: ReadonlySet<string>,
): Record<string, IkiMotionClip[]> {
  return parseClipGroups(value, declaredIds, "loops");
}
