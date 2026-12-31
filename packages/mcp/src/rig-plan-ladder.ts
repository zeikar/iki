/**
 * The rig-plan ladder: rig a character once per value of ONE catalog field and
 * compare the values. This module holds what the catalog decides — which
 * values to try and which poses to read them at.
 */

import fs from "node:fs";
import path from "node:path";
import { IkiFormatError, loadIkiModel, type IkiModel } from "@ikijs/format";
import {
  RIG_PLAN_FIELDS,
  RigPlanError,
  resolveRigPlanValues,
  type RigPlanField,
} from "@ikijs/editor";
import { landParts, type FoldReport } from "@ikijs/engine";
import { AutoRigInputError, resolveOutputDir, writeFileAtomic } from "./limits";
import { NO_BROWSER_MESSAGE, findBrowser } from "./render-browser";
import { renderPoses, type RequestedPose } from "./render-poses";
import { composeSheet, type SheetCell } from "./sheet";
import { prepareSweepDir } from "./sweep";
import {
  autoRigFromLayers,
  type AutoRigInput,
  type AutoRigResult,
} from "./tools";
import {
  landLocated,
  locatePoints,
  restMesh,
  toCanvas,
  type ProbePoint,
  type RestMesh,
} from "./probe";

/** Fewest values a ladder compares, the current one included. */
export const MIN_LADDER_VALUES = 2;
/** Most values a ladder rigs and renders in one call (the 60 s request). */
export const MAX_LADDER_VALUES = 10;
/** Most values with `sweep: true`: a sweep costs about 4 s more a value,
 *  a nod field's 9. */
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
  // The current value stands for its group as passed: a rounded twin of it is
  // the same rig, but the baseline must stay the number the plan holds.
  walked = walked.filter((v) => round(v) !== round(current));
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

// ── what moved ───────────────────────────────────────────────────────────────

/** A part is listed as moved from this largest landed difference, px. */
export const MOVED_MIN_PX = 0.05;
/** A point is in the region when it lands further apart than this, px. */
export const REGION_THRESHOLD_PX = 0.5;
/** The region's padding: this share of its longer side, at least the minimum. */
export const REGION_PAD_FRACTION = 0.1;
export const REGION_MIN_PAD_PX = 8;
/** The region's long side over its short side, at most (a crop is drawn
 *  720 px wide, and `render_poses` refuses one over 8192 px tall). */
export const REGION_MAX_ASPECT = 3;

/** One part against the current value's model, at one other value. */
export interface ValueMove {
  /** The largest landed difference over all poses, px. */
  largestPx: number;
  /** The rest point (canvas px) and the pose it occurs at. */
  point: [number, number];
  pose: string;
  meanPx: number;
  /** Rest points with a landing in both models. */
  samples: number;
}

export interface PartMeasure {
  id: string;
  /** Per model, in the models' order: null at the current value, and where
   *  no rest point lands in both models (that is unmeasured, not unmoved). */
  moves: (ValueMove | null)[];
}

