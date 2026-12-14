/**
 * The rig-plan ladder: rig a character once per value of ONE catalog field and
 * compare the values. This module holds what the catalog decides — which
 * values to try and which poses to read them at.
 */

import type { IkiModel } from "@ikijs/format";
import type { RigPlanField } from "@ikijs/editor";
import { AutoRigInputError } from "./limits";

/** Fewest values a ladder compares, the current one included. */
export const MIN_LADDER_VALUES = 2;
/** Most values a ladder rigs and renders in one call (the 60 s request). */
export const MAX_LADDER_VALUES = 10;
/** Most values with `sweep: true`: a sweep costs about 4 s more a value. */
export const MAX_LADDER_VALUES_WITH_SWEEP = 4;

// Values and poses are compared and named at this many decimals, so a walked
// 0.6 + 1 * 0.1 is 0.7 and not 0.7000000000000001.
const DECIMALS = 9;
const round = (v: number): number => Number(v.toFixed(DECIMALS));

/**
 * The values a ladder rigs: the field's recommended span walked in catalog
 * steps, or the caller's `values`, plus the `current` value; sorted and
 * without duplicates. A caller's value is kept as passed (a half step is an
 * ordinary value) as long as it lies in the field's range.
 */
export function ladderValues(
  field: RigPlanField,
  current: number,
  values?: readonly number[],
  sweep = false,
): number[] {
  const [lo, hi] = field.range;
  let walked: number[];
  if (values) {
    values.forEach((v, i) => {
      if (typeof v !== "number" || !Number.isFinite(v)) {
        throw new AutoRigInputError(`values[${i}] must be a finite number`);
      }
      if (v < lo || v > hi) {
        throw new AutoRigInputError(
          `values[${i}] ${v} is outside ${field.path}'s range [${lo}, ${hi}]`,
        );
      }
    });
    walked = [...values];
  } else {
    const [from, to] = field.recommended;
    const count = Math.floor((to - from) / field.step + 1e-9) + 1;
    walked = Array.from({ length: count }, (_, i) =>
      round(from + i * field.step),
    );
  }
  walked.push(current);
  walked.sort((a, b) => a - b);
  const out: number[] = [];
  for (const v of walked) {
    if (out.length === 0 || round(v) !== round(out[out.length - 1])) {
      out.push(v);
    }
  }

  if (out.length < MIN_LADDER_VALUES) {
    throw new AutoRigInputError(
      `${field.path} has ${out.length} value to compare, and a ladder needs at least ${MIN_LADDER_VALUES}` +
        (values ? "" : `; its recommended span is one value, so pass values`),
    );
  }
  if (out.length > MAX_LADDER_VALUES) {
    throw new AutoRigInputError(
      `${out.length} values is more than ${MAX_LADDER_VALUES}; pass fewer values`,
    );
  }
  if (sweep && out.length > MAX_LADDER_VALUES_WITH_SWEEP) {
    throw new AutoRigInputError(
      `${out.length} values is more than ${MAX_LADDER_VALUES_WITH_SWEEP} with sweep: true; pass fewer values`,
    );
  }
  return out;
}

export interface LadderPose {
  /** A file-safe name, `<parameter>_<value>`. */
  name: string;
  values: Record<string, number>;
}

/**
 * The poses a ladder reads a field at: the catalog's own, plus, per parameter
 * and side of its default, the pose halfway between the default and the
 * furthest listed value when that is not listed. A parameter the model does
 * not declare is dropped. Ordered by parameter, then by value.
 */
export function ladderPoses(
  field: RigPlanField,
  model: IkiModel,
): LadderPose[] {
  const declared = new Map(model.parameters.map((p) => [p.id, p.default]));
  const listed = new Map<string, number[]>();
  for (const pose of field.poses) {
    for (const [id, v] of Object.entries(pose)) {
      if (!declared.has(id)) continue;
      listed.set(id, [...(listed.get(id) ?? []), v]);
    }
  }

  const poses: LadderPose[] = [];
  for (const [id, vs] of listed) {
    const def = declared.get(id)!;
    const all = new Set(vs.map(round));
    for (const side of [-1, 1]) {
      const onSide = vs.filter((v) => Math.sign(v - def) === side);
      if (onSide.length === 0) continue;
      const furthest = onSide.reduce((a, b) =>
        Math.abs(b - def) > Math.abs(a - def) ? b : a,
      );
      all.add(round((def + furthest) / 2));
    }
    for (const v of [...all].sort((a, b) => a - b)) {
      poses.push({ name: `${id}_${v}`, values: { [id]: v } });
    }
  }
  if (poses.length === 0) {
    throw new AutoRigInputError(
      `the model declares none of the parameters ${field.path} is read at`,
    );
  }
  return poses;
}
