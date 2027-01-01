import { afterAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { parseIkiModel, type IkiModel } from "@ikijs/format";
import { composeLayersFromParts } from "../src/compose";
import { checkModelFolds, formatFoldReport } from "../src/fold-report";
import { formatPhysicsReport } from "../src/physics-report";
import { findBrowser, withBrowser } from "../src/render-browser";
import {
  planRenders,
  renderPoses,
  type RenderPosesInput,
} from "../src/render-poses";
import { SHEET_MARGIN, boxAngles, sweepSpec, turnTheta } from "../src/sweep";
import {
  checkSweep,
  formatNodReport,
  formatSweepReport,
} from "../src/sweep-report";
import { autoRigFromLayers } from "../src/tools";
import { writeFullBodyParts, writePartsSet } from "./helpers/parts";

const part = (id: string, x: number, y: number) => ({
  id,
  color: [1, 1, 1, 1] as [number, number, number, number],
  width: 10,
  height: 10,
  transform: { x, y },
  order: 0,
});

const model = (
  width: number,
  height: number,
  ids: string[] = [],
  parts = [part("mouth", 0, 0)],
): IkiModel => ({
  version: 1,
  name: "t",
  canvas: { width, height },
  parameters: ids.map((id) => ({ id, min: 0, max: 1, default: 0 })),
  parts,
});

const table = (m: IkiModel) =>
  planRenders(m).poses.map((p) => [p.name, p.values]);

type Row = [string, Record<string, number>];

// The poses in the order they are rendered, with their values.
const SQUARE: Row[] = [
  ["rest", {}],
  ["turn-m30", { ParamAngleX: -30 }],
  ["turn-p30", { ParamAngleX: 30 }],
  ["turn-15", { ParamAngleX: 15 }],
  ["nod-15", { ParamAngleY: 15 }],
  ["blink", { ParamEyeLOpen: 0 }],
  ["blink-half", { ParamEyeLOpen: 0.5 }],
  ["gaze", { ParamEyeBallX: 1 }],
  ["combined", { ParamAngleX: 30, ParamAngleY: 30, ParamAngleZ: 30 }],
  [
    "stress",
    {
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
    },
  ],
];
const MOUTH: Row[] = [
  ...[0, 0.3, 0.6, 1].flatMap((open): Row[] => [
    [
      `mouth-open-${open}-form-m1`,
      { ParamMouthOpenY: open, ParamMouthForm: -1 },
    ],
    [`mouth-open-${open}-form-0`, { ParamMouthOpenY: open, ParamMouthForm: 0 }],
    [
      `mouth-open-${open}-form-p1`,
      { ParamMouthOpenY: open, ParamMouthForm: 1 },
    ],
  ]),
  ["mouth-laugh", { ParamMouthOpenY: 0.8, ParamMouthForm: 1 }],
  ["mouth-surprised", { ParamMouthOpenY: 0.9 }],
  ["mouth-turn-p30-half", { ParamAngleX: 30, ParamMouthOpenY: 0.5 }],
];
const FULL: Row[] = [
  ["full-rest", {}],
  ["full-turn-p30", { ParamAngleX: 30 }],
  ["full-body-x-m10", { ParamBodyAngleX: -10 }],
  ["full-body-x-p10", { ParamBodyAngleX: 10 }],
  ["full-body-y-m10", { ParamBodyAngleY: -10 }],
  ["full-body-y-p10", { ParamBodyAngleY: 10 }],
  ["full-body-z-m10", { ParamBodyAngleZ: -10 }],
  ["full-body-z-p10", { ParamBodyAngleZ: 10 }],
  ["full-arm-l-16", { ParamArmL: 16 }],
  ["full-arm-l-32", { ParamArmL: 32 }],
  ["full-arm-r-16", { ParamArmR: 16 }],
  ["full-arm-r-32", { ParamArmR: 32 }],
  ["full-elbow-l-m10", { ParamElbowL: -10 }],
  ["full-elbow-l-45", { ParamElbowL: 45 }],
  ["full-elbow-l-90", { ParamElbowL: 90 }],
  ["full-elbow-r-m10", { ParamElbowR: -10 }],
  ["full-elbow-r-45", { ParamElbowR: 45 }],
  ["full-elbow-r-90", { ParamElbowR: 90 }],
];
const POSE: Row[] = [
  ["full-pose-l", { ParamArmPoseL: 1 }],
  ["full-pose-r", { ParamArmPoseR: 1 }],
  ["full-pose-r-angle-m15", { ParamArmPoseR: 1, ParamArmPoseAngleR: -15 }],
  ["full-pose-r-angle-p15", { ParamArmPoseR: 1, ParamArmPoseAngleR: 15 }],
  ["full-pose-r-half", { ParamArmPoseR: 0.5 }],
];

describe("planRenders", () => {
  it("frames a bust on a 560 square with no view and crops only the mouth", () => {
    // s = 0.5 and the mouth at the centre (560, 560).
    const plan = planRenders(model(1120, 1120));
    expect(plan.canvas).toEqual({ width: 560, height: 560 });
    expect(plan.view).toBeUndefined();
    expect(plan.fullBody).toBe(false);
    expect(plan.mouth).toEqual({ cx: 560, cy: 560 });
    expect(table(model(1120, 1120))).toEqual([...SQUARE, ...MOUTH]);
    for (const p of plan.poses) {
      if (p.name.startsWith("mouth-")) {
        expect(p.crop).toEqual({
          sx: 235,
          sy: 250,
          sw: 90,
          sh: 60,
          dw: 720,
          dh: 480,
        });
      } else {
        expect(p.crop).toBeUndefined();
      }
    }
  });

  it("frames a full body in a wide view and crops the middle square", () => {
    const plan = planRenders(
      model(1100, 3692, [], [part("mouth_inner", 0.5, 1238.5)]),
    );
    expect(plan.fullBody).toBe(true);
    expect(plan.canvas).toEqual({ width: 1400, height: 1880 });
    expect(plan.view).toEqual({ x: 0, y: 0, width: 2750, height: 3692 });
    expect(plan.mouth).toEqual({ cx: 550.5, cy: 607.5 });
    expect(plan.poses[0].crop).toEqual({
      sx: 420,
      sy: 0,
      sw: 560,
      sh: 560,
      dw: 560,
      dh: 560,
    });
  });

  it("ceils the full body's canvas height", () => {
    // 560 · 3695 / 1100 = 1881.09: rounding would give 1881.
    expect(planRenders(model(1100, 3695)).canvas.height).toBe(1882);
  });

  it("crops a full body's mouth inside its middle square", () => {
    // s = 0.5, so every crop number is exact.
    const plan = planRenders(
      model(1120, 3695, [], [part("mouth_inner", 0.5, 1238.5)]),
    );
    expect(plan.canvas).toEqual({ width: 1400, height: 1848 });
    expect(plan.poses.find((p) => p.name === "mouth-laugh")?.crop).toEqual({
      sx: 655.25,
      sy: 274.5,
      sw: 90,
      sh: 60,
      dw: 720,
      dh: 480,
    });
    for (const p of plan.poses.filter((p) => p.name.startsWith("full-"))) {
      expect(p.crop).toBeUndefined();
    }
  });

  it("prefers mouth_inner over mouth", () => {
    const m = model(
      1100,
      1100,
      [],
      [part("mouth", 0, 0), part("mouth_inner", 10, 20)],
    );
    expect(planRenders(m).mouth).toEqual({ cx: 560, cy: 530 });
  });

  it("plans no mouth poses without a mouth part", () => {
    const m = model(1100, 1100, [], []);
    expect(planRenders(m).mouth).toBeUndefined();
    expect(table(m)).toEqual(SQUARE);
  });

  it("leans each body angle the model declares to -10 in stress, and no other", () => {
    const stress = (ids: string[]) =>
      planRenders(model(1100, 1100, ids)).poses.find(
        (p) => p.name === "stress",
      )!.values;
    const head = SQUARE.find(([name]) => name === "stress")![1];

    expect(stress([])).toEqual(head);
    expect(stress(["ParamBodyAngleX"])).toEqual({
      ...head,
      ParamBodyAngleX: -10,
    });
    expect(
      stress(["ParamBodyAngleX", "ParamBodyAngleY", "ParamBodyAngleZ"]),
    ).toEqual({
      ...head,
      ParamBodyAngleX: -10,
      ParamBodyAngleY: -10,
      ParamBodyAngleZ: -10,
    });
    // `combined` never takes them.
    expect(
      planRenders(model(1100, 1100, ["ParamBodyAngleX"])).poses.find(
        (p) => p.name === "combined",
      )!.values,
    ).toEqual({ ParamAngleX: 30, ParamAngleY: 30, ParamAngleZ: 30 });
  });

  it("adds the pose forearm poses last only with ParamArmPoseR", () => {
    const parts = [part("mouth", 0, 0)];
    expect(table(model(1100, 3692, [], parts))).toEqual([
      ...SQUARE,
      ...MOUTH,
      ...FULL,
    ]);
    expect(table(model(1100, 3692, ["ParamArmPoseR"], parts))).toEqual([
      ...SQUARE,
      ...MOUTH,
      ...FULL,
      ...POSE,
    ]);
    expect(table(model(1100, 1100, ["ParamArmPoseR"], parts))).toEqual([
      ...SQUARE,
      ...MOUTH,
    ]);
  });

  it("plans only the given poses, uncropped ones framed as the standard shots", () => {
    // The model has a mouth, so its own set would add the mouth crops too.
    const plan = planRenders(model(1120, 1120), [
      { name: "eye-stop", values: { ParamAngleX: -30 } },
      { name: "rest", values: { ParamAngleX: -15 } },
    ]);
    expect(plan.mouth).toBeDefined();
    expect(plan.poses.map((p) => [p.name, p.values])).toEqual([
      ["eye-stop", { ParamAngleX: -30 }],
      ["rest", { ParamAngleX: -15 }],
    ]);
    for (const p of plan.poses) expect(p.crop).toBeUndefined();
  });

  it("converts a crop from model px to canvas px, drawn 720 wide", () => {
    // s = 0.5 on a bust; 720 · 101 / 300 = 242.4 rounds to 242.
    const [pose] = planRenders(model(1120, 1120), [
      { name: "eye", values: {}, crop: { x: 100, y: 200, w: 300, h: 101 } },
    ]).poses;
    expect(pose.crop).toEqual({
      sx: 50,
      sy: 100,
      sw: 150,
      sh: 50.5,
      dw: 720,
      dh: 242,
    });
  });

  it("offsets a crop and the mouth crop by the padding above a landscape model", () => {
    // 800x600: s = 0.7, the model is 420 tall in the 560 square, so 70 px of padding.
    const plan = planRenders(model(800, 600), [
      { name: "c", values: {}, crop: { x: 100, y: 200, w: 200, h: 100 } },
    ]);
    expect(plan.poses[0].crop?.sy).toBeCloseTo(70 + 200 * 0.7);
    const mouth = planRenders(model(800, 600)).poses.find((p) =>
      p.name.startsWith("mouth-"),
    );
    // The mouth part sits at the centre: cy = 300.
    expect(mouth?.crop?.sy).toBeCloseTo(70 + 240 * 0.7);
  });

  it("clamps a crop past the canvas edge to the canvas before converting it", () => {
    // x -50..150 and y 1000..1300 meet the 1120 canvas in 0..150 x 1000..1120.
    const [pose] = planRenders(model(1120, 1120), [
      { name: "edge", values: {}, crop: { x: -50, y: 1000, w: 200, h: 300 } },
    ]).poses;
    expect(pose.crop).toEqual({
      sx: 0,
      sy: 500,
      sw: 75,
      sh: 60,
      dw: 720,
      dh: 576,
    });
  });

  it("frames a full body's uncropped custom pose in the middle square and its crop inside it", () => {
    // s = 0.5 and the square starts at x0 = 420.
    const plan = planRenders(model(1120, 3695), [
      { name: "plain", values: {} },
      {
        name: "cropped",
        values: {},
        crop: { x: 100, y: 2000, w: 200, h: 100 },
      },
    ]);
    expect(plan.poses.map((p) => p.crop)).toEqual([
      { sx: 420, sy: 0, sw: 560, sh: 560, dw: 560, dh: 560 },
      { sx: 470, sy: 1000, sw: 100, sh: 50, dw: 720, dh: 360 },
    ]);
  });
});

// Temp dirs live UNDER cwd (node_modules is gitignored) so they satisfy the
// output-dir confinement to the working directory.
const createdDirs: string[] = [];
// One pixel of a PNG, the top-left corner unless `at` says otherwise.
async function corner(
  file: string,
  at: { left: number; top: number } = { left: 0, top: 0 },
): Promise<number[]> {
  const { data } = await sharp(file)
    .ensureAlpha()
    .extract({ ...at, width: 1, height: 1 })
    .raw()
    .toBuffer({ resolveWithObject: true });
  return [...data];
}

// The first fully opaque pixel of a PNG: a pixel of the model's paint.
async function opaquePixel(
  file: string,
): Promise<{ at: { left: number; top: number }; pixel: number[] }> {
  const { data, info } = await sharp(file)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  for (let i = 0; i < info.width * info.height; i++) {
    if (data[i * 4 + 3] === 255) {
      return {
        at: { left: i % info.width, top: Math.floor(i / info.width) },
        pixel: [...data.subarray(i * 4, i * 4 + 4)],
      };
    }
  }
  throw new Error(`${file} has no opaque pixel`);
}

function tmpDir(): string {
  const d = fs.mkdtempSync(
    path.join(process.cwd(), "node_modules", ".iki-mcp-render-"),
  );
  createdDirs.push(d);
  return d;
}
afterAll(() => {
  for (const d of createdDirs) fs.rmSync(d, { recursive: true, force: true });
});

describe("renderPoses refusals", () => {
  it("refuses an outDir outside the working directory", async () => {
    const r = await renderPoses({
      modelPath: "package.json",
      outDir: os.tmpdir(),
    });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(/^output dir escapes the working/);
  });

  it("refuses a model outside the working directory", async () => {
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), "iki-render-model-"));
    try {
      const file = path.join(outside, "secret.iki");
      fs.writeFileSync(file, "AKIA1234SECRETKEY=x");
      const r = await renderPoses({ modelPath: file, outDir: "." });
      expect(!r.ok && r.error).toBe(
        `model path escapes the working directory: ${file}`,
      );
    } finally {
      fs.rmSync(outside, { recursive: true, force: true });
    }
  });

  it("refuses a missing model", async () => {
    const r = await renderPoses({
      modelPath: "no-such-model.iki",
      outDir: ".",
    });
    expect(!r.ok && r.error).toMatch(/^model file not found: /);
  });

  it("refuses a JSON file that is not a model", async () => {
    const dir = tmpDir();
    fs.writeFileSync(path.join(dir, "not.iki"), "{}");
    const r = await renderPoses({
      modelPath: path.join(dir, "not.iki"),
      outDir: dir,
    });
    expect(!r.ok && r.error).toBe("version must be a finite number");
  });
});