/** A crop in canvas px, from the top-left. */
export interface LadderRegion {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PartLandings {
  id: string;
  /** The current model's rest vertices, canvas px. */
  points: ProbePoint[];
  /** Per model index: per pose, per point, where it lands (null: nowhere). */
  landed: Map<number, (ProbePoint | null)[][]>;
}

/**
 * Each rest vertex of each part of the current model, landed at every pose in
 * every model, through the engine's landing as `probe_rig` uses it: located
 * in the model's own rest mesh (a field may change a mesh's grid), in the
 * first triangle that holds it.
 */
export function landAll(
  models: IkiModel[],
  currentIndex: number,
  poses: LadderPose[],
): PartLandings[] {
  const current = models[currentIndex];
  const caches = models.map(() => new Map<string, RestMesh>());
  const out: PartLandings[] = [];
  for (const part of current.parts) {
    const own = restMesh(current, caches[currentIndex], part.id);
    const points: ProbePoint[] = [];
    for (let k = 0; k < own.rest.length; k += 2)
      points.push([own.rest[k], own.rest[k + 1]]);
    const landed = new Map<number, (ProbePoint | null)[][]>();
    models.forEach((model, i) => {
      if (!model.parts.some((p) => p.id === part.id)) {
        landed.set(
          i,
          poses.map(() => points.map(() => null)),
        );
        return;
      }
      const located = locatePoints(restMesh(model, caches[i], part.id), points);
      landed.set(
        i,
        poses.map((pose) => {
          const posed = toCanvas(
            model,
            landParts(model, pose.values, [part.id]).get(part.id)!,
          );
          return located.map((at) => landLocated(posed, at));
        }),
      );
    });
    out.push({ id: part.id, points, landed });
  }
  return out;
}

const distance = (a: ProbePoint, b: ProbePoint) =>
  Math.hypot(a[0] - b[0], a[1] - b[1]);

/**
 * What each other value's model moves, part by part, against the current
 * value's. A sample counts only where it has a landing in both models.
 */
export function measureLadder(
  models: IkiModel[],
  currentIndex: number,
  poses: LadderPose[],
  landings = landAll(models, currentIndex, poses),
): PartMeasure[] {
  return landings.map((part) => {
    const base = part.landed.get(currentIndex)!;
    const moves = models.map((_, i): ValueMove | null => {
      if (i === currentIndex) return null;
      const there = part.landed.get(i)!;
      let largest = -1;
      let at: { point: [number, number]; pose: string } | null = null;
      let sum = 0;
      let count = 0;
      let samples = 0;
      part.points.forEach((point, k) => {
        let compared = false;
        poses.forEach((pose, p) => {
          const a = base[p][k];
          const b = there[p][k];
          if (!a || !b) return;
          compared = true;
          const d = distance(a, b);
          sum += d;
          count++;
          if (d > largest) {
            largest = d;
            at = { point, pose: pose.name };
          }
        });
        if (compared) samples++;
      });
      if (samples === 0 || at === null) return null;
      const found: { point: [number, number]; pose: string } = at;
      return {
        largestPx: largest,
        point: found.point,
        pose: found.pose,
        meanPx: sum / count,
        samples,
      };
    });
    return { id: part.id, moves };
  });
}

// The engine lands in float32: its noise would push an edge over a whole px.
const settle = (v: number) => Number(v.toFixed(3));

/** `lo..hi` grown to `size` around its middle, kept inside `0..limit`. */
function grow(lo: number, hi: number, size: number, limit: number) {
  if (hi - lo >= size) return [lo, hi];
  if (size >= limit) return [0, limit];
  let a = (lo + hi) / 2 - size / 2;
  a = Math.min(Math.max(a, 0), limit - size);
  return [a, a + size];
}

/**
 * Where the field moves the picture: the box of where the points that land
 * more than 0.5 px apart between the ladder's lowest and highest value (the
 * first and last model) land, at every pose and in both; padded, clamped to
 * the canvas and widened until it is at most three times as long as wide.
 * Null when no point moves that far.
 */
export function movedRegion(
  models: IkiModel[],
  currentIndex: number,
  poses: LadderPose[],
  landings = landAll(models, currentIndex, poses),
): LadderRegion | null {
  const lo = 0;
  const hi = models.length - 1;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const part of landings) {
    const a = part.landed.get(lo)!;
    const b = part.landed.get(hi)!;
    part.points.forEach((_, k) => {
      const moved = poses.some((_, p) => {
        const u = a[p][k];
        const v = b[p][k];
        return u && v && distance(u, v) > REGION_THRESHOLD_PX;
      });
      if (!moved) return;
      for (const landed of [a, b]) {
        for (let p = 0; p < poses.length; p++) {
          const at = landed[p][k];
          if (!at) continue;
          x0 = Math.min(x0, at[0]);
          x1 = Math.max(x1, at[0]);
          y0 = Math.min(y0, at[1]);
          y1 = Math.max(y1, at[1]);
        }
      }
    });
  }
  if (x0 === Infinity) return null;

  const { width, height } = models[currentIndex].canvas;
  const pad = Math.max(
    REGION_MIN_PAD_PX,
    REGION_PAD_FRACTION * Math.max(x1 - x0, y1 - y0),
  );
  x0 = Math.max(0, x0 - pad);
  y0 = Math.max(0, y0 - pad);
  x1 = Math.min(width, x1 + pad);
  y1 = Math.min(height, y1 + pad);
  [y0, y1] = grow(y0, y1, (x1 - x0) / REGION_MAX_ASPECT, height);
  [x0, x1] = grow(x0, x1, (y1 - y0) / REGION_MAX_ASPECT, width);
  const x = Math.floor(settle(x0));
  const y = Math.floor(settle(y0));
  return {
    x,
    y,
    w: Math.ceil(settle(x1)) - x,
    h: Math.ceil(settle(y1)) - y,
  };
}

