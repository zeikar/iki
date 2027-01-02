/**
 * Input checks. A malformed layer is a host bug and throws a plain `Error`;
 * malformed turn options come from a caller and throw `TurnTargetError`, and
 * art the rig cannot build on (a body's hips, `body.ts`; an arm's pivots; a
 * mouth with no opening, `mouth.ts`) throws `LayerGeometryError`. `@ikijs/mcp`
 * reports either as `{ ok: false }` rather than a crash.
 */

import {
  StandardParameter,
  type IkiParameter,
  type IkiPhysics,
  type IkiPhysicsInput,
} from "@ikijs/format";
import { boxOfLayer, cx, type Box } from "./layout";
import {
  checkArmsHaveBody,
  checkMouth,
  checkPosesHaveArms,
  checkSidesHaveFront,
  isLipRole,
  REQUIRED_ROLES,
  roleSpec,
} from "./roles";
import { checkedKeys } from "./solve";
import {
  ExtraParameterError,
  ExtraPhysicsError,
  TurnTargetError,
  type ExtraParameter,
  type GenerateOptions,
  type HeadEdges,
  type LayerInput,
} from "./types";

const finite = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v);

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null;

/** The face plate's mesh has at most 24 cells a side; at this size each is
 *  still a pixel, so none collapses to nothing. */
const MIN_FACE_PX = 24;

export function checkLayers(
  layers: LayerInput[],
  canvas: { width: number; height: number },
): void {
  if (!Array.isArray(layers) || layers.length === 0) {
    throw new Error(
      "auto-rig: generateIkiFromLayerSet: layers must be a non-empty array",
    );
  }
  if (!(finite(canvas?.width) && canvas.width > 0)) {
    throw new Error("auto-rig: canvas.width must be a positive number");
  }
  if (!(finite(canvas?.height) && canvas.height > 0)) {
    throw new Error("auto-rig: canvas.height must be a positive number");
  }
  const seen = new Set<string>();
  for (const l of layers) {
    roleSpec(l.role);
    if (seen.has(l.role)) {
      throw new Error(`auto-rig: role "${l.role}" appears twice`);
    }
    seen.add(l.role);
    const at = `auto-rig: layer "${l.fileName}"`;
    const { x, y, w, h } = l.bbox ?? {};
    if (
      ![x, y, w, h].every(finite) ||
      w <= 0 ||
      h <= 0 ||
      x < 0 ||
      y < 0 ||
      x + w > canvas.width ||
      y + h > canvas.height
    ) {
      throw new Error(
        `${at} has a bbox outside its ${canvas.width}x${canvas.height} canvas`,
      );
    }
    if (l.canvasW !== canvas.width || l.canvasH !== canvas.height) {
      throw new Error(
        `${at} was measured on a ${l.canvasW}x${l.canvasH} canvas, not ${canvas.width}x${canvas.height}`,
      );
    }
    // The crop the atlas holds is the bbox: the part is sized off one, the
    // plate's stand-in half-width off the other.
    if (l.cropW !== w || l.cropH !== h) {
      throw new Error(
        `${at}: crop ${l.cropW}x${l.cropH} is not its bbox ${w}x${h}`,
      );
    }
    if (l.role === "face" && (w < MIN_FACE_PX || h < MIN_FACE_PX)) {
      throw new Error(
        `${at}: the face is ${w}x${h} px; the face plate needs at least ${MIN_FACE_PX} px each way to be meshed`,
      );
    }
    if (l.rowHalfWidths !== undefined) {
      const rows = l.rowHalfWidths;
      if (!Array.isArray(rows) || rows.length !== h) {
        throw new Error(
          `${at}: rowHalfWidths must have one entry per crop row (${h})`,
        );
      }
      rows.forEach((v, i) => {
        if (!finite(v) || v < 0 || v > w / 2 + 0.5) {
          throw new Error(
            `${at}: rowHalfWidths[${i}] ${v} is not a half-width inside its crop`,
          );
        }
      });
    }
    if (l.rowRuns !== undefined) {
      const rows = l.rowRuns;
      if (!Array.isArray(rows) || rows.length !== h) {
        throw new Error(
          `${at}: rowRuns must have one entry per crop row (${h})`,
        );
      }
      rows.forEach((runs, i) => {
        if (
          !Array.isArray(runs) ||
          runs.length % 2 !== 0 ||
          !runs.every(
            (c, k) =>
              Number.isInteger(c) &&
              c >= x &&
              c <= x + w &&
              (k === 0 || c > runs[k - 1]),
          )
        ) {
          throw new Error(
            `${at}: rowRuns[${i}] ${JSON.stringify(runs)} is not an even-length, strictly increasing list of columns inside its crop (${x}..${x + w})`,
          );
        }
      });
    }
    if (l.jawRows !== undefined) {
      const cols = l.jawRows;
      if (!Array.isArray(cols) || cols.length !== w) {
        throw new Error(
          `${at}: jawRows must have one entry per crop column (${w})`,
        );
      }
      cols.forEach((v, i) => {
        if (!Number.isInteger(v) || (v !== -1 && (v < y || v >= y + h))) {
          throw new Error(
            `${at}: jawRows[${i}] ${v} is neither -1 nor a row of its crop`,
          );
        }
      });
    }
    if (l.denseCore !== undefined) {
      const c = l.denseCore;
      if (
        ![c.x, c.y, c.w, c.h].every(finite) ||
        c.w <= 0 ||
        c.h <= 0 ||
        c.x < x - 1 ||
        c.y < y - 1 ||
        c.x + c.w > x + w + 1 ||
        c.y + c.h > y + h + 1
      ) {
        throw new Error(`${at}: denseCore is not a box inside its crop`);
      }
    }
  }
  const missing = REQUIRED_ROLES.filter((r) => !seen.has(r));
  if (missing.length > 0) {
    throw new Error(`auto-rig: missing required role(s) ${missing.join(", ")}`);
  }
  // `parseLayerRoles` refuses these too; a direct caller may not have run it.
  checkMouth(seen);
  for (const l of layers) {
    if (l.rowRuns === undefined && isLipRole(l.role)) {
      throw new Error(
        `auto-rig: layer "${l.fileName}": the lip set needs rowRuns (the fold reads the opening's rows off them; measure with createLayerSetMeasurer)`,
      );
    }
  }
  checkArmsHaveBody(seen);
  checkPosesHaveArms(seen);
  checkSidesHaveFront(seen);
}

