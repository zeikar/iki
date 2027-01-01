import {
  IKI_FORMAT_VERSION,
  IKI_GENERATOR_LABEL_MAX,
  type IkiBinding,
  type IkiDeformer,
  type IkiDeformerBinding,
  type IkiGenerator,
  type IkiGrid2DKeyform,
  type IkiGrid2DWarp,
  type IkiGridKeyform,
  type IkiGridWarp,
  type IkiKeyform,
  type IkiMatrixChannel,
  type IkiMatrixDeformer,
  type IkiMesh,
  type IkiMeta,
  type IkiModel,
  type IkiOcclusion,
  type IkiParameter,
  type IkiPart,
  type IkiPhysics,
  type IkiPhysicsChain,
  type IkiPhysicsChainSegment,
  type IkiPhysicsInput,
  type IkiTexture,
  type IkiTransform,
  type IkiTransformChannel,
  type IkiUvRect,
  type IkiWarp,
  type IkiWarpDeformer,
} from "./types";
import { physicsInputs } from "./physics";
import {
  parseExpressions,
  parseLoops,
  parseMotions,
} from "./validate-animations";
import { IkiFormatError, isObject, num, str } from "./validate-primitives";

const TRANSFORM_CHANNELS: ReadonlySet<IkiTransformChannel> = new Set([
  "translateX",
  "translateY",
  "rotate",
  "scaleX",
  "scaleY",
  "opacity",
]);

const MATRIX_CHANNELS: ReadonlySet<IkiMatrixChannel> = new Set([
  "translateX",
  "translateY",
  "rotate",
  "scaleX",
  "scaleY",
]);

function parseNumberArray(value: unknown, path: string): number[] {
  if (!Array.isArray(value)) {
    throw new IkiFormatError(`${path} must be an array`);
  }
  // An index loop over the checked length: `.map` skips a sparse array's
  // holes and an overridden iterator can yield fewer entries than `length`.
  const out: number[] = [];
  for (let i = 0; i < value.length; i++)
    out.push(num(value[i], `${path}[${i}]`));
  return out;
}

function parseMesh(value: unknown, path: string): IkiMesh {
  if (!isObject(value)) throw new IkiFormatError(`${path} must be an object`);
  const vertices = parseNumberArray(value.vertices, `${path}.vertices`);
  const uvs = parseNumberArray(value.uvs, `${path}.uvs`);
  const indices = parseNumberArray(value.indices, `${path}.indices`);

  const componentCount = vertices.length;
  const vertexCount = componentCount / 2;

  if (componentCount % 2 !== 0) {
    throw new IkiFormatError(
      `${path}.vertices must have an even length (x,y pairs)`,
    );
  }
  if (componentCount < 6) {
    throw new IkiFormatError(
      `${path}.vertices must describe at least 3 vertices`,
    );
  }
  if (vertexCount > 65536) {
    throw new IkiFormatError(`${path}.vertices exceeds the 65536-vertex limit`);
  }
  if (uvs.length !== componentCount) {
    throw new IkiFormatError(`${path}.uvs length must equal vertices length`);
  }
  for (let i = 0; i < uvs.length; i++) {
    if (uvs[i] < 0 || uvs[i] > 1) {
      throw new IkiFormatError(`${path}.uvs[${i}] must be a number in 0..1`);
    }
  }
  if (indices.length === 0 || indices.length % 3 !== 0) {
    throw new IkiFormatError(
      `${path}.indices length must be a positive multiple of 3`,
    );
  }
  for (let i = 0; i < indices.length; i++) {
    const v = indices[i];
    if (!Number.isInteger(v) || v < 0 || v > vertexCount - 1) {
      throw new IkiFormatError(`${path}.indices[${i}] ${v} is out of range`);
    }
  }

  return { vertices, uvs, indices };
}

function parseKeyform(
  value: unknown,
  path: string,
  componentCount: number,
): IkiKeyform {
  if (!isObject(value)) throw new IkiFormatError(`${path} must be an object`);
  const kfValue = num(value.value, `${path}.value`);
  const offsets = parseNumberArray(value.offsets, `${path}.offsets`);
  if (offsets.length !== componentCount) {
    throw new IkiFormatError(
      `${path}.offsets length must equal mesh vertices length`,
    );
  }
  return { value: kfValue, offsets };
}

function parseWarp(
  value: unknown,
  path: string,
  paramDescriptors: ReadonlyMap<string, { min: number; max: number }>,
  componentCount: number,
): IkiWarp {
  if (!isObject(value)) throw new IkiFormatError(`${path} must be an object`);
  const parameter = str(value.parameter, `${path}.parameter`);
  const descriptor = paramDescriptors.get(parameter);
  if (!descriptor) {
    throw new IkiFormatError(
      `${path}.parameter "${parameter}" is not a declared parameter`,
    );
  }
  if (!Array.isArray(value.keyforms) || value.keyforms.length === 0) {
    throw new IkiFormatError(`${path}.keyforms must be a non-empty array`);
  }
  const keyforms = value.keyforms.map((kf, i) =>
    parseKeyform(kf, `${path}.keyforms[${i}]`, componentCount),
  );
  const { min, max } = descriptor;
  for (let i = 0; i < keyforms.length; i++) {
    const v = keyforms[i].value;
    if (v < min || v > max) {
      throw new IkiFormatError(
        `${path}.keyforms[${i}].value ${v} is outside parameter "${parameter}" range [${min},${max}]`,
      );
    }
  }
  for (let i = 1; i < keyforms.length; i++) {
    if (keyforms[i].value <= keyforms[i - 1].value) {
      throw new IkiFormatError(
        `${path}.keyforms must be sorted ascending by value`,
      );
    }
  }
  return { parameter, keyforms };
}

function parseGridKeyform(
  value: unknown,
  path: string,
  pointComponentCount: number,
): IkiGridKeyform {
  if (!isObject(value)) throw new IkiFormatError(`${path} must be an object`);
  const kfValue = num(value.value, `${path}.value`);
  const offsets = parseNumberArray(value.offsets, `${path}.offsets`);
  if (offsets.length !== pointComponentCount) {
    throw new IkiFormatError(
      `${path}.offsets length must equal grid.points length`,
    );
  }
  return { value: kfValue, offsets };
}

function parseGridWarp(
  value: unknown,
  path: string,
  paramDescriptors: ReadonlyMap<string, { min: number; max: number }>,
  pointComponentCount: number,
): IkiGridWarp {
  if (!isObject(value)) throw new IkiFormatError(`${path} must be an object`);
  const parameter = str(value.parameter, `${path}.parameter`);
  const descriptor = paramDescriptors.get(parameter);
  if (!descriptor) {
    throw new IkiFormatError(
      `${path}.parameter "${parameter}" is not a declared parameter`,
    );
  }
  if (!Array.isArray(value.keyforms) || value.keyforms.length === 0) {
    throw new IkiFormatError(`${path}.keyforms must be a non-empty array`);
  }
  const keyforms = value.keyforms.map((kf, i) =>
    parseGridKeyform(kf, `${path}.keyforms[${i}]`, pointComponentCount),
  );
  const { min, max } = descriptor;
  for (let i = 0; i < keyforms.length; i++) {
    const v = keyforms[i].value;
    if (v < min || v > max) {
      throw new IkiFormatError(
        `${path}.keyforms[${i}].value ${v} is outside parameter "${parameter}" range [${min},${max}]`,
      );
    }
  }
  for (let i = 1; i < keyforms.length; i++) {
    if (keyforms[i].value <= keyforms[i - 1].value) {
      throw new IkiFormatError(
        `${path}.keyforms must be sorted ascending by value`,
      );
    }
  }
  return { parameter, keyforms };
}

