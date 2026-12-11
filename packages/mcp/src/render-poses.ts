/**
 * The pose plan `render_poses` captures: the canvas framing, the crops and the
 * pose list, all decided from the model. It is the iki-character-loop's
 * render recipe, minus the page that ran it.
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import {
  IkiFormatError,
  StandardParameter,
  loadIkiModel,
  type IkiModel,
} from "@ikijs/format";
import {
  checkPhysics,
  type FoldReport,
  type PhysicsReport,
} from "@ikijs/engine";
import { checkModelFolds } from "./fold-report";
import {
  AutoRigInputError,
  confineToWorkingDirectory,
  resolveInputPath,
  resolveOutputDir,
  writeFileAtomic,
} from "./limits";
import {
  NO_BROWSER_MESSAGE,
  findBrowser,
  withBrowser,
  type Evaluate,
} from "./render-browser";
import {
  checkNod,
  checkSweep,
  type NodReport,
  type SweepReport,
} from "./sweep-report";
import {
  SWEEP_CLOCK_HZ,
  SWEEP_FPS,
  SWEEP_WARMUP_S,
  flipbookHtml,
  clearSweepDir,
  prepareSweepDir,
  sweepDurationS,
  sweepSpec,
  type RequestedSweep,
  type SweepManifest,
  type SweepPreset,
} from "./sweep";

export interface RenderCrop {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  dw: number;
  dh: number;
}

export interface RenderPose {
  name: string;
  values: Record<string, number>;
  /** Canvas px source and output size; absent = the whole canvas. */
  crop?: RenderCrop;
}

export interface RenderPlan {
  canvas: { width: number; height: number };
  /** The player's view; absent = the model's own canvas. */
  view?: { x: number; y: number; width: number; height: number };
  fullBody: boolean;
  /** The mouth's centre in model px from the top-left. */
  mouth?: { cx: number; cy: number };
  poses: RenderPose[];
  /** The sweep's fixed framing; absent when no sweep was asked for. */
  sweepCrop?: RenderCrop;
  /** The same for each `sweeps` entry, aligned with it; absent without `sweeps`. */
  sweepsCrops?: (RenderCrop | undefined)[];
}

/** A pose the caller names, rendered in place of the model's own set. */
export interface RequestedPose {
  /** Written as `<outDir>/<name>.png`. */
  name: string;
  values: Record<string, number>;
  /** Model px from the top-left; absent = framed as the standard shots. */
  crop?: { x: number; y: number; w: number; h: number };
}

// The playground's view width for a full body, in model widths.
const FULL_BODY_VIEW_WIDTH = 2.5;
// The model's square is drawn this many px wide, in the whole shot or a crop.
export const BUST_SIZE = 560;
// A requested crop is drawn this many px wide, at its own aspect, and at
// most this many tall: the page sizes a canvas to it.
const CROP_WIDTH = 720;
const CROP_MAX_HEIGHT = 8192;
// The name becomes a file in outDir: no separator can climb out of it.
const POSE_NAME = /^[A-Za-z0-9_.-]+$/;
// The name becomes a DIRECTORY in outDir: a leading alphanumeric keeps `.` and
// `..` out, which POSE_NAME accepts as harmless parts of a file name.
const SWEEP_NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;

/**
 * Bust-render px of vertical padding above a landscape model: the renderer
 * fits it into the square canvas and centres it. Zero for square and tall ones.
 */
export function bustPadY(width: number, height: number): number {
  return Math.max(0, (BUST_SIZE - (BUST_SIZE * height) / width) / 2);
}

/**
 * The model's own pose set, or `requested` alone when given. Throws
 * `AutoRigInputError` for a request it cannot render.
 */