// Each refusal comes back before the browser search, so none needs a browser:
// with one installed a missed refusal would render, without one it would
// report the missing browser instead.
describe("renderPoses refuses a custom pose list", () => {
  const refusal = async (poses: RenderPosesInput["poses"]) => {
    const dir = tmpDir();
    const modelPath = path.join(dir, "m.iki");
    fs.writeFileSync(modelPath, JSON.stringify(model(1100, 1100)));
    const r = await renderPoses({ modelPath, outDir: dir, poses });
    expect(r.ok).toBe(false);
    return !r.ok && r.error;
  };

  it("refuses an empty list", async () => {
    expect(await refusal([])).toBe("poses is empty");
  });

  it.each(["", "../up", "a/b", "a\\b", "has space"])(
    "refuses the name %j, which would not stay a file in outDir",
    async (name) => {
      expect(
        await refusal([
          { name: "ok", values: {} },
          { name, values: {} },
        ]),
      ).toBe(
        `poses[1].name must match ^[A-Za-z0-9_.-]+$ (it names <outDir>/<name>.png): ${JSON.stringify(name)}`,
      );
    },
  );

  it("refuses a repeated name", async () => {
    expect(
      await refusal([
        { name: "a", values: {} },
        { name: "b", values: {} },
        { name: "a", values: { ParamAngleX: 30 } },
      ]),
    ).toBe(
      'poses[2].name "a" repeats poses[0].name "a" (ignoring case: one file on a case-insensitive disk)',
    );
    expect(
      await refusal([
        { name: "rest", values: {} },
        { name: "Rest", values: { ParamAngleX: 30 } },
      ]),
    ).toBe(
      'poses[1].name "Rest" repeats poses[0].name "rest" (ignoring case: one file on a case-insensitive disk)',
    );
  });

  it.each([NaN, Infinity, -Infinity])("refuses the value %s", async (value) => {
    expect(
      await refusal([
        { name: "a", values: { ParamAngleY: 0, ParamAngleX: value } },
      ]),
    ).toBe(`poses[0].values.ParamAngleX must be a finite number, got ${value}`);
  });

  it.each([
    { x: 1100, y: 0, w: 100, h: 100 },
    { x: 0, y: -200, w: 100, h: 200 },
    { x: 10, y: 10, w: 0, h: 100 },
    { x: 10, y: 10, w: 100, h: -5 },
    { x: NaN, y: 10, w: 100, h: 100 },
  ])("refuses the crop %j, which misses the canvas", async (crop) => {
    expect(await refusal([{ name: "a", values: {}, crop }])).toBe(
      "poses[0].crop does not overlap the model's 1100x1100 canvas",
    );
  });

  it("refuses a crop whose clamped shape draws under 1 or over 8192 px tall at 720 wide", async () => {
    // 720 · 0.5 / 1100 = 0.33 rounds to 0.
    expect(
      await refusal([
        { name: "a", values: {}, crop: { x: 0, y: 0, w: 1100, h: 0.5 } },
      ]),
    ).toBe(
      "poses[0].crop meets the canvas in 1100x0.5 model px, which 720 px wide draws 0 px tall, outside 1..8192",
    );
    // 100 wide, but only 10 of it on the canvas: 720 · 1100 / 10 = 79200.
    expect(
      await refusal([
        { name: "a", values: {}, crop: { x: 1090, y: 0, w: 100, h: 1100 } },
      ]),
    ).toBe(
      "poses[0].crop meets the canvas in 10x1100 model px, which 720 px wide draws 79200 px tall, outside 1..8192",
    );
    // The bound itself is drawn: 720 · 1024 / 90 = 8192.
    const [tall] = planRenders(model(1100, 1100), [
      { name: "tall", values: {}, crop: { x: 0, y: 0, w: 90, h: 1024 } },
    ]).poses;
    expect(tall.crop!.dh).toBe(8192);
  });
});