function parseGrid2DWarp(
  value: unknown,
  path: string,
  paramDescriptors: ReadonlyMap<string, { min: number; max: number }>,
  pointComponentCount: number,
  counted: string,
): IkiGrid2DWarp {
  if (!isObject(value)) throw new IkiFormatError(`${path} must be an object`);

  // All five fields are required for a complete 2D warp shape.
  if (
    value.parameter === undefined ||
    value.parameterY === undefined ||
    value.valuesX === undefined ||
    value.valuesY === undefined ||
    value.keyforms2d === undefined
  ) {
    throw new IkiFormatError(
      `${path} must declare parameter, parameterY, valuesX, valuesY, and keyforms2d`,
    );
  }

  const parameter = str(value.parameter, `${path}.parameter`);
  const descriptorX = paramDescriptors.get(parameter);
  if (!descriptorX) {
    throw new IkiFormatError(
      `${path}.parameter "${parameter}" is not a declared parameter`,
    );
  }

  const parameterY = str(value.parameterY, `${path}.parameterY`);
  const descriptorY = paramDescriptors.get(parameterY);
  if (!descriptorY) {
    throw new IkiFormatError(
      `${path}.parameterY "${parameterY}" is not a declared parameter`,
    );
  }

  if (parameter === parameterY) {
    throw new IkiFormatError(
      `${path}.parameter and ${path}.parameterY must be different (a parameter cannot drive both axes)`,
    );
  }

  const valuesX = parseNumberArray(value.valuesX, `${path}.valuesX`);
  if (valuesX.length < 2) {
    throw new IkiFormatError(
      `${path}.valuesX must have at least 2 entries (a 2D warp needs ≥2 stops per axis)`,
    );
  }
  for (let i = 0; i < valuesX.length; i++) {
    const v = valuesX[i];
    if (v < descriptorX.min || v > descriptorX.max) {
      throw new IkiFormatError(
        `${path}.valuesX[${i}] ${v} is outside parameter "${parameter}" range [${descriptorX.min},${descriptorX.max}]`,
      );
    }
  }
  for (let i = 1; i < valuesX.length; i++) {
    if (valuesX[i] <= valuesX[i - 1]) {
      throw new IkiFormatError(`${path}.valuesX must be strictly ascending`);
    }
  }

  const valuesY = parseNumberArray(value.valuesY, `${path}.valuesY`);
  if (valuesY.length < 2) {
    throw new IkiFormatError(
      `${path}.valuesY must have at least 2 entries (a 2D warp needs ≥2 stops per axis)`,
    );
  }
  for (let i = 0; i < valuesY.length; i++) {
    const v = valuesY[i];
    if (v < descriptorY.min || v > descriptorY.max) {
      throw new IkiFormatError(
        `${path}.valuesY[${i}] ${v} is outside parameter "${parameterY}" range [${descriptorY.min},${descriptorY.max}]`,
      );
    }
  }
  for (let i = 1; i < valuesY.length; i++) {
    if (valuesY[i] <= valuesY[i - 1]) {
      throw new IkiFormatError(`${path}.valuesY must be strictly ascending`);
    }
  }

  if (!Array.isArray(value.keyforms2d)) {
    throw new IkiFormatError(`${path}.keyforms2d must be an array`);
  }
  const expectedCount = valuesX.length * valuesY.length;
  if (value.keyforms2d.length !== expectedCount) {
    throw new IkiFormatError(
      `${path}.keyforms2d length ${value.keyforms2d.length} must equal valuesX.length * valuesY.length = ${expectedCount}`,
    );
  }
  const keyforms2d: IkiGrid2DKeyform[] = [];
  for (let k = 0; k < value.keyforms2d.length; k++) {
    const kf: unknown = value.keyforms2d[k];
    if (!isObject(kf)) {
      throw new IkiFormatError(`${path}.keyforms2d[${k}] must be an object`);
    }
    const offsets = parseNumberArray(
      kf.offsets,
      `${path}.keyforms2d[${k}].offsets`,
    );
    if (offsets.length !== pointComponentCount) {
      throw new IkiFormatError(
        `${path}.keyforms2d[${k}].offsets length must equal ${counted} length`,
      );
    }
    keyforms2d.push({ offsets });
  }

  return { parameter, parameterY, valuesX, valuesY, keyforms2d };
}

const GRID_REGULARITY_ERROR =
  "must be a regular axis-aligned grid (row 0 top / largest y, column 0 left / smallest x, strictly ordered, nonzero spacing)";

function checkGridRegularity(
  points: number[],
  cols: number,
  rows: number,
  path: string,
): void {
  const eps = 1e-6;
  // Derive per-column x and per-row y from row 0 and column 0
  const colX: number[] = [];
  for (let c = 0; c <= cols; c++) {
    colX.push(points[c * 2]);
  }
  const rowY: number[] = [];
  for (let r = 0; r <= rows; r++) {
    rowY.push(points[r * (cols + 1) * 2 + 1]);
  }
  // Column x must strictly increase
  for (let c = 1; c <= cols; c++) {
    if (colX[c] <= colX[c - 1]) {
      throw new IkiFormatError(`${path}.grid.points ${GRID_REGULARITY_ERROR}`);
    }
  }
  // Row y must strictly decrease (row 0 = top = largest y, +y up)
  for (let r = 1; r <= rows; r++) {
    if (rowY[r] >= rowY[r - 1]) {
      throw new IkiFormatError(`${path}.grid.points ${GRID_REGULARITY_ERROR}`);
    }
  }
  // Every point must match its column's x and row's y within epsilon
  for (let r = 0; r <= rows; r++) {
    for (let c = 0; c <= cols; c++) {
      const idx = (r * (cols + 1) + c) * 2;
      const px = points[idx];
      const py = points[idx + 1];
      if (Math.abs(px - colX[c]) > eps || Math.abs(py - rowY[r]) > eps) {
        throw new IkiFormatError(
          `${path}.grid.points ${GRID_REGULARITY_ERROR}`,
        );
      }
    }
  }
}