export function planRenders(
  model: IkiModel,
  requested?: RequestedPose[],
  sweep?: RequestedSweep,
  sweeps?: RequestedSweep[],
): RenderPlan {
  const { width: W, height: H } = model.canvas;
  const fullBody = H > W;
  const canvas = fullBody
    ? {
        width: FULL_BODY_VIEW_WIDTH * BUST_SIZE,
        height: Math.ceil((BUST_SIZE * H) / W),
      }
    : { width: BUST_SIZE, height: BUST_SIZE };
  const view = fullBody
    ? { x: 0, y: 0, width: FULL_BODY_VIEW_WIDTH * W, height: H }
    : undefined;

  // The model's square sits in the middle of the canvas.
  const x0 = (canvas.width - BUST_SIZE) / 2;
  const s = BUST_SIZE / W;
  const y0 = bustPadY(W, H);

  // The auto-rigger writes world-space part transforms and its deformers carry
  // no base transform, so the rest transform alone places the part.
  const mouthPart =
    model.parts.find((p) => p.id === "mouth_inner") ??
    model.parts.find((p) => p.id === "mouth");
  const mouth = mouthPart
    ? { cx: W / 2 + mouthPart.transform.x, cy: H / 2 - mouthPart.transform.y }
    : undefined;

  const squareCrop: RenderCrop | undefined = fullBody
    ? {
        sx: x0,
        sy: 0,
        sw: BUST_SIZE,
        sh: BUST_SIZE,
        dw: BUST_SIZE,
        dh: BUST_SIZE,
      }
    : undefined;
  const square = (name: string, values: Record<string, number> = {}) => ({
    name,
    values,
    crop: squareCrop,
  });
  const whole = (name: string, values: Record<string, number> = {}) => ({
    name,
    values,
  });

  // Clamped to the canvas first, so a box grown past an edge still renders.
  const toRenderCrop = (
    crop: NonNullable<RequestedPose["crop"]>,
    label: string,
  ): RenderCrop => {
    const left = Math.max(crop.x, 0);
    const top = Math.max(crop.y, 0);
    const w = Math.min(crop.x + crop.w, W) - left;
    const h = Math.min(crop.y + crop.h, H) - top;
    // Negated so a NaN corner is refused too.
    if (!(w > 0 && h > 0)) {
      throw new AutoRigInputError(
        `${label} does not overlap the model's ${W}x${H} canvas`,
      );
    }
    // Refused here, not by the page after earlier poses were written.
    const dh = Math.round((CROP_WIDTH * h) / w);
    if (dh < 1 || dh > CROP_MAX_HEIGHT) {
      throw new AutoRigInputError(
        `${label} meets the canvas in ${w}x${h} model px, which ${CROP_WIDTH} px wide draws ${dh} px tall, outside 1..${CROP_MAX_HEIGHT}`,
      );
    }
    return {
      sx: x0 + left * s,
      sy: y0 + top * s,
      sw: w * s,
      sh: h * s,
      dw: CROP_WIDTH,
      dh,
    };
  };
  if (sweeps && sweeps.length === 0) {
    throw new AutoRigInputError("sweeps is empty");
  }
  // `sweep` first, then `sweeps` in order: names are directories, presets are
  // frames, and neither may repeat across the lot.
  const asked = [
    ...(sweep ? [{ label: "sweep", entry: sweep }] : []),
    ...(sweeps ?? []).map((entry, i) => ({ label: `sweeps[${i}]`, entry })),
  ];
  asked.forEach(({ label, entry }, i) => {
    if (!SWEEP_NAME.test(entry.name)) {
      throw new AutoRigInputError(
        `${label}.name must match ${SWEEP_NAME.source} (it names <outDir>/<name>/): ${JSON.stringify(entry.name)}`,
      );
    }
    const sameName = asked.findIndex(
      (a) => a.entry.name.toLowerCase() === entry.name.toLowerCase(),
    );
    if (sameName < i) {
      throw new AutoRigInputError(
        `${label}.name ${JSON.stringify(entry.name)} repeats ${asked[sameName].label}.name ${JSON.stringify(asked[sameName].entry.name)} (ignoring case: one directory on a case-insensitive disk)`,
      );
    }
    const samePreset = asked.findIndex((a) => a.entry.preset === entry.preset);
    if (samePreset < i) {
      throw new AutoRigInputError(
        `${label}.preset ${JSON.stringify(entry.preset)} repeats ${asked[samePreset].label}.preset (the same frames twice)`,
      );
    }
  });
  const cropOf = (entry: RequestedSweep, label: string) =>
    entry.crop ? toRenderCrop(entry.crop, `${label}.crop`) : squareCrop;
  const sweepCrop = sweep ? cropOf(sweep, "sweep") : undefined;
  const sweepsCrops = sweeps?.map((entry, i) => cropOf(entry, `sweeps[${i}]`));

  if (requested) {
    if (requested.length === 0) throw new AutoRigInputError("poses is empty");
    const poses = requested.map((pose, i): RenderPose => {
      checkRequest(requested, i);
      if (!pose.crop) return square(pose.name, pose.values);
      return {
        name: pose.name,
        values: pose.values,
        crop: toRenderCrop(pose.crop, `poses[${i}].crop`),
      };
    });
    return { canvas, view, fullBody, mouth, poses, sweepCrop, sweepsCrops };
  }

  // The engine ignores an undeclared id, so this only keeps `stress` from
  // naming settings the rig lacks: every loop rig declares its other ids (the
  // composer requires brows), but the body angles only with a `body` layer.
  const bodyAngles = Object.fromEntries(
    [
      StandardParameter.BodyAngleX,
      StandardParameter.BodyAngleY,
      StandardParameter.BodyAngleZ,
    ]
      .filter((id) => model.parameters.some((p) => p.id === id))
      .map((id) => [id, -10]),
  );

  const poses: RenderPose[] = [
    square("rest"),
    square("turn-m30", { ParamAngleX: -30 }),
    square("turn-p30", { ParamAngleX: 30 }),
    square("turn-15", { ParamAngleX: 15 }),
    square("nod-15", { ParamAngleY: 15 }),
    square("blink", { ParamEyeLOpen: 0 }),
    square("blink-half", { ParamEyeLOpen: 0.5 }),
    square("gaze", { ParamEyeBallX: 1 }),
    square("combined", { ParamAngleX: 30, ParamAngleY: 30, ParamAngleZ: 30 }),
    // Every head angle at its other extreme with the face moving too, where
    // moves that each look fine alone stack up into a fold.
    square("stress", {
      ParamAngleX: -30,
      ParamAngleY: -30,
      ParamAngleZ: -30,
      ParamMouthOpenY: 1,
      ParamEyeLOpen: 0.5,
      ParamEyeROpen: 0.5,
      ParamBrowLY: -1,
      ParamBrowRY: 1,
      ParamBrowLAngle: 1,
      ParamBrowRAngle: -1,
      ...bodyAngles,
    }),
  ];

  if (mouth) {
    // 180 x 120 model px centred on the mouth, drawn x4 onto 720 x 480: a
    // small mouth is unreadable in the whole shot.
    const crop = {
      sx: x0 + (mouth.cx - 90) * s,
      sy: y0 + (mouth.cy - 60) * s,
      sw: 180 * s,
      sh: 120 * s,
      dw: 720,
      dh: 480,
    };
    for (const open of [0, 0.3, 0.6, 1]) {
      for (const [name, form] of [
        ["m1", -1],
        ["0", 0],
        ["p1", 1],
      ] as const) {
        poses.push({
          name: `mouth-open-${open}-form-${name}`,
          values: { ParamMouthOpenY: open, ParamMouthForm: form },
          crop,
        });
      }
    }
    poses.push(
      {
        name: "mouth-laugh",
        values: { ParamMouthOpenY: 0.8, ParamMouthForm: 1 },
        crop,
      },
      { name: "mouth-surprised", values: { ParamMouthOpenY: 0.9 }, crop },
      {
        name: "mouth-turn-p30-half",
        values: { ParamAngleX: 30, ParamMouthOpenY: 0.5 },
        crop,
      },
    );
  }

  if (fullBody) {
    poses.push(
      whole("full-rest"),
      whole("full-turn-p30", { ParamAngleX: 30 }),
      whole("full-body-x-m10", { ParamBodyAngleX: -10 }),
      whole("full-body-x-p10", { ParamBodyAngleX: 10 }),
      whole("full-body-y-m10", { ParamBodyAngleY: -10 }),
      whole("full-body-y-p10", { ParamBodyAngleY: 10 }),
      whole("full-body-z-m10", { ParamBodyAngleZ: -10 }),
      whole("full-body-z-p10", { ParamBodyAngleZ: 10 }),
      whole("full-arm-l-16", { ParamArmL: 16 }),
      whole("full-arm-l-32", { ParamArmL: 32 }),
      whole("full-arm-r-16", { ParamArmR: 16 }),
      whole("full-arm-r-32", { ParamArmR: 32 }),
      whole("full-elbow-l-m10", { ParamElbowL: -10 }),
      whole("full-elbow-l-45", { ParamElbowL: 45 }),
      whole("full-elbow-l-90", { ParamElbowL: 90 }),
      whole("full-elbow-r-m10", { ParamElbowR: -10 }),
      whole("full-elbow-r-45", { ParamElbowR: 45 }),
      whole("full-elbow-r-90", { ParamElbowR: 90 }),
    );
    if (model.parameters.some((p) => p.id === StandardParameter.ArmPoseRight)) {
      poses.push(
        whole("full-pose-l", { ParamArmPoseL: 1 }),
        whole("full-pose-r", { ParamArmPoseR: 1 }),
        whole("full-pose-r-angle-m15", {
          ParamArmPoseR: 1,
          ParamArmPoseAngleR: -15,
        }),
        whole("full-pose-r-angle-p15", {
          ParamArmPoseR: 1,
          ParamArmPoseAngleR: 15,
        }),
        whole("full-pose-r-half", { ParamArmPoseR: 0.5 }),
      );
    }
  }

  return { canvas, view, fullBody, mouth, poses, sweepCrop, sweepsCrops };
}