/** Each entry names a layer of this set; the outermost left edge lies left
 *  of the face, the outermost right edge right of it. */
export function checkHeadEdges(
  edges: HeadEdges | undefined,
  byRole: Map<string, LayerInput>,
): void {
  if (edges === undefined) return;
  if (!isObject(edges))
    throw new TurnTargetError("headEdges must be an object");
  for (const side of ["left", "right"] as const) {
    const list: unknown = edges[side];
    if (!Array.isArray(list)) {
      throw new TurnTargetError(`headEdges.${side} must be an array`);
    }
    list.forEach((e: unknown, i) => {
      if (!isObject(e) || typeof e.role !== "string" || !byRole.has(e.role)) {
        throw new TurnTargetError(
          `headEdges.${side}[${i}].role is not a layer in this set`,
        );
      }
      if (!finite(e.x)) {
        throw new TurnTargetError(
          `headEdges.${side}[${i}].x must be a finite number`,
        );
      }
    });
  }
  if (edges.left.length > 0 && edges.right.length > 0) {
    const axis = cx(boxOfLayer(byRole.get("face")!));
    const left = Math.min(...edges.left.map((e) => e.x));
    const right = Math.max(...edges.right.map((e) => e.x));
    if (!(left < axis && axis < right)) {
      throw new TurnTargetError(
        `headEdges: the left edge ${left} and the right edge ${right} do not bracket the face (x ${axis})`,
      );
    }
  }
}

/** Strand edges describe the irises this set has, against bangs it has, on
 *  a row both cover: each side's iris span inside its crop, outer edge
 *  strictly outward; the run inside the bangs' crop, its outer end strictly
 *  outward of the iris's centre and of its face-side end, and that end short
 *  of the other iris's centre (a run reaching it is a fringe: `null`). */