/** A hand-built model whose `tail_L` is hidden by `face` on ParamAngleX. */
const occludedModel = (): IkiModel => {
  const mesh = {
    vertices: [0, 0, 1, 0, 0, 1],
    uvs: [0, 0, 1, 0, 0, 1],
    indices: [0, 1, 2],
  };
  return {
    ...model(1100, 1100, [], []),
    parameters: [{ id: "ParamAngleX", min: -30, max: 30, default: 0 }],
    parts: [
      { ...part("face", 0, 0), mesh },
      {
        ...part("tail_L", 0, 0),
        mesh,
        occlusion: {
          by: ["face"],
          parameter: "ParamAngleX",
          stops: [{ value: 15, amount: 1 }],
        },
      },
    ],
  };
};

describe("renderPoses accepts a well-formed background", () => {
  // hideParts is refused after the background check, so reaching its error
  // shows the colour passed, with no browser needed.
  it.each(["#ABC", "#abc", "#ABCDEF", "#101014"])(
    "does not refuse %j",
    async (background) => {
      const dir = tmpDir();
      const modelPath = path.join(dir, "m.iki");
      fs.writeFileSync(modelPath, JSON.stringify(model(1100, 1100)));
      const r = await renderPoses({
        modelPath,
        outDir: dir,
        hideParts: ["ghost"],
        background,
      });
      expect(!r.ok && r.error).toMatch(/^hideParts\[0\] /);
    },
  );
});

// Refused before the browser search, so no browser is needed.
describe("renderPoses refuses a malformed background", () => {
  it.each(["101014", "#12", "red", "#10101480", "#10101g", ""])(
    "refuses %j and leaves no sweep directory",
    async (background) => {
      const dir = tmpDir();
      const modelPath = path.join(dir, "m.iki");
      fs.writeFileSync(modelPath, JSON.stringify(model(1100, 1100)));
      const r = await renderPoses({
        modelPath,
        outDir: dir,
        sweep: { name: "turn", preset: "turn" },
        background,
      });
      expect(r.ok).toBe(false);
      expect(!r.ok && r.error).toMatch(/^background /);
      expect(!r.ok && r.error).toContain(JSON.stringify(background));
      expect(fs.existsSync(path.join(dir, "turn"))).toBe(false);
    },
  );
});