// ── the text ─────────────────────────────────────────────────────────────────

export interface LadderValueRow {
  value: number;
  /** The field's effective value in the rig-plan echo, the value asked, and
   *  the bound it was clamped at, if any. */
  effective: number;
  requested: number;
  clampedAt: number | null;
  /** `turn.achieved` and `turn.clamped`; null for a set with no turn report. */
  turn: {
    achieved: {
      eyeShift: number;
      farEyeRatio: number;
      silhouetteRatio: number;
    };
    clamped: string[];
  } | null;
  /** The fold offenders' count and the ones the current value has not. */
  folds: { count: number; added: string[] };
  model: string;
  sweepSheet?: string;
}

export interface LadderCustomReport {
  id: string;
  /** Per value, in the rows' order: the tie and slide readings in px (null
   *  where unread) and the gate's verdict on the part. */
  values: { tie: number | null; slide: number | null; ok: boolean }[];
}

export interface LadderReport {
  field: string;
  current: number;
  values: number[];
  recommended: [number, number];
  step: number;
  poses: string[];
  sheet: string;
  /** The crop sheets' paths; empty with no region. */
  crops: string[];
  region: LadderRegion | null;
  rows: LadderValueRow[];
  parts: PartMeasure[];
  custom: LadderCustomReport[];
  bakes: boolean;
}

/** A millipixel is below what a render shows; `+ 0` drops a -0. */
const num = (v: number) => String(Math.round(v * 1000) / 1000 + 0);

/** The ladder's text: what was compared, and what moved, as numbers. */
export function formatLadderReport(r: LadderReport): string {
  const lines = [
    `LADDER ${r.field}: current ${name(r.current)}, values ${r.values.map(name).join(" ")}, recommended ${name(r.recommended[0])}..${name(r.recommended[1])} step ${name(r.step)}, poses ${r.poses.join(" ")}`,
    `SHEET ${r.sheet}`,
  ];
  if (r.region) {
    for (const c of r.crops) lines.push(`CROP ${c}`);
    lines.push(
      `REGION x ${r.region.x} y ${r.region.y} w ${r.region.w} h ${r.region.h}`,
    );
  } else {
    lines.push(
      `NO REGION: no sample moved more than ${REGION_THRESHOLD_PX} px between ${name(r.values[0])} and ${name(r.values[r.values.length - 1])}, so no crops are written; the values may rig the same picture on this character`,
    );
  }

  for (const row of r.rows) {
    const mark = row.value === r.current ? " (current)" : "";
    const clamp =
      row.clampedAt === null
        ? ""
        : ` (requested ${name(row.requested)}, clamped at ${name(row.clampedAt)})`;
    const turn = row.turn
      ? `turn eyeShift ${num(row.turn.achieved.eyeShift)} farEyeRatio ${num(row.turn.achieved.farEyeRatio)} silhouetteRatio ${num(row.turn.achieved.silhouetteRatio)} clamped ${row.turn.clamped.length ? row.turn.clamped.join(",") : "none"}`
      : "turn none";
    const added = row.folds.added.length
      ? ` (new ${row.folds.added.join(", ")})`
      : "";
    const parts = [
      `${r.field}=${name(row.effective)}${clamp}`,
      turn,
      `folds ${row.folds.count}${added}`,
      `model ${row.model}`,
    ];
    if (row.sweepSheet) parts.push(`sweep ${row.sweepSheet}`);
    lines.push(`VALUE ${name(row.value)}${mark}: ${parts.join("; ")}`);
  }

  let still = 0;
  const unmeasured: string[] = [];
  for (const part of r.parts) {
    const measured = part.moves.filter((m) => m !== null);
    if (measured.length === 0) {
      unmeasured.push(part.id);
    } else if (measured.some((m) => m.largestPx >= MOVED_MIN_PX)) {
      const cells = r.rows
        .map((row, i) => ({ row, move: part.moves[i] }))
        .filter(({ row }) => row.value !== r.current)
        .map(({ row, move }) =>
          move
            ? `${name(row.value)} ${num(move.largestPx)}px at (${move.point[0]}, ${move.point[1]}) ${move.pose} mean ${num(move.meanPx)}px`
            : `${name(row.value)} unmeasured`,
        );
      lines.push(`MOVED ${part.id}: ${cells.join("; ")}`);
    } else {
      still++;
    }
  }
  lines.push(
    `${still} ${still === 1 ? "part" : "parts"} moved less than ${MOVED_MIN_PX} px`,
  );
  if (unmeasured.length) {
    lines.push(
      `UNMEASURED ${unmeasured.join(", ")}: no rest point of it lands in both models`,
    );
  }

  for (const c of r.custom) {
    const cells = c.values.map((v, i) => {
      const px = (n: number | null) => (n === null ? "-" : `${num(n)}px`);
      return `${name(r.rows[i].value)} tie ${px(v.tie)} slide ${px(v.slide)} ${v.ok ? "pass" : "FAIL"}`;
    });
    lines.push(`CUSTOM ${c.id}: ${cells.join("; ")}`);
  }
  if (r.bakes) {
    lines.push(
      "BAKES: the bakes passed were applied unchanged at every value, not measured again per value",
    );
  }
  return lines.join("\n");
}