export function checkStrandEdges(
  strand: GenerateOptions["strandEdges"],
  irises: { left?: Box; right?: Box },
  hair: Box | undefined,
): void {
  if (strand === undefined) return;
  if (!isObject(strand)) {
    throw new TurnTargetError("strandEdges must be an object");
  }
  for (const side of ["left", "right"] as const) {
    const s: unknown = strand[side];
    if (s === undefined) continue;
    const at = `strandEdges.${side}`;
    if (!isObject(s)) throw new TurnTargetError(`${at} must be an object`);
    if (hair === undefined) {
      throw new TurnTargetError(
        `${at} names a bangs' run, but this layer set has no hair_front`,
      );
    }
    for (const k of ["y", "irisOuter", "irisInner", "runOuter"] as const) {
      if (!finite(s[k])) {
        throw new TurnTargetError(`${at}.${k} must be a finite number`);
      }
    }
    if (s.runFace !== null && !finite(s.runFace)) {
      throw new TurnTargetError(
        `${at}.runFace must be a finite number or null`,
      );
    }
    const iris = irises[side];
    const other = irises[side === "left" ? "right" : "left"];
    if (iris === undefined || other === undefined) {
      throw new TurnTargetError(
        `${at} names an iris this layer set does not have`,
      );
    }
    const y = s.y as number;
    const outer = s.irisOuter as number;
    const inner = s.irisInner as number;
    const runOuter = s.runOuter as number;
    const runFace = s.runFace as number | null;
    // Outward is −x on the left side, +x on the right.
    const sign = side === "left" ? -1 : 1;
    if (y < iris.y0 || y > iris.y1 || y < hair.y0 || y > hair.y1) {
      throw new TurnTargetError(
        `${at}.y ${y} is not on a row of both its iris and hair_front`,
      );
    }
    for (const [k, x] of [
      ["irisOuter", outer],
      ["irisInner", inner],
    ] as const) {
      if (x < iris.x0 || x > iris.x1) {
        throw new TurnTargetError(`${at}.${k} ${x} is off its iris's crop`);
      }
    }
    if (sign * (outer - inner) <= 0) {
      throw new TurnTargetError(
        `${at}.irisOuter ${outer} is not strictly outward of irisInner ${inner}`,
      );
    }
    for (const [k, x] of [
      ["runOuter", runOuter],
      ["runFace", runFace],
    ] as const) {
      if (x !== null && (x < hair.x0 || x > hair.x1)) {
        throw new TurnTargetError(`${at}.${k} ${x} is off hair_front's crop`);
      }
    }
    if (sign * (runOuter - cx(iris)) <= 0) {
      throw new TurnTargetError(
        `${at}.runOuter ${runOuter} is not strictly outward of its iris's centre`,
      );
    }
    if (runFace !== null && sign * (runOuter - runFace) <= 0) {
      throw new TurnTargetError(
        `${at}.runOuter ${runOuter} is not strictly outward of runFace ${runFace}`,
      );
    }
    if (runFace !== null && sign * (runFace - cx(other)) <= 0) {
      throw new TurnTargetError(
        `${at}.runFace ${runFace} reaches the other iris's centre; a run that does is a fringe, runFace null`,
      );
    }
  }
}

const EXTRA_PARAMETER_KEYS = ["id", "name", "min", "max", "default"] as const;

/** Our own cap: each declared parameter adds two fold poses and a panel
 *  slider. */
const MAX_EXTRA_PARAMETERS = 16;

const RESERVED_IDS: ReadonlySet<string> = new Set(
  Object.values(StandardParameter),
);

/**
 * A caller's `extraParameters`, checked before any rigging against the
 * parameters the rig has declared so far. An id is a pose's name in the fold
 * report and a key of a `render_poses` pose, so it is a plain identifier (and
 * not `__proto__`, which those tools' record parsing drops); a standard id
 * keeps its meaning for a host. An id one of this call's eye sets declares is
 * among `declared` (the rig pushes the sets' parameters first), so it is
 * refused as one the rig declares: it would switch on the expression that
 * then writes it.
 */