// Each refusal comes back before the browser search, as the pose list's do.
describe("renderPoses refuses hideParts", () => {
  const clipped = (id: string, masks: string[]) => ({
    ...part(id, 0, 0),
    mesh: {
      vertices: [0, 0, 1, 0, 0, 1],
      uvs: [0, 0, 1, 0, 0, 1],
      indices: [0, 1, 2],
    },
    clip: { masks },
  });
  const mesh = {
    vertices: [0, 0, 1, 0, 0, 1],
    uvs: [0, 0, 1, 0, 0, 1],
    indices: [0, 1, 2],
  };
  const m = (): IkiModel => ({
    ...model(1100, 1100, [], []),
    parts: [
      part("face", 0, 0),
      part("tail_L", 0, 0),
      part("tail_R", 0, 0),
      part("mouth", 0, 0),
      clipped("iris", ["eye"]),
      { ...clipped("eye", []), clip: undefined },
    ],
  });

  const refusal = async (hideParts: string[]) => {
    const dir = tmpDir();
    const modelPath = path.join(dir, "m.iki");
    fs.writeFileSync(modelPath, JSON.stringify(m()));
    const r = await renderPoses({ modelPath, outDir: dir, hideParts });
    expect(r.ok).toBe(false);
    return !r.ok && r.error;
  };

  it("refuses an id the model lacks", async () => {
    expect(await refusal(["tail_L", "ghost"])).toBe(
      'hideParts[1] "ghost" is not a part of the model',
    );
  });

  it("refuses a part that a part which stays names in occlusion.by", async () => {
    const dir = tmpDir();
    const modelPath = path.join(dir, "m.iki");
    fs.writeFileSync(modelPath, JSON.stringify(occludedModel()));
    const r = await renderPoses({
      modelPath,
      outDir: dir,
      hideParts: ["face"],
    });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toBe(
      'hideParts[0] "face" occludes "tail_L", which stays; hide "tail_L" too',
    );
  });

  it("refuses a part that masks one that stays", async () => {
    expect(await refusal(["eye"])).toBe(
      'hideParts[0] "eye" masks "iris", which stays; hide "iris" too',
    );
  });
});

// The same, for the sweep: its name becomes a directory, so more is refused.
describe("renderPoses refuses a sweep", () => {
  const refusal = async (
    sweep: RenderPosesInput["sweep"],
    sweeps?: RenderPosesInput["sweeps"],
  ) => {
    const dir = tmpDir();
    const modelPath = path.join(dir, "m.iki");
    fs.writeFileSync(modelPath, JSON.stringify(model(1100, 1100)));
    const r = await renderPoses({ modelPath, outDir: dir, sweep, sweeps });
    expect(r.ok).toBe(false);
    return !r.ok && r.error;
  };

  it.each(["..", ".", ".hidden", "../up", "a/b", ""])(
    "refuses the name %j, which would not stay a directory in outDir",
    async (name) => {
      expect(await refusal({ name, preset: "turn" })).toMatch(
        /^sweep\.name must match /,
      );
    },
  );

  it("refuses a crop that misses the canvas", async () => {
    expect(
      await refusal({
        name: "turn",
        preset: "turn",
        crop: { x: 2000, y: 0, w: 100, h: 100 },
      }),
    ).toBe("sweep.crop does not overlap the model's 1100x1100 canvas");
  });

  it("refuses a sweeps list that is empty, repeats a preset, or repeats a name ignoring case", async () => {
    expect(await refusal(undefined, [])).toBe("sweeps is empty");
    expect(
      await refusal(undefined, [
        { name: "a", preset: "turn" },
        { name: "b", preset: "turn" },
      ]),
    ).toMatch(/^sweeps\[1\]\.preset "turn" repeats sweeps\[0\]\.preset/);
    expect(
      await refusal({ name: "turn", preset: "turn" }, [
        { name: "TURN", preset: "turn-nod" },
      ]),
    ).toMatch(/^sweeps\[0\]\.name "TURN" repeats sweep\.name "turn"/);
    expect(
      await refusal(undefined, [{ name: "../x", preset: "turn-nod" }]),
    ).toMatch(/^sweeps\[0\]\.name must match /);
  });

  it("refuses a sweeps crop that misses the canvas", async () => {
    expect(
      await refusal(undefined, [
        {
          name: "n",
          preset: "turn-nod",
          crop: { x: 2000, y: 0, w: 100, h: 100 },
        },
      ]),
    ).toBe("sweeps[0].crop does not overlap the model's 1100x1100 canvas");
  });

  it("converts a sweeps crop as sweep's, and an uncropped entry on a full body gets the middle square", () => {
    const cropped = planRenders(model(1120, 1120), undefined, undefined, [
      {
        name: "n",
        preset: "turn-nod",
        crop: { x: 100, y: 200, w: 300, h: 101 },
      },
    ]);
    expect(cropped.sweepsCrops![0]).toEqual({
      sx: 50,
      sy: 100,
      sw: 150,
      sh: 50.5,
      dw: 720,
      dh: 242,
    });
    const tall = planRenders(model(1100, 2200), undefined, undefined, [
      { name: "n", preset: "turn-nod" },
    ]);
    expect(tall.sweepsCrops![0]).toEqual({
      sx: (1400 - 560) / 2,
      sy: 0,
      sw: 560,
      sh: 560,
      dw: 560,
      dh: 560,
    });
    expect(
      planRenders(model(1120, 1120), undefined, undefined, [
        { name: "n", preset: "turn-nod" },
      ]).sweepsCrops,
    ).toEqual([undefined]);
  });

  it("converts a sweep crop as a pose's, and frames a sweep without one as the standard shots", () => {
    const withCrop = planRenders(model(1120, 1120), undefined, {
      name: "turn",
      preset: "turn",
      crop: { x: 100, y: 200, w: 300, h: 101 },
    });
    expect(withCrop.sweepCrop).toEqual({
      sx: 50,
      sy: 100,
      sw: 150,
      sh: 50.5,
      dw: 720,
      dh: 242,
    });
    expect(
      planRenders(model(1120, 1120), undefined, {
        name: "turn",
        preset: "turn",
      }).sweepCrop,
    ).toBeUndefined();
    expect(planRenders(model(1120, 1120)).sweepCrop).toBeUndefined();
  });

  it("leaves no directory behind when the browser is not found", async () => {
    const dir = tmpDir();
    const modelPath = path.join(dir, "m.iki");
    fs.writeFileSync(modelPath, JSON.stringify(model(1100, 1100)));
    const was = process.env.CHROME_PATH;
    process.env.CHROME_PATH = path.join(dir, "not-a-browser");
    try {
      const r = await renderPoses({
        modelPath,
        outDir: dir,
        sweep: { name: "turn", preset: "turn" },
      });
      expect(r.ok).toBe(false);
    } finally {
      if (was === undefined) delete process.env.CHROME_PATH;
      else process.env.CHROME_PATH = was;
    }
    expect(fs.existsSync(path.join(dir, "turn"))).toBe(false);
  });
});