function parseWarpDeformer(
  value: unknown,
  path: string,
  paramDescriptors: ReadonlyMap<string, { min: number; max: number }>,
): IkiWarpDeformer {
  if (!isObject(value)) throw new IkiFormatError(`${path} must be an object`);
  const id = str(value.id, `${path}.id`);
  const parent =
    value.parent === undefined
      ? undefined
      : str(value.parent, `${path}.parent`);

  const grid = value.grid;
  if (!isObject(grid)) {
    throw new IkiFormatError(`${path}.grid must be an object`);
  }

  const colsRaw = grid.cols;
  if (!Number.isInteger(colsRaw) || (colsRaw as number) <= 0) {
    throw new IkiFormatError(`${path}.grid.cols must be a positive integer`);
  }
  const cols = colsRaw as number;

  const rowsRaw = grid.rows;
  if (!Number.isInteger(rowsRaw) || (rowsRaw as number) <= 0) {
    throw new IkiFormatError(`${path}.grid.rows must be a positive integer`);
  }
  const rows = rowsRaw as number;

  const points = parseNumberArray(grid.points, `${path}.grid.points`);
  const expected = 2 * (cols + 1) * (rows + 1);
  if (points.length !== expected) {
    throw new IkiFormatError(
      `${path}.grid.points length ${points.length} must equal 2*(cols+1)*(rows+1) = ${expected}`,
    );
  }

  checkGridRegularity(points, cols, rows, path);

  // A warp deformer carries EITHER warps (1D) XOR warp2d (2D) — reject both.
  // An empty warps array is treated as absent (it contributes nothing at runtime);
  // only a non-empty warps array conflicts with warp2d.
  if (
    Array.isArray(value.warps) &&
    value.warps.length > 0 &&
    value.warp2d !== undefined
  ) {
    throw new IkiFormatError(
      `${path}: a warp deformer declares only one of warps (1D) or warp2d (2D), not both`,
    );
  }

  let warps: IkiWarpDeformer["warps"];
  if (value.warps !== undefined) {
    if (!Array.isArray(value.warps)) {
      throw new IkiFormatError(`${path}.warps must be an array`);
    }
    warps = value.warps.map((w, i) =>
      parseGridWarp(w, `${path}.warps[${i}]`, paramDescriptors, points.length),
    );
    // A repeated parameter is just one entry with summed keyforms, so one entry
    // per parameter keeps the shape canonical.
    const seen = new Map<string, number>();
    warps.forEach((w, i) => {
      const first = seen.get(w.parameter);
      if (first !== undefined) {
        throw new IkiFormatError(
          `${path}.warps[${i}].parameter "${w.parameter}" is already driven by warps[${first}] (one grid warp per parameter)`,
        );
      }
      seen.set(w.parameter, i);
    });
  }

  let warp2d: IkiWarpDeformer["warp2d"];
  if (value.warp2d !== undefined) {
    warp2d = parseGrid2DWarp(
      value.warp2d,
      `${path}.warp2d`,
      paramDescriptors,
      points.length,
      "grid.points",
    );
    // Normalize: an inert empty warps array alongside warp2d is dropped so the
    // output model satisfies the XOR contract (EITHER warps XOR warp2d, not both).
    if (warps !== undefined && warps.length === 0) {
      warps = undefined;
    }
  }

  return {
    kind: "warp",
    id,
    parent,
    grid: { cols, rows, points },
    warps,
    warp2d,
  };
}

function parseColor(
  value: unknown,
  path: string,
): [number, number, number, number] {
  if (!Array.isArray(value) || value.length !== 4) {
    throw new IkiFormatError(`${path} must be an array of 4 numbers (RGBA)`);
  }
  for (let i = 0; i < 4; i++) {
    const channel = value[i];
    if (
      typeof channel !== "number" ||
      !Number.isFinite(channel) ||
      channel < 0 ||
      channel > 1
    ) {
      throw new IkiFormatError(`${path}[${i}] must be a number in 0..1`);
    }
  }
  return [value[0], value[1], value[2], value[3]];
}

function parseUvField(value: unknown, path: string): number {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < 0 ||
    value > 1
  ) {
    throw new IkiFormatError(`${path} must be a number in 0..1`);
  }
  return value;
}

const UV_EPSILON = 1e-9;

function parseUvRect(value: unknown, path: string): IkiUvRect {
  if (!isObject(value)) throw new IkiFormatError(`${path} must be an object`);
  const x = parseUvField(value.x, `${path}.x`);
  const y = parseUvField(value.y, `${path}.y`);
  const width = parseUvField(value.width, `${path}.width`);
  const height = parseUvField(value.height, `${path}.height`);
  if (x + width > 1 + UV_EPSILON || y + height > 1 + UV_EPSILON) {
    throw new IkiFormatError(`${path} exceeds atlas bounds`);
  }
  return { x, y, width, height };
}

function parseTexture(value: unknown, path: string): IkiTexture {
  if (!isObject(value)) throw new IkiFormatError(`${path} must be an object`);
  const source = str(value.source, `${path}.source`);
  if (!source.startsWith("data:image/")) {
    throw new IkiFormatError(
      `${path}.source must be a data:image/ URI (external sources are not supported yet)`,
    );
  }
  return { source };
}

function parseParameter(value: unknown, path: string): IkiParameter {
  if (!isObject(value)) throw new IkiFormatError(`${path} must be an object`);
  return {
    id: str(value.id, `${path}.id`),
    name:
      value.name === undefined ? undefined : str(value.name, `${path}.name`),
    min: num(value.min, `${path}.min`),
    max: num(value.max, `${path}.max`),
    default: num(value.default, `${path}.default`),
  };
}

function parseBinding(
  value: unknown,
  path: string,
  validParameters: ReadonlySet<string>,
): IkiBinding {
  if (!isObject(value)) throw new IkiFormatError(`${path} must be an object`);
  const channel = value.channel;
  if (
    typeof channel !== "string" ||
    !TRANSFORM_CHANNELS.has(channel as IkiTransformChannel)
  ) {
    throw new IkiFormatError(
      `${path}.channel must be one of ${[...TRANSFORM_CHANNELS].join(", ")}`,
    );
  }
  const parameter = str(value.parameter, `${path}.parameter`);
  if (!validParameters.has(parameter)) {
    throw new IkiFormatError(
      `${path}.parameter "${parameter}" is not a declared parameter`,
    );
  }
  return {
    parameter,
    channel: channel as IkiTransformChannel,
    from: num(value.from, `${path}.from`),
    to: num(value.to, `${path}.to`),
  };
}

function parsePhysicsInput(
  value: unknown,
  path: string,
  validParameters: ReadonlySet<string>,
): IkiPhysicsInput {
  if (!isObject(value)) throw new IkiFormatError(`${path} must be an object`);
  const parameter = str(value.parameter, `${path}.parameter`);
  if (!validParameters.has(parameter)) {
    throw new IkiFormatError(
      `${path}.parameter "${parameter}" is not a declared parameter`,
    );
  }
  const input: IkiPhysicsInput = {
    parameter,
    weight: num(value.weight, `${path}.weight`),
  };
  // Added only when declared, so a follow input without it round-trips unchanged.
  const mode = value.mode;
  if (mode !== undefined) {
    if (mode !== "follow" && mode !== "lag") {
      throw new IkiFormatError(`${path}.mode must be "follow" or "lag"`);
    }
    input.mode = mode;
  }
  return input;
}