/** `requested[i]`'s name and values, as `planRenders` takes them. */
function checkRequest(requested: RequestedPose[], i: number): void {
  const { name, values } = requested[i];
  if (!POSE_NAME.test(name)) {
    throw new AutoRigInputError(
      `poses[${i}].name must match ${POSE_NAME.source} (it names <outDir>/<name>.png): ${JSON.stringify(name)}`,
    );
  }
  const first = requested.findIndex(
    (p) => p.name.toLowerCase() === name.toLowerCase(),
  );
  if (first < i) {
    throw new AutoRigInputError(
      `poses[${i}].name ${JSON.stringify(name)} repeats poses[${first}].name ${JSON.stringify(requested[first].name)} (ignoring case: one file on a case-insensitive disk)`,
    );
  }
  for (const [id, value] of Object.entries(values)) {
    if (!Number.isFinite(value)) {
      throw new AutoRigInputError(
        `poses[${i}].values.${id} must be a finite number, got ${value}`,
      );
    }
  }
}

export interface RenderPosesInput {
  /** The rigged `.iki` to render (resolved against cwd). */
  modelPath: string;
  /** Existing directory under cwd the pose PNGs are written into. */
  outDir: string;
  /** Rendered in place of the model's own set; each is also fold-checked. */
  poses?: RequestedPose[];
  /** A turn sweep rendered in addition to the poses, into `<outDir>/<name>/`. */
  sweep?: RequestedSweep;
  /** More sweeps, rendered after `sweep`, each into its own `<outDir>/<name>/`. */
  sweeps?: RequestedSweep[];
  /**
   * Part ids left out of the drawn frames of this call, poses and sweeps alike.
   * The reports still read the whole model.
   */
  hideParts?: string[];
  /**
   * A hex colour, `#RGB` or `#RRGGBB`, painted under every image written: the
   * pose PNGs and the sweep frames, hence the sheet's cells and the kymograph.
   * Absent, the renders stay transparent.
   */
  background?: string;
}