export function checkExtraParameters(
  list: unknown,
  declared: readonly IkiParameter[],
): ExtraParameter[] {
  if (!Array.isArray(list)) {
    throw new ExtraParameterError(
      `extraParameters must be an array, got ${JSON.stringify(list)}`,
    );
  }
  if (list.length > MAX_EXTRA_PARAMETERS) {
    throw new ExtraParameterError(
      `extraParameters has ${list.length} entries; at most ${MAX_EXTRA_PARAMETERS}`,
    );
  }
  const taken = new Set(declared.map((p) => p.id));
  const out: ExtraParameter[] = [];
  list.forEach((entry: unknown, i) => {
    const at = `extraParameters[${i}]`;
    if (!isObject(entry) || Array.isArray(entry)) {
      throw new ExtraParameterError(`${at} must be a plain object`);
    }
    checkedKeys(at, entry, EXTRA_PARAMETER_KEYS, ExtraParameterError);
    const { id, name, min, max, default: def } = entry;
    if (typeof id !== "string" || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(id)) {
      throw new ExtraParameterError(
        `${at}.id must be a plain identifier (letters, digits, underscore; not starting with a digit), got ${JSON.stringify(id)}`,
      );
    }
    if (id === "__proto__") {
      throw new ExtraParameterError(
        `${at}.id "__proto__" is refused: a pose record drops that key, so the channel would vanish from render_poses and probe_rig`,
      );
    }
    if (RESERVED_IDS.has(id)) {
      throw new ExtraParameterError(
        `${at}.id "${id}" is a standard parameter: those keep their meaning for a host, so pick a name of your own`,
      );
    }
    if (taken.has(id)) {
      throw new ExtraParameterError(
        out.some((p) => p.id === id)
          ? `${at}.id "${id}" repeats an earlier entry`
          : `${at}.id "${id}" is a parameter the rig already declares`,
      );
    }
    if (typeof name !== "string" || name === "") {
      throw new ExtraParameterError(
        `${at}.name must be a non-empty string, got ${JSON.stringify(name)}`,
      );
    }
    for (const [key, v] of [
      ["min", min],
      ["max", max],
      ["default", def],
    ] as const) {
      if (!finite(v)) {
        throw new ExtraParameterError(
          `${at}.${key} must be a finite number, got ${JSON.stringify(v)}`,
        );
      }
    }
    const [lo, hi, d] = [min as number, max as number, def as number];
    if (lo >= hi) {
      throw new ExtraParameterError(`${at}.min ${lo} must be below max ${hi}`);
    }
    if (d < lo || d > hi) {
      throw new ExtraParameterError(
        `${at}.default ${d} is outside the range [${lo},${hi}]`,
      );
    }
    taken.add(id);
    out.push({ id, name, min: lo, max: hi, default: d });
  });
  return out;
}

const EXTRA_PHYSICS_KEYS = [
  "id",
  "input",
  "inputs",
  "output",
  "mass",
  "stiffness",
  "damping",
] as const;
const PHYSICS_INPUT_KEYS = ["parameter", "weight", "mode"] as const;
const PHYSICS_OUTPUT_KEYS = ["parameter", "scale"] as const;

/** Our own cap: each rig drives a distinct declared parameter, of which
 *  `MAX_EXTRA_PARAMETERS` is the most there are. */
const MAX_EXTRA_PHYSICS = MAX_EXTRA_PARAMETERS;

/** The ids of the rig's own springs, whether or not this layer set builds
 *  them, so a layer added later never breaks a caller's file. */
const RIG_PHYSICS_IDS: ReadonlySet<string> = new Set([
  "hairSway",
  "hairTilt",
  "hairBack",
  "hairBackWave",
  "hairBackLift",
  "hairBackLiftWave",
  "hairFrontLift",
  "hairFrontLiftB",
  "hairSideWave",
  "hairSideLift",
]);

// The driver's step (`frame-clock.ts`) and the engine's tolerance
// (`physics-check.ts`), restated: the editor does not import the engine.
// `auto-rig-extra-physics.test.ts` holds `springWhy` equal to the engine's
// `checkPhysics` verdict.
const PHYSICS_STEP_S = 1 / 60;
const PHYSICS_TOLERANCE = 1e-9;