function parsePhysics(
  value: unknown,
  path: string,
  validParameters: ReadonlySet<string>,
): IkiPhysics {
  if (!isObject(value)) throw new IkiFormatError(`${path} must be an object`);
  const id = str(value.id, `${path}.id`);
  // A rig carries EITHER input XOR inputs — exactly one; only the given one is
  // kept, so an existing single-input rig parses to the same object.
  if (value.input !== undefined && value.inputs !== undefined) {
    throw new IkiFormatError(
      `${path}: a physics rig declares only one of input or inputs, not both`,
    );
  }
  if (value.input === undefined && value.inputs === undefined) {
    throw new IkiFormatError(
      `${path}: a physics rig must declare input or inputs`,
    );
  }
  let drivers: Pick<IkiPhysics, "input" | "inputs">;
  if (value.inputs !== undefined) {
    if (!Array.isArray(value.inputs) || value.inputs.length === 0) {
      throw new IkiFormatError(`${path}.inputs must be a non-empty array`);
    }
    const inputs = value.inputs.map((entry, j) =>
      parsePhysicsInput(entry, `${path}.inputs[${j}]`, validParameters),
    );
    // One entry per parameter keeps each value's share and mode in one place.
    const seen = new Map<string, number>();
    inputs.forEach((entry, j) => {
      const first = seen.get(entry.parameter);
      if (first !== undefined) {
        throw new IkiFormatError(
          `${path}.inputs[${j}].parameter "${entry.parameter}" duplicates inputs[${first}]`,
        );
      }
      seen.set(entry.parameter, j);
    });
    drivers = { inputs };
  } else {
    drivers = {
      input: parsePhysicsInput(value.input, `${path}.input`, validParameters),
    };
  }
  if (!isObject(value.output)) {
    throw new IkiFormatError(`${path}.output must be an object`);
  }
  const outputParameter = str(
    value.output.parameter,
    `${path}.output.parameter`,
  );
  if (!validParameters.has(outputParameter)) {
    throw new IkiFormatError(
      `${path}.output.parameter "${outputParameter}" is not a declared parameter`,
    );
  }
  const scale = num(value.output.scale, `${path}.output.scale`);
  const mass = num(value.mass, `${path}.mass`);
  const stiffness = num(value.stiffness, `${path}.stiffness`);
  const damping = num(value.damping, `${path}.damping`);
  if (mass <= 0) throw new IkiFormatError(`${path}.mass must be > 0`);
  if (stiffness <= 0) throw new IkiFormatError(`${path}.stiffness must be > 0`);
  if (damping < 0) throw new IkiFormatError(`${path}.damping must be >= 0`);
  const rig: IkiPhysics = {
    id,
    ...drivers,
    output: { parameter: outputParameter, scale },
    mass,
    stiffness,
    damping,
  };
  physicsInputs(rig).forEach((entry, j) => {
    if (entry.parameter === outputParameter) {
      const label = rig.inputs ? `inputs[${j}]` : "input";
      throw new IkiFormatError(
        `${path}: ${label}.parameter and output.parameter must differ (anti-feedback)`,
      );
    }
  });
  return rig;
}

function parsePhysicsChainSegment(
  value: unknown,
  path: string,
  validParameters: ReadonlySet<string>,
): IkiPhysicsChainSegment {
  if (!isObject(value)) throw new IkiFormatError(`${path} must be an object`);
  if (!isObject(value.output)) {
    throw new IkiFormatError(`${path}.output must be an object`);
  }
  const outputParameter = str(
    value.output.parameter,
    `${path}.output.parameter`,
  );
  if (!validParameters.has(outputParameter)) {
    throw new IkiFormatError(
      `${path}.output.parameter "${outputParameter}" is not a declared parameter`,
    );
  }
  const scale = num(value.output.scale, `${path}.output.scale`);
  const restAngle =
    value.restAngle === undefined
      ? undefined
      : num(value.restAngle, `${path}.restAngle`);
  const mass = num(value.mass, `${path}.mass`);
  const stiffness = num(value.stiffness, `${path}.stiffness`);
  const damping = num(value.damping, `${path}.damping`);
  if (mass <= 0) throw new IkiFormatError(`${path}.mass must be > 0`);
  if (stiffness < 0) throw new IkiFormatError(`${path}.stiffness must be >= 0`);
  if (damping < 0) throw new IkiFormatError(`${path}.damping must be >= 0`);
  return {
    output: { parameter: outputParameter, scale },
    restAngle,
    mass,
    stiffness,
    damping,
  };
}

function parsePhysicsChain(
  value: unknown,
  path: string,
  validParameters: ReadonlySet<string>,
  matrixDeformerIds: ReadonlySet<string>,
): IkiPhysicsChain {
  if (!isObject(value)) throw new IkiFormatError(`${path} must be an object`);
  const id = str(value.id, `${path}.id`);
  if (!isObject(value.gravity)) {
    throw new IkiFormatError(`${path}.gravity must be an object`);
  }
  const gravityAngle = num(value.gravity.angle, `${path}.gravity.angle`);
  const gravityStrength = num(
    value.gravity.strength,
    `${path}.gravity.strength`,
  );
  if (gravityStrength < 0) {
    throw new IkiFormatError(`${path}.gravity.strength must be >= 0`);
  }
  const anchorDeformer = str(value.anchorDeformer, `${path}.anchorDeformer`);
  if (!matrixDeformerIds.has(anchorDeformer)) {
    throw new IkiFormatError(
      `${path}.anchorDeformer "${anchorDeformer}" must reference a declared matrix deformer`,
    );
  }
  if (!Array.isArray(value.segments)) {
    throw new IkiFormatError(`${path}.segments must be an array`);
  }
  if (value.segments.length < 1) {
    throw new IkiFormatError(`${path}.segments must be non-empty`);
  }
  const segments = value.segments.map((s, i) =>
    parsePhysicsChainSegment(s, `${path}.segments[${i}]`, validParameters),
  );
  return {
    id,
    anchorDeformer,
    gravity: { angle: gravityAngle, strength: gravityStrength },
    segments,
  };
}

function parseTransform(value: unknown, path: string): IkiTransform {
  if (!isObject(value)) throw new IkiFormatError(`${path} must be an object`);
  return {
    x: num(value.x, `${path}.x`),
    y: num(value.y, `${path}.y`),
    rotation:
      value.rotation === undefined
        ? undefined
        : num(value.rotation, `${path}.rotation`),
    scaleX:
      value.scaleX === undefined
        ? undefined
        : num(value.scaleX, `${path}.scaleX`),
    scaleY:
      value.scaleY === undefined
        ? undefined
        : num(value.scaleY, `${path}.scaleY`),
    opacity:
      value.opacity === undefined
        ? undefined
        : num(value.opacity, `${path}.opacity`),
  };
}

function parseDeformerBinding(
  value: unknown,
  path: string,
  validParameters: ReadonlySet<string>,
): IkiDeformerBinding {
  if (!isObject(value)) throw new IkiFormatError(`${path} must be an object`);
  const channel = value.channel;
  if (channel === "opacity") {
    throw new IkiFormatError(
      `${path}.channel "opacity" is not supported on a deformer`,
    );
  }
  if (
    typeof channel !== "string" ||
    !MATRIX_CHANNELS.has(channel as IkiMatrixChannel)
  ) {
    throw new IkiFormatError(
      `${path}.channel must be one of ${[...MATRIX_CHANNELS].join(", ")}`,
    );
  }
  const parameter = str(value.parameter, `${path}.parameter`);
  if (!validParameters.has(parameter)) {
    throw new IkiFormatError(
      `${path}.parameter "${parameter}" is not a declared parameter`,
    );
  }
  return {
    parameter,
    channel: channel as IkiMatrixChannel,
    from: num(value.from, `${path}.from`),
    to: num(value.to, `${path}.to`),
  };
}

function parseDeformer(
  value: unknown,
  path: string,
  validParameters: ReadonlySet<string>,
): IkiMatrixDeformer {
  if (!isObject(value)) throw new IkiFormatError(`${path} must be an object`);
  const id = str(value.id, `${path}.id`);

  const pivot = value.pivot;
  if (!isObject(pivot)) {
    throw new IkiFormatError(`${path}.pivot must be an object`);
  }

  let transform: IkiMatrixDeformer["transform"];
  if (value.transform !== undefined) {
    if (!isObject(value.transform)) {
      throw new IkiFormatError(`${path}.transform must be an object`);
    }
    if (value.transform.opacity !== undefined) {
      throw new IkiFormatError(
        `${path}.transform.opacity is not supported on a deformer (matrix-only)`,
      );
    }
    const raw = parseTransform(value.transform, `${path}.transform`);
    // Strip opacity — IkiDeformerTransform is Omit<IkiTransform, "opacity">
    const { opacity: _opacity, ...rest } = raw;
    transform = rest;
  }

  const bindings = value.bindings;
  if (bindings !== undefined && !Array.isArray(bindings)) {
    throw new IkiFormatError(`${path}.bindings must be an array`);
  }

  return {
    id,
    parent:
      value.parent === undefined
        ? undefined
        : str(value.parent, `${path}.parent`),
    pivot: {
      x: num(pivot.x, `${path}.pivot.x`),
      y: num(pivot.y, `${path}.pivot.y`),
    },
    transform,
    bindings: bindings?.map((b, i) =>
      parseDeformerBinding(b, `${path}.bindings[${i}]`, validParameters),
    ),
  };
}