const BACKGROUND_PATTERN = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

function checkBackground(background: string): void {
  if (!BACKGROUND_PATTERN.test(background)) {
    throw new AutoRigInputError(
      `background must be a hex colour, #RGB or #RRGGBB, got ${JSON.stringify(background)}`,
    );
  }
}

/**
 * `model` without the parts `hideParts` names, for the page to draw. Throws
 * `AutoRigInputError` for an id the model lacks, or one a part that stays is
 * clipped to (its mask would vanish and the part would draw unclipped) or
 * occluded by (it would show whole where its occluder hid it).
 */
function withoutParts(model: IkiModel, hideParts: string[]): IkiModel {
  const hidden = new Set(hideParts);
  hideParts.forEach((id, i) => {
    if (!model.parts.some((p) => p.id === id)) {
      throw new AutoRigInputError(
        `hideParts[${i}] ${JSON.stringify(id)} is not a part of the model`,
      );
    }
    const kept = model.parts.find(
      (p) => !hidden.has(p.id) && p.clip?.masks.includes(id),
    );
    if (kept) {
      throw new AutoRigInputError(
        `hideParts[${i}] ${JSON.stringify(id)} masks ${JSON.stringify(kept.id)}, which stays; hide ${JSON.stringify(kept.id)} too`,
      );
    }
    const occluded = model.parts.find(
      (p) => !hidden.has(p.id) && p.occlusion?.by.includes(id),
    );
    if (occluded) {
      throw new AutoRigInputError(
        `hideParts[${i}] ${JSON.stringify(id)} occludes ${JSON.stringify(occluded.id)}, which stays; hide ${JSON.stringify(occluded.id)} too`,
      );
    }
  });
  return { ...model, parts: model.parts.filter((p) => !hidden.has(p.id)) };
}