/** Why a spring's constants make it unstable at the driver's step, if they do:
 *  `springWhy` of `packages/engine/src/physics-check.ts`, word for word. */
function springWhy(mass: number, stiffness: number, damping: number) {
  const k = (PHYSICS_STEP_S * PHYSICS_STEP_S * stiffness) / mass;
  const c = (PHYSICS_STEP_S * damping) / mass;
  const trace = 2 - k - c;
  const det = 1 - c;
  const disc = trace * trace - 4 * det;
  const radius =
    disc >= 0 ? (Math.abs(trace) + Math.sqrt(disc)) / 2 : Math.sqrt(det);
  if (radius > 1 + PHYSICS_TOLERANCE) {
    let digits = 2;
    while (Number(radius.toFixed(digits)) <= 1) digits++;
    return `spring step map radius ${radius.toFixed(digits)} over 1 at 1/60 s`;
  }
  if (damping === 0 && k >= 4 - PHYSICS_TOLERANCE) {
    return `spring on its undamped boundary, dt²k/m ${k.toFixed(2)}`;
  }
  return undefined;
}

/**
 * A caller's `extraPhysics`, checked before any rigging against the model's
 * parameters (the rig's, then `extraParameters`'), the ids `extraParameters`
 * declared and the springs the rig builds for this layer set. Returns the
 * rigs with known keys only, `input` / `inputs` as given.
 */