// Renders with the BUILT page bundle (dist): run `pnpm build` after an engine edit.
describe.skipIf(findBrowser() === undefined)(
  "renderPoses refuses before it clears",
  () => {
    it("leaves an earlier sweep dir's files when a later entry's dir is a planted symlink", async () => {
      const dir = tmpDir();
      const modelPath = path.join(dir, "m.iki");
      fs.writeFileSync(modelPath, JSON.stringify(model(1100, 1100)));
      const out = fs.realpathSync(dir);
      fs.mkdirSync(path.join(out, "turn"));
      fs.writeFileSync(path.join(out, "turn", "f000.png"), "last good");
      const target = fs.mkdtempSync(path.join(os.tmpdir(), "iki-render-link-"));
      createdDirs.push(target);
      fs.symlinkSync(target, path.join(out, "turn-nod"));
      const r = await renderPoses({
        modelPath,
        outDir: dir,
        sweep: { name: "turn", preset: "turn" },
        sweeps: [{ name: "turn-nod", preset: "turn-nod" }],
      });
      expect(r.ok).toBe(false);
      expect(!r.ok && r.error).toMatch(/^sweeps\[0\]\.name names .*symbolic/);
      expect(fs.readFileSync(path.join(out, "turn", "f000.png"), "utf8")).toBe(
        "last good",
      );
    });
  },
);