export interface SweepOutput {
  name: string;
  preset: SweepPreset;
  dir: string;
  fps: number;
  frames: number;
  manifest: string;
  sheet: string;
  /** Absent for a preset without one (`turn-nod`). */
  kymograph?: string;
  flipbook: string;
  report: SweepReport;
  nod: NodReport;
}

export type RenderPosesResult =
  | {
      ok: true;
      outDir: string;
      canvas: RenderPlan["canvas"];
      fullBody: boolean;
      mouth?: RenderPlan["mouth"];
      /** Texture indices the engine could not load; the renders lack them. */
      failedTextures: number[];
      poses: { name: string; path: string }[];
      /** The model's own canvas, which `folds`' rest points are placed on in
       *  the text (`canvas` is the render's). */
      modelCanvas: IkiModel["canvas"];
      /** The model's folds, as `auto_rig_from_layers` reports them.
       *  Report-only: a fold never fails the render. */
      folds: FoldReport;
      /** The model's own physics rigs (`poses` do not enter it), as
       *  `auto_rig_from_layers` reports them. Report-only: it never fails
       *  the render. */
      physics: PhysicsReport;
      /** Present whenever `sweep` was asked for; absent only from a server
       *  before 0.31.0, which strips the input. */
      sweep?: SweepOutput;
      /** In request order; present whenever `sweeps` was asked for, absent
       *  from a server before 0.32.0, which strips the input. */
      sweeps?: SweepOutput[];
    }
  | { ok: false; error: string };

const PNG_PREFIX = "data:image/png;base64,";
const PAGE_SCRIPT_MS = 10_000;
const LOAD_MS = 60_000;
const CAPTURE_MS = 15_000;

function readPageScript(): string {
  // Resolves from both src/ (vitest) and dist/: each sits one level under the package.
  const url = new URL("../dist/render-page.global.js", import.meta.url);
  try {
    return readFileSync(url, "utf8");
  } catch (cause) {
    // A broken build or install, not caller input: it surfaces as a tool error.
    throw new Error(
      "could not read the render page script; run `pnpm build` in packages/mcp",
      { cause },
    );
  }
}