export function checkExtraPhysics(
  list: unknown,
  declared: readonly IkiParameter[],
  extraIds: ReadonlySet<string>,
  rigSprings: readonly IkiPhysics[],
): IkiPhysics[] {
  if (!Array.isArray(list)) {
    throw new ExtraPhysicsError(
      `extraPhysics must be an array, got ${JSON.stringify(list)}`,
    );
  }
  if (list.length > MAX_EXTRA_PHYSICS) {
    throw new ExtraPhysicsError(
      `extraPhysics has ${list.length} entries; at most ${MAX_EXTRA_PHYSICS}`,
    );
  }
  const declaredIds = new Set(declared.map((p) => p.id));
  const rigOutputs = new Map(
    rigSprings.map((r) => [r.output.parameter, r.id] as const),
  );
  // Every entry's output, so an input naming a later one is refused too.
  const outputs = new Map<string, number>();
  list.forEach((entry: unknown, i) => {
    const out = isObject(entry) ? entry.output : undefined;
    if (isObject(out) && typeof out.parameter === "string") {
      if (!outputs.has(out.parameter)) outputs.set(out.parameter, i);
    }
  });
  const ids = new Set<string>();
  const num = (at: string, v: unknown): number => {
    if (!finite(v)) {
      throw new ExtraPhysicsError(
        `${at} must be a finite number, got ${JSON.stringify(v)}`,
      );
    }
    return v;
  };
  // Array.from, not forEach: a hole in a sparse list reaches the object check.
  return Array.from(list, (entry: unknown, i): IkiPhysics => {
    const at = `extraPhysics[${i}]`;
    if (!isObject(entry) || Array.isArray(entry)) {
      throw new ExtraPhysicsError(`${at} must be a plain object`);
    }
    checkedKeys(at, entry, EXTRA_PHYSICS_KEYS, ExtraPhysicsError);
    const { id, input, inputs, output, mass, stiffness, damping } = entry;
    if (typeof id !== "string" || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(id)) {
      throw new ExtraPhysicsError(
        `${at}.id must be a plain identifier (letters, digits, underscore; not starting with a digit), got ${JSON.stringify(id)}`,
      );
    }
    if (RIG_PHYSICS_IDS.has(id)) {
      throw new ExtraPhysicsError(
        `${at}.id "${id}" is the id of one of the rig's own hair springs, built or not for this layer set: pick a name of your own`,
      );
    }
    if (ids.has(id)) {
      throw new ExtraPhysicsError(`${at}.id "${id}" repeats an earlier entry`);
    }

    if (!isObject(output) || Array.isArray(output)) {
      throw new ExtraPhysicsError(`${at}.output must be a plain object`);
    }
    checkedKeys(`${at}.output`, output, PHYSICS_OUTPUT_KEYS, ExtraPhysicsError);
    const target = output.parameter;
    if (typeof target !== "string") {
      throw new ExtraPhysicsError(
        `${at}.output.parameter must be a string, got ${JSON.stringify(target)}`,
      );
    }
    if (rigOutputs.has(target)) {
      throw new ExtraPhysicsError(
        `${at}.output.parameter "${target}" is the output of the rig's spring "${rigOutputs.get(target)}"`,
      );
    }
    if (!extraIds.has(target)) {
      throw new ExtraPhysicsError(
        declaredIds.has(target)
          ? `${at}.output.parameter "${target}" is a parameter the rig declares: a spring drives only a parameter of extraParameters`
          : `${at}.output.parameter "${target}" is not declared: add it to extraParameters`,
      );
    }
    if (outputs.get(target) !== i) {
      throw new ExtraPhysicsError(
        `${at}.output.parameter "${target}" is already the output of extraPhysics[${outputs.get(target)}]`,
      );
    }
    const scale = num(`${at}.output.scale`, output.scale);

    if ((input === undefined) === (inputs === undefined)) {
      throw new ExtraPhysicsError(
        `${at} must carry exactly one of input and inputs`,
      );
    }
    if (
      inputs !== undefined &&
      (!Array.isArray(inputs) || inputs.length === 0)
    ) {
      throw new ExtraPhysicsError(`${at}.inputs must be a non-empty array`);
    }
    const seen = new Set<string>();
    const checkInput = (where: string, v: unknown): IkiPhysicsInput => {
      if (!isObject(v) || Array.isArray(v)) {
        throw new ExtraPhysicsError(`${where} must be a plain object`);
      }
      checkedKeys(where, v, PHYSICS_INPUT_KEYS, ExtraPhysicsError);
      const { parameter, mode } = v;
      if (typeof parameter !== "string" || !declaredIds.has(parameter)) {
        throw new ExtraPhysicsError(
          `${where}.parameter ${JSON.stringify(parameter)} is not a parameter the model declares`,
        );
      }
      if (rigOutputs.has(parameter)) {
        throw new ExtraPhysicsError(
          `${where}.parameter "${parameter}" is the output of the rig's spring "${rigOutputs.get(parameter)}": a spring is not fed by a spring`,
        );
      }
      if (outputs.has(parameter)) {
        throw new ExtraPhysicsError(
          `${where}.parameter "${parameter}" is the output of extraPhysics[${outputs.get(parameter)}]: a spring is not fed by a spring`,
        );
      }
      if (seen.has(parameter)) {
        throw new ExtraPhysicsError(
          `${where}.parameter "${parameter}" repeats an earlier input of the rig`,
        );
      }
      seen.add(parameter);
      if (mode !== undefined && mode !== "follow" && mode !== "lag") {
        throw new ExtraPhysicsError(
          `${where}.mode must be "follow" or "lag", got ${JSON.stringify(mode)}`,
        );
      }
      const weight = num(`${where}.weight`, v.weight);
      return { parameter, weight, ...(mode !== undefined ? { mode } : {}) };
    };
    const driver =
      inputs === undefined
        ? { input: checkInput(`${at}.input`, input) }
        : {
            inputs: Array.from(inputs as unknown[], (v, j) =>
              checkInput(`${at}.inputs[${j}]`, v),
            ),
          };

    const m = num(`${at}.mass`, mass);
    const k = num(`${at}.stiffness`, stiffness);
    const c = num(`${at}.damping`, damping);
    if (m <= 0) {
      throw new ExtraPhysicsError(`${at}.mass ${m} must be above 0`);
    }
    if (k <= 0) {
      throw new ExtraPhysicsError(`${at}.stiffness ${k} must be above 0`);
    }
    if (c < 0) {
      throw new ExtraPhysicsError(`${at}.damping ${c} must be 0 or more`);
    }
    const why = springWhy(m, k, c);
    if (why !== undefined) {
      throw new ExtraPhysicsError(
        `${at}: ${why}; the driver's 1/60 s step snaps such a spring back to rest again and again`,
      );
    }
    ids.add(id);
    return {
      id,
      ...driver,
      output: { parameter: target, scale },
      mass: m,
      stiffness: k,
      damping: c,
    };
  });
}