function parseOcclusion(
  value: unknown,
  path: string,
  paramDescriptors: ReadonlyMap<string, { min: number; max: number }>,
): IkiOcclusion {
  if (!isObject(value)) throw new IkiFormatError(`${path} must be an object`);
  if (!Array.isArray(value.by) || value.by.length === 0) {
    throw new IkiFormatError(`${path}.by must be a non-empty array`);
  }
  const by = value.by.map((id, j) => str(id, `${path}.by[${j}]`));
  const parameter = str(value.parameter, `${path}.parameter`);
  const descriptor = paramDescriptors.get(parameter);
  if (!descriptor) {
    throw new IkiFormatError(
      `${path}.parameter "${parameter}" is not a declared parameter`,
    );
  }
  if (!Array.isArray(value.stops) || value.stops.length === 0) {
    throw new IkiFormatError(`${path}.stops must be a non-empty array`);
  }
  const { min, max } = descriptor;
  const stops = value.stops.map((stop, k) => {
    const at = `${path}.stops[${k}]`;
    if (!isObject(stop)) throw new IkiFormatError(`${at} must be an object`);
    const v = num(stop.value, `${at}.value`);
    if (v < min || v > max) {
      throw new IkiFormatError(
        `${at}.value ${v} is outside parameter "${parameter}" range [${min},${max}]`,
      );
    }
    const amount = num(stop.amount, `${at}.amount`);
    if (amount < 0 || amount > 1) {
      throw new IkiFormatError(`${at}.amount must be a number in 0..1`);
    }
    return { value: v, amount };
  });
  for (let k = 1; k < stops.length; k++) {
    if (stops[k].value <= stops[k - 1].value) {
      throw new IkiFormatError(
        `${path}.stops[${k}].value must be strictly ascending`,
      );
    }
  }
  return { by, parameter, stops };
}

// Rebuilt field by field: a new IkiPart field must be copied here, or the
// parsed model silently drops it (which is also how an older engine loads a
// newer model without the field).
function parsePart(
  value: unknown,
  path: string,
  validParameters: ReadonlySet<string>,
  paramDescriptors: ReadonlyMap<string, { min: number; max: number }>,
  texturesCount: number,
): IkiPart {
  if (!isObject(value)) throw new IkiFormatError(`${path} must be an object`);
  const transform = value.transform;
  if (!isObject(transform)) {
    throw new IkiFormatError(`${path}.transform must be an object`);
  }
  const bindings = value.bindings;
  if (bindings !== undefined && !Array.isArray(bindings)) {
    throw new IkiFormatError(`${path}.bindings must be an array`);
  }

  let texture: IkiPart["texture"];
  if (value.texture !== undefined) {
    if (!isObject(value.texture)) {
      throw new IkiFormatError(`${path}.texture must be an object`);
    }
    const rawIndex = value.texture.index;
    if (
      typeof rawIndex !== "number" ||
      !Number.isInteger(rawIndex) ||
      rawIndex < 0 ||
      rawIndex >= texturesCount
    ) {
      throw new IkiFormatError(
        `${path}.texture.index ${rawIndex ?? "(missing)"} is not a declared texture`,
      );
    }
    texture = {
      index: rawIndex,
      uv: parseUvRect(value.texture.uv, `${path}.texture.uv`),
    };
  }

  let mesh: IkiPart["mesh"];
  if (value.mesh !== undefined) {
    mesh = parseMesh(value.mesh, `${path}.mesh`);
  }
  const componentCount = mesh ? mesh.vertices.length : 0;

  let warps: IkiPart["warps"];
  if (value.warps !== undefined) {
    if (!Array.isArray(value.warps)) {
      throw new IkiFormatError(`${path}.warps must be an array`);
    }
    if (mesh === undefined) {
      throw new IkiFormatError(`${path}.warps requires a mesh`);
    }
    warps = value.warps.map((w, i) =>
      parseWarp(w, `${path}.warps[${i}]`, paramDescriptors, componentCount),
    );
  }

  // Unlike a deformer's, a part's warp2d and warps2d sum with its warps (no
  // either-or).
  let warp2d: IkiPart["warp2d"];
  if (value.warp2d !== undefined) {
    if (mesh === undefined) {
      throw new IkiFormatError(`${path}.warp2d requires a mesh`);
    }
    warp2d = parseGrid2DWarp(
      value.warp2d,
      `${path}.warp2d`,
      paramDescriptors,
      componentCount,
      "mesh.vertices",
    );
  }

  let warps2d: IkiPart["warps2d"];
  if (value.warps2d !== undefined) {
    if (!Array.isArray(value.warps2d)) {
      throw new IkiFormatError(`${path}.warps2d must be an array`);
    }
    if (mesh === undefined) {
      throw new IkiFormatError(`${path}.warps2d requires a mesh`);
    }
    warps2d = value.warps2d.map((w, i) =>
      parseGrid2DWarp(
        w,
        `${path}.warps2d[${i}]`,
        paramDescriptors,
        componentCount,
        "mesh.vertices",
      ),
    );
  }

  let clip: IkiPart["clip"];
  if (value.clip !== undefined) {
    if (!isObject(value.clip)) {
      throw new IkiFormatError(`${path}.clip must be an object`);
    }
    const masks = value.clip.masks;
    if (!Array.isArray(masks)) {
      throw new IkiFormatError(`${path}.clip.masks must be an array`);
    }
    if (masks.length === 0) {
      throw new IkiFormatError(`${path}.clip.masks must not be empty`);
    }
    clip = {
      masks: masks.map((m, j) => str(m, `${path}.clip.masks[${j}]`)),
    };
  }

  // Added only when declared, so a part without it gains no key.
  const occlusion: Pick<IkiPart, "occlusion"> = {};
  if (value.occlusion !== undefined) {
    occlusion.occlusion = parseOcclusion(
      value.occlusion,
      `${path}.occlusion`,
      paramDescriptors,
    );
  }

  return {
    id: str(value.id, `${path}.id`),
    color: parseColor(value.color, `${path}.color`),
    width: num(value.width, `${path}.width`),
    height: num(value.height, `${path}.height`),
    transform: parseTransform(transform, `${path}.transform`),
    order: num(value.order, `${path}.order`),
    bindings: bindings?.map((b, i) =>
      parseBinding(b, `${path}.bindings[${i}]`, validParameters),
    ),
    texture,
    deformer:
      value.deformer === undefined
        ? undefined
        : str(value.deformer, `${path}.deformer`),
    mesh,
    warps,
    // Added only when declared, so a part without it gains no key.
    ...(warp2d ? { warp2d } : {}),
    ...(warps2d ? { warps2d } : {}),
    clip,
    ...occlusion,
  };
}

/**
 * A label shown to people: not blank, at most `max` characters (UTF-16 code
 * units) long and free of control characters (line separators and direction
 * overrides among them).
 */