// ── the ladder ───────────────────────────────────────────────────────────────

export interface LadderInput extends Omit<
  AutoRigInput,
  "outputPath" | "name" | "meta"
> {
  /** A catalog path, `describe_rig_plan`'s. */
  field: string;
  /** Else the recommended span in catalog steps; the current value is added. */
  values?: number[];
  /** Existing directory under the working directory. */
  outDir: string;
  /** Also render each value's turn sweep (a nod field's turn-nod one), cropped
   *  to the moved region. */
  sweep?: boolean;
}

export interface LadderMovedPart extends ValueMove {
  id: string;
}

export interface LadderValueResult {
  value: number;
  current: boolean;
  /** `<outDir>/v<value>`. */
  dir: string;
  model: string;
  /** The field's value the rig built with, and the bound it was clamped at. */
  effective: number;
  clampedAt: number | null;
  /** Absent for a layer set with no turn report. */
  turn?: NonNullable<LadderValueRow["turn"]>;
  folds: LadderValueRow["folds"];
  /** The custom parts' readings from this rig's own gate. */
  custom: {
    id: string;
    tie: number | null;
    slide: number | null;
    ok: boolean;
  }[];
  /** The pose stills and their crops, as written. */
  stills: string[];
  sweepSheet?: string;
  /** Parts that moved MOVED_MIN_PX or more against the current value (none
   *  for the current one). */
  moved: LadderMovedPart[];
}

export type LadderResult =
  | {
      ok: true;
      field: string;
      outDir: string;
      poses: LadderPose[];
      values: LadderValueResult[];
      /** `<outDir>/sheet.png`. */
      sheet: string;
      /** This call's `crops-<pose>.png`, none without a region. */
      crops: string[];
      region: LadderRegion | null;
      /** Parts no rest point of lands in both models. */
      unmeasured: string[];
      /** Bakes were passed: applied unchanged at every value. */
      bakesReused: boolean;
      /** The text the tool prints. */
      report: string;
    }
  | {
      ok: false;
      error: string;
      /** `refusal`: the input was wrong (`INVALID`); `stop`: it was valid and
       *  the ladder could not go on (`LADDER STOPPED`). */
      kind: "refusal" | "stop";
    };

class LadderStop extends Error {}

/** A value's label on a crop sheet, as the report prints it; the current one
 *  in brackets. */
export const valueMark = (v: number, current: boolean): string =>
  current ? `[${name(v)}]` : name(v);

/** An overview cell's row label: `r<k>` is the k-th value of the report's
 *  `values` and of its `VALUE` lines (a value does not fit a cell exactly);
 *  the current one in brackets. */
export const rowMark = (i: number, current: boolean): string =>
  current ? `[r${i + 1}]` : `r${i + 1}`;

/** An overview cell's label from the bitmap font, which has no space (it would
 *  draw as `?`): the row's mark and the pose's parameter by its capitals
 *  (`ParamAngleX` is `AX`) and its exact signed value, joined by `_`. A cell is
 *  as narrow as 174 px with ten values, so the label stays short enough that
 *  the sheet never has to cut the pose's value off its end. */
export const overviewLabel = (mark: string, pose: LadderPose): string => {
  const [id, v] = Object.entries(pose.values)[0];
  return `${mark}_${id.replace(/^Param/, "").replace(/[^A-Z0-9]/g, "")}_${round(v)}`;
};

const GATE_ERROR = "gate error: ";
const name = (v: number) => String(round(v));

/**
 * Rig `input.field` at several values, render them side by side and report
 * what moved. Never writes the caller's model: each value is rigged into
 * `<outDir>/v<value>/model.iki`.
 */