describe.skipIf(findBrowser() === undefined)("renderPoses in a browser", () => {
  const TALL = 3650;

  it("renders a rigged full body into its planned pose PNGs", async () => {
    const parts = fs.mkdtempSync(path.join(os.tmpdir(), "iki-render-parts-"));
    createdDirs.push(parts);
    await writeFullBodyParts(parts);
    const work = tmpDir();
    const composed = await composeLayersFromParts({
      partsDir: parts,
      outDir: work,
      canvasHeight: TALL,
    });
    if (!composed.ok) throw new Error(composed.error);
    const modelPath = path.join(work, "full.iki");
    const rigged = await autoRigFromLayers({
      layers: composed.layers.map((l) => ({ path: l.path })),
      outputPath: modelPath,
    });
    if (!rigged.ok) throw new Error(rigged.error);
    const model = parseIkiModel(JSON.parse(fs.readFileSync(modelPath, "utf8")));
    const plan = planRenders(model);
    const out = tmpDir();

    const r = await renderPoses({ modelPath, outDir: out });
    if (!r.ok) throw new Error(r.error);

    expect(r.poses.map((p) => p.name)).toEqual(plan.poses.map((p) => p.name));
    expect(r.poses.some((p) => p.name.startsWith("full-pose-"))).toBe(false);
    const wholeHeight = Math.ceil((560 * TALL) / 1100);
    for (const p of r.poses) {
      const meta = await sharp(p.path).metadata();
      const want = p.name.startsWith("mouth-")
        ? [720, 480]
        : p.name.startsWith("full-")
          ? [1400, wholeHeight]
          : [560, 560];
      expect([meta.width, meta.height], p.name).toEqual(want);
    }
    const { channels } = await sharp(path.join(out, "rest.png")).stats();
    expect(channels[3].max).toBeGreaterThan(0);

    expect(r.failedTextures).toEqual([]);
    expect(r.modelCanvas).toEqual({ width: 1100, height: TALL });
    expect(r.folds.poses).toBeGreaterThan(0);
    // The composer requires hair_front and adds hair_back and the side locks:
    // the bangs' four springs, the back hair's three and the locks' two.
    expect(r.physics.targets).toHaveLength(9);
    for (const t of r.physics.targets) expect(t.kind, t.rig.id).toBe("ok");
    // The engine ignores an unknown parameter id, so a pose that never took
    // would still write a picture: each of these must differ from its rest.
    const png = (name: string) =>
      fs.readFileSync(path.join(out, `${name}.png`));
    for (const [rest, pose] of [
      ["rest", "turn-p30"],
      ["full-rest", "full-arm-l-32"],
    ]) {
      expect(png(pose).equals(png(rest)), `${pose} vs ${rest}`).toBe(false);
    }
  }, 120_000);

  it("renders only the given poses, a crop 720 wide, and folds-checks each by its settings, not its name", async () => {
    // A 200 px triangle flat only at ParamAngleX -15, which no default fold
    // pose reaches.
    const m: IkiModel = {
      ...model(1100, 1100, [], []),
      parameters: [{ id: "ParamAngleX", min: -30, max: 30, default: 0 }],
      parts: [
        {
          ...part("face", 0, 0),
          width: 200,
          height: 200,
          mesh: {
            vertices: [-0.5, -0.5, 0.5, -0.5, -0.5, 0.5],
            uvs: [0, 0, 0, 0, 0, 0],
            indices: [0, 1, 2],
          },
          warps: [
            {
              parameter: "ParamAngleX",
              keyforms: [
                { value: -30, offsets: [0, 0, 0, 0, 0, 0] },
                { value: -15, offsets: [0, 0, 0, 0, 0, -1] },
                { value: 0, offsets: [0, 0, 0, 0, 0, 0] },
                { value: 30, offsets: [0, 0, 0, 0, 0, 0] },
              ],
            },
          ],
        },
      ],
    };
    const dir = tmpDir();
    const modelPath = path.join(dir, "fold.iki");
    fs.writeFileSync(modelPath, JSON.stringify(m));

    const r = await renderPoses({
      modelPath,
      outDir: dir,
      poses: [
        {
          name: "rest",
          values: { ParamAngleX: -15 },
          crop: { x: 450, y: 450, w: 200, h: 100 },
        },
        { name: "whole", values: {} },
      ],
    });
    if (!r.ok) throw new Error(r.error);

    expect(r.poses.map((p) => p.name)).toEqual(["rest", "whole"]);
    const size = async (name: string) => {
      const meta = await sharp(path.join(dir, `${name}.png`)).metadata();
      return [meta.width, meta.height];
    };
    expect(await size("rest")).toEqual([720, 360]);
    expect(await size("whole")).toEqual([560, 560]);
    expect(r.folds.poses).toBe(checkModelFolds(m).poses + 2);
    const [line] = formatFoldReport(r.folds, r.modelCanvas);
    expect(line).toMatch(/^FOLD flip part face .* pose \[ParamAngleX=-15\] /);
    // The model's own rigs, which the poses do not add to: it has none.
    expect(formatPhysicsReport(r.physics)).toEqual(["PHYSICS: no rigs"]);
  }, 120_000);
  it("paints a background colour under a pose, and leaves it transparent without one", async () => {
    const dir = tmpDir();
    const modelPath = path.join(dir, "m.iki");
    fs.writeFileSync(modelPath, JSON.stringify(model(1100, 1100)));
    const poses = [
      { name: "whole", values: {} },
      { name: "crop", values: {}, crop: { x: 450, y: 450, w: 200, h: 100 } },
    ];

    const bare = tmpDir();
    const a = await renderPoses({ modelPath, outDir: bare, poses });
    if (!a.ok) throw new Error(a.error);
    for (const name of ["whole", "crop"]) {
      expect(await corner(path.join(bare, `${name}.png`)), name).toEqual([
        0, 0, 0, 0,
      ]);
    }

    const painted = tmpDir();
    const r = await renderPoses({
      modelPath,
      outDir: painted,
      poses,
      background: "#101014",
    });
    if (!r.ok) throw new Error(r.error);
    for (const name of ["whole", "crop"]) {
      expect(await corner(path.join(painted, `${name}.png`)), name).toEqual([
        0x10, 0x10, 0x14, 255,
      ]);
    }
  }, 120_000);

  it("fails instead of returning a clear PNG once the browser loses its WebGL context", async () => {
    const script = fs.readFileSync(
      new URL("../dist/render-page.global.js", import.meta.url),
      "utf8",
    );
    const plan = planRenders(model(200, 200));
    await withBrowser(findBrowser()!, async (evaluate) => {
      await evaluate(script, 20_000);
      await evaluate(
        `window.__ikiRender.load(${JSON.stringify(model(200, 200))}, ${JSON.stringify({ canvas: plan.canvas })})`,
        20_000,
      );
      const capture = () => evaluate("window.__ikiRender.capture({})", 20_000);
      expect(await capture()).toMatch(/^data:image\/png/);
      // What a GPU process that dies does to the page. A lost context hands out
      // no extension, so the one that restores it below is kept.
      await evaluate(
        `(window.loss = document.querySelector("canvas").getContext("webgl2").getExtension("WEBGL_lose_context")).loseContext()`,
        20_000,
      );
      await expect(capture()).rejects.toThrow(/lost its WebGL context/);
      // The player draws again once the browser restores the context, but not by
      // the next shot, so the render stays failed.
      const restored = await evaluate(
        `new Promise((resolve) => {
          const canvas = document.querySelector("canvas");
          canvas.addEventListener("webglcontextrestored", () => resolve(!canvas.getContext("webgl2").isContextLost()));
          window.loss.restoreContext();
        })`,
        20_000,
      );
      expect(restored).toBe(true);
      await expect(capture()).rejects.toThrow(/lost its WebGL context/);
    });
  }, 120_000);

  describe("the turn sweep", () => {
    const SWEEP = { name: "turn", preset: "turn" } as const;
    let fixture: { modelPath: string; model: IkiModel } | undefined;

    async function rigged() {
      if (fixture) return fixture;
      const parts = fs.mkdtempSync(path.join(os.tmpdir(), "iki-sweep-parts-"));
      createdDirs.push(parts);
      await writePartsSet(parts);
      const work = tmpDir();
      const composed = await composeLayersFromParts({
        partsDir: parts,
        outDir: work,
      });
      if (!composed.ok) throw new Error(composed.error);
      const modelPath = path.join(work, "bust.iki");
      const done = await autoRigFromLayers({
        layers: composed.layers.map((l) => ({ path: l.path })),
        outputPath: modelPath,
      });
      if (!done.ok) throw new Error(done.error);
      fixture = {
        modelPath,
        model: parseIkiModel(JSON.parse(fs.readFileSync(modelPath, "utf8"))),
      };
      return fixture;
    }

    const sweepOk = async (input: RenderPosesInput) => {
      const r = await renderPoses(input);
      if (!r.ok) throw new Error(r.error);
      if (!r.sweep) throw new Error("no sweep in the result");
      return { r, sweep: r.sweep };
    };

    it("writes 90 frames, a manifest on the capture rule, the sheet, the kymograph and the flipbook, with the hair moving", async () => {
      const { modelPath } = await rigged();
      const out = tmpDir();
      const { r, sweep } = await sweepOk({
        modelPath,
        outDir: out,
        poses: [{ name: "rest", values: {} }],
        sweep: SWEEP,
      });

      expect(sweep.dir).toBe(path.join(fs.realpathSync(out), "turn"));
      expect(
        fs.readdirSync(sweep.dir).filter((f) => /^f\d{3}\.png$/.test(f)),
      ).toHaveLength(90);
      for (const k of [0, 44, 89]) {
        const meta = await sharp(
          path.join(sweep.dir, `f${String(k).padStart(3, "0")}.png`),
        ).metadata();
        expect([meta.width, meta.height]).toEqual([560, 560]);
      }
      const manifest = JSON.parse(fs.readFileSync(sweep.manifest, "utf8"));
      expect(manifest.version).toBe(2);
      expect(manifest.parameters).toEqual(["ParamAngleX"]);
      expect(manifest.kymographRow.at).toBe("eye row");
      expect(manifest.fps).toBe(30);
      expect(manifest.frames).toHaveLength(90);
      let hairMoved = false;
      for (const f of manifest.frames) {
        expect(f.t).toBeCloseTo(f.i / 30, 12);
        expect(f).not.toHaveProperty("theta");
        expect(f.values.ParamAngleX).toBeCloseTo(turnTheta(f.t), 9);
        if (Math.abs(f.values.ParamHairSwayX ?? 0) > 1e-6) hairMoved = true;
      }
      expect(hairMoved).toBe(true);

      const sheet = await sharp(sweep.sheet).metadata();
      expect(sheet.width).toBe(3 * 560 + 2 * SHEET_MARGIN);
      expect(sheet.width).toBeLessThanOrEqual(2000);
      expect(sheet.height).toBeLessThanOrEqual(2000);
      const kymo = await sharp(sweep.kymograph!).metadata();
      expect([kymo.width, kymo.height]).toEqual([560, 270]);
      const html = fs.readFileSync(sweep.flipbook, "utf8");
      expect(html).toContain("f000.png");
      expect(html).toContain("f089.png");

      expect(sweep.report).not.toHaveProperty("unavailable");
      if ("unavailable" in sweep.report) return;
      expect(sweep.report.landmarks).toHaveLength(3);
      for (const l of sweep.report.landmarks) {
        expect(l.amplitude).toBeGreaterThan(0);
      }
      expect(
        formatSweepReport(sweep.report).some((l) =>
          l.startsWith("SWEEP turn eye_L:"),
        ),
      ).toBe(true);
      expect(sweep.nod).not.toHaveProperty("unavailable");
      if ("unavailable" in sweep.nod) return;
      expect(sweep.nod.nod[0].id).toBe("eyes");
      const nodLines = formatNodReport(sweep.nod);
      expect(nodLines.some((l) => l.startsWith("SWEEP nod eyes:"))).toBe(true);
      expect(nodLines.some((l) => l.startsWith("SWEEP corner eye_L:"))).toBe(
        true,
      );
      // The stills went where they always do.
      expect(r.poses.map((p) => p.name)).toEqual(["rest"]);
    }, 120_000);

    it("paints the background under the model, the sweep's frames, the sheet's cells and the kymograph", async () => {
      const { modelPath } = await rigged();
      const bare = tmpDir();
      const a = await sweepOk({
        modelPath,
        outDir: bare,
        poses: [{ name: "rest", values: {} }],
        sweep: SWEEP,
      });
      const out = tmpDir();
      const { sweep } = await sweepOk({
        modelPath,
        outDir: out,
        poses: [{ name: "rest", values: {} }],
        sweep: SWEEP,
        background: "#101014",
      });
      const ground = [0x10, 0x10, 0x14, 255];
      expect(await corner(path.join(sweep.dir, "f044.png"))).toEqual(ground);
      expect(
        await corner(sweep.sheet, { left: SHEET_MARGIN, top: SHEET_MARGIN }),
      ).toEqual(ground);
      expect(await corner(sweep.kymograph!)).toEqual(ground);

      // The ground goes under the model: a pixel of its paint is unchanged.
      for (const [bareFile, paintedFile] of [
        [path.join(bare, "rest.png"), path.join(out, "rest.png")],
        [path.join(a.sweep.dir, "f044.png"), path.join(sweep.dir, "f044.png")],
      ]) {
        const on = await opaquePixel(bareFile);
        expect(on.pixel[3]).toBe(255);
        expect(await corner(paintedFile, on.at)).toEqual(on.pixel);
        expect(on.pixel).not.toEqual(ground);
      }
    }, 120_000);

    it("renders sweep and sweeps in one call: the turn as before, the box with 180 frames on its stops, no kymograph", async () => {
      const { modelPath } = await rigged();
      const out = tmpDir();
      const r = await renderPoses({
        modelPath,
        outDir: out,
        poses: [{ name: "rest", values: {} }],
        sweep: SWEEP,
        sweeps: [{ name: "turn-nod", preset: "turn-nod" }],
      });
      if (!r.ok) throw new Error(r.error);
      expect(r.sweep!.frames).toBe(90);
      expect(fs.existsSync(path.join(r.sweep!.dir, "kymograph.png"))).toBe(
        true,
      );
      expect(r.sweeps).toHaveLength(1);
      const nod = r.sweeps![0];
      expect(nod.dir).toBe(path.join(fs.realpathSync(out), "turn-nod"));
      expect(nod.preset).toBe("turn-nod");
      expect(nod).not.toHaveProperty("kymograph");
      expect(fs.existsSync(path.join(nod.dir, "kymograph.png"))).toBe(false);
      expect(
        fs.readdirSync(nod.dir).filter((f) => /^f\d{3}\.png$/.test(f)),
      ).toHaveLength(180);
      for (const k of [0, 90, 179]) {
        const meta = await sharp(
          path.join(nod.dir, `f${String(k).padStart(3, "0")}.png`),
        ).metadata();
        expect([meta.width, meta.height]).toEqual([560, 560]);
      }
      const manifest = JSON.parse(fs.readFileSync(nod.manifest, "utf8"));
      expect(manifest.version).toBe(2);
      expect(manifest.kymographRow).toBeNull();
      expect(manifest.durationS).toBe(6);
      expect(manifest.parameters).toEqual(["ParamAngleX", "ParamAngleY"]);
      expect(manifest.frames).toHaveLength(180);
      let hairMoved = false;
      for (const f of manifest.frames) {
        const a = boxAngles(f.i / 30);
        expect(f.values.ParamAngleX).toBeCloseTo(a.x, 9);
        expect(f.values.ParamAngleY).toBeCloseTo(a.y, 9);
        if (Math.abs(f.values.ParamHairSwayX ?? 0) > 1e-6) hairMoved = true;
      }
      expect(hairMoved).toBe(true);
      const stops: [number, number, number][] = [
        [18, 0, -30],
        [36, -30, -30],
        [72, -30, 30],
        [108, 30, 30],
        [144, 30, -30],
      ];
      for (const [k, x, y] of stops) {
        expect(manifest.frames[k].values.ParamAngleX).toBeCloseTo(x, 9);
        expect(manifest.frames[k].values.ParamAngleY).toBeCloseTo(y, 9);
      }
      const sheet = await sharp(nod.sheet).metadata();
      expect(sheet.width).toBe(3 * 560 + 2 * SHEET_MARGIN);
      expect(sheet.width!).toBeLessThanOrEqual(2000);
      expect(sheet.height!).toBeLessThanOrEqual(2000);
      const html = fs.readFileSync(nod.flipbook, "utf8");
      expect(html).toContain("f000.png");
      expect(html).toContain("f179.png");
    }, 120_000);

    it("renders a roll through sweeps: ParamAngleZ on the turn's curve, no kymograph, the sweep lines read off the model", async () => {
      const { modelPath, model } = await rigged();
      const out = tmpDir();
      const r = await renderPoses({
        modelPath,
        outDir: out,
        poses: [{ name: "rest", values: {} }],
        sweeps: [{ name: "roll", preset: "roll" }],
      });
      if (!r.ok) throw new Error(r.error);
      const roll = r.sweeps![0];
      expect(roll.preset).toBe("roll");
      expect(roll).not.toHaveProperty("kymograph");
      expect(fs.existsSync(path.join(roll.dir, "kymograph.png"))).toBe(false);
      const manifest = JSON.parse(fs.readFileSync(roll.manifest, "utf8"));
      expect(manifest.parameters).toEqual(["ParamAngleZ"]);
      expect(manifest.kymographRow).toBeNull();
      expect(manifest.frames).toHaveLength(90);
      for (const f of manifest.frames) {
        expect(f.values.ParamAngleZ).toBeCloseTo(turnTheta(f.i / 30), 9);
      }
      // The same curve, so the same nine frames as the turn's sheet.
      expect(manifest.sheet.frames).toEqual(
        sweepSpec(model, "turn").sheet.frames,
      );
      expect(manifest.sheet.frames).toHaveLength(9);
      // The lines are read off the model, not the preset.
      expect(formatSweepReport(roll.report)).toEqual(
        formatSweepReport(checkSweep(model)),
      );
    }, 120_000);

    it("draws without the hidden parts and still reports the whole model", async () => {
      const { modelPath, model: rigged_ } = await rigged();
      // The back hair masks nothing (the face masks the brows).
      const hide = rigged_.parts.find((p) => p.id === "hair_back")?.id;
      if (!hide) throw new Error("the fixture has no back hair");
      const [a, b] = [tmpDir(), tmpDir()];
      const poses = [{ name: "rest", values: {} }];
      const shown = await renderPoses({ modelPath, outDir: a, poses });
      const hidden = await renderPoses({
        modelPath,
        outDir: b,
        poses,
        hideParts: [hide],
      });
      if (!shown.ok || !hidden.ok) throw new Error("render failed");
      expect(
        fs
          .readFileSync(path.join(a, "rest.png"))
          .equals(fs.readFileSync(path.join(b, "rest.png"))),
      ).toBe(false);
      expect(hidden.folds).toEqual(shown.folds);
      expect(hidden.physics).toEqual(shown.physics);

      // A mask goes with the parts it clips: hiding it alone is refused, all
      // of them together is not.
      const mask = rigged_.parts.find((p) =>
        rigged_.parts.some((q) => q.clip?.masks.includes(p.id)),
      );
      if (!mask) throw new Error("the fixture has no clip mask");
      const clippedByMask = rigged_.parts
        .filter((q) => q.clip?.masks.includes(mask.id))
        .map((q) => q.id);
      expect(clippedByMask.length).toBeGreaterThan(0);
      const together = await renderPoses({
        modelPath,
        outDir: tmpDir(),
        poses,
        hideParts: [mask.id, ...clippedByMask],
      });
      expect(together.ok).toBe(true);
    }, 120_000);

    it("draws with a part hidden together with its occluder, or the occluded part alone", async () => {
      const dir = tmpDir();
      const modelPath = path.join(dir, "m.iki");
      fs.writeFileSync(modelPath, JSON.stringify(occludedModel()));
      for (const hideParts of [["face", "tail_L"], ["tail_L"]]) {
        const r = await renderPoses({
          modelPath,
          outDir: tmpDir(),
          poses: [{ name: "rest", values: {} }],
          hideParts,
        });
        expect(r.ok).toBe(true);
      }
    }, 120_000);

    it("clears a sweep dir's other-preset files when a name is reused", async () => {
      const { modelPath } = await rigged();
      const out = tmpDir();
      await renderPoses({
        modelPath,
        outDir: out,
        poses: [{ name: "rest", values: {} }],
        sweeps: [{ name: "reuse", preset: "turn-nod" }],
      });
      const { sweep } = await sweepOk({
        modelPath,
        outDir: out,
        poses: [{ name: "rest", values: {} }],
        sweep: { name: "reuse", preset: "turn" },
      });
      expect(
        fs.readdirSync(sweep.dir).filter((f) => /^f\d{3}\.png$/.test(f)),
      ).toHaveLength(90);
      expect(JSON.parse(fs.readFileSync(sweep.manifest, "utf8")).preset).toBe(
        "turn",
      );
    }, 120_000);

    it("renders the box twice to the same bytes", async () => {
      const { modelPath } = await rigged();
      const input = {
        modelPath,
        poses: [{ name: "rest", values: {} }],
        sweeps: [{ name: "turn-nod", preset: "turn-nod" }] as const,
      };
      const dirs: string[] = [];
      for (let i = 0; i < 2; i++) {
        const r = await renderPoses({
          ...input,
          sweeps: [...input.sweeps],
          outDir: tmpDir(),
        });
        if (!r.ok) throw new Error(r.error);
        dirs.push(r.sweeps![0].dir);
      }
      const files = fs.readdirSync(dirs[0]).filter((f) => f.endsWith(".png"));
      expect(files).toHaveLength(181);
      for (const f of files) {
        expect(
          fs
            .readFileSync(path.join(dirs[0], f))
            .equals(fs.readFileSync(path.join(dirs[1], f))),
          f,
        ).toBe(true);
      }
    }, 120_000);

    it("frames a sweep by a crop, and keeps the sheet within 2000 px on both sides", async () => {
      const { modelPath, model: m } = await rigged();
      const face = m.parts.find((p) => p.id === "face")!;
      const fw = face.width;
      const { width: W, height: H } = m.canvas;
      const left = W / 2 + face.transform.x - face.width / 2 - fw / 2;
      const top = H / 2 - face.transform.y - face.height / 2 - fw / 2;
      const { sweep } = await sweepOk({
        modelPath,
        outDir: tmpDir(),
        poses: [{ name: "rest", values: {} }],
        sweep: {
          ...SWEEP,
          crop: { x: left, y: top, w: face.width + fw, h: face.height + fw },
        },
      });
      const frame = await sharp(path.join(sweep.dir, "f000.png")).metadata();
      expect(frame.width).toBe(720);
      expect(frame.height!).toBeGreaterThan(frame.width!);
      const sheet = await sharp(sweep.sheet).metadata();
      expect(sheet.width!).toBeLessThanOrEqual(2000);
      expect(sheet.height!).toBeLessThanOrEqual(2000);
    }, 120_000);

    it("renders the same model twice to the same bytes, the unchanged A/B pair", async () => {
      const { modelPath } = await rigged();
      const input = {
        modelPath,
        poses: [{ name: "rest", values: {} }],
        sweep: SWEEP,
      };
      const a = (await sweepOk({ ...input, outDir: tmpDir() })).sweep.dir;
      const b = (await sweepOk({ ...input, outDir: tmpDir() })).sweep.dir;
      const files = fs.readdirSync(a).filter((f) => f.endsWith(".png"));
      expect(files).toHaveLength(92);
      for (const f of files) {
        expect(
          fs
            .readFileSync(path.join(a, f))
            .equals(fs.readFileSync(path.join(b, f))),
          f,
        ).toBe(true);
      }
    }, 120_000);

    it("reads a kink on one eye and a pop on the other off a hand-built model", async () => {
      const quad = {
        vertices: [-0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, 0.5],
        uvs: [0, 0, 1, 0, 0, 1, 1, 1],
        indices: [0, 1, 2, 1, 3, 2],
      };
      const shift = (dx: number) => [dx, 0, dx, 0, dx, 0, dx, 0];
      const warp = (keyforms: { value: number; offsets: number[] }[]) => [
        { parameter: "ParamAngleX", keyforms },
      ];
      const line = (deg: number) => shift((0.5 * deg) / 30);
      const quadPart = (
        id: string,
        x: number,
        size: number,
        warps: ReturnType<typeof warp>,
      ) => ({
        id,
        color: [1, 1, 1, 1] as [number, number, number, number],
        width: size,
        height: size,
        transform: { x, y: id === "face" ? 0 : 20 },
        order: 0,
        mesh: quad,
        warps,
      });
      const m = {
        ...model(400, 400, [], []),
        parameters: [{ id: "ParamAngleX", min: -30, max: 30, default: 0 }],
        parts: [
          quadPart(
            "face",
            0,
            200,
            warp([
              { value: -30, offsets: shift(-0.075) },
              { value: 0, offsets: shift(0) },
              { value: 30, offsets: shift(0.075) },
            ]),
          ),
          quadPart(
            "eye_L",
            -50,
            60,
            warp([
              { value: -30, offsets: shift(-0.25) },
              { value: 0, offsets: shift(0) },
              { value: 30, offsets: shift(0.5) },
            ]),
          ),
          quadPart(
            "eye_R",
            50,
            60,
            warp([
              { value: -30, offsets: line(-30) },
              { value: -16, offsets: line(-16) },
              { value: -15, offsets: shift(-0.25 + 1) },
              { value: -14, offsets: line(-14) },
              { value: 0, offsets: shift(0) },
              { value: 30, offsets: line(30) },
            ]),
          ),
        ],
      };
      const dir = tmpDir();
      const modelPath = path.join(dir, "kink.iki");
      fs.writeFileSync(modelPath, JSON.stringify(m));
      const { sweep } = await sweepOk({
        modelPath,
        outDir: dir,
        poses: [{ name: "rest", values: {} }],
        sweep: SWEEP,
      });
      const lines = formatSweepReport(sweep.report);
      expect(lines.find((l) => l.startsWith("SWEEP turn eye_L:"))).toContain(
        "x kink 0.50",
      );
      const eyeR = lines.find((l) => l.startsWith("SWEEP turn eye_R:"))!;
      expect(Number(/pop (\d+\.\d+)/.exec(eyeR)![1])).toBeGreaterThan(5);
    }, 120_000);
  });
});