function label(
  value: unknown,
  path: string,
  max = IKI_GENERATOR_LABEL_MAX,
): string {
  const text = str(value, path);
  if (text.length > max) {
    throw new IkiFormatError(`${path} must be at most ${max} characters`);
  }
  if (text.trim() === "") {
    throw new IkiFormatError(`${path} must not be blank`);
  }
  // C0 and C1 controls, the line and paragraph separators, and the
  // direction overrides and isolates.
  if (
    /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/.test(
      text,
    )
  ) {
    throw new IkiFormatError(`${path} must not contain a control character`);
  }
  return text;
}

/**
 * Validates a model's `generator` (see {@link IkiGenerator}): `tool`, and
 * `rigger`, `plugin` and each of `models` where present, all labels. Throws
 * {@link IkiFormatError} naming the field under `path`.
 */
export function parseIkiGenerator(
  input: unknown,
  path = "generator",
): IkiGenerator {
  if (!isObject(input)) throw new IkiFormatError(`${path} must be an object`);
  const generator: IkiGenerator = { tool: label(input.tool, `${path}.tool`) };
  for (const key of ["rigger", "plugin"] as const) {
    if (input[key] !== undefined) {
      generator[key] = label(input[key], `${path}.${key}`);
    }
  }
  const { models } = input;
  if (models !== undefined) {
    if (!isObject(models)) {
      throw new IkiFormatError(`${path}.models must be an object`);
    }
    generator.models = {};
    for (const key of ["picture", "layers", "agent"] as const) {
      if (models[key] !== undefined) {
        generator.models[key] = label(models[key], `${path}.models.${key}`);
      }
    }
  }
  return generator;
}

/** Whether a host may show `text` as a link: no `javascript:`, no `data:`,
 *  nothing the URL parser throws on, and no credentials to publish. */
function isWebAddress(text: string): boolean {
  if (!/^https?:\/\/\S+$/i.test(text)) return false;
  try {
    const url = new URL(text);
    return url.username === "" && url.password === "";
  } catch {
    return false;
  }
}

/** Validates a model's `meta` (see {@link IkiMeta}). Throws
 *  {@link IkiFormatError} naming the field under `path`. */
export function parseIkiMeta(input: unknown, path = "meta"): IkiMeta {
  if (!isObject(input)) throw new IkiFormatError(`${path} must be an object`);
  const meta: IkiMeta = {};
  for (const key of ["author", "license"] as const) {
    if (input[key] !== undefined) {
      meta[key] = label(input[key], `${path}.${key}`);
    }
  }
  if (input.source !== undefined) {
    meta.source = label(input.source, `${path}.source`, 2048);
    if (!isWebAddress(meta.source)) {
      throw new IkiFormatError(
        `${path}.source must be an http or https address, with no user name or password`,
      );
    }
  }
  if (input.created !== undefined) {
    meta.created = str(input.created, `${path}.created`);
    const day = /^\d{4}-\d{2}-\d{2}$/.test(meta.created)
      ? new Date(`${meta.created}T00:00:00Z`)
      : new Date(NaN);
    // A day no calendar has either fails to parse or rolls over.
    if (
      Number.isNaN(day.getTime()) ||
      day.toISOString().slice(0, 10) !== meta.created
    ) {
      throw new IkiFormatError(`${path}.created must be a date, YYYY-MM-DD`);
    }
  }
  return meta;
}

/**
 * The names a model's `requires` may hold (see {@link IkiModel.requires}). A
 * field added from here on gets a name here when a reader that dropped it would
 * draw the model wrong, and what writes the field lists the name.
 */
const KNOWN_FEATURES: ReadonlySet<string> = new Set();

function parseRequires(input: unknown): string[] {
  if (!Array.isArray(input)) {
    throw new IkiFormatError("requires must be an array");
  }
  return input.map((value, i) => {
    const feature = label(value, `requires[${i}]`);
    if (!KNOWN_FEATURES.has(feature)) {
      throw new IkiFormatError(
        `requires[${i}] "${feature}" is a feature this version of Iki does not know; update @ikijs/format and @ikijs/engine to open this model`,
      );
    }
    return feature;
  });
}

/**
 * Validate and normalize arbitrary input into an {@link IkiModel}.
 * Throws {@link IkiFormatError} with a path-qualified message on bad input.
 */
