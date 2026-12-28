/**
 * The fold check `auto_rig_from_layers` and `render_poses` report: the
 * engine's `checkFolds` with the auto-rig's by-design closures set apart, and
 * the text lines both tools print it as.
 */

import {
  BENT_BY,
  BENT_FROM,
  RAISED_BY,
  SHUT_BY,
  bentAway,
} from "@ikijs/editor";
import {
  checkFolds,
  foldPoses,
  type FoldHit,
  type FoldPose,
  type FoldReport,
  type FoldTarget,
} from "@ikijs/engine";
import { StandardParameter, type IkiModel } from "@ikijs/format";

/**
 * The least ratio a shut-pose hit may have and still be a by-design closure.
 * A closure collapses a part to (about) nothing; it never turns it inside out.
 * The committed models' closures reach -1.04e-3 at worst (rounding), so this
 * is about ten times that.
 */
const CLOSURE_FLOOR = -0.01;

/**
 * `checkFolds` over `foldPoses(model)` then one pose per `extraValues` set,
 * appended as given (a set equal to a default pose is checked twice), with
 * the auto-rig's by-design closures (`SHUT_BY`, and a forearm shortened by
 * the raise, `RAISED_BY`, or swapped at the elbow, `BENT_BY`) kept out of
 * `worst`.
 */
export function checkModelFolds(
  model: IkiModel,
  extraValues: Record<string, number>[] = [],
): FoldReport {
  // An undeclared parameter reads 0 from the store, which is no closure.
  const declared = new Set(model.parameters.map((p) => p.id));
  const parts = new Set(model.parts.map((p) => p.id));
  const report = checkFolds(model, {
    poses: [...foldPoses(model), ...extraValues.map(foldPose)],
    // The effective value, not the pose's overrides: the auto-rig's mouth
    // rests shut at its default, so `rest` and the other parameters' singles
    // are shut-mouth poses too.
    expected: (target, _pose, value) => {
      if (target.kind !== "part") return false;
      if (bentAway(target.id, value, (id) => parts.has(id))) return true;
      const raise = RAISED_BY.get(target.id);
      if (raise !== undefined) {
        return (
          declared.has(raise.parameter) &&
          value(raise.parameter) !== raise.drawnAt
        );
      }
      const shutBy = SHUT_BY.get(target.id);
      if (shutBy === undefined || !declared.has(shutBy)) return false;
      // A mouth flattens some cell at most openings (its ends meet, a pursed
      // one's flicks draw in, hidden teeth are a sliver), so only a cell turned
      // over is a finding there (`CLOSURE_FLOOR`).
      return shutBy === StandardParameter.MouthOpen || value(shutBy) === 0;
    },
  });
  return reclassInversions(report);
}

/**
 * `expected` holds a target's least closure hit; one below `CLOSURE_FLOOR` is
 * an inversion the closure does not explain, so it joins the findings: it
 * becomes the target's `worst` when it is the lower, and the target lists no
 * closure then (only the least expected hit is known, and it is the finding).
 */
function reclassInversions(report: FoldReport): FoldReport {
  const { flip, collapse } = report.thresholds;
  const targets = report.targets.map((t): FoldTarget => {
    if (t.expected === undefined || t.expected.ratio >= CLOSURE_FLOOR) return t;
    const worst =
      t.worst !== undefined && t.worst.ratio <= t.expected.ratio
        ? t.worst
        : t.expected;
    const kind =
      worst.ratio <= flip ? "flip" : worst.ratio < collapse ? "collapse" : "ok";
    return { target: t.target, kind, worst };
  });
  const offenders = targets
    .filter((t) => t.kind !== "ok")
    .sort((a, b) => a.worst!.ratio - b.worst!.ratio);
  return { ...report, targets, offenders };
}