/** Runs the sweep in the loaded page and writes its files into `dir`. */
async function captureSweep(
  evaluate: Evaluate,
  model: IkiModel,
  requested: RequestedSweep,
  crop: RenderCrop | undefined,
  dir: string,
  report: SweepReport,
  nod: NodReport,
): Promise<SweepOutput> {
  const spec = sweepSpec(model, requested.preset, crop);
  await evaluate(
    `window.__ikiRender.sweepBegin(${JSON.stringify(spec)})`,
    CAPTURE_MS,
  );
  const frames: SweepManifest["frames"] = [];
  for (let k = 0; k < spec.frames; k++) {
    const { png, values } = (await evaluate(
      "window.__ikiRender.sweepFrame()",
      CAPTURE_MS,
    )) as { png: string; values: Record<string, number> };
    if (typeof png !== "string" || !png.startsWith(PNG_PREFIX)) {
      throw new Error(
        `sweep ${requested.name} frame ${k}: the page returned no PNG`,
      );
    }
    const file = `f${String(k).padStart(3, "0")}.png`;
    writeFileAtomic(
      path.join(dir, file),
      Buffer.from(png.slice(PNG_PREFIX.length), "base64"),
    );
    frames.push({
      i: k,
      file,
      t: k / SWEEP_FPS,
      values,
    });
  }
  const end = (await evaluate("window.__ikiRender.sweepEnd()", CAPTURE_MS)) as {
    sheet: string;
    kymograph?: string;
  };
  for (const [what, url] of Object.entries(end)) {
    // Absent for a preset without a kymograph.
    if (url === undefined) continue;
    if (typeof url !== "string" || !url.startsWith(PNG_PREFIX)) {
      throw new Error(
        `sweep ${requested.name} ${what}: the page returned no PNG`,
      );
    }
  }
  const sheet = path.join(dir, "sheet.png");
  writeFileAtomic(
    sheet,
    Buffer.from(end.sheet.slice(PNG_PREFIX.length), "base64"),
  );
  let kymograph: string | undefined;
  if (end.kymograph !== undefined) {
    kymograph = path.join(dir, "kymograph.png");
    writeFileAtomic(
      kymograph,
      Buffer.from(end.kymograph.slice(PNG_PREFIX.length), "base64"),
    );
  }
  const manifest: SweepManifest = {
    version: 2,
    preset: requested.preset,
    parameters: spec.parameters,
    fps: SWEEP_FPS,
    clockHz: SWEEP_CLOCK_HZ,
    warmupS: SWEEP_WARMUP_S,
    durationS: sweepDurationS(requested.preset),
    crop: requested.crop ?? null,
    frame: spec.frame,
    kymographRow: spec.kymograph
      ? { row: spec.kymograph.row, at: spec.kymograph.at }
      : null,
    sheet: { frames: spec.sheet.frames, cell: spec.sheet.cell },
    physicsOutputs: spec.physicsOutputs,
    frames,
  };
  const manifestPath = path.join(dir, "manifest.json");
  const flipbook = path.join(dir, "index.html");
  writeFileAtomic(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
  writeFileAtomic(flipbook, flipbookHtml(manifest));
  return {
    name: requested.name,
    preset: requested.preset,
    dir,
    fps: SWEEP_FPS,
    frames: spec.frames,
    manifest: manifestPath,
    sheet,
    ...(kymograph ? { kymograph } : {}),
    flipbook,
    report,
    nod,
  };
}

/**
 * Render the model's pose set into `outDir`. Only caller-input failures
 * (`AutoRigInputError`, `IkiFormatError`, and no installed browser) come back as
 * `{ ok: false, error }`; a browser or page failure throws.
 */
export async function renderPoses(
  input: RenderPosesInput,
): Promise<RenderPosesResult> {
  try {
    const modelFile = confineToWorkingDirectory(
      process.cwd(),
      resolveInputPath(input.modelPath, "model"),
      "model path",
      input.modelPath,
    );
    const outDir = resolveOutputDir(input.outDir);
    const model = loadIkiModel(readFileSync(modelFile, "utf8"));
    const plan = planRenders(model, input.poses, input.sweep, input.sweeps);
    if (input.background !== undefined) checkBackground(input.background);
    const drawn = input.hideParts
      ? withoutParts(model, input.hideParts)
      : model;
    const browser = findBrowser();
    if (!browser) return { ok: false, error: NO_BROWSER_MESSAGE };
    const pageScript = readPageScript();
    const folds = checkModelFolds(
      model,
      input.poses?.map((p) => p.values),
    );
    const physics = checkPhysics(model);
    // Only now: a call refused for its input or for a missing browser
    // creates and deletes nothing.
    const sweepDir = input.sweep
      ? prepareSweepDir(outDir, input.sweep.name, "sweep")
      : undefined;
    const sweepsDirs = input.sweeps?.map((s, i) =>
      prepareSweepDir(outDir, s.name, `sweeps[${i}]`),
    );
    // Only once every dir passed: a refusal above deletes nothing.
    for (const d of [sweepDir, ...(sweepsDirs ?? [])]) {
      if (d) clearSweepDir(d);
    }
    const sweepReport =
      input.sweep || input.sweeps ? checkSweep(model) : undefined;
    const nodReport = input.sweep || input.sweeps ? checkNod(model) : undefined;

    const { failedTextures, poses, sweep, sweeps } = await withBrowser(
      browser,
      async (evaluate) => {
        await evaluate(pageScript, PAGE_SCRIPT_MS);
        const loaded = (await evaluate(
          `window.__ikiRender.load(${JSON.stringify(drawn)}, ${JSON.stringify({ canvas: plan.canvas, view: plan.view, background: input.background })})`,
          LOAD_MS,
        )) as { failedTextures: number[] };
        const written: { name: string; path: string }[] = [];
        for (const pose of plan.poses) {
          const url = await evaluate(
            `window.__ikiRender.capture(${JSON.stringify(pose.values)}, ${JSON.stringify(pose.crop)})`,
            CAPTURE_MS,
          );
          if (typeof url !== "string" || !url.startsWith(PNG_PREFIX)) {
            throw new Error(`pose ${pose.name}: the page returned no PNG`);
          }
          const file = path.join(outDir, `${pose.name}.png`);
          writeFileAtomic(
            file,
            Buffer.from(url.slice(PNG_PREFIX.length), "base64"),
          );
          written.push({ name: pose.name, path: file });
        }
        const sweep =
          input.sweep && sweepDir && sweepReport && nodReport
            ? await captureSweep(
                evaluate,
                model,
                input.sweep,
                plan.sweepCrop,
                sweepDir,
                sweepReport,
                nodReport,
              )
            : undefined;
        let sweeps: SweepOutput[] | undefined;
        if (input.sweeps && sweepsDirs && sweepReport && nodReport) {
          sweeps = [];
          for (const [i, requested] of input.sweeps.entries()) {
            sweeps.push(
              await captureSweep(
                evaluate,
                model,
                requested,
                plan.sweepsCrops?.[i],
                sweepsDirs[i],
                sweepReport,
                nodReport,
              ),
            );
          }
        }
        return {
          failedTextures: loaded.failedTextures,
          poses: written,
          sweep,
          sweeps,
        };
      },
    );
    return {
      ok: true,
      outDir,
      canvas: plan.canvas,
      fullBody: plan.fullBody,
      mouth: plan.mouth,
      failedTextures,
      poses,
      modelCanvas: model.canvas,
      folds,
      physics,
      sweep,
      sweeps,
    };
  } catch (error) {
    if (error instanceof AutoRigInputError || error instanceof IkiFormatError) {
      return { ok: false, error: error.message };
    }
    throw error;
  }
}