export function parseIkiModel(input: unknown): IkiModel {
  if (!isObject(input)) throw new IkiFormatError("model must be an object");

  const version = num(input.version, "version");
  if (version !== IKI_FORMAT_VERSION) {
    throw new IkiFormatError(
      `unsupported version ${version}; expected ${IKI_FORMAT_VERSION}`,
    );
  }
  // Before the rest: what a feature brings may fail a check below, with a
  // message that does not name the cause.
  const requires =
    input.requires !== undefined ? parseRequires(input.requires) : undefined;

  if (!isObject(input.canvas)) {
    throw new IkiFormatError("canvas must be an object");
  }
  // Strictly positive: the renderer fits the model by dividing through these,
  // so 0 collapses the frame and a negative extent silently mirrors everything.
  const canvasWidth = num(input.canvas.width, "canvas.width");
  const canvasHeight = num(input.canvas.height, "canvas.height");
  if (canvasWidth <= 0) {
    throw new IkiFormatError("canvas.width must be > 0");
  }
  if (canvasHeight <= 0) {
    throw new IkiFormatError("canvas.height must be > 0");
  }
  if (!Array.isArray(input.parameters)) {
    throw new IkiFormatError("parameters must be an array");
  }
  if (!Array.isArray(input.parts)) {
    throw new IkiFormatError("parts must be an array");
  }

  const parameters = input.parameters.map((p, i) =>
    parseParameter(p, `parameters[${i}]`),
  );

  const declaredIds = new Set<string>();
  const paramDescriptors = new Map<string, { min: number; max: number }>();
  for (const param of parameters) {
    if (declaredIds.has(param.id)) {
      throw new IkiFormatError(`duplicate parameter id "${param.id}"`);
    }
    declaredIds.add(param.id);
    paramDescriptors.set(param.id, { min: param.min, max: param.max });
  }

  let textures: IkiTexture[] | undefined;
  if (input.textures !== undefined) {
    if (!Array.isArray(input.textures)) {
      throw new IkiFormatError("textures must be an array");
    }
    textures = input.textures.map((t, i) => parseTexture(t, `textures[${i}]`));
  }
  const texturesCount = textures?.length ?? 0;

  // Parse parts (deformer field collected here; cross-check after deformers are known)
  const parts = input.parts.map((p, i) =>
    parsePart(p, `parts[${i}]`, declaredIds, paramDescriptors, texturesCount),
  );

  // Part ids must be unique: clip (mask) references and the engine's id→index
  // resolution both key on the part id, so a duplicate id is ambiguous.
  const partIndexById = new Map<string, number>();
  for (let i = 0; i < parts.length; i++) {
    const { id } = parts[i];
    const prev = partIndexById.get(id);
    if (prev !== undefined) {
      throw new IkiFormatError(
        `parts[${i}].id "${id}" collides with parts[${prev}].id`,
      );
    }
    partIndexById.set(id, i);
  }

  // Parse deformers (optional)
  let deformers: IkiDeformer[] | undefined;
  if (input.deformers !== undefined) {
    if (!Array.isArray(input.deformers)) {
      throw new IkiFormatError("deformers must be an array");
    }
    deformers = input.deformers.map((d, i) => {
      const path = `deformers[${i}]`;
      if (!isObject(d)) throw new IkiFormatError(`${path} must be an object`);
      const kind = d.kind;
      if (kind === "warp") return parseWarpDeformer(d, path, paramDescriptors);
      if (kind === undefined || kind === "matrix")
        return parseDeformer(d, path, declaredIds);
      throw new IkiFormatError(
        `${path}.kind "${kind}" is not a known deformer kind`,
      );
    });
  }

  // Shared namespace: deformer ids must not collide with each other or part ids
  const deformerIds = new Set<string>();
  if (deformers) {
    for (let i = 0; i < deformers.length; i++) {
      const { id } = deformers[i];
      if (deformerIds.has(id)) {
        throw new IkiFormatError(
          `deformers[${i}].id "${id}" collides with a previous deformer id`,
        );
      }
      // Find the part index for a better error message
      const partIdx = parts.findIndex((p) => p.id === id);
      if (partIdx !== -1) {
        throw new IkiFormatError(
          `deformers[${i}].id "${id}" collides with parts[${partIdx}].id`,
        );
      }
      deformerIds.add(id);
    }
  }

  // Cross-check deformer parent references and detect cycles
  if (deformers) {
    for (let i = 0; i < deformers.length; i++) {
      const { id, parent } = deformers[i];
      if (parent === undefined) continue;
      if (parent === id) {
        throw new IkiFormatError(
          `deformers[${i}].parent "${parent}" is a self-reference`,
        );
      }
      if (!deformerIds.has(parent)) {
        throw new IkiFormatError(
          `deformers[${i}].parent "${parent}" is not a declared deformer`,
        );
      }
    }

    // Cycle detection via topological walk (visited-set per node)
    const parentOf = new Map<string, string>();
    for (const d of deformers) {
      if (d.parent !== undefined) parentOf.set(d.id, d.parent);
    }
    for (const d of deformers) {
      const visited = new Set<string>();
      let cur: string | undefined = d.id;
      while (cur !== undefined) {
        if (visited.has(cur)) {
          throw new IkiFormatError(
            `deformers contain a cycle involving "${cur}"`,
          );
        }
        visited.add(cur);
        cur = parentOf.get(cur);
      }
    }

    // Kind-aware parent restrictions: warp->warp is forbidden. A matrix child of
    // a warp rides the warp's deformed grid from its pivot, so the pivot must lie
    // inside the warp's rest grid — rejected here rather than clamped at runtime.
    const deformerById = new Map<string, IkiDeformer>();
    for (const d of deformers) {
      deformerById.set(d.id, d);
    }
    for (let i = 0; i < deformers.length; i++) {
      const d = deformers[i];
      if (d.parent === undefined) continue;
      const parent = deformerById.get(d.parent);
      if (parent?.kind !== "warp") continue;
      if (d.kind === "warp") {
        throw new IkiFormatError(
          `deformers[${i}].parent "${d.parent}" must be a matrix deformer (warp deformers cannot be nested under a warp deformer)`,
        );
      }
      // The rest grid is a validated regular lattice: row 0 is the top (largest
      // y), column 0 the left (smallest x).
      const { cols, rows, points } = parent.grid;
      const xMin = points[0];
      const xMax = points[2 * cols];
      const yMax = points[1];
      const yMin = points[rows * (cols + 1) * 2 + 1];
      const { x, y } = d.pivot;
      if (x < xMin || x > xMax || y < yMin || y > yMax) {
        throw new IkiFormatError(
          `deformers[${i}].pivot (${x}, ${y}) lies outside its warp parent "${d.parent}" rest grid x ${xMin}..${xMax}, y ${yMin}..${yMax}`,
        );
      }
    }
  }

  // Build set of warp-deformer ids for the mesh-required cross-check
  const warpDeformerIds = new Set<string>();
  // Build set of matrix-deformer ids for physicsChains anchorDeformer validation
  const matrixDeformerIds = new Set<string>();
  if (deformers) {
    for (const d of deformers) {
      if (d.kind === "warp") {
        warpDeformerIds.add(d.id);
      } else {
        // kind === undefined or "matrix"
        matrixDeformerIds.add(d.id);
      }
    }
  }

  // Cross-check part.deformer references (and warp-deformer mesh requirement)
  for (let i = 0; i < parts.length; i++) {
    const ref = parts[i].deformer;
    if (ref !== undefined && !deformerIds.has(ref)) {
      throw new IkiFormatError(
        `parts[${i}].deformer "${ref}" is not a declared deformer`,
      );
    }
    if (
      ref !== undefined &&
      warpDeformerIds.has(ref) &&
      parts[i].mesh === undefined
    ) {
      throw new IkiFormatError(
        `parts[${i}].deformer "${ref}" is a warp deformer and requires parts[${i}].mesh`,
      );
    }
  }

  // Cross-check clip (mask) references: each referenced mask must exist, not be
  // the part itself, be unique within the list, carry a mesh (predictable
  // coverage), and not itself be clipped (masks are flat — no nesting).
  for (let i = 0; i < parts.length; i++) {
    const { clip } = parts[i];
    if (clip === undefined) continue;
    const seen = new Set<string>();
    for (let j = 0; j < clip.masks.length; j++) {
      const maskId = clip.masks[j];
      const at = `parts[${i}].clip.masks[${j}]`;
      if (maskId === parts[i].id) {
        throw new IkiFormatError(`${at} "${maskId}" cannot clip itself`);
      }
      if (seen.has(maskId)) {
        throw new IkiFormatError(
          `${at} "${maskId}" is a duplicate mask reference`,
        );
      }
      seen.add(maskId);
      const maskIdx = partIndexById.get(maskId);
      if (maskIdx === undefined) {
        throw new IkiFormatError(`${at} "${maskId}" is not a declared part`);
      }
      if (parts[maskIdx].mesh === undefined) {
        throw new IkiFormatError(
          `${at} "${maskId}" must reference a part with a mesh`,
        );
      }
      if (parts[maskIdx].clip !== undefined) {
        throw new IkiFormatError(
          `${at} "${maskId}" is itself clipped; nested masks are not supported`,
        );
      }
    }
  }

  // Parse flat physics rigs independently (no cross-rig checks here yet)
  let physics: IkiPhysics[] | undefined;
  if (input.physics !== undefined) {
    if (!Array.isArray(input.physics)) {
      throw new IkiFormatError("physics must be an array");
    }
    physics = input.physics.map((p, i) =>
      parsePhysics(p, `physics[${i}]`, declaredIds),
    );
  }

  // Parse physicsChains independently
  let physicsChains: IkiPhysicsChain[] | undefined;
  if (input.physicsChains !== undefined) {
    if (!Array.isArray(input.physicsChains)) {
      throw new IkiFormatError("physicsChains must be an array");
    }
    physicsChains = input.physicsChains.map((c, i) =>
      parsePhysicsChain(
        c,
        `physicsChains[${i}]`,
        declaredIds,
        matrixDeformerIds,
      ),
    );
  }

  // One unconditional shared cross-rig pass over flat physics[] and physicsChains[].
  // Checks: rig/chain id uniqueness (shared seenIds — chain ids must be unique vs
  // flat rig ids too), output-param uniqueness (shared seenOutputs), and no output
  // may equal any input of a flat rig (feedback loops unsupported).
  // seenOutputs ends holding every physics output; the occlusion check reads it.
  const seenOutputs = new Set<string>();
  {
    // physicsInputIds: every input parameter of every flat rig (chains have no explicit input param)
    const physicsInputIds = new Set(
      (physics ?? []).flatMap((r) => physicsInputs(r).map((p) => p.parameter)),
    );
    const seenIds = new Set<string>();

    for (let i = 0; i < (physics ?? []).length; i++) {
      const rig = physics![i];
      if (seenIds.has(rig.id)) {
        throw new IkiFormatError(
          `physics[${i}].id "${rig.id}" duplicates an earlier physics rig id`,
        );
      }
      seenIds.add(rig.id);
      const outId = rig.output.parameter;
      if (seenOutputs.has(outId)) {
        throw new IkiFormatError(
          `physics[${i}].output.parameter "${outId}" is already an output of another physics rig`,
        );
      }
      seenOutputs.add(outId);
      if (physicsInputIds.has(outId)) {
        throw new IkiFormatError(
          `physics[${i}].output.parameter "${outId}" is used as a physics input (feedback loops are not supported)`,
        );
      }
    }

    for (let i = 0; i < (physicsChains ?? []).length; i++) {
      const chain = physicsChains![i];
      if (seenIds.has(chain.id)) {
        throw new IkiFormatError(
          `physicsChains[${i}].id "${chain.id}" duplicates an earlier physics rig id`,
        );
      }
      seenIds.add(chain.id);
      for (let j = 0; j < chain.segments.length; j++) {
        const outId = chain.segments[j].output.parameter;
        if (seenOutputs.has(outId)) {
          throw new IkiFormatError(
            `physicsChains[${i}].segments[${j}].output.parameter "${outId}" is already an output of another physics rig`,
          );
        }
        seenOutputs.add(outId);
        if (physicsInputIds.has(outId)) {
          throw new IkiFormatError(
            `physicsChains[${i}].segments[${j}].output.parameter "${outId}" is used as a physics input (feedback loops are not supported)`,
          );
        }
      }
    }
  }

  // Implicit-anchor-feedback check: a chain's anchor deformer's world transform is
  // derived from the anchor's bindings, every matrix ancestor's bindings, AND the
  // driving parameters of every warp ancestor (the anchor rotates with the warp's
  // deformed grid). Any segment output parameter among those would create a
  // feedback loop (the chain's output would indirectly drive its own anchor
  // orientation).
  if (physicsChains && deformers) {
    // Build parent map and driving-parameter set per deformer
    const deformerParentOf = new Map<string, string>();
    const deformerBindingParams = new Map<string, Set<string>>();
    for (const d of deformers) {
      if (d.parent !== undefined) deformerParentOf.set(d.id, d.parent);
      if (d.kind === "warp") {
        const params = new Set<string>();
        for (const w of d.warps ?? []) params.add(w.parameter);
        if (d.warp2d) {
          params.add(d.warp2d.parameter);
          params.add(d.warp2d.parameterY);
        }
        deformerBindingParams.set(d.id, params);
      } else if (d.bindings) {
        deformerBindingParams.set(
          d.id,
          new Set(d.bindings.map((b) => b.parameter)),
        );
      }
    }

    for (let i = 0; i < physicsChains.length; i++) {
      const chain = physicsChains[i];
      // Collect all params driving the anchor and its matrix/warp ancestors
      const anchorChainParams = new Set<string>();
      let cur: string | undefined = chain.anchorDeformer;
      while (cur !== undefined) {
        const bParams = deformerBindingParams.get(cur);
        if (bParams) {
          for (const p of bParams) anchorChainParams.add(p);
        }
        cur = deformerParentOf.get(cur);
      }
      // Reject any segment output that drives the anchor chain
      for (let j = 0; j < chain.segments.length; j++) {
        const outId = chain.segments[j].output.parameter;
        if (anchorChainParams.has(outId)) {
          throw new IkiFormatError(
            `physicsChains[${i}].segments[${j}].output.parameter "${outId}" feeds its own anchor deformer chain (feedback)`,
          );
        }
      }
    }
  }

  // Cross-check occlusion: occluders must exist, carry a mesh and be neither
  // clipped nor themselves occluded (one stencil bit, no nesting); a part is not
  // both clipped and occluded; a clip mask is never occluded; a physics output may not key the amount.
  {
    const clipMaskOf = new Map<string, number>();
    parts.forEach((p, k) => {
      for (const maskId of p.clip?.masks ?? []) {
        if (!clipMaskOf.has(maskId)) clipMaskOf.set(maskId, k);
      }
    });
    for (let i = 0; i < parts.length; i++) {
      const { occlusion } = parts[i];
      if (occlusion === undefined) continue;
      const base = `parts[${i}].occlusion`;
      if (parts[i].clip !== undefined) {
        throw new IkiFormatError(
          `${base} cannot be combined with parts[${i}].clip`,
        );
      }
      const clipperIdx = clipMaskOf.get(parts[i].id);
      if (clipperIdx !== undefined) {
        throw new IkiFormatError(
          `${base} cannot be declared on a clip mask (parts[${clipperIdx}].clip uses it)`,
        );
      }
      if (seenOutputs.has(occlusion.parameter)) {
        throw new IkiFormatError(
          `${base}.parameter "${occlusion.parameter}" is a physics output; an occlusion amount cannot be keyed on one`,
        );
      }
      const seen = new Set<string>();
      for (let j = 0; j < occlusion.by.length; j++) {
        const byId = occlusion.by[j];
        const at = `${base}.by[${j}]`;
        if (byId === parts[i].id) {
          throw new IkiFormatError(`${at} "${byId}" cannot occlude itself`);
        }
        if (seen.has(byId)) {
          throw new IkiFormatError(
            `${at} "${byId}" is a duplicate occluder reference`,
          );
        }
        seen.add(byId);
        const byIdx = partIndexById.get(byId);
        if (byIdx === undefined) {
          throw new IkiFormatError(`${at} "${byId}" is not a declared part`);
        }
        if (parts[byIdx].mesh === undefined) {
          throw new IkiFormatError(
            `${at} "${byId}" must reference a part with a mesh`,
          );
        }
        if (parts[byIdx].clip !== undefined) {
          throw new IkiFormatError(
            `${at} "${byId}" is clipped; a clipped part cannot occlude`,
          );
        }
        if (parts[byIdx].occlusion !== undefined) {
          throw new IkiFormatError(
            `${at} "${byId}" is itself occluded; an occluder cannot be occluded`,
          );
        }
      }
    }
  }

  // Added only when declared, so a model without them gains no key.
  const animations: Pick<IkiModel, "expressions" | "motions" | "loops"> = {};
  if (input.expressions !== undefined) {
    animations.expressions = parseExpressions(input.expressions, declaredIds);
  }
  if (input.motions !== undefined) {
    animations.motions = parseMotions(input.motions, declaredIds);
  }
  if (input.loops !== undefined) {
    animations.loops = parseLoops(input.loops, declaredIds);
  }

  return {
    version,
    ...(requires !== undefined ? { requires } : {}),
    name: str(input.name, "name"),
    ...(input.generator !== undefined
      ? { generator: parseIkiGenerator(input.generator) }
      : {}),
    ...(input.meta !== undefined ? { meta: parseIkiMeta(input.meta) } : {}),
    canvas: { width: canvasWidth, height: canvasHeight },
    parameters,
    textures,
    parts,
    deformers,
    physics,
    physicsChains,
    ...animations,
  };
}

/** Parse a `.iki` JSON string into an {@link IkiModel}. */
export function loadIkiModel(json: string): IkiModel {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch (error) {
    throw new IkiFormatError(
      `invalid JSON: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  return parseIkiModel(parsed);
}