export async function renderRigPlanLadder(
  input: LadderInput,
): Promise<LadderResult> {
  try {
    return await ladder(input);
  } catch (error) {
    if (error instanceof LadderStop) {
      return { ok: false, error: error.message, kind: "stop" };
    }
    if (error instanceof AutoRigInputError || error instanceof IkiFormatError) {
      return { ok: false, error: error.message, kind: "refusal" };
    }
    throw error;
  }
}

async function ladder(input: LadderInput): Promise<LadderResult> {
  const {
    field: path0,
    values: asked,
    outDir: dirInput,
    sweep,
    ...rigInput
  } = input;
  const field = RIG_PLAN_FIELDS.find((f) => f.path === path0);
  if (!field) {
    throw new AutoRigInputError(
      `field ${JSON.stringify(path0)} is not one of ${RIG_PLAN_FIELDS.map((f) => f.path).join(", ")}`,
    );
  }
  // The editor's own check of the plan comes first: what it refuses is not
  // ours to read, rewrite or round.
  let resolved: Record<string, Record<string, number>>;
  try {
    resolved = resolveRigPlanValues(
      rigInput.rigPlan,
    ) as unknown as typeof resolved;
  } catch (e) {
    if (e instanceof RigPlanError) throw new AutoRigInputError(e.message);
    throw e;
  }
  const plan = (rigInput.rigPlan ?? {}) as Record<
    string,
    Record<string, number> | undefined
  >;
  const current = resolved[field.group][field.key];
  const values = ladderValues(field, current, asked, sweep);
  const outDir = resolveOutputDir(dirInput);
  if (!findBrowser()) throw new AutoRigInputError(NO_BROWSER_MESSAGE);
  const currentIndex = values.findIndex((v) => round(v) === round(current));

  const dirs = values.map((v) =>
    prepareSweepDir(outDir, `v${name(v)}`, `${field.path} ${name(v)}`),
  );

  // Rig every value, stopping on the first that cannot go on.
  const rigs: Extract<AutoRigResult, { ok: true }>[] = [];
  for (const [i, v] of values.entries()) {
    const at = `${field.path} ${name(v)}`;
    const rigged = await autoRigFromLayers({
      ...rigInput,
      rigPlan: {
        ...plan,
        [field.group]: { ...plan[field.group], [field.key]: v },
      },
      outputPath: path.join(dirs[i], "model.iki"),
    });
    if (!rigged.ok) throw new AutoRigInputError(`${at}: ${rigged.error}`);
    const gate = rigged.customParts?.gate;
    if (
      gate &&
      gate.parts.length === 0 &&
      gate.failed[0]?.startsWith(GATE_ERROR)
    ) {
      throw new LadderStop(
        `LADDER STOPPED: ${at}: custom gate error: ${gate.failed[0].slice(GATE_ERROR.length)}`,
      );
    }
    const cue = rigged.rigPlan.overriddenBy[field.path];
    // Read at every value: `turnTargets.eyeShift` fits `turn.angle` only once
    // the angle is over 0.
    if (cue !== undefined) {
      if (cue === "rigPlan.turn.angle")
        throw new AutoRigInputError(
          `${field.path} is without effect under ${cue}. Set ${cue} to 0 to compare parallax settings, or ladder another field`,
        );
      throw new AutoRigInputError(
        `${field.path} is fitted by ${cue} on this layer set, so every value rigs the same model; drop that to ladder it, or ladder another field`,
      );
    }
    rigs.push(rigged);
  }

  const models = dirs.map((d) =>
    loadIkiModel(fs.readFileSync(path.join(d, "model.iki"), "utf8")),
  );
  const poses = ladderPoses(field, models[currentIndex]);
  const landings = landAll(models, currentIndex, poses);
  const parts = measureLadder(models, currentIndex, poses, landings);
  const region = movedRegion(models, currentIndex, poses, landings);

  // A field judged on the nod shows nothing on a level turn.
  const preset = field.poses.some((p) => "ParamAngleY" in p)
    ? "turn-nod"
    : "turn";

  // Render each value.
  const requested: RequestedPose[] = poses.map((p) => ({
    name: p.name,
    values: p.values,
  }));
  if (region) {
    for (const p of poses) {
      requested.push({
        name: `${p.name}-crop`,
        values: p.values,
        crop: region,
      });
    }
  }
  const stills: string[][] = [];
  // The render's own fold report: it also checks the poses asked for.
  const folds: FoldReport[] = [];
  const sweepSheets: (string | undefined)[] = [];
  for (const [i, v] of values.entries()) {
    const at = `${field.path} ${name(v)}`;
    const r = await renderPoses({
      modelPath: path.join(dirs[i], "model.iki"),
      outDir: dirs[i],
      poses: requested,
      sweeps: sweep
        ? [{ name: preset, preset, crop: region ?? undefined }]
        : undefined,
    });
    if (!r.ok) throw new LadderStop(`LADDER STOPPED: ${at}: ${r.error}`);
    if (r.failedTextures.length > 0) {
      throw new LadderStop(
        `LADDER STOPPED: ${at}: the render could not load texture ${r.failedTextures.join(", ")}`,
      );
    }
    stills.push(r.poses.map((p) => p.path));
    folds.push(r.folds);
    sweepSheets.push(r.sweeps?.[0].sheet);
  }

  // The sheets: a row a value and a column a pose, then one crop sheet a pose.
  const mark = (i: number) => rowMark(i, i === currentIndex);
  const overview: SheetCell[] = values.flatMap((_, i) =>
    poses.map((p) => ({
      path: path.join(dirs[i], `${p.name}.png`),
      label: overviewLabel(mark(i), p),
    })),
  );
  const sheet = path.join(outDir, "sheet.png");
  writeFileAtomic(sheet, await composeSheet(overview, { cols: poses.length }));
  const crops: string[] = [];
  if (region) {
    for (const p of poses) {
      const file = path.join(outDir, `crops-${p.name}.png`);
      const cells = values.map((_, i) => ({
        path: path.join(dirs[i], `${p.name}-crop.png`),
        label: valueMark(values[i], i === currentIndex),
      }));
      writeFileAtomic(
        file,
        await composeSheet(cells, {
          cols: values.length <= 3 ? values.length : undefined,
        }),
      );
      crops.push(file);
    }
  }

  // The results.
  const offenders = (i: number) =>
    folds[i].offenders.map((t) => `${t.target.kind} ${t.target.id}`);
  const base = new Set(offenders(currentIndex));
  const rows: LadderValueRow[] = rigs.map((r, i) => ({
    value: values[i],
    effective: r.rigPlan.effective[field.path],
    requested: values[i],
    clampedAt:
      r.rigPlan.clamped.find((c) => c.field === field.path)?.bound ?? null,
    turn: r.turn
      ? { achieved: r.turn.achieved, clamped: [...r.turn.clamped] }
      : null,
    folds: {
      count: folds[i].offenders.length,
      added: i === currentIndex ? [] : offenders(i).filter((o) => !base.has(o)),
    },
    model: path.join(dirs[i], "model.iki"),
    sweepSheet: sweepSheets[i],
  }));
  const gateParts = (i: number) => rigs[i].customParts?.gate.parts ?? [];
  const custom: LadderCustomReport[] = gateParts(currentIndex).map((p) => ({
    id: p.id,
    values: rigs.map((_, i) => {
      const at = gateParts(i).find((q) => q.id === p.id);
      return {
        tie: at?.tie.px ?? null,
        slide: at?.slide.slide.px ?? null,
        ok: at?.ok ?? false,
      };
    }),
  }));
  const bakes = input.bakes !== undefined;

  const report = formatLadderReport({
    field: field.path,
    current,
    values,
    recommended: field.recommended,
    step: field.step,
    poses: poses.map((p) => p.name),
    sheet,
    crops,
    region,
    rows,
    parts,
    custom,
    bakes,
  });

  return {
    ok: true,
    field: field.path,
    outDir,
    poses,
    values: values.map((v, i) => ({
      value: v,
      current: i === currentIndex,
      dir: dirs[i],
      model: rows[i].model,
      effective: rows[i].effective,
      clampedAt: rows[i].clampedAt,
      turn: rows[i].turn ?? undefined,
      folds: rows[i].folds,
      custom: custom.map((c) => ({ id: c.id, ...c.values[i] })),
      stills: stills[i],
      sweepSheet: sweepSheets[i],
      moved: parts.flatMap((p) => {
        const m = p.moves[i];
        return m && m.largestPx >= MOVED_MIN_PX ? [{ id: p.id, ...m }] : [];
      }),
    })),
    sheet,
    crops,
    region,
    unmeasured: parts
      .filter((p) => p.moves.every((m) => m === null))
      .map((p) => p.id),
    bakesReused: bakes,
    report,
  };
}