/**
 * `report` as text lines: one `FOLD` line per offender, worst first, or
 * `FOLDS: none over N poses`; then, when a by-design closure folds, one
 * `FOLDS expected:` line naming each such part, its ratio and the parameter
 * that shuts it. A `FOLD` line gives its rest point in model space and in
 * model px from the top-left of the model's `canvas` — the layer PNGs' own
 * pixels, the frame `RenderPlan.mouth` is in, not a render's.
 */
export function formatFoldReport(
  report: FoldReport,
  canvas: { width: number; height: number },
): string[] {
  const lines =
    report.offenders.length === 0
      ? [`FOLDS: none over ${report.poses} poses`]
      : report.offenders.map((t) => offenderLine(t, t.worst!, canvas));

  // An expected hit that never came near folding is no closure to list.
  const closures = report.targets.flatMap((t) => {
    if (t.expected === undefined) return [];
    if (t.expected.ratio >= report.thresholds.collapse) return [];
    const shutBy = SHUT_BY.get(t.target.id);
    const raise = RAISED_BY.get(t.target.id);
    const bent = BENT_BY.get(t.target.id);
    const { values } = t.expected.pose;
    // A pose's name leaves out what rests, and an elbow rests at 0.
    const swapped = bentAway(
      t.target.id,
      (p) => values[p] ?? 0,
      (id) => report.targets.some((o) => o.target.id === id),
    );
    const at =
      bent !== undefined && swapped
        ? ` ${bent.shows === "below" ? "past" : "up to"} ${bent.parameter}=${BENT_FROM}`
        : raise !== undefined
          ? ` off ${raise.parameter}=${raise.drawnAt}`
          : shutBy === undefined
            ? ""
            : ` at ${closedAt(shutBy, values)}`;
    return [`${t.target.id} ${ratioText(t.expected.ratio)}${at}`];
  });
  if (closures.length > 0) {
    lines.push(
      `FOLDS expected: by-design closures, not findings — ${closures.join(", ")}`,
    );
  }
  return lines;
}

/** The settings of a pose that shut a part: its own parameter's, at 0 unless
 *  the pose says otherwise, and the rest of a mouth's shape. */
function closedAt(shutBy: string, values: Record<string, number>): string {
  const { MouthOpen, MouthForm, MouthWidth } = StandardParameter;
  const shape = shutBy === MouthOpen ? [MouthForm, MouthWidth] : [];
  return [shutBy, ...shape.filter((p) => values[p])]
    .map((p) => `${p}=${values[p] ?? 0}`)
    .join(" ");
}

/**
 * `values` named by the `FoldPose.name` contract, as the engine names its own
 * poses (its helper is not exported): sorted `id=value` pairs joined by one
 * space, `rest` when empty. Never a caller's PNG name, so a `FOLD` line keeps
 * settings a host can reproduce.
 */
export function foldPose(values: Record<string, number>): FoldPose {
  const ids = Object.keys(values).sort();
  const name =
    ids.length === 0
      ? "rest"
      : ids.map((id) => `${id}=${values[id]}`).join(" ");
  return { name, values };
}

function offenderLine(
  t: FoldTarget,
  hit: FoldHit,
  canvas: { width: number; height: number },
): string {
  const where =
    "triangle" in hit.where
      ? `triangle ${hit.where.triangle}`
      : `cell (${hit.where.col},${hit.where.row})`;
  const { x, y } = hit.rest;
  return (
    `FOLD ${t.kind} ${t.target.kind} ${t.target.id} ${where} ratio ${ratioText(hit.ratio)} ` +
    `pose [${hit.pose.name}] rest at (${x.toFixed(1)}, ${y.toFixed(1)}) model space, ` +
    `(${(canvas.width / 2 + x).toFixed(0)}, ${(canvas.height / 2 - y).toFixed(0)}) model px from the top-left`
  );
}

/** Two decimals, or two significant figures under 0.01, so a flip a hair
 *  under 0 never reads `-0.00`. */
function ratioText(ratio: number): string {
  if (ratio === 0) return "0";
  return Math.abs(ratio) < 0.01 ? ratio.toExponential(1) : ratio.toFixed(2);
}
