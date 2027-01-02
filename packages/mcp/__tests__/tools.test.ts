import { afterAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import {
  IKI_FORMAT_VERSION,
  StandardParameter,
  parseIkiModel,
  type IkiModel,
  type IkiWarpGrid,
} from "@ikijs/format";
import {
  validateIki,
  describeIki,
  describeIkiAt,
  listStandardParameters,
  describeRigPlan,
  formatRigPlanReport,
  autoRigFromLayers,
  type AutoRigTurnTargets,
} from "../src/tools";
import {
  ATLAS_PADDING,
  UV_INSET_PX,
  RIG_PLAN_FIELDS,
  detectAlphaBbox,
  packAtlas,
  type IrisStrand,
  type RigPatch,
} from "@ikijs/editor";
import { TURN } from "../../editor/src/auto-rig/profile";
import { landParts } from "@ikijs/engine";
import { locate, toCanvas } from "../src/probe";
import { paintInk } from "../src/mouth-ink";

// Minimal valid model used across several tests.
function validModel() {
  return {
    version: IKI_FORMAT_VERSION,
    name: "test-model",
    canvas: { width: 800, height: 600 },
    parameters: [{ id: "ParamA", min: -1, max: 1, default: 0 }],
    parts: [
      {
        id: "part1",
        color: [1, 1, 1, 1] as [number, number, number, number],
        width: 100,
        height: 100,
        transform: { x: 0, y: 0 },
        order: 0,
      },
    ],
  };
}

// Warp deformer grid helpers (cols=2, rows=1 → 6 control points)
const WARP_GRID_POINTS = [-10, 10, 0, 10, 10, 10, -10, -10, 0, -10, 10, -10];

function warpChildMesh() {
  return {
    vertices: [0, 0, 1, 0, 0, 1],
    uvs: [0, 0, 1, 0, 0, 1],
    indices: [0, 1, 2],
  };
}

describe("validateIki", () => {
  it("returns {ok:true} for a valid model object", () => {
    expect(validateIki(validModel())).toEqual({ ok: true });
  });

  it("returns {ok:false} for invalid model (parts[0].order = NaN)", () => {
    const invalidModel = {
      ...validModel(),
      parts: [{ ...validModel().parts[0], order: NaN }],
    };

    // Capture the exact error message thrown by parseIkiModel.
    let exactMessage: string;
    try {
      parseIkiModel(invalidModel);
      throw new Error("expected parseIkiModel to throw");
    } catch (e) {
      exactMessage = (e as Error).message;
    }

    expect(validateIki(invalidModel)).toEqual({
      ok: false,
      error: exactMessage,
    });
  });

  it("returns {ok:true} for a valid JSON string", () => {
    expect(validateIki(JSON.stringify(validModel()))).toEqual({ ok: true });
  });

  it("returns {ok:false} for invalid JSON string with error starting 'invalid JSON:'", () => {
    const result = validateIki("{not json");
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toMatch(/^invalid JSON:/);
    }
  });
});

describe("describeIki", () => {
  it("returns {ok:false,error} for invalid model", () => {
    const result = describeIki({ version: IKI_FORMAT_VERSION });
    expect(result.ok).toBe(false);
  });

  it("summarises a model with a matrix deformer parent and a 1D-warp child deformer", () => {
    const model = {
      ...validModel(),
      deformers: [
        // root matrix deformer
        {
          kind: undefined,
          id: "head",
          pivot: { x: 0, y: 0 },
        },
        // warp deformer child of head with 1D warp
        {
          kind: "warp",
          id: "faceWarp",
          parent: "head",
          grid: { cols: 2, rows: 1, points: WARP_GRID_POINTS },
          warps: [
            {
              parameter: "ParamA",
              keyforms: [
                { value: -1, offsets: Array(12).fill(0) },
                { value: 1, offsets: Array(12).fill(0.5) },
              ],
            },
          ],
        },
      ],
      parts: [
        {
          ...validModel().parts[0],
          deformer: "faceWarp",
          mesh: warpChildMesh(),
          warps: [
            {
              parameter: "ParamA",
              keyforms: [
                { value: -1, offsets: Array(6).fill(0) },
                { value: 0.5, offsets: Array(6).fill(1) },
              ],
            },
          ],
        },
      ],
    };

    const result = describeIki(model);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const { summary } = result;
    expect(summary.name).toBe("test-model");
    expect(summary.canvas).toEqual({ width: 800, height: 600 });
    expect(summary.parameters).toEqual([
      { id: "ParamA", min: -1, max: 1, default: 0 },
    ]);
    // 800x600 canvas, a 100x100 part at the centre: left/top = 350/250, and
    // the bust render is 560 / 800 = 0.7 px per model px, with (560 - 420) / 2
    // = 70 px of padding above the landscape model.
    expect(summary.parts).toEqual([
      {
        id: "part1",
        order: 0,
        deformer: "faceWarp",
        box: { x: 350, y: 250, w: 100, h: 100 },
        bustBox: { x: 245, y: 245, w: 70, h: 70 },
        warps: [{ parameter: "ParamA", stops: [-1, 0.5] }],
      },
    ]);
    expect(summary.bustScale).toBeCloseTo(0.7, 10);
    expect(summary.faceWidth).toBeUndefined();

    expect(summary.deformers).toHaveLength(2);

    const matDef = summary.deformers.find((d) => d.id === "head")!;
    expect(matDef.kind).toBe("matrix");
    expect(matDef.parent).toBeUndefined();
    expect(matDef.warp).toBeUndefined();

    const warpDef = summary.deformers.find((d) => d.id === "faceWarp")!;
    expect(warpDef.kind).toBe("warp");
    expect(warpDef.parent).toBe("head");
    expect(warpDef.warp).toEqual({ mode: "1d", parameters: ["ParamA"] });

    expect(summary.expressions).toEqual([]);
    expect(summary.motions).toEqual({});
    expect(summary.loops).toEqual({});
  });

  it("summarises expressions and motion clips by description, in order", () => {
    const curve = { parameter: "ParamA", keys: [[0, 0]] };
    const result = describeIki({
      ...validModel(),
      expressions: [
        {
          id: "smile",
          description: "Smiling.",
          parameters: [{ parameter: "ParamA", value: 1 }],
        },
        {
          id: "frown",
          description: "Frowning.",
          fadeIn: 0,
          parameters: [{ parameter: "ParamA", value: -1 }],
        },
      ],
      motions: {
        Wave: [
          { description: "A small wave.", duration: 1, curves: [curve] },
          { description: "A big wave.", duration: 2, curves: [curve] },
        ],
      },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.summary.expressions).toEqual([
      { id: "smile", description: "Smiling." },
      { id: "frown", description: "Frowning." },
    ]);
    expect(result.summary.motions).toEqual({
      Wave: ["A small wave.", "A big wave."],
    });
  });

  it("summarises loops by clip count, the first clip's description and the parameters it animates, in order", () => {
    const curve = { parameter: "ParamA", keys: [[0, 0]] };
    const result = describeIki({
      ...validModel(),
      loops: {
        Thinking: [
          { description: "Looking up.", duration: 6, curves: [curve] },
          { description: "Looking aside.", duration: 8, curves: [curve] },
        ],
        Idle: [{ description: "Still.", duration: 4, curves: [curve] }],
      },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.summary.loops).toEqual({
      Idle: { clips: 1, description: "Still.", parameters: ["ParamA"] },
      Thinking: {
        clips: 2,
        description: "Looking up.",
        parameters: ["ParamA"],
      },
    });
    expect(Object.keys(result.summary.loops)).toEqual(["Thinking", "Idle"]);
  });

  it("summarises a model with a 2D-warp deformer", () => {
    // Need two parameters for the 2D warp axes.
    const model = {
      ...validModel(),
      parameters: [
        { id: "ParamX", min: -30, max: 30, default: 0 },
        { id: "ParamY", min: -30, max: 30, default: 0 },
      ],
      deformers: [
        {
          kind: "warp",
          id: "face2D",
          grid: { cols: 2, rows: 1, points: WARP_GRID_POINTS },
          warp2d: {
            parameter: "ParamX",
            parameterY: "ParamY",
            valuesX: [-30, 0, 30],
            valuesY: [-30, 30],
            // 3 * 2 = 6 keyforms, each with 12 offsets (6 points * 2)
            keyforms2d: Array(6).fill({ offsets: Array(12).fill(0) }),
          },
        },
      ],
      parts: [
        {
          ...validModel().parts[0],
          deformer: "face2D",
          mesh: warpChildMesh(),
        },
      ],
    };

    const result = describeIki(model);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const { summary } = result;
    expect(summary.deformers).toHaveLength(1);
    const warpDef = summary.deformers[0];
    expect(warpDef.kind).toBe("warp");
    expect(warpDef.parent).toBeUndefined();
    expect(warpDef.warp).toEqual({
      mode: "2d",
      parameterX: "ParamX",
      parameterY: "ParamY",
      gridX: 2,
      gridY: 1,
      stopsX: [-30, 0, 30],
      stopsY: [-30, 30],
    });
    expect(summary.bustScale).toBeCloseTo(0.7, 10);
    expect(summary.faceWidth).toBeUndefined();
    expect(summary.parts[0].warps).toBeUndefined();
  });

  it("gives a part with a warp2d a keyforms2d of its parameters and stops, and a part without none", () => {
    const base = validModel();
    const result = describeIki({
      ...base,
      parameters: [
        ...base.parameters,
        { id: "ParamB", min: 0, max: 1, default: 0 },
      ],
      parts: [
        {
          ...base.parts[0],
          mesh: warpChildMesh(),
          warp2d: {
            parameter: "ParamA",
            parameterY: "ParamB",
            valuesX: [-1, 0, 1],
            valuesY: [0, 1],
            keyforms2d: Array.from({ length: 6 }, () => ({
              offsets: Array(6).fill(0),
            })),
          },
          warps2d: [
            {
              parameter: "ParamB",
              parameterY: "ParamA",
              valuesX: [0, 1],
              valuesY: [-1, 1],
              keyforms2d: Array.from({ length: 4 }, () => ({
                offsets: Array(6).fill(0),
              })),
            },
          ],
        },
        { ...base.parts[0], id: "plain", order: 1 },
      ],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const [withWarp, plain] = result.summary.parts;
    expect(withWarp.keyforms2d).toEqual({
      parameterX: "ParamA",
      parameterY: "ParamB",
      stopsX: [-1, 0, 1],
      stopsY: [0, 1],
    });
    expect(withWarp.moreKeyforms2d).toEqual([
      {
        parameterX: "ParamB",
        parameterY: "ParamA",
        stopsX: [0, 1],
        stopsY: [-1, 1],
      },
    ]);
    expect("keyforms2d" in plain).toBe(false);
    expect("moreKeyforms2d" in plain).toBe(false);
  });

  it("puts a part's box at its transform and reports faceWidth from the face part", () => {
    const base = validModel();
    const result = describeIki({
      ...base,
      parts: [
        { ...base.parts[0], id: "face", width: 200, height: 120 },
        {
          ...base.parts[0],
          id: "eye_L",
          order: 1,
          width: 40,
          height: 20,
          transform: { x: -60, y: 30 },
        },
      ],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.summary.faceWidth).toBe(200);
    // x: 400 - 60 - 20 = 320; y (y up in the model): 300 - 30 - 10 = 260.
    expect(result.summary.parts[1].box).toEqual({
      x: 320,
      y: 260,
      w: 40,
      h: 20,
    });
    expect(result.summary.parts[1].bustBox).toEqual({
      x: 224,
      y: 252,
      w: 28,
      h: 14,
    });
  });
});

describe("describeIkiAt", () => {
  const dirs: string[] = [];
  afterAll(() => {
    for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
  });
  function modelFile(): string {
    const d = fs.mkdtempSync(
      path.join(process.cwd(), "node_modules", ".iki-mcp-describe-"),
    );
    dirs.push(d);
    const file = path.join(d, "model.iki");
    fs.writeFileSync(file, JSON.stringify(validModel()));
    return file;
  }

  it("returns the summary describeIki gives the written JSON", () => {
    const file = modelFile();
    expect(describeIkiAt(file)).toEqual(describeIki(validModel()));
    expect(describeIkiAt(file).ok).toBe(true);
  });

  it("refuses a path outside the working directory", () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), "iki-mcp-outside-"));
    dirs.push(d);
    const outside = path.join(d, "model.iki");
    fs.writeFileSync(outside, JSON.stringify(validModel()));
    const r = describeIkiAt(outside);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("model path");
  });

  it("refuses a missing file", () => {
    const r = describeIkiAt(
      path.join(process.cwd(), "node_modules", ".does-not-exist.iki"),
    );
    expect(r.ok).toBe(false);
  });
});

describe("listStandardParameters", () => {
  it("returns exactly 44 entries", () => {
    expect(listStandardParameters()).toHaveLength(44);
  });

  it("ids match the full set of StandardParameter values", () => {
    const ids = listStandardParameters().map((p) => p.id);
    expect(new Set(ids)).toEqual(new Set(Object.values(StandardParameter)));
  });

  it("every entry has a non-empty description", () => {
    for (const p of listStandardParameters()) {
      expect(p.description.length).toBeGreaterThan(0);
    }
  });
});

describe("autoRigFromLayers", () => {
  const CANVAS = 100;

  // Write a full-canvas transparent PNG with one opaque rect (so the layer has a
  // real alpha bbox). `dims` overrides the canvas size for the mismatch test.
  async function writeLayerPng(
    dir: string,
    name: string,
    rect: {
      x: number;
      y: number;
      w: number;
      h: number;
      rgb?: { r: number; g: number; b: number };
      /** Fraction 0..1; defaults to fully opaque. */
      alpha?: number;
    } | null,
    dims: { w: number; h: number } = { w: CANVAS, h: CANVAS },
  ): Promise<string> {
    const filePath = path.join(dir, name);
    let page = sharp({
      create: {
        width: dims.w,
        height: dims.h,
        channels: 4,
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      },
    });
    if (rect !== null) {
      const overlay = await sharp({
        create: {
          width: rect.w,
          height: rect.h,
          channels: 4,
          background: {
            ...(rect.rgb ?? { r: 200, g: 120, b: 60 }),
            alpha: rect.alpha ?? 1,
          },
        },
      })
        .png()
        .toBuffer();
      page = page.composite([{ input: overlay, left: rect.x, top: rect.y }]);
    }
    await page.png().toFile(filePath);
    return filePath;
  }

  /** A layer that is one w × h rect with a colour of its own per pixel: more
   *  colours than a palette holds, so only a lossless page keeps them. */
  async function writeManyColoursPng(
    dir: string,
    name: string,
    { x, y, w, h }: { x: number; y: number; w: number; h: number },
  ): Promise<string> {
    const pixels = Buffer.from(
      Array.from({ length: w * h }, (_, i) => [
        (i * 7) % 256,
        i % 256,
        i >> 8,
        255,
      ]).flat(),
    );
    const filePath = path.join(dir, name);
    await sharp(pixels, { raw: { width: w, height: h, channels: 4 } })
      .extend({
        left: x,
        top: y,
        right: CANVAS - x - w,
        bottom: CANVAS - y - h,
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      })
      .png()
      .toFile(filePath);
    return filePath;
  }

  // The four required roles at distinct locations, on a CANVAS² canvas or
  // `dims`.
  async function writeRequiredLayers(
    dir: string,
    dims?: { w: number; h: number },
  ): Promise<string[]> {
    return [
      await writeLayerPng(
        dir,
        "face.png",
        { x: 20, y: 20, w: 60, h: 60 },
        dims,
      ),
      await writeLayerPng(
        dir,
        "eye_L.png",
        { x: 30, y: 35, w: 12, h: 8 },
        dims,
      ),
      await writeLayerPng(
        dir,
        "eye_R.png",
        { x: 58, y: 35, w: 12, h: 8 },
        dims,
      ),
      await writeLayerPng(
        dir,
        "mouth.png",
        { x: 42, y: 60, w: 16, h: 8 },
        dims,
      ),
    ];
  }

  // The same, but painted at alpha 100/255 — above detectAlphaBbox's own
  // ALPHA_BBOX_THRESHOLD (8), but below the opaque-union rule (128) the head
  // half-width measurement uses. `withNose` also adds the role that gates the
  // turn solve, to check the fallback holds even when a turn is being fitted.
  async function writeTranslucentLayers(
    dir: string,
    withNose = false,
  ): Promise<string[]> {
    const alpha = 100 / 255;
    return [
      await writeLayerPng(dir, "face.png", {
        x: 20,
        y: 20,
        w: 60,
        h: 60,
        alpha,
      }),
      await writeLayerPng(dir, "eye_L.png", {
        x: 30,
        y: 35,
        w: 12,
        h: 8,
        alpha,
      }),
      await writeLayerPng(dir, "eye_R.png", {
        x: 58,
        y: 35,
        w: 12,
        h: 8,
        alpha,
      }),
      await writeLayerPng(dir, "mouth.png", {
        x: 42,
        y: 60,
        w: 16,
        h: 8,
        alpha,
      }),
      ...(withNose
        ? [
            await writeLayerPng(dir, "nose.png", {
              x: 46,
              y: 44,
              w: 8,
              h: 8,
              alpha,
            }),
          ]
        : []),
    ];
  }

  // Temp dirs live UNDER cwd (node_modules is gitignored) so they satisfy the
  // tool's output-path confinement to the working directory; cleaned up after.
  const createdDirs: string[] = [];
  function tmpDir(): string {
    const d = fs.mkdtempSync(
      path.join(process.cwd(), "node_modules", ".iki-mcp-autorig-"),
    );
    createdDirs.push(d);
    return d;
  }
  afterAll(() => {
    for (const d of createdDirs) fs.rmSync(d, { recursive: true, force: true });
  });

  // A noisy face so the lossless atlas has real entropy to shrink.
  async function writeNoisyLayers(dir: string): Promise<string[]> {
    const noisy = await sharp({
      create: {
        width: 60,
        height: 60,
        channels: 4,
        background: { r: 200, g: 120, b: 60, alpha: 1 },
        noise: { type: "gaussian", mean: 128, sigma: 40 },
      },
    })
      .png()
      .toBuffer();
    const face = path.join(dir, "face.png");
    await sharp({
      create: {
        width: CANVAS,
        height: CANVAS,
        channels: 4,
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      },
    })
      .composite([{ input: noisy, left: 20, top: 20 }])
      .png()
      .toFile(face);
    return [
      face,
      await writeLayerPng(dir, "eye_L.png", { x: 30, y: 35, w: 12, h: 8 }),
      await writeLayerPng(dir, "eye_R.png", { x: 58, y: 35, w: 12, h: 8 }),
      await writeLayerPng(dir, "mouth.png", { x: 42, y: 60, w: 16, h: 8 }),
    ];
  }

  /** A texture's WebP bytes, out of its base64 data URI. */
  function webpOf(texture: { source: string }): Buffer {
    return Buffer.from(
      texture.source.slice("data:image/webp;base64,".length),
      "base64",
    );
  }

  /** How many colours a texture shows: at most `quantizeColors` on a
   *  quantized page. */
  async function visibleColours(texture: { source: string }): Promise<number> {
    const data = await sharp(webpOf(texture)).ensureAlpha().raw().toBuffer();
    const colours = new Set<number>();
    for (let i = 0; i < data.length; i += 4)
      if (data[i + 3] > 0) colours.add(data.readUInt32LE(i));
    return colours.size;
  }

  it("quantizeColors shrinks the atlas and still writes a valid WebP-textured model", async () => {
    const dir = tmpDir();
    const paths = await writeNoisyLayers(dir);
    const layers = paths.map((p) => ({ path: p }));

    const lossless = await autoRigFromLayers({
      layers,
      outputPath: path.join(dir, "lossless.iki"),
    });
    const quantized = await autoRigFromLayers({
      layers,
      outputPath: path.join(dir, "quantized.iki"),
      quantizeColors: 16,
    });
    expect(lossless.ok && quantized.ok).toBe(true);
    if (!lossless.ok || !quantized.ok) return;
    expect(quantized.atlasBytes).toBeLessThan(lossless.atlasBytes);

    const written = JSON.parse(
      fs.readFileSync(path.join(dir, "quantized.iki"), "utf8"),
    );
    const model = parseIkiModel(written);
    // No nose in this set, so no page of its own: one page, quantized.
    expect(model.textures).toHaveLength(1);
    const source = model.textures[0].source;
    expect(source.startsWith("data:image/webp;base64,")).toBe(true);
    // It decodes to at most the requested colours.
    const colours = await visibleColours(model.textures[0]);
    expect(colours).toBeGreaterThan(1);
    expect(colours).toBeLessThanOrEqual(16);
  });

  it("rejects a quantizeColors outside 2..256 or non-integer as ok:false", async () => {
    const dir = tmpDir();
    const paths = await writeRequiredLayers(dir);
    for (const bad of [1, 257, 0, 12.5, -8]) {
      const result = await autoRigFromLayers({
        layers: paths.map((p) => ({ path: p })),
        outputPath: path.join(dir, "model.iki"),
        quantizeColors: bad,
      });
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error).toMatch(/quantizeColors/);
    }
  });

  it("produces a renderable validated .iki with an embedded base64 WebP atlas", async () => {
    const dir = tmpDir();
    const paths = await writeRequiredLayers(dir);
    const outPath = path.join(dir, "model.iki");

    const result = await autoRigFromLayers({
      layers: paths.map((p) => ({ path: p })),
      outputPath: outPath,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.path).toBe(outPath);
    expect(result.canvas).toEqual({ width: CANVAS, height: CANVAS });
    expect(result.partCount).toBeGreaterThan(0);
    expect(result.atlasBytes).toBeGreaterThan(0);
    expect(result.folds.poses).toBeGreaterThan(0);
    expect(result.folds.targets.length).toBeGreaterThan(0);
    expect(Array.isArray(result.folds.offenders)).toBe(true);
    // No hair_front, so no rigs: nothing to flag.
    expect(Array.isArray(result.physics.targets)).toBe(true);
    expect(result.physics.offenders).toEqual([]);

    // The written file re-validates and carries a base64 WebP data-URI texture.
    const written = JSON.parse(fs.readFileSync(outPath, "utf8"));
    const model = parseIkiModel(written);
    expect(model.textures.length).toBe(1);
    expect(model.textures[0].source.startsWith("data:image/webp;base64,")).toBe(
      true,
    );
    expect(model.parts.length).toBeGreaterThan(0);
  });

  it("returns { ok:false } (not a throw) for a missing input path", async () => {
    const dir = tmpDir();
    const paths = await writeRequiredLayers(dir);
    paths[1] = path.join(dir, "does-not-exist.png");

    const result = await autoRigFromLayers({
      layers: paths.map((p) => ({ path: p })),
      outputPath: path.join(dir, "model.iki"),
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/not found/);
    expect(fs.existsSync(path.join(dir, "model.iki"))).toBe(false);
  });

  it("returns { ok:false } for a non-PNG file (jpeg)", async () => {
    const dir = tmpDir();
    const paths = await writeRequiredLayers(dir);
    // Overwrite eye_R.png with JPEG bytes.
    await sharp({
      create: {
        width: CANVAS,
        height: CANVAS,
        channels: 3,
        background: { r: 1, g: 2, b: 3 },
      },
    })
      .jpeg()
      .toFile(paths[2]);

    const result = await autoRigFromLayers({
      layers: paths.map((p) => ({ path: p })),
      outputPath: path.join(dir, "model.iki"),
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/non-PNG/);
  });

  it("returns { ok:false } for mismatched canvas sizes, naming the layer", async () => {
    const dir = tmpDir();
    const paths = await writeRequiredLayers(dir);
    // Re-write mouth.png at a different canvas size.
    await writeLayerPng(
      dir,
      "mouth.png",
      { x: 5, y: 5, w: 10, h: 10 },
      { w: 80, h: 80 },
    );

    const result = await autoRigFromLayers({
      layers: paths.map((p) => ({ path: p })),
      outputPath: path.join(dir, "model.iki"),
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/mouth\.png/);
    expect(result.error).toMatch(/differs from canvas/);
  });

  it("returns { ok:false } for a fully-transparent layer", async () => {
    const dir = tmpDir();
    const paths = await writeRequiredLayers(dir);
    // Re-write mouth.png as fully transparent (no opaque rect).
    await writeLayerPng(dir, "mouth.png", null);

    const result = await autoRigFromLayers({
      layers: paths.map((p) => ({ path: p })),
      outputPath: path.join(dir, "model.iki"),
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/empty after alpha threshold/);
    expect(result.error).toMatch(/mouth/);
  });

  it("returns { ok:false } for an unknown role filename", async () => {
    const dir = tmpDir();
    const paths = await writeRequiredLayers(dir);
    const banana = await writeLayerPng(dir, "banana.png", {
      x: 10,
      y: 10,
      w: 8,
      h: 8,
    });

    const result = await autoRigFromLayers({
      layers: [...paths, banana].map((p) => ({ path: p })),
      outputPath: path.join(dir, "model.iki"),
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.length).toBeGreaterThan(0);
  });

  /** The face and eyes, and the lip set as three stacked rects, with its
   *  teeth and tongue inside the interior's. */
  async function writeLipLayers(dir: string): Promise<string[]> {
    return [
      ...(await writeRequiredLayers(dir)).slice(0, 3),
      await writeLayerPng(dir, "lip_upper.png", { x: 40, y: 56, w: 20, h: 3 }),
      await writeLayerPng(dir, "mouth_inner.png", {
        x: 40,
        y: 59,
        w: 20,
        h: 8,
      }),
      await writeLayerPng(dir, "mouth_teeth.png", {
        x: 42,
        y: 59,
        w: 16,
        h: 2,
      }),
      await writeLayerPng(dir, "mouth_tongue.png", {
        x: 44,
        y: 63,
        w: 12,
        h: 3,
      }),
      await writeLayerPng(dir, "lip_lower.png", { x: 40, y: 67, w: 20, h: 3 }),
    ];
  }

  it("rigs a lip set in place of mouth", async () => {
    const dir = tmpDir();
    const paths = await writeLipLayers(dir);
    const outPath = path.join(dir, "model.iki");

    const result = await autoRigFromLayers({
      layers: paths.map((p) => ({ path: p })),
      outputPath: outPath,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const model = parseIkiModel(JSON.parse(fs.readFileSync(outPath, "utf8")));
    const ids = model.parts.map((p) => p.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        "mouth_inner",
        "mouth_tongue",
        "mouth_teeth",
        "lip_lower",
        "lip_upper",
      ]),
    );
    expect(ids).not.toContain("mouth");
    for (const id of ["mouth_tongue", "mouth_teeth"])
      expect(model.parts.find((p) => p.id === id)!.clip).toEqual({
        masks: ["mouth_inner"],
      });

    // The mouth rests shut, so every lip part's shut poses are set apart as
    // expected, and nothing is left to report.
    expect(result.folds.offenders).toEqual([]);
    for (const id of [
      "mouth_inner",
      "mouth_tongue",
      "mouth_teeth",
      "lip_lower",
      "lip_upper",
    ]) {
      const target = result.folds.targets.find((t) => t.target.id === id);
      expect(target?.expected, id).toBeDefined();
    }
  });

  it("returns { ok:false } for a lip set mixed with mouth", async () => {
    const dir = tmpDir();
    const paths = [
      ...(await writeLipLayers(dir)),
      await writeLayerPng(dir, "mouth.png", { x: 42, y: 60, w: 16, h: 8 }),
    ];

    const result = await autoRigFromLayers({
      layers: paths.map((p) => ({ path: p })),
      outputPath: path.join(dir, "model.iki"),
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/mixed|cannot be mixed/);
  });

  describe("detailLayers", () => {
    const rig = async (dir: string, detailLayers?: unknown) => {
      const layers = await writeLipLayers(dir);
      const outputPath = path.join(dir, "model.iki");
      const r = await autoRigFromLayers({
        layers: layers.map((p) => ({ path: p })),
        outputPath,
        ...(detailLayers === undefined
          ? {}
          : { detailLayers: detailLayers as { path: string }[] }),
      });
      return r.ok
        ? parseIkiModel(JSON.parse(fs.readFileSync(outputPath, "utf8")))
        : r.error;
    };
    /** A crop named after a role, all one opaque colour. */
    const crop = async (dir: string, role: string, w: number, h: number) => {
      const file = path.join(dir, "detail", `${role}.png`);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      await sharp({
        create: {
          width: w,
          height: h,
          channels: 4,
          background: { r: 12, g: 200, b: 90, alpha: 1 },
        },
      })
        .png()
        .toFile(file);
      return { path: file };
    };

    it("puts a crop's pixels on the atlas in its layer's place and rigs the same", async () => {
      const dir = tmpDir();
      const plain = (await rig(dir)) as IkiModel;
      const upper = plain.parts.find((p) => p.id === "lip_upper")!;
      const [w, h] = [upper.width, upper.height];
      const sharp2 = (await rig(dir, [
        await crop(dir, "lip_upper", 2 * w, 2 * h),
      ])) as IkiModel;
      const uvBox = (m: IkiModel) => {
        const { uvs } = m.parts.find((p) => p.id === "lip_upper")!.mesh!;
        const xs = uvs.filter((_, i) => i % 2 === 0);
        return Math.max(...xs) - Math.min(...xs);
      };
      const size = async (m: IkiModel) => {
        const uri = m.textures![0].source;
        const png = Buffer.from(uri.slice(uri.indexOf(",") + 1), "base64");
        const { data, info } = await sharp(png)
          .ensureAlpha()
          .raw()
          .toBuffer({ resolveWithObject: true });
        let green = 0;
        for (let i = 0; i < data.length; i += 4)
          if (data[i] === 12 && data[i + 1] === 200 && data[i + 2] === 90)
            green++;
        return { width: info.width, green };
      };
      const [a, b] = [await size(plain), await size(sharp2)];
      expect(a.green).toBe(0);
      expect(b.green).toBeGreaterThanOrEqual(4 * w * h);
      // A part's uvs run between its outer texels' centres.
      expect(uvBox(sharp2) * b.width + 1).toBeCloseTo(
        2 * (uvBox(plain) * a.width + 1),
        6,
      );
      // The rig is measured off the layers: only where a part's pixels lie on
      // the atlas differs.
      const shape = (m: IkiModel) => ({
        ...m,
        textures: [],
        parts: m.parts.map((p) => ({
          ...p,
          texture: undefined,
          mesh: p.mesh && { ...p.mesh, uvs: [] },
        })),
      });
      expect(shape(sharp2)).toEqual(shape(plain));
    });

    it("refuses what is no larger crop of one of the layers, by its index", async () => {
      const dir = tmpDir();
      const plain = (await rig(dir)) as IkiModel;
      const { width: w, height: h } = plain.parts.find(
        (p) => p.id === "lip_upper",
      )!;
      const good = await crop(dir, "lip_upper", 2 * w, 2 * h);
      for (const [entries, message] of [
        ["x", /^detailLayers must be an array/],
        [["x"], /^detailLayers\[0\] must be a plain object/],
        [
          [good, await crop(dir, "mouth_inner", 7, 9)],
          /^detailLayers\[1\] "mouth_inner\.png" is 7x9, not 2, 3 or 4 times/,
        ],
        [
          [await crop(dir, "nothing", 4, 4)],
          /^detailLayers\[0\] "nothing\.png" names no layer of this set/,
        ],
        [
          // By role, whatever the file is called.
          [good, { ...good, fileName: "again/lip_upper.png" }],
          /^detailLayers\[1\] "again\/lip_upper\.png": role "lip_upper" is given twice/,
        ],
      ] as const)
        expect(await rig(dir, entries)).toMatch(message);
    });
  });

  describe("closedMouth", () => {
    /** The fixture's line: 1.5–3.5 px under its closed line (canvas y
     *  58–60 over the opening), so its keyform at 0 moves lip_upper down. */
    const LINE: [number, number][] = [
      [40, 61],
      [50, 63],
      [60, 61],
    ];
    const INK_RGB = [20, 10, 30] as const;
    const LIP_IDS = [
      "mouth_inner",
      "mouth_tongue",
      "mouth_teeth",
      "lip_lower",
      "lip_upper",
    ];

    /** A canvas-sized ink: an opaque dark block at each corner of the
     *  fixture's opening, where lip_upper lands at rest, and a pixel at
     *  alpha 128, which is not ink. */
    async function writeInk(
      dir: string,
      dims: { w: number; h: number } = { w: CANVAS, h: CANVAS },
    ): Promise<string> {
      const rgba = Buffer.alloc(dims.w * dims.h * 4);
      const set = (x: number, y: number, a: number) => {
        const o = (y * dims.w + x) * 4;
        rgba[o] = INK_RGB[0];
        rgba[o + 1] = INK_RGB[1];
        rgba[o + 2] = INK_RGB[2];
        rgba[o + 3] = a;
      };
      if (dims.w === CANVAS) {
        for (let y = 59; y <= 62; y++) {
          for (const x of [40, 41, 42, 57, 58, 59]) set(x, y, 255);
        }
        set(50, 61, 128);
      }
      const file = path.join(dir, "mouth_ink.png");
      await sharp(rgba, { raw: { width: dims.w, height: dims.h, channels: 4 } })
        .png()
        .toFile(file);
      return file;
    }

    type Rigged = Extract<
      Awaited<ReturnType<typeof autoRigFromLayers>>,
      { ok: true }
    >;
    async function rig(
      dir: string,
      name: string,
      extra: Partial<Parameters<typeof autoRigFromLayers>[0]>,
    ): Promise<{ result: Rigged; model: IkiModel; outPath: string }> {
      const outPath = path.join(dir, name);
      const result = await autoRigFromLayers({
        layers: (await writeLipLayers(dir)).map((p) => ({ path: p })),
        outputPath: outPath,
        ...extra,
      });
      if (!result.ok) throw new Error(`expected ok, got: ${result.error}`);
      const model = parseIkiModel(JSON.parse(fs.readFileSync(outPath, "utf8")));
      return { result, model, outPath };
    }

    it("refuses a bad line with its path and writes nothing", async () => {
      const dir = tmpDir();
      const layers = (await writeLipLayers(dir)).map((p) => ({ path: p }));
      const outPath = path.join(dir, "model.iki");
      for (const [closedMouth, message] of [
        [
          { line: [[40, 61]] },
          /^closedMouth\.line must be an array of at least 2/,
        ],
        [
          {
            line: [
              [50, 61],
              [40, 61],
            ],
          },
          /^closedMouth\.line\[1\]\[0\] 40 must be greater than/,
        ],
        ["line", /^closedMouth must be a plain object/],
        [
          { line: LINE, ink: "x.png" },
          /^closedMouth\.ink is not one of line, inkPath/,
        ],
        [
          { line: LINE, inkPath: path.join(dir, "missing.png") },
          /^closedMouth\.inkPath file not found/,
        ],
      ] as const) {
        const result = await autoRigFromLayers({
          layers,
          outputPath: outPath,
          closedMouth: closedMouth as never,
        });
        expect(result.ok, JSON.stringify(closedMouth)).toBe(false);
        if (result.ok) continue;
        expect(result.error).toMatch(message);
        expect(fs.existsSync(outPath)).toBe(false);
      }
    });

    it("refuses an ink that is not the layers' canvas size, writing nothing", async () => {
      const dir = tmpDir();
      const outPath = path.join(dir, "model.iki");
      const result = await autoRigFromLayers({
        layers: (await writeLipLayers(dir)).map((p) => ({ path: p })),
        outputPath: outPath,
        closedMouth: {
          line: LINE,
          inkPath: await writeInk(dir, { w: 50, h: 100 }),
        },
      });
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error).toBe(
        "closedMouth.inkPath size 50x100 differs from canvas 100x100",
      );
      expect(fs.existsSync(outPath)).toBe(false);
    });

    it("refuses an ink with no pixel over alpha 128, writing nothing", async () => {
      const dir = tmpDir();
      const outPath = path.join(dir, "model.iki");
      // Its one pixel is at alpha 128: not ink.
      const rgba = Buffer.alloc(CANVAS * CANVAS * 4);
      Buffer.from([20, 10, 30, 128]).copy(rgba, (60 * CANVAS + 41) * 4);
      const inkPath = path.join(dir, "mouth_ink.png");
      await sharp(rgba, { raw: { width: CANVAS, height: CANVAS, channels: 4 } })
        .png()
        .toFile(inkPath);
      const result = await autoRigFromLayers({
        layers: (await writeLipLayers(dir)).map((p) => ({ path: p })),
        outputPath: outPath,
        closedMouth: { line: LINE, inkPath },
      });
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error).toBe(
        `closedMouth.inkPath ${inkPath} has no pixel over alpha 128`,
      );
      expect(fs.existsSync(outPath)).toBe(false);
    });

    it("shuts the lip set on the line, at the stops of every lip part's shapes, and gives the editor's report", async () => {
      const dir = tmpDir();
      const { result, outPath } = await rig(dir, "model.iki", {
        closedMouth: { line: LINE },
      });
      const described = describeIkiAt(outPath);
      if (!described.ok) throw new Error(described.error);
      for (const id of LIP_IDS) {
        const part = described.summary.parts.find((p) => p.id === id)!;
        expect(
          part.warps?.find((w) => w.parameter === "ParamMouthOpenY")?.stops,
          id,
        ).toEqual([0, 0.1, 0.2, 0.3, 0.45, 0.7, 1]);
      }
      // The line lies below the closed line at both ends: both move down.
      expect(result.closedMouth!.straight[0]).toBeGreaterThan(0);
      expect(result.closedMouth!.straight[1]).toBeGreaterThan(0);
      expect(result.closedMouth!.span).toEqual([40.5, 59.5]);
      expect(result).not.toHaveProperty("mouthInk");
    });

    it("lists the default loops of a rig the server wrote", async () => {
      const dir = tmpDir();
      const { outPath } = await rig(dir, "model.iki", {});
      const described = describeIkiAt(outPath);
      if (!described.ok) throw new Error(described.error);
      for (const name of ["Listening", "Thinking"]) {
        const loop = described.summary.loops[name];
        expect(loop, name).toBeDefined();
        expect(loop.clips).toBe(1);
        expect(loop.description.trim()).not.toBe("");
        expect(loop.parameters.length).toBeGreaterThan(0);
      }
    });

    it("reports neither without closedMouth, the lip set's stops the same", async () => {
      const dir = tmpDir();
      const { result, model } = await rig(dir, "model.iki", {});
      expect(result).not.toHaveProperty("closedMouth");
      expect(result).not.toHaveProperty("mouthInk");
      const part = model.parts.find((p) => p.id === "lip_upper")!;
      expect(
        part
          .warps!.find((w) => w.parameter === "ParamMouthOpenY")!
          .keyforms.map((k) => k.value),
      ).toEqual([0, 0.1, 0.2, 0.3, 0.45, 0.7, 1]);
    });

    it("paints the ink on lip_upper's texels that land on it at rest, as the engine lands them, and changes nothing else", async () => {
      const dir = tmpDir();
      const inkPath = await writeInk(dir);
      const plain = await rig(dir, "plain.iki", {
        closedMouth: { line: LINE },
      });
      const inked = await rig(dir, "inked.iki", {
        closedMouth: { line: LINE, inkPath },
      });

      // The ink touches pixels only: every mesh, warp and deformer, and the
      // uvs, are the same model's.
      const shape = (m: IkiModel) => ({ ...m, textures: [] });
      expect(shape(inked.model)).toEqual(shape(plain.model));

      // Each texel of lip_upper's crop landed through the engine (its rest
      // vertices against its unwarped mesh, which lays the crop on the
      // canvas), independently of mouthRestShift.
      const part = inked.model.parts.find((p) => p.id === "lip_upper")!;
      const mesh = part.mesh!;
      const { x: tx, y: ty } = part.transform;
      const flat = new Float64Array(mesh.vertices.length);
      for (let i = 0; i < mesh.vertices.length; i += 2) {
        flat[i] = CANVAS / 2 + tx + mesh.vertices[i] * part.width;
        flat[i + 1] = CANVAS / 2 - ty - mesh.vertices[i + 1] * part.height;
      }
      const rest = toCanvas(
        inked.model,
        landParts(inked.model, {}, ["lip_upper"]).get("lip_upper")!,
      );
      // A point of one vertex set carried to the other by its triangle.
      const carry = (
        from: Float64Array,
        to: Float64Array,
        x: number,
        y: number,
      ): [number, number] | null => {
        for (let t = 0; t < mesh.indices.length; t += 3) {
          const tri = mesh.indices.slice(t, t + 3) as [number, number, number];
          const w = locate(from, tri, x, y);
          if (w === null) continue;
          return [0, 1].map((c) =>
            tri.reduce((s, v, k) => s + w[k] * to[v * 2 + c], 0),
          ) as [number, number];
        }
        return null;
      };

      const raw = async (m: IkiModel) =>
        (await sharp(webpOf(m.textures[0])).ensureAlpha().raw().toBuffer({
          resolveWithObject: true,
        })) as { data: Buffer; info: sharp.OutputInfo };
      const before = await raw(plain.model);
      const after = await raw(inked.model);
      const pageW = after.info.width;
      // The crop's top-left on the page: its uv rect less the inset.
      const u0 = Math.min(...mesh.uvs.filter((_, i) => i % 2 === 0));
      const v0 = Math.min(...mesh.uvs.filter((_, i) => i % 2 === 1));
      const px0 = Math.round(u0 * pageW - UV_INSET_PX);
      const py0 = Math.round(v0 * after.info.height - UV_INSET_PX);

      const ink = await sharp(inkPath).raw().toBuffer();
      const bbox = { x: 39, y: 55, w: 22, h: 5 };
      let painted = 0;
      let checked = 0;
      const crop = new Set<number>();
      for (let j = 0; j < bbox.h; j++) {
        for (let i = 0; i < bbox.w; i++) {
          const [lx, ly] = carry(
            flat,
            rest,
            bbox.x + i + 0.5,
            bbox.y + j + 0.5,
          )!;
          // Too near a pixel's edge for float32 to say which it lands in.
          const edge = (v: number) => Math.abs(v - Math.round(v)) < 1e-3;
          const o = ((py0 + j) * pageW + px0 + i) * 4;
          crop.add(o);
          if (edge(lx) || edge(ly)) continue;
          checked++;
          const k = (Math.floor(ly) * CANVAS + Math.floor(lx)) * 4;
          if (ink[k + 3] > 128) {
            painted++;
            expect([...after.data.subarray(o, o + 4)]).toEqual([
              ...INK_RGB,
              255,
            ]);
          } else {
            expect([...after.data.subarray(o, o + 4)]).toEqual([
              ...before.data.subarray(o, o + 4),
            ]);
          }
        }
      }
      expect(checked).toBeGreaterThan(bbox.w * bbox.h * 0.9);
      expect(painted).toBeGreaterThan(0);
      // Clear texels too: the layer's paint stops at row 58, the landing
      // reaches the ink's last rows only from the box's bottom row.
      expect(inked.result.mouthInk!.painted).toBe(painted);
      expect(inked.result.mouthInk!.inkPixels).toBe(24);
      expect(inked.result.mouthInk!.covered).toBeGreaterThan(0);
      expect(inked.result.mouthInk!.covered).toBeLessThanOrEqual(24);

      // The rest render of the corners: an ink pixel's centre, carried back
      // through the rest mesh to the texel drawn there, holds the ink's
      // colour, where the same rig without the ink draws the layer's.
      const drawn = { left: 0, right: 0 };
      for (let y = 59; y <= 62; y++) {
        for (const x of [40, 41, 42, 57, 58, 59]) {
          const at = carry(rest, flat, x + 0.5, y + 0.5);
          if (at === null) continue;
          const o =
            ((py0 + Math.floor(at[1]) - bbox.y) * pageW +
              px0 +
              Math.floor(at[0]) -
              bbox.x) *
            4;
          const texel = [...after.data.subarray(o, o + 4)];
          if (texel.join() !== [...INK_RGB, 255].join()) continue;
          expect([...before.data.subarray(o, o + 4)]).not.toEqual(texel);
          drawn[x < 50 ? "left" : "right"]++;
        }
      }
      expect(drawn.left).toBeGreaterThanOrEqual(6);
      expect(drawn.right).toBeGreaterThanOrEqual(6);

      // Outside lip_upper's crop (and the gutter its edges extrude into) the
      // page is the same.
      const gutter = (o: number) => {
        const p = o / 4;
        const x = (p % pageW) - px0;
        const y = Math.floor(p / pageW) - py0;
        return (
          x >= 0 &&
          y >= 0 &&
          x <= bbox.w + ATLAS_PADDING &&
          y <= bbox.h + ATLAS_PADDING
        );
      };
      for (let o = 0; o < after.data.length; o += 4) {
        if (crop.has(o) || gutter(o)) continue;
        expect(after.data.readUInt32BE(o)).toBe(before.data.readUInt32BE(o));
      }
    });

    it("under quantizeColors paints only the lossless lip page: the quantized page keeps its bytes", async () => {
      const dir = tmpDir();
      const inkPath = await writeInk(dir);
      const plain = await rig(dir, "plain.iki", {
        quantizeColors: 16,
        closedMouth: { line: LINE },
      });
      const inked = await rig(dir, "inked.iki", {
        quantizeColors: 16,
        closedMouth: { line: LINE, inkPath },
      });
      expect(inked.model.textures[0].source).toBe(
        plain.model.textures[0].source,
      );
      expect(inked.model.textures[1].source).not.toBe(
        plain.model.textures[1].source,
      );
      expect(inked.result.mouthInk!.painted).toBeGreaterThan(0);
    });

    it("lands a texel at its pixel centre moved by the model shift, +y up, on the ink pixel holding the point", () => {
      // A 2 x 2 crop at canvas (10, 20) on a 16 x 32 canvas. Moved by
      // (0.51, -0.51) model px, texel (10, 20)'s centre (10.5, 20.5) lands at
      // (11.01, 21.01): ink pixel (11, 21). Landing its corner instead reads
      // (10, 21) on x and (11, 20) on y; adding dy in canvas y reads (11, 19).
      const ink = Buffer.alloc(16 * 32 * 4);
      const put = (x: number, y: number, rgba: number[]) =>
        Buffer.from(rgba).copy(ink, (y * 16 + x) * 4);
      put(11, 21, [20, 10, 30, 255]);
      // Where texel (11, 20) lands: alpha 128 is not ink.
      put(12, 21, [20, 10, 30, 128]);
      // Ink nothing lands on.
      put(0, 0, [1, 2, 3, 255]);
      put(10, 21, [9, 9, 9, 255]);
      put(11, 20, [9, 9, 9, 255]);
      put(11, 19, [9, 9, 9, 255]);
      // Texel (10, 20) is clear, texel (11, 21) painted.
      const crop = Buffer.alloc(2 * 2 * 4);
      Buffer.from([200, 120, 60, 255]).copy(crop, 3 * 4);
      const report = paintInk(
        { rgba: crop, x: 10, y: 20, w: 2, h: 2 },
        { rgba: ink, width: 16, height: 32 },
        () => [0.51, -0.51],
      );
      expect([...crop]).toEqual([
        ...[20, 10, 30, 255],
        ...[0, 0, 0, 0],
        ...[0, 0, 0, 0],
        ...[200, 120, 60, 255],
      ]);
      expect(report).toEqual({ painted: 1, covered: 1, inkPixels: 5 });
    });

    it("paints a crop of two texels to a pixel by each texel's own centre", () => {
      const ink = Buffer.alloc(16 * 32 * 4);
      Buffer.from([20, 10, 30, 255]).copy(ink, (21 * 16 + 11) * 4);
      const crop = Buffer.alloc(4 * 4 * 4);
      const asked: [number, number][] = [];
      // Half a pixel right and down: the ink's pixel takes the texels between
      // the centres of pixels 10 and 11, 20 and 21.
      const report = paintInk(
        { rgba: crop, x: 10, y: 20, w: 2, h: 2, scale: 2 },
        { rgba: ink, width: 16, height: 32 },
        (col, row) => {
          asked.push([col, row]);
          return [0.5, -0.5];
        },
      );
      expect(asked.slice(0, 2)).toEqual([
        [9.75, 19.75],
        [10.25, 19.75],
      ]);
      const painted = Array.from({ length: 16 }, (_, i) => crop[4 * i + 3]);
      expect(painted).toEqual([
        ...[0, 0, 0, 0],
        ...[0, 255, 255, 0],
        ...[0, 255, 255, 0],
        ...[0, 0, 0, 0],
      ]);
      expect(report).toEqual({ painted: 4, covered: 1, inkPixels: 1 });
    });
  });

  it("returns { ok:false } for a body whose hips lie above the chin, naming the layer", async () => {
    const dir = tmpDir();
    const paths = await writeRequiredLayers(dir);
    // Rows 5–25: wholly above the face's chin (row 79) and not cut by the
    // canvas, so its hips (its middle) lie above the chin.
    const body = await writeLayerPng(dir, "body.png", {
      x: 30,
      y: 5,
      w: 40,
      h: 21,
    });
    const outPath = path.join(dir, "model.iki");

    const result = await autoRigFromLayers({
      layers: [...paths, body].map((p) => ({ path: p })),
      outputPath: outPath,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/layer "body.png": its hips/);
    expect(fs.existsSync(outPath)).toBe(false);
  });

  it("rigs arm PNGs as an elbow cap, an upper arm and a forearm that share the arm crop's texture rect", async () => {
    const dir = tmpDir();
    const dims = { w: 100, h: 200 };
    const paths = [
      ...(await writeRequiredLayers(dir, dims)),
      await writeLayerPng(
        dir,
        "body.png",
        { x: 30, y: 80, w: 40, h: 110 },
        dims,
      ),
      await writeLayerPng(
        dir,
        "arm_L.png",
        { x: 72, y: 82, w: 10, h: 60 },
        dims,
      ),
      await writeLayerPng(
        dir,
        "arm_R.png",
        { x: 18, y: 82, w: 10, h: 60 },
        dims,
      ),
    ];
    const outPath = path.join(dir, "model.iki");

    const result = await autoRigFromLayers({
      layers: paths.map((p) => ({ path: p })),
      outputPath: outPath,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const model = parseIkiModel(JSON.parse(fs.readFileSync(outPath, "utf8")));
    const part = (id: string) => model.parts.find((p) => p.id === id);
    for (const side of ["L", "R"]) {
      const [upper, fore, cap] = [
        part(`arm_${side}`),
        part(`forearm_${side}`),
        part(`elbow_${side}`),
      ];
      expect(upper).toBeDefined();
      expect(fore).toBeDefined();
      expect(cap).toBeDefined();
      expect(fore!.texture!.uv).toEqual(upper!.texture!.uv);
      expect(cap!.texture!.uv).toEqual(upper!.texture!.uv);
    }
    expect(model.parts.every((p) => p.texture !== undefined)).toBe(true);
  });

  it("returns { ok:false } for an arm without a body, naming it", async () => {
    const dir = tmpDir();
    const paths = await writeRequiredLayers(dir);
    const arm = await writeLayerPng(dir, "arm_L.png", {
      x: 84,
      y: 40,
      w: 10,
      h: 50,
    });
    const outPath = path.join(dir, "model.iki");

    const result = await autoRigFromLayers({
      layers: [...paths, arm].map((p) => ({ path: p })),
      outputPath: outPath,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/arm_L needs a body layer/);
    expect(fs.existsSync(outPath)).toBe(false);
  });

  it("returns { ok:false } for an arm too short to hang an elbow under its shoulder, naming the layer", async () => {
    const dir = tmpDir();
    const dims = { w: 100, h: 200 };
    const paths = [
      ...(await writeRequiredLayers(dir, dims)),
      await writeLayerPng(
        dir,
        "body.png",
        { x: 30, y: 80, w: 40, h: 110 },
        dims,
      ),
      // 10 px tall and 20 wide: its shoulder would sit 10 px down, under its
      // last row.
      await writeLayerPng(
        dir,
        "arm_L.png",
        { x: 72, y: 82, w: 20, h: 10 },
        dims,
      ),
    ];
    const outPath = path.join(dir, "model.iki");

    const result = await autoRigFromLayers({
      layers: paths.map((p) => ({ path: p })),
      outputPath: outPath,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/layer "arm_L.png": the arm is too short/);
    expect(fs.existsSync(outPath)).toBe(false);
  });

  it("returns { ok:false } when the output directory does not exist (no file written)", async () => {
    const dir = tmpDir();
    const paths = await writeRequiredLayers(dir);
    const outPath = path.join(dir, "nope", "model.iki");

    const result = await autoRigFromLayers({
      layers: paths.map((p) => ({ path: p })),
      outputPath: outPath,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/output directory does not exist/);
    expect(fs.existsSync(outPath)).toBe(false);
  });

  it("returns { ok:false } when the layer count exceeds the limit", async () => {
    const dir = tmpDir();
    const paths = await writeRequiredLayers(dir);
    // 65 entries (> MAX_LAYERS = 64) all pointing at the valid face layer.
    const many = Array.from({ length: 65 }, () => ({ path: paths[0] }));

    const result = await autoRigFromLayers({
      layers: many,
      outputPath: path.join(dir, "model.iki"),
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/too many layers/);
  });

  it("rigs a layer set whose decoded pixels pass the old 64 Mi budget", async () => {
    const dir = tmpDir();
    const dims = { w: 4096, h: 4096 };
    // Five 4096² layers decode 80 Mi px.
    const paths = [
      ...(await writeRequiredLayers(dir, dims)),
      await writeLayerPng(
        dir,
        "body.png",
        { x: 30, y: 80, w: 40, h: 110 },
        dims,
      ),
    ];

    const result = await autoRigFromLayers({
      layers: paths.map((p) => ({ path: p })),
      outputPath: path.join(dir, "model.iki"),
    });
    expect(result.ok).toBe(true);
  });

  it("refuses a request once its decoded pixels pass 256 Mi", async () => {
    const dir = tmpDir();
    const big = await writeLayerPng(
      dir,
      "big.png",
      { x: 20, y: 20, w: 60, h: 60 },
      { w: 4096, h: 4096 },
    );
    const outPath = path.join(dir, "model.iki");
    // Sixteen 4096² decodes reach 256 Mi exactly; the seventeenth passes it.
    const fileNames = [
      "face",
      "eye_L",
      "eye_R",
      "mouth",
      "body",
      "iris_L",
      "iris_R",
      "brow_L",
      "brow_R",
      "nose",
      "hair_front",
      "hair_back",
      "lash_L",
      "lash_R",
      "arm_L",
      "arm_R",
      "forearm_pose_R",
    ];

    const result = await autoRigFromLayers({
      layers: fileNames.map((name) => ({ path: big, fileName: `${name}.png` })),
      outputPath: outPath,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toBe("total decoded pixels exceed 268435456");
    expect(fs.existsSync(outPath)).toBe(false);
  });

  it("accepts a lossless atlas over the old 5 MiB ceiling", async () => {
    const dir = tmpDir();
    const side = 2000;
    // A 1200² gaussian-noise face, as writeNoisyLayers paints, barely
    // compresses: its lossless atlas lands between the old ceiling and 12 MiB.
    const noisy = await sharp({
      create: {
        width: 1200,
        height: 1200,
        channels: 4,
        background: { r: 200, g: 120, b: 60, alpha: 1 },
        noise: { type: "gaussian", mean: 128, sigma: 40 },
      },
    })
      .png()
      .toBuffer();
    const face = path.join(dir, "face.png");
    await sharp({
      create: {
        width: side,
        height: side,
        channels: 4,
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      },
    })
      .composite([{ input: noisy, left: 400, top: 400 }])
      .png()
      .toFile(face);
    const dims = { w: side, h: side };
    const paths = [
      face,
      await writeLayerPng(
        dir,
        "eye_L.png",
        { x: 600, y: 700, w: 240, h: 160 },
        dims,
      ),
      await writeLayerPng(
        dir,
        "eye_R.png",
        { x: 1160, y: 700, w: 240, h: 160 },
        dims,
      ),
      await writeLayerPng(
        dir,
        "mouth.png",
        { x: 840, y: 1200, w: 320, h: 160 },
        dims,
      ),
    ];

    const result = await autoRigFromLayers({
      layers: paths.map((p) => ({ path: p })),
      outputPath: path.join(dir, "model.iki"),
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.atlasBytes).toBeGreaterThan(5 * 1024 * 1024);
    expect(result.atlasBytes).toBeLessThan(12 * 1024 * 1024);
  });

  // A page's crops: each opaque rect grown 1 px a side (detectAlphaBbox,
  // clamped to the canvas) — eye 14x10, face 62x62, mouth 18x10 — packed with
  // ATLAS_PADDING (2) on each crop's right and bottom.
  it("refuses an atlas page over 4096 px on a side, naming its widest or tallest crop, and writes nothing", async () => {
    // A hair_back across a 4096-wide canvas crops to 4096x82 and gets a row of
    // its own: 4098 wide; rows 64 + 84 + 12 tall.
    const wideDir = tmpDir();
    const wideDims = { w: 4096, h: 100 };
    const wideOut = path.join(wideDir, "model.iki");
    const wide = await autoRigFromLayers({
      layers: [
        ...(await writeRequiredLayers(wideDir, wideDims)),
        await writeLayerPng(
          wideDir,
          "hair_back.png",
          { x: 0, y: 10, w: 4096, h: 80 },
          wideDims,
        ),
      ].map((p) => ({ path: p })),
      outputPath: wideOut,
    });
    expect(wide).toEqual({
      ok: false,
      error:
        'atlas page 4098x160 exceeds max side 4096 (its widest crop: "hair_back" 4096x82)',
    });
    expect(fs.existsSync(wideOut)).toBe(false);

    // Down a 4096-tall canvas it crops to 82x4096, and every crop shares one
    // row 4098 tall: 16 + 16 + 64 + 84 + 20 wide.
    const tallDir = tmpDir();
    const tallDims = { w: 100, h: 4096 };
    const tallOut = path.join(tallDir, "model.iki");
    const tall = await autoRigFromLayers({
      layers: [
        ...(await writeRequiredLayers(tallDir, tallDims)),
        await writeLayerPng(
          tallDir,
          "hair_back.png",
          { x: 10, y: 0, w: 80, h: 4096 },
          tallDims,
        ),
      ].map((p) => ({ path: p })),
      outputPath: tallOut,
    });
    expect(tall).toEqual({
      ok: false,
      error:
        'atlas page 200x4098 exceeds max side 4096 (its tallest crop: "hair_back" 82x4096)',
    });
    expect(fs.existsSync(tallOut)).toBe(false);
  });

  it("rigs a layer set whose first pack is over 4096 px tall but fits wider", async () => {
    // Each crop is its rect grown 1 px a side (the required layers' as in the
    // refusal test): the first pack stacks the body's 3004-tall shelf under the
    // hair crops.
    const dir = tmpDir();
    const dims = { w: 1200, h: 4096 };
    const crops = [
      { id: "body", width: 302, height: 3002 },
      { id: "eye_L", width: 14, height: 10 },
      { id: "eye_R", width: 14, height: 10 },
      { id: "face", width: 62, height: 62 },
      { id: "mouth", width: 18, height: 10 },
      { id: "hair_back", width: 602, height: 1102 },
      { id: "hair_front", width: 602, height: 1102 },
    ];
    expect(packAtlas(crops).pageHeight).toBeGreaterThan(4096);
    expect(
      packAtlas(crops, ATLAS_PADDING, 4096).pageHeight,
    ).toBeLessThanOrEqual(4096);
    const result = await autoRigFromLayers({
      layers: [
        ...(await writeRequiredLayers(dir, dims)),
        await writeLayerPng(
          dir,
          "body.png",
          { x: 20, y: 500, w: 300, h: 3000 },
          dims,
        ),
        await writeLayerPng(
          dir,
          "hair_back.png",
          { x: 400, y: 100, w: 600, h: 1100 },
          dims,
        ),
        await writeLayerPng(
          dir,
          "hair_front.png",
          { x: 400, y: 1500, w: 600, h: 1100 },
          dims,
        ),
      ].map((p) => ({ path: p })),
      outputPath: path.join(dir, "model.iki"),
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // Each spring drives exactly its own layer.
    expect(result.physics.targets.map((t) => t.rig.id)).toEqual([
      "hairSway",
      "hairTilt",
      "hairBack",
      "hairBackWave",
      "hairBackLift",
      "hairBackLiftWave",
      "hairFrontLift",
      "hairFrontLiftB",
    ]);
    for (const t of result.physics.targets) {
      // This hair_front is nowhere near the face, and those two springs lift
      // the bangs over the forehead alone.
      if (t.rig.id.startsWith("hairFrontLift")) continue;
      expect(t.kind, t.rig.id).toBe("ok");
      expect(t.drives).toEqual([
        {
          kind: "part",
          id: t.rig.id.startsWith("hairBack") ? "hair_back" : "hair_front",
        },
      ]);
    }
  });

  it("rigs a layer set whose atlas page is exactly 4096 px wide", async () => {
    // The hair_back crops to 4094x82 (columns 1..4094), its row 4096 wide.
    const dir = tmpDir();
    const dims = { w: 4096, h: 100 };
    const result = await autoRigFromLayers({
      layers: [
        ...(await writeRequiredLayers(dir, dims)),
        await writeLayerPng(
          dir,
          "hair_back.png",
          { x: 2, y: 10, w: 4092, h: 80 },
          dims,
        ),
      ].map((p) => ({ path: p })),
      outputPath: path.join(dir, "model.iki"),
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const model = parseIkiModel(
      JSON.parse(fs.readFileSync(result.path, "utf8")),
    );
    const meta = await sharp(webpOf(model.textures[0])).metadata();
    expect([meta.width, meta.height]).toEqual([4096, 160]);
  });

  it("returns { ok:false } when the output path does not end in .iki", async () => {
    const dir = tmpDir();
    const paths = await writeRequiredLayers(dir);
    const outPath = path.join(dir, "model.json");

    const result = await autoRigFromLayers({
      layers: paths.map((p) => ({ path: p })),
      outputPath: outPath,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/must end in \.iki/);
    expect(fs.existsSync(outPath)).toBe(false);
  });

  // A directory genuinely OUTSIDE the working tree, for confinement tests.
  function outsideDir(): string {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), "iki-outside-"));
    createdDirs.push(d);
    return d;
  }

  it("rejects an absolute output path outside the working directory", async () => {
    const dir = tmpDir();
    const paths = await writeRequiredLayers(dir);
    const outside = outsideDir();
    const outPath = path.join(outside, "escape.iki");

    const result = await autoRigFromLayers({
      layers: paths.map((p) => ({ path: p })),
      outputPath: outPath,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/escapes the working directory/);
    expect(fs.existsSync(outPath)).toBe(false);
  });

  it("rejects an output path whose parent is a symlink pointing outside cwd", async () => {
    const dir = tmpDir();
    const paths = await writeRequiredLayers(dir);
    const outside = outsideDir();
    // A symlink UNDER cwd that points outside the working tree.
    const linkDir = path.join(dir, "link");
    fs.symlinkSync(outside, linkDir);
    const outPath = path.join(linkDir, "model.iki");

    const result = await autoRigFromLayers({
      layers: paths.map((p) => ({ path: p })),
      outputPath: outPath,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/escapes the working directory/);
    expect(fs.existsSync(path.join(outside, "model.iki"))).toBe(false);
  });

  it("does not follow an existing .iki symlink at the output path (atomic replace)", async () => {
    const dir = tmpDir();
    const paths = await writeRequiredLayers(dir);
    const outside = outsideDir();
    const outsideTarget = path.join(outside, "target.iki");
    // out.iki lives UNDER cwd (parent passes confinement) but is a symlink to
    // an external target; the atomic rename must replace the link, not follow it.
    const outPath = path.join(dir, "out.iki");
    fs.symlinkSync(outsideTarget, outPath);

    const result = await autoRigFromLayers({
      layers: paths.map((p) => ({ path: p })),
      outputPath: outPath,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // External target was NOT written; the symlink was replaced by a real file.
    expect(fs.existsSync(outsideTarget)).toBe(false);
    expect(fs.lstatSync(outPath).isSymbolicLink()).toBe(false);
    const model = parseIkiModel(JSON.parse(fs.readFileSync(outPath, "utf8")));
    expect(model.textures[0].source.startsWith("data:image/webp;base64,")).toBe(
      true,
    );
  });
  // ── the head turn ────────────────────────────────────────────────────────

  // The required roles plus the `nose` that gates the turn solve. At the eye row
  // the widest thing here is the face plate itself — the hairless case.
  async function writeNoseLayers(dir: string): Promise<string[]> {
    return [
      ...(await writeRequiredLayers(dir)),
      await writeLayerPng(dir, "nose.png", { x: 46, y: 44, w: 8, h: 8 }),
    ];
  }

  // writeNoseLayers()'s nose replaced by a soft-alpha bump: a feathered rect at
  // alpha 0.3 on columns 40..57 / rows 40..57, under an opaque 8x8 core at
  // (46, 44) — inset 6 px from the feather's left edge but only 4 px from its
  // right, so the feather reaches further left than right.
  async function writeSoftNoseLayers(dir: string): Promise<string[]> {
    return [
      ...(await writeRequiredLayers(dir)),
      await writeRectsPng(dir, "nose.png", [
        { x: 40, y: 40, w: 18, h: 18, alpha: 0.3 },
        { x: 46, y: 44, w: 8, h: 8 },
      ]),
    ];
  }

  // The same set under near-black bangs wider than that plate: the head the
  // turn's shifts are fractions of is the one the hair draws, and its ink only
  // counts as silhouette under the alpha rule.
  async function writeTurnLayers(dir: string): Promise<string[]> {
    return [
      ...(await writeNoseLayers(dir)),
      await writeLayerPng(dir, "hair_front.png", {
        x: 10,
        y: 25,
        w: 80,
        h: 31,
        rgb: { r: 8, g: 6, b: 10 },
      }),
    ];
  }

  // writeNoseLayers()'s set with the face repainted as a flat-topped jaw: an
  // SVG polygon 60 wide and 68 tall about the rect's own centre (50, 50), the
  // full 60 px down to its middle and a straight taper to a 10 px chin below.
  // Its painted rows narrow DOWNWARD only, on purpose: measured bottom-up by
  // mistake, its widest row would sit at the bottom and nearly every row would
  // read the widest width, which the assertions below catch — an ellipse
  // would not, its rows reading the same either way up. The eyes, nose and
  // mouth sit well inside it.
  async function writeJawFaceLayers(dir: string): Promise<string[]> {
    const paths = await writeNoseLayers(dir);
    const jaw = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="60" height="68">` +
        `<polygon points="0,0 60,0 60,34 35,68 25,68 0,34" ` +
        `fill="rgb(200,120,60)"/></svg>`,
    );
    await sharp({
      create: {
        width: CANVAS,
        height: CANVAS,
        channels: 4,
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      },
    })
      .composite([{ input: jaw, left: 20, top: 16 }])
      .png()
      .toFile(path.join(dir, "face.png"));
    return paths;
  }

  /** One deformer's 2D turn keyform with AngleY 0, and the
   *  grid its offsets index. The layout is the format's
   *  (`packages/format/src/types.ts`, IkiWarpGrid and IkiGrid2DWarp):
   *  `(cols + 1) · (rows + 1)` nodes row-major with row 0 the TOP, a keyform
   *  interleaving dx, dy per node, and the one at `(valuesX[i], valuesY[j])`
   *  filed at `j · valuesX.length + i`. */
  function turnKeyform(
    model: IkiModel,
    deformerId: string,
    angleX = -30,
    angleY = 0,
  ): { grid: IkiWarpGrid; offsets: number[] } {
    const deformer = model.deformers!.find((d) => d.id === deformerId)!;
    if (deformer.kind !== "warp" || deformer.warp2d === undefined) {
      throw new Error(`${deformerId} rides no 2D warp`);
    }
    const { valuesX, valuesY, keyforms2d } = deformer.warp2d;
    return {
      grid: deformer.grid,
      offsets:
        keyforms2d[
          valuesY.indexOf(angleY) * valuesX.length + valuesX.indexOf(angleX)
        ].offsets,
    };
  }

  /** The eye's turn slide in a written model: the mean dx the nodes of its own
   *  turn grid carry at the −30° stop (AngleY 0) — the family's solved depth
   *  is that grid's keyform geometry, the eye part carrying no AngleX binding
   *  of its own. */
  function eyeSlide(filePath: string): number {
    const model = parseIkiModel(JSON.parse(fs.readFileSync(filePath, "utf8")));
    const eye = model.parts.find((p) => p.id === "eye_L")!;
    const { offsets } = turnKeyform(model, eye.deformer!);
    let sum = 0;
    for (let i = 0; i < offsets.length; i += 2) sum += offsets[i];
    return sum / (offsets.length / 2);
  }

  /** The face plate's turn dx at the −30° stop down the column of its mesh
   *  nearest model x `x`, top row first — the plate carries its own AngleX
   *  keyforms (a head island sliding over a neck island), not a grid's —
   *  over the vertices resting on the face's crop (model y 35 down to −35 on
   *  these 100 px fixtures). */
  function faceTurnDxByRow(
    filePath: string,
    x: number,
  ): { y: number; dx: number }[] {
    const model = parseIkiModel(JSON.parse(fs.readFileSync(filePath, "utf8")));
    const face = model.parts.find((p) => p.id === "face")!;
    const warp = face.warps!.find((w) => w.parameter === "ParamAngleX")!;
    const offsets = warp.keyforms.find((k) => k.value === -30)!.offsets;
    const v = face.mesh!.vertices;
    const at = (i: number) => ({
      x: face.transform.x + v[i * 2] * face.width,
      y: face.transform.y + v[i * 2 + 1] * face.height,
      dx: offsets[i * 2] * face.width,
    });
    const all = Array.from({ length: v.length / 2 }, (_, i) => at(i));
    const col = all.reduce((b, p) =>
      Math.abs(p.x - x) < Math.abs(b.x - x) ? p : b,
    ).x;
    return all
      .filter((p) => Math.abs(p.x - col) < 1e-6 && p.y <= 35 && p.y >= -35)
      .sort((a, b) => b.y - a.y)
      .map(({ y, dx }) => ({ y, dx }));
  }

  it("in parallax, falls back to the face plate, and still rigs, when the layers are translucent (alpha below the opaque-union threshold)", async () => {
    const dir = tmpDir();
    const paths = await writeTranslucentLayers(dir);

    const result = await autoRigFromLayers({
      layers: paths.map((p) => ({ path: p })),
      rigPlan: { turn: { angle: 0 } },
      outputPath: path.join(dir, "model.iki"),
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // Alpha 100 clears detectAlphaBbox's own floor (8), so every layer still
    // has a real bbox — it is only the opaque-union span (alpha >= 128) that
    // reads empty at the eye row, and the tool falls back instead of refusing.
    expect(result.headHalfWidth).toBeUndefined();
    expect(result.headHalfWidthApplied).toBe(false);
    // The face's per-row half-widths read all-zero under the same rule, which
    // the generator takes as no profile at all: the plate still turns, every
    // row above the cheek row by the one translation.
    const rows = faceTurnDxByRow(path.join(dir, "model.iki"), -15);
    const upper = rows.filter((r) => r.y >= 0);
    expect(upper.length).toBeGreaterThan(2);
    expect(upper[0].dx).toBeLessThan(0);
    for (const r of upper) expect(r.dx).toBeCloseTo(upper[0].dx, 9);
  });

  it("falls back to the face plate on translucent layers with a nose too, and still solves the turn", async () => {
    const dir = tmpDir();
    const paths = await writeTranslucentLayers(dir, true);

    const result = await autoRigFromLayers({
      layers: paths.map((p) => ({ path: p })),
      outputPath: path.join(dir, "model.iki"),
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.headHalfWidth).toBeUndefined();
    expect(result.headHalfWidthApplied).toBe(false);
    expect(result.turn).toBeDefined();
  });

  it("in parallax, a rect face translates its plate: one dx on every row above the cheek, the chin leading below", async () => {
    const dir = tmpDir();
    const paths = await writeNoseLayers(dir);
    const out = path.join(dir, "model.iki");

    const result = await autoRigFromLayers({
      layers: paths.map((p) => ({ path: p })),
      rigPlan: { turn: { angle: 0 } },
      outputPath: out,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // The eye row sits at model y 11 and the plate's bottom (its chin, with
    // no neck under it) at −30: rows above the cheek row (−9.5) carry the
    // plate's one translation, and the rows toward the chin lead it.
    const rows = faceTurnDxByRow(out, -15);
    const upper = rows.filter((r) => r.y >= -9);
    expect(upper.length).toBeGreaterThan(2);
    expect(upper[0].dx).toBeLessThan(0);
    for (const r of upper) expect(r.dx).toBeCloseTo(upper[0].dx, 9);
    expect(rows[rows.length - 1].dx).toBeLessThan(upper[0].dx - 0.5);
  });

  it("in parallax, a face that tapers to its chin keeps its plate's width down the jaw, as at the cheeks", async () => {
    const dir = tmpDir();
    const paths = await writeJawFaceLayers(dir);
    const out = path.join(dir, "model.iki");

    const result = await autoRigFromLayers({
      layers: paths.map((p) => ({ path: p })),
      rigPlan: { turn: { angle: 0 } },
      outputPath: out,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // The plate's width at full turn, row by row, off two columns 30 apart:
    // the profile's TURN.widthUpper on the upper face, TURN.widthJaw down the
    // jaw — the face translating rather than reshaping.
    const left = faceTurnDxByRow(out, -15);
    const right = faceTurnDxByRow(out, 15);
    const width = (y: number) => {
      const l = left.find((r) => Math.abs(r.y - y) < 1e-6)!;
      const r = right.find((q) => Math.abs(q.y - y) < 1e-6)!;
      return 1 + (r.dx - l.dx) / 30;
    };
    const ys = left
      .map((r) => r.y)
      .filter((y) => right.some((r) => Math.abs(r.y - y) < 1e-6));
    const top = width(Math.max(...ys));
    const bottom = width(Math.min(...ys));
    expect(top).toBeCloseTo(TURN.widthUpper, 2);
    expect(bottom).toBeCloseTo(TURN.widthJaw, 2);
  });

  it("measures the head half-width off the layers' alpha, ink included", async () => {
    const dir = tmpDir();
    const paths = await writeTurnLayers(dir);

    const result = await autoRigFromLayers({
      layers: paths.map((p) => ({ path: p })),
      outputPath: path.join(dir, "model.iki"),
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // The bangs span 10..89 at the eye row; the face plate alone reads 30, so
    // this is also the proof that near-black pixels count as silhouette.
    expect(result.headHalfWidth).toBe(40);
    expect(result.headHalfWidthApplied).toBe(true);
    // And it is the head the solve ran on: the silhouette hold pivots on that
    // very distance, which the face plate would have made 31.
    expect(result.turn!.holdBase).toBe(40);
  });

  // writeTurnLayers()'s bangs (10..89) plus a back-hair layer that reaches
  // further out on the LEFT (0) but not as far on the RIGHT (69): each side's
  // outermost opaque pixel in the eye-row band belongs to a different layer.
  async function writeMixedHairLayers(dir: string): Promise<string[]> {
    return [
      ...(await writeTurnLayers(dir)),
      await writeLayerPng(dir, "hair_back.png", {
        x: 0,
        y: 20,
        w: 69,
        h: 40,
        rgb: { r: 8, g: 6, b: 10 },
      }),
    ];
  }

  it("reports which layer owns each side's outermost opaque pixel, when they differ", async () => {
    const dir = tmpDir();
    const paths = await writeMixedHairLayers(dir);

    const result = await autoRigFromLayers({
      layers: paths.map((p) => ({ path: p })),
      outputPath: path.join(dir, "model.iki"),
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // hair_back spans 0..69, hair_front 10..89 (canvas px; model x is canvas x
    // minus half the CANVAS=100 canvas): hair_back's own left edge (0 -> -50)
    // is further out than hair_front's (10 -> -40), hair_front's own right
    // edge (89 -> 39) further out than hair_back's (69 -> 19). Every role with
    // SOME opaque pixel in the band is listed (face, the eyes, the nose too),
    // so this checks the two that matter rather than the whole array.
    expect(result.headHalfWidthApplied).toBe(true);
    expect(result.headEdges?.left).toContainEqual({
      role: "hair_back",
      x: -50,
    });
    expect(result.headEdges?.right).toContainEqual({
      role: "hair_front",
      x: 39,
    });
  });

  it("a head no wider than the face plate falls back to the plate, and still rigs", async () => {
    const dir = tmpDir();
    const paths = await writeNoseLayers(dir);

    const result = await autoRigFromLayers({
      layers: paths.map((p) => ({ path: p })),
      outputPath: path.join(dir, "model.iki"),
    });

    // A hairless set measures a head no wider than the plate it is drawn on,
    // which the generator refuses as a head — so the tool keeps the number for
    // the caller and lets the plate stand in, rather than refusing the rig.
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.headHalfWidth).toBe(30);
    expect(result.headHalfWidthApplied).toBe(false);
    expect(result.turn).toBeDefined();
    expect(result.turn!.holdBase).not.toBe(30);
  });

  it("refuses a caller-supplied headHalfWidth in turnTargets (a JS caller, unchecked by the TS type)", async () => {
    const dir = tmpDir();
    const paths = await writeNoseLayers(dir);
    const outPath = path.join(dir, "model.iki");

    const result = await autoRigFromLayers({
      layers: paths.map((p) => ({ path: p })),
      outputPath: outPath,
      // headHalfWidth is excluded from AutoRigTurnTargets' own type, so this
      // is only reachable from plain JS / a cast.
      turnTargets: { headHalfWidth: 99999 } as AutoRigTurnTargets,
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/turnTargets\.headHalfWidth/);
    expect(result.error).toMatch(/measured off the layers/);
    expect(fs.existsSync(outPath)).toBe(false);
  });

  it("reports what the turn solve settled on — and nothing when there is no nose", async () => {
    const dir = tmpDir();
    const turnPaths = await writeTurnLayers(dir);

    const rigged = await autoRigFromLayers({
      layers: turnPaths.map((p) => ({ path: p })),
      outputPath: path.join(dir, "turn.iki"),
    });
    expect(rigged.ok).toBe(true);
    if (!rigged.ok) return;
    expect(rigged.turn).toBeDefined();
    expect(Array.isArray(rigged.turn!.clamped)).toBe(true);
    expect(rigged.turn!.achieved.eyeShift).toBeTypeOf("number");
    expect(rigged.turn!.achieved.farEyeRatio).toBeTypeOf("number");
    expect(rigged.turn!.radius).toBeGreaterThan(0);

    const noseless = await autoRigFromLayers({
      layers: turnPaths
        .filter((p) => !p.endsWith("nose.png"))
        .map((p) => ({ path: p })),
      outputPath: path.join(dir, "noseless.iki"),
    });
    expect(noseless.ok).toBe(true);
    if (!noseless.ok) return;
    expect(noseless.turn).toBeUndefined();
  });

  it("a bigger eyeShift target slides the eyes further", async () => {
    const dir = tmpDir();
    const layers = (await writeTurnLayers(dir)).map((p) => ({ path: p }));
    const base = await autoRigFromLayers({
      layers,
      outputPath: path.join(dir, "base.iki"),
    });
    expect(base.ok).toBe(true);
    if (!base.ok) return;
    const e = base.turn!.achieved.eyeShift;
    const smallPath = path.join(dir, "small.iki");
    const bigPath = path.join(dir, "big.iki");

    // A shift is fitted by the turn's amount; both are inside the room the
    // plate leaves the far eye, so neither is cut down.
    const small = await autoRigFromLayers({
      layers,
      outputPath: smallPath,
      turnTargets: { eyeShift: 0.5 * e },
    });
    const big = await autoRigFromLayers({
      layers,
      outputPath: bigPath,
      turnTargets: { eyeShift: 1.1 * e },
    });
    expect(small.ok && big.ok).toBe(true);
    if (!small.ok || !big.ok) return;
    expect(small.turn!.clamped).not.toContain("eyeShift");
    expect(big.turn!.clamped).not.toContain("eyeShift");
    // (Fitted on the fields, reported off the written mesh: within 0.005 on
    // this 100 px fixture.)
    expect(small.turn!.achieved.eyeShift).toBeCloseTo(0.5 * e, 2);
    expect(big.turn!.achieved.eyeShift).toBeCloseTo(1.1 * e, 2);
    // Both were fractions of the head measured off the layers (40), not of the
    // face plate (31).
    expect(small.turn!.holdBase).toBe(small.headHalfWidth);
    expect(big.turn!.holdBase).toBe(big.headHalfWidth);
    expect(Math.abs(eyeSlide(bigPath))).toBeGreaterThan(
      Math.abs(eyeSlide(smallPath)),
    );
  });

  it("passes the rig plan through: half the amount halves the projected angle, a bad field is refused, and the removed style is too", async () => {
    const dir = tmpDir();
    const layers = (await writeTurnLayers(dir)).map((p) => ({ path: p }));
    const base = await autoRigFromLayers({
      layers,
      outputPath: path.join(dir, "base.iki"),
    });
    const half = await autoRigFromLayers({
      layers,
      outputPath: path.join(dir, "half.iki"),
      rigPlan: { turn: { amount: 0.5 } },
    });
    expect(base.ok && half.ok).toBe(true);
    if (!base.ok || !half.ok) return;
    const smaller = await autoRigFromLayers({
      layers,
      outputPath: path.join(dir, "smaller.iki"),
      rigPlan: { turn: { angle: 17 } },
    });
    expect(smaller.ok).toBe(true);
    if (!smaller.ok) return;
    expect(base.rigPlan.effective["turn.angle"]).toBe(34);
    expect(base.rigPlan.effective["nod.angle"]).toBe(22);
    expect(half.turn!.achieved.eyeShift).toBeLessThan(
      base.turn!.achieved.eyeShift,
    );
    expect(half.turn!.achieved.eyeShift).toBeCloseTo(
      smaller.turn!.achieved.eyeShift,
      4,
    );
    expect(base.rigPlan.requested).toEqual({});
    expect(base.rigPlan.effective["turn.amount"]).toBe(1);
    expect(half.rigPlan.requested).toEqual({ turn: { amount: 0.5 } });
    expect(half.rigPlan.effective["turn.amount"]).toBe(0.5);
    const bad = await autoRigFromLayers({
      layers,
      outputPath: path.join(dir, "bad.iki"),
      rigPlan: { turn: { amount: -1 } },
    });
    expect(bad.ok).toBe(false);
    if (bad.ok) return;
    expect(bad.error).toMatch(/rigPlan\.turn\.amount/);
    const unknown = await autoRigFromLayers({
      layers,
      outputPath: path.join(dir, "unknown.iki"),
      rigPlan: { turn: { amuont: 1 } } as never,
    });
    expect(unknown.ok).toBe(false);
    if (unknown.ok) return;
    expect(unknown.error).toMatch(/rigPlan\.turn\.amuont/);
    const removed = await autoRigFromLayers({
      layers,
      outputPath: path.join(dir, "removed.iki"),
      style: {},
    });
    expect(removed.ok).toBe(false);
    if (removed.ok) return;
    expect(removed.error).toMatch(/style was removed.*rigPlan\.turn\.amount/);
    expect(fs.existsSync(path.join(dir, "removed.iki"))).toBe(false);
  });

  it("lists the rig plan's fields", () => {
    expect(describeRigPlan().fields).toEqual(RIG_PLAN_FIELDS);
    expect(RIG_PLAN_FIELDS).toHaveLength(15);
    expect(RIG_PLAN_FIELDS.filter((f) => f.provisional)).toHaveLength(2);
  });

  it("prints the catalog default as requested when a clamped field was omitted", () => {
    const f = RIG_PLAN_FIELDS[0]!;
    const effective = Object.fromEntries(
      RIG_PLAN_FIELDS.map((x) => [x.path, x.default]),
    );
    const line = formatRigPlanReport({
      requested: {},
      effective,
      clamped: [{ field: f.path, bound: 0.5 }],
      overriddenBy: {},
    });
    expect(line).toContain(`(requested ${f.default}, clamped at 0.5)`);
    expect(line).not.toContain("undefined");
  });

  it("tells a field a cue fitted from one another field leaves nothing to do", () => {
    const line = formatRigPlanReport({
      requested: {},
      effective: Object.fromEntries(
        RIG_PLAN_FIELDS.map((x) => [x.path, x.default]),
      ),
      clamped: [],
      overriddenBy: {
        "turn.amount": "turnTargets.eyeShift",
        "hair.crown": "rigPlan.turn.angle",
      },
    });
    expect(line).toMatch(/turn\.amount=1 \(fitted by turnTargets\.eyeShift\)/);
    expect(line).toMatch(
      /hair\.crown=[\d.]+ \(no effect under rigPlan\.turn\.angle\)/,
    );
  });

  it("reports turn.noseLead and leaves the eye shift where the default rig has it", async () => {
    const dir = tmpDir();
    const layers = (await writeTurnLayers(dir)).map((p) => ({ path: p }));
    const base = await autoRigFromLayers({
      layers,
      outputPath: path.join(dir, "base.iki"),
    });
    const lead = await autoRigFromLayers({
      layers,
      outputPath: path.join(dir, "lead.iki"),
      rigPlan: { turn: { noseLead: 2 } },
    });
    expect(base.ok && lead.ok).toBe(true);
    if (!base.ok || !lead.ok) return;
    expect(lead.rigPlan.requested).toEqual({ turn: { noseLead: 2 } });
    expect(Number.isFinite(lead.rigPlan.effective["turn.noseLead"])).toBe(true);
    expect(lead.turn!.achieved.eyeShift).toBeCloseTo(
      base.turn!.achieved.eyeShift,
      3,
    );
  });

  // ── patches ──────────────────────────────────────────────────────────────

  /** The far side of the turn, over the whole right eye: 0.05 face widths to
   *  the viewer's right, 3.1 px on the 62 px face crop (the 60 px rect and
   *  the alpha bbox's 1 px margin each side). */
  const eyeOp = {
    target: "eyeWarp_R",
    at: { [StandardParameter.AngleX]: -30, [StandardParameter.AngleY]: 0 },
    region: { role: "eye_R", x: [0, 1], y: [0, 1] },
    by: { dx: 0.05, dy: 0 },
  } satisfies RigPatch;

  it("replays patches on the rig and echoes what each moved; `patches: []` writes the same model as none", async () => {
    const dir = tmpDir();
    const layers = (await writeTurnLayers(dir)).map((p) => ({ path: p }));
    const basePath = path.join(dir, "base.iki");
    const patchedPath = path.join(dir, "patched.iki");
    const emptyPath = path.join(dir, "empty.iki");
    const base = await autoRigFromLayers({ layers, outputPath: basePath });
    const patched = await autoRigFromLayers({
      layers,
      outputPath: patchedPath,
      patches: [eyeOp],
    });
    const empty = await autoRigFromLayers({
      layers,
      outputPath: emptyPath,
      patches: [],
    });
    expect(base.ok && patched.ok && empty.ok).toBe(true);
    if (!base.ok || !patched.ok || !empty.ok) return;

    // Absent without `patches`, `[]` for none: how a caller tells this server
    // from one that drops the field.
    expect("patches" in base).toBe(false);
    expect(empty.patches).toEqual([]);
    expect(fs.readFileSync(emptyPath).equals(fs.readFileSync(basePath))).toBe(
      true,
    );

    expect(patched.patches).toHaveLength(1);
    const [report] = patched.patches!;
    expect(report).toMatchObject({ index: 0, target: "eyeWarp_R" });
    expect(report.at).toEqual(eyeOp.at);
    expect(report.moved).toBeGreaterThan(0);
    expect(report.moved).toBeLessThanOrEqual(report.of);
    expect(report.maxPx).toBeCloseTo(3.1, 5);

    // The (−30, 0) keyform moved by the op, 3.1 px right on the points it
    // moved and nowhere else.
    const read = (p: string) =>
      parseIkiModel(JSON.parse(fs.readFileSync(p, "utf8")));
    // A targeted lattice keeps its interior controls. A zero displacement
    // gives the patch's exact baseline on those same controls.
    const densePath = path.join(dir, "dense.iki");
    const dense = await autoRigFromLayers({
      layers,
      outputPath: densePath,
      patches: [{ ...eyeOp, by: { dx: 0, dy: 0 } }],
    });
    expect(dense.ok).toBe(true);
    const original = read(densePath);
    const compact = read(basePath);
    expect(turnKeyform(compact, "eyeWarp_R").grid.cols).toBe(1);
    expect(turnKeyform(original, "eyeWarp_R").grid.cols).toBeGreaterThan(1);
    for (const ax of [-30, -7, 0, 13, 30]) {
      for (const ay of [-30, 0, 24, 30]) {
        const pose = { ParamAngleX: ax, ParamAngleY: ay };
        const eye = (m: IkiModel) =>
          landParts(m, pose, ["eye_R"]).get("eye_R")!;
        const full = eye(original);
        const reduced = eye(compact);
        const error = full.map((v, i) => Math.abs(v - reduced[i]));
        expect(Math.max(...error)).toBeLessThan(0.003);
      }
    }
    const restored = read(patchedPath);
    const before = turnKeyform(original, "eyeWarp_R").offsets;
    const after = turnKeyform(restored, "eyeWarp_R").offsets;
    expect(after).toHaveLength(before.length);
    let moved = 0;
    for (let k = 0; k < before.length; k += 2) {
      const dx = after[k] - before[k];
      if (Math.abs(dx) > 1e-9) {
        expect(dx).toBeCloseTo(3.1, 5);
        moved++;
      }
      expect(after[k + 1]).toBe(before[k + 1]);
    }
    expect(moved).toBe(report.moved);

    // The projection samples the patch between the authored keys too.
    // At level it fades linearly. Between there and either nod end, the
    // diagonal tip also follows the patched turn. Neither end changes.
    const movement = after.map((v, i) => v - before[i]);
    for (const ay of [-20, -10, 0, 10, 20]) {
      for (let ax = -30; ax < 0; ax += 5) {
        const from = turnKeyform(original, "eyeWarp_R", ax, ay).offsets;
        const to = turnKeyform(restored, "eyeWarp_R", ax, ay).offsets;
        for (let i = 0; i < from.length; i += 2) {
          const delta = movement[i] * (-ax / 30) * (1 - Math.abs(ay) / 30);
          if (delta === 0) {
            expect(to[i]).toBe(from[i]);
            expect(to[i + 1]).toBe(from[i + 1]);
          } else {
            expect(Math.abs(to[i] - from[i] - delta)).toBeLessThan(
              ay ? 0.05 : 0.00051,
            );
            expect(Math.abs(to[i + 1] - from[i + 1])).toBeLessThan(0.05);
          }
        }
        to.splice(0, Infinity, ...from);
      }
    }
    expect(restored).toEqual(original);
  });

  it("refuses a patch op with an unknown key, an unknown target or the rest stop as patches[0]…, writing nothing", async () => {
    const dir = tmpDir();
    const layers = (await writeTurnLayers(dir)).map((p) => ({ path: p }));
    const cases: [string, RigPatch, RegExp][] = [
      ["unknown key", { ...eyeOp, foo: 1 } as RigPatch, /^patches\[0\]\.foo /],
      [
        "unknown target",
        { ...eyeOp, target: "eyeWarp_X" },
        /^patches\[0\]\.target "eyeWarp_X"/,
      ],
      [
        "rest stop",
        {
          ...eyeOp,
          at: { [StandardParameter.AngleX]: 0, [StandardParameter.AngleY]: 0 },
        },
        /^patches\[0\]\.at .* rest stop/,
      ],
    ];
    for (const [label, op, message] of cases) {
      const outPath = path.join(dir, `${label.replace(/ /g, "-")}.iki`);
      const r = await autoRigFromLayers({
        layers,
        outputPath: outPath,
        patches: [op],
      });
      expect(r.ok, label).toBe(false);
      if (r.ok) return;
      expect(r.error, label).toMatch(message);
      expect(fs.existsSync(outPath), label).toBe(false);
    }
  });

  it("refuses a misspelt turnTargets field instead of dropping it", async () => {
    const dir = tmpDir();
    const layers = (await writeTurnLayers(dir)).map((p) => ({ path: p }));
    const r = await autoRigFromLayers({
      layers,
      outputPath: path.join(dir, "misspelt.iki"),
      turnTargets: { eyeshift: 0.1 } as never,
    });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toMatch(/turnTargets\.eyeshift/);
  });

  it("refuses a turnTargets or rigPlan that is not a plain object instead of rigging on the defaults", async () => {
    const dir = tmpDir();
    const layers = (await writeTurnLayers(dir)).map((p) => ({ path: p }));
    // A spread would read null or [] as {}, so these reach the rig only from
    // plain JS / a cast; the MCP schema rejects them before the handler.
    for (const [field, value] of [
      ["turnTargets", null],
      ["turnTargets", []],
      ["rigPlan", null],
      ["rigPlan", []],
    ] as const) {
      const outPath = path.join(dir, `${field}-${String(value)}.iki`);
      const r = await autoRigFromLayers({
        layers,
        outputPath: outPath,
        [field]: value as never,
      });
      expect(r.ok, `${field}: ${JSON.stringify(value)}`).toBe(false);
      if (r.ok) return;
      expect(r.error).toMatch(new RegExp(`${field} must be a plain object`));
      expect(fs.existsSync(outPath)).toBe(false);
    }
  });

  it("clamps a passed eyeShift past the room the face plate leaves the far eye, and fits a small one by turning less", async () => {
    const dir = tmpDir();
    const layers = (await writeTurnLayers(dir)).map((p) => ({ path: p }));

    // Nine tenths of the head half-width is past what the most turn (3× the
    // profile's) gives, and past the room the plate leaves the far eye: the
    // rig is built with the shift cut to it and says so, as it would for a
    // default.
    const past = await autoRigFromLayers({
      layers,
      outputPath: path.join(dir, "past.iki"),
      turnTargets: { eyeShift: 0.9 },
    });
    expect(past.ok).toBe(true);
    if (!past.ok) return;
    expect(past.turn!.clamped).toContain("eyeShift");
    expect(past.turn!.achieved.eyeShift).toBeLessThan(0.9);

    // Any smaller shift is the same turn, less of it.
    const small = await autoRigFromLayers({
      layers,
      outputPath: path.join(dir, "small.iki"),
      turnTargets: { eyeShift: 0.01 },
    });
    expect(small.ok).toBe(true);
    if (!small.ok) return;
    expect(small.turn!.clamped).toEqual([]);
    // Written rounded to 0.1 px, on a 0.4 px slide.
    expect(small.turn!.achieved.eyeShift).toBeCloseTo(0.01, 2);
  });

  // ── the nose's dense core ────────────────────────────────────────────────

  it("rigs a soft-alpha nose with noseCore as its dense core, and still solves a turn", async () => {
    const dir = tmpDir();
    const paths = await writeSoftNoseLayers(dir);

    const result = await autoRigFromLayers({
      layers: paths.map((p) => ({ path: p })),
      outputPath: path.join(dir, "model.iki"),
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.noseCore).toEqual({ x: 46, y: 44, w: 8, h: 8 });
    expect(result.turn).toBeDefined();
  });

  it("has no noseCore for a nose painted wholly at alpha 0.3, and still solves a turn", async () => {
    const dir = tmpDir();
    const paths = [
      ...(await writeRequiredLayers(dir)),
      await writeLayerPng(dir, "nose.png", {
        x: 46,
        y: 44,
        w: 8,
        h: 8,
        alpha: 0.3,
      }),
    ];

    const result = await autoRigFromLayers({
      layers: paths.map((p) => ({ path: p })),
      outputPath: path.join(dir, "model.iki"),
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.noseCore).toBeUndefined();
    expect(result.turn).toBeDefined();
  });

  it("rigs a nose whose dense core is a speck of its crop as one with no core", async () => {
    // writeSoftNoseLayers' alpha-0.3 18x18 feather at (40, 40) — with a 2x2
    // opaque nostril dot at (49, 52), inside it so its crop is unchanged, and
    // without. The dot is its only core, a speck of the 20x20 crop.
    const rig = async (dot: boolean) => {
      const dir = tmpDir();
      const outPath = path.join(dir, "model.iki");
      const paths = [
        ...(await writeRequiredLayers(dir)),
        await writeRectsPng(dir, "nose.png", [
          { x: 40, y: 40, w: 18, h: 18, alpha: 0.3 },
          ...(dot ? [{ x: 49, y: 52, w: 2, h: 2 }] : []),
        ]),
      ];
      const result = await autoRigFromLayers({
        layers: paths.map((p) => ({ path: p })),
        outputPath: outPath,
      });
      if (!result.ok) throw new Error(`expected ok, got: ${result.error}`);
      const model = parseIkiModel(JSON.parse(fs.readFileSync(outPath, "utf8")));
      return { result, model };
    };
    const speck = await rig(true);
    const none = await rig(false);

    // The crop stands in for the landmark and the pivot, as with no core.
    expect(speck.result.noseCore).toBeUndefined();
    expect(speck.result.turn).toBeDefined();
    expect(speck.result.turn).toEqual(none.result.turn);
    expect(speck.model.deformers).toEqual(none.model.deformers);
  });

  it("has no noseCore for writeRequiredLayers, which has no nose", async () => {
    const dir = tmpDir();
    const paths = await writeRequiredLayers(dir);

    const result = await autoRigFromLayers({
      layers: paths.map((p) => ({ path: p })),
      outputPath: path.join(dir, "model.iki"),
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.noseCore).toBeUndefined();
  });

  // ── the nose's atlas page ────────────────────────────────────────────────

  it("puts a quantized rig's nose on a lossless page of its own", async () => {
    const dir = tmpDir();
    const paths = await writeSoftNoseLayers(dir);
    // More colours than the palette holds, so page 0 passes only if quantized.
    await writeManyColoursPng(dir, "face.png", { x: 20, y: 20, w: 60, h: 60 });
    const outPath = path.join(dir, "model.iki");

    const result = await autoRigFromLayers({
      layers: paths.map((p) => ({ path: p })),
      outputPath: outPath,
      quantizeColors: 16,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const model = parseIkiModel(JSON.parse(fs.readFileSync(outPath, "utf8")));
    const textures = model.textures!;
    expect(textures).toHaveLength(2);
    expect(result.atlasBytes).toBe(
      textures[0].source.length + textures[1].source.length,
    );

    // Page 0 is quantized; page 1 is not, and keeps the feather's alpha.
    expect(await visibleColours(textures[0])).toBeLessThanOrEqual(16);
    const page1 = await sharp(webpOf(textures[1]))
      .raw()
      .toBuffer({ resolveWithObject: true });
    expect(page1.info.channels).toBe(4);

    // Page 1 is the nose's crop — its layer's alpha bbox — alone, plus the
    // packer's gutter.
    const layer = await sharp(
      paths.find((p) => path.basename(p) === "nose.png")!,
    )
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const bbox = detectAlphaBbox(
      layer.data,
      layer.info.width,
      layer.info.height,
    )!;
    expect(page1.info.width).toBe(bbox.w + ATLAS_PADDING);
    expect(page1.info.height).toBe(bbox.h + ATLAS_PADDING);

    for (const part of model.parts) {
      expect(part.texture?.index).toBe(part.id === "nose" ? 1 : 0);
    }

    // The nose's uv is in page 1's space: undo uvRectFor's inset and it is the
    // crop's own pixel rect there.
    const nose = model.parts.find((p) => p.id === "nose")!;
    const uv = nose.texture!.uv;
    const x0 = uv.x * page1.info.width - UV_INSET_PX;
    const y0 = uv.y * page1.info.height - UV_INSET_PX;
    expect(x0).toBeCloseTo(Math.round(x0), 9);
    expect(y0).toBeCloseTo(Math.round(y0), 9);
    expect(uv.width * page1.info.width + 2 * UV_INSET_PX).toBeCloseTo(
      bbox.w,
      9,
    );
    expect(uv.height * page1.info.height + 2 * UV_INSET_PX).toBeCloseTo(
      bbox.h,
      9,
    );

    // ...and every mesh uv samples inside it.
    const uvs = nose.mesh!.uvs;
    for (let i = 0; i < uvs.length; i += 2) {
      expect(uvs[i]).toBeGreaterThanOrEqual(uv.x - 1e-9);
      expect(uvs[i]).toBeLessThanOrEqual(uv.x + uv.width + 1e-9);
      expect(uvs[i + 1]).toBeGreaterThanOrEqual(uv.y - 1e-9);
      expect(uvs[i + 1]).toBeLessThanOrEqual(uv.y + uv.height + 1e-9);
    }

    // A placement check: that rect on page 1 holds the nose's crop, pixel for
    // pixel. (That the page takes no palette is the lip set's test below.)
    const px = Math.round(x0);
    const py = Math.round(y0);
    let worst = 0;
    for (let y = 0; y < bbox.h; y++) {
      for (let x = 0; x < bbox.w; x++) {
        const a = ((py + y) * page1.info.width + px + x) * 4;
        const b = ((bbox.y + y) * layer.info.width + bbox.x + x) * 4;
        for (let c = 0; c < 4; c++) {
          worst = Math.max(
            worst,
            Math.abs(page1.data[a + c] - layer.data[b + c]),
          );
        }
      }
    }
    expect(worst).toBe(0);
  });

  it("puts a quantized rig's lip set on the lossless page too", async () => {
    const dir = tmpDir();
    const paths = await writeLipLayers(dir);
    // More colours than the palette holds, so page 0 passes only if quantized.
    await writeManyColoursPng(dir, "face.png", { x: 20, y: 20, w: 60, h: 60 });
    await writeManyColoursPng(dir, "mouth_inner.png", {
      x: 40,
      y: 59,
      w: 20,
      h: 8,
    });
    const outPath = path.join(dir, "model.iki");

    const result = await autoRigFromLayers({
      layers: paths.map((p) => ({ path: p })),
      outputPath: outPath,
      quantizeColors: 16,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const model = parseIkiModel(JSON.parse(fs.readFileSync(outPath, "utf8")));
    const textures = model.textures!;
    expect(textures).toHaveLength(2);
    expect(result.atlasBytes).toBe(
      textures[0].source.length + textures[1].source.length,
    );
    expect(await visibleColours(textures[0])).toBeLessThanOrEqual(16);
    expect(await visibleColours(textures[1])).toBeGreaterThanOrEqual(20 * 8);
    const lipSet = new Set([
      "mouth_inner",
      "lip_lower",
      "lip_upper",
      "mouth_teeth",
      "mouth_tongue",
    ]);
    for (const part of model.parts) {
      expect(part.texture?.index, part.id).toBe(lipSet.has(part.id) ? 1 : 0);
    }
  });

  it("puts a quantized rig's lid creases on the lossless page too", async () => {
    const dir = tmpDir();
    const outPath = path.join(dir, "model.iki");
    const crease = (name: string, x: number) =>
      writeManyColoursPng(dir, name, { x, y: 30, w: 12, h: 2 });

    const result = await autoRigFromLayers({
      layers: [
        ...(await writeRequiredLayers(dir)),
        await crease("crease_R.png", 28),
        await crease("crease_L.png", 60),
      ].map((p) => ({ path: p })),
      outputPath: outPath,
      quantizeColors: 16,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const model = parseIkiModel(JSON.parse(fs.readFileSync(outPath, "utf8")));
    expect(await visibleColours(model.textures![1])).toBeGreaterThanOrEqual(
      12 * 2,
    );
    for (const part of model.parts) {
      expect(part.texture?.index, part.id).toBe(
        part.id.startsWith("crease_") ? 1 : 0,
      );
    }
  });

  it("keeps an unquantized rig's nose on the one shared page", async () => {
    const dir = tmpDir();
    const paths = await writeSoftNoseLayers(dir);
    const outPath = path.join(dir, "model.iki");

    const result = await autoRigFromLayers({
      layers: paths.map((p) => ({ path: p })),
      outputPath: outPath,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const model = parseIkiModel(JSON.parse(fs.readFileSync(outPath, "utf8")));
    expect(model.textures).toHaveLength(1);
    expect(result.atlasBytes).toBe(model.textures![0].source.length);
    for (const part of model.parts) {
      expect(part.texture?.index).toBe(0);
    }
  });

  // ── the iris strand ──────────────────────────────────────────────────────

  // A full-canvas transparent PNG with several opaque rects on it — one layer
  // painted in separate pieces, as bangs with two side strands are.
  async function writeRectsPng(
    dir: string,
    name: string,
    rects: {
      x: number;
      y: number;
      w: number;
      h: number;
      rgb?: { r: number; g: number; b: number };
      /** Fraction 0..1; defaults to fully opaque. */
      alpha?: number;
    }[],
  ): Promise<string> {
    const filePath = path.join(dir, name);
    const overlays = await Promise.all(
      rects.map(async (rect) => ({
        input: await sharp({
          create: {
            width: rect.w,
            height: rect.h,
            channels: 4,
            background: {
              ...(rect.rgb ?? { r: 200, g: 120, b: 60 }),
              alpha: rect.alpha ?? 1,
            },
          },
        })
          .png()
          .toBuffer(),
        left: rect.x,
        top: rect.y,
      })),
    );
    await sharp({
      create: {
        width: CANVAS,
        height: CANVAS,
        channels: 4,
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      },
    })
      .composite(overlays)
      .png()
      .toFile(filePath);
    return filePath;
  }

  // Opaque irises inside writeRequiredLayers()' whites: columns 33..38 and
  // 61..66, rows 36..41 — each one's centre row 39 (model y 10.5) and centre
  // column 36 / 64 (the alpha-bbox grown by a pixel: 32..39, 60..67).
  async function writeIrises(dir: string): Promise<string[]> {
    return [
      await writeLayerPng(dir, "iris_L.png", { x: 33, y: 36, w: 6, h: 6 }),
      await writeLayerPng(dir, "iris_R.png", { x: 61, y: 36, w: 6, h: 6 }),
    ];
  }

  // writeNoseLayers() + those irises, under bangs painted as strands on rows
  // 25..55 at the given column ranges (inclusive) — or writeRequiredLayers()
  // + those irises when `nose` is false, a set that solves no turn.
  async function writeStrandLayers(
    dir: string,
    strands: [number, number][],
    nose = true,
  ): Promise<string[]> {
    return [
      ...(await (nose ? writeNoseLayers(dir) : writeRequiredLayers(dir))),
      ...(await writeIrises(dir)),
      await writeRectsPng(
        dir,
        "hair_front.png",
        strands.map(([from, to]) => ({
          x: from,
          y: 25,
          w: to - from + 1,
          h: 31,
          rgb: { r: 8, g: 6, b: 10 },
        })),
      ),
    ];
  }

  it("measures each iris against the side strand outward of it, as pixel edges on the iris's own row", async () => {
    const dir = tmpDir();
    const paths = await writeStrandLayers(dir, [
      [10, 27],
      [72, 89],
    ]);
    const result = await autoRigFromLayers({
      layers: paths.map((p) => ({ path: p })),
      outputPath: path.join(dir, "model.iki"),
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // Model x is canvas x minus 50: the iris on 33..38 spans −17…−11, the
    // strand on 10..27 −40…−22, each edge the boundary facing a clear pixel.
    expect(result.strandEdges).toEqual({
      left: {
        y: 10.5,
        irisOuter: -17,
        irisInner: -11,
        runOuter: -40,
        runFace: -22,
      },
      right: {
        y: 10.5,
        irisOuter: 17,
        irisInner: 11,
        runOuter: 40,
        runFace: 22,
      },
    });
    expect(result.turn).toBeDefined();
  });

  it("measures a run over the iris centre by where it clears on the face side", async () => {
    const dir = tmpDir();
    // Each strand covers its iris's centre column (36, 64) and clears before
    // the other's.
    const paths = await writeStrandLayers(dir, [
      [10, 37],
      [62, 89],
    ]);
    const result = await autoRigFromLayers({
      layers: paths.map((p) => ({ path: p })),
      outputPath: path.join(dir, "model.iki"),
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.strandEdges).toEqual({
      left: {
        y: 10.5,
        irisOuter: -17,
        irisInner: -11,
        runOuter: -40,
        runFace: -12,
      },
      right: {
        y: 10.5,
        irisOuter: 17,
        irisInner: 11,
        runOuter: 40,
        runFace: 12,
      },
    });
    expect(result.turn).toBeDefined();
  });

  it("measures a fringe spanning the face as a run with no face-side end, and still rigs, saying how much of each iris it covers", async () => {
    const dir = tmpDir();
    // writeTurnLayers()' bangs span columns 10..89, across both iris centres.
    const paths = [
      ...(await writeTurnLayers(dir)),
      ...(await writeIrises(dir)),
    ];
    const result = await autoRigFromLayers({
      layers: paths.map((p) => ({ path: p })),
      outputPath: path.join(dir, "model.iki"),
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.strandEdges).toEqual({
      left: {
        y: 10.5,
        irisOuter: -17,
        irisInner: -11,
        runOuter: -40,
        runFace: null,
      },
      right: {
        y: 10.5,
        irisOuter: 17,
        irisInner: 11,
        runOuter: 40,
        runFace: null,
      },
    });
    expect(result.headHalfWidth).toBe(40);
    for (const side of ["left", "right"] as const) {
      const entry = result.turn!.strandOverlap?.[side];
      expect(entry?.held, side).toBe(false);
      // The whole painted iris row, columns 33..38.
      expect(entry?.restPx, side).toBe(6);
      expect(entry!.px, side).toBeGreaterThan(0);
      expect(entry!.hh, side).toBeCloseTo(entry!.px / 40, 12);
    }
  });

  // Model x is canvas x minus 50, so the −x iris's crop (32..39) is centred on
  // −14, and a strand whose outer end is column 36 ends exactly on that
  // centre. It covers the iris's face-side half only, so the far iris slides
  // away from it: the run that side's iris would slide under is the strand
  // further out, on both sides alike.
  const onCentreStrands: [number, number][] = [
    [10, 20],
    [36, 45],
    [72, 89],
  ];
  const mirroredStrands = onCentreStrands.map(
    ([from, to]) => [CANVAS - 1 - to, CANVAS - 1 - from] as [number, number],
  );
  const mirrored = (s: IrisStrand): IrisStrand => ({
    y: s.y,
    irisOuter: -s.irisOuter,
    irisInner: -s.irisInner,
    runOuter: -s.runOuter,
    runFace: s.runFace === null ? null : -s.runFace,
  });

  it("measures past a strand that ends on the iris centre, and its exact mirror alike", async () => {
    const dir = tmpDir();
    const onCentre = await autoRigFromLayers({
      layers: (await writeStrandLayers(dir, onCentreStrands)).map((p) => ({
        path: p,
      })),
      outputPath: path.join(dir, "on-centre.iki"),
    });
    expect(onCentre.ok).toBe(true);
    if (!onCentre.ok) return;
    expect(onCentre.strandEdges).toEqual({
      left: {
        y: 10.5,
        irisOuter: -17,
        irisInner: -11,
        runOuter: -40,
        runFace: -29,
      },
      right: {
        y: 10.5,
        irisOuter: 17,
        irisInner: 11,
        runOuter: 40,
        runFace: 22,
      },
    });
    expect(onCentre.turn).toBeDefined();

    const mirrorDir = tmpDir();
    const mirror = await autoRigFromLayers({
      layers: (await writeStrandLayers(mirrorDir, mirroredStrands)).map(
        (p) => ({ path: p }),
      ),
      outputPath: path.join(mirrorDir, "mirror.iki"),
    });
    expect(mirror.ok).toBe(true);
    if (!mirror.ok) return;
    expect(mirror.strandEdges).toEqual({
      left: mirrored(onCentre.strandEdges!.right!),
      right: mirrored(onCentre.strandEdges!.left!),
    });
    expect(mirror.turn).toBeDefined();
  });

  // The irises paint 6 px on their centre row (columns 33..38, 61..66), so a
  // run under 3 px there is hair detail, not a strand.

  it("skips a wisp narrower than half the iris between the iris and its strand", async () => {
    const dir = tmpDir();
    // 2 px wisps at 29..30 and 69..70, each between its iris and the 18 px
    // strand further out.
    const paths = await writeStrandLayers(dir, [
      [10, 27],
      [29, 30],
      [69, 70],
      [72, 89],
    ]);
    const result = await autoRigFromLayers({
      layers: paths.map((p) => ({ path: p })),
      outputPath: path.join(dir, "model.iki"),
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // The strands' own edges, as with no wisp at all: 10..27 is −40…−22.
    expect(result.strandEdges).toEqual({
      left: {
        y: 10.5,
        irisOuter: -17,
        irisInner: -11,
        runOuter: -40,
        runFace: -22,
      },
      right: {
        y: 10.5,
        irisOuter: 17,
        irisInner: 11,
        runOuter: 40,
        runFace: 22,
      },
    });
    expect(result.turn).toBeDefined();
  });

  // The −x side's centre pixel (column 35) is under a 2 px wisp at 34..35,
  // with an 18 px strand at 10..27 further out; the +x side's centre (64) is
  // under a 28 px strand at 62..89 that clears on the face side.
  const wispOnCentreStrands: [number, number][] = [
    [10, 27],
    [34, 35],
    [62, 89],
  ];

  it("counts an iris centre under a thin wisp as clear and takes the strand further out, and its exact mirror alike", async () => {
    const dir = tmpDir();
    const onWisp = await autoRigFromLayers({
      layers: (await writeStrandLayers(dir, wispOnCentreStrands)).map((p) => ({
        path: p,
      })),
      outputPath: path.join(dir, "on-wisp.iki"),
    });
    expect(onWisp.ok).toBe(true);
    if (!onWisp.ok) return;
    // −x: the strand at 10..27 is −40…−22. +x: the covering strand clears at
    // column 61, so its face-side end is 62 − 50 = 12.
    expect(onWisp.strandEdges).toEqual({
      left: {
        y: 10.5,
        irisOuter: -17,
        irisInner: -11,
        runOuter: -40,
        runFace: -22,
      },
      right: {
        y: 10.5,
        irisOuter: 17,
        irisInner: 11,
        runOuter: 40,
        runFace: 12,
      },
    });
    expect(onWisp.turn).toBeDefined();

    const mirrorDir = tmpDir();
    const mirror = await autoRigFromLayers({
      layers: (
        await writeStrandLayers(
          mirrorDir,
          wispOnCentreStrands.map(
            ([from, to]) =>
              [CANVAS - 1 - to, CANVAS - 1 - from] as [number, number],
          ),
        )
      ).map((p) => ({ path: p })),
      outputPath: path.join(mirrorDir, "mirror.iki"),
    });
    expect(mirror.ok).toBe(true);
    if (!mirror.ok) return;
    expect(mirror.strandEdges).toEqual({
      left: mirrored(onWisp.strandEdges!.right!),
      right: mirrored(onWisp.strandEdges!.left!),
    });
    expect(mirror.turn).toBeDefined();
  });

  it("keeps a run exactly half the iris wide as a strand, and skips one a pixel narrower", async () => {
    const dir = tmpDir();
    // −x: a 3 px run at 24..26 inward of an 11 px strand at 10..20. +x: a 2 px
    // run at 73..74 inward of an 11 px strand at 79..89.
    const paths = await writeStrandLayers(dir, [
      [10, 20],
      [24, 26],
      [73, 74],
      [79, 89],
    ]);
    const result = await autoRigFromLayers({
      layers: paths.map((p) => ({ path: p })),
      outputPath: path.join(dir, "model.iki"),
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.strandEdges).toEqual({
      // The 3 px run itself: 24..26 is −26…−23.
      left: {
        y: 10.5,
        irisOuter: -17,
        irisInner: -11,
        runOuter: -26,
        runFace: -23,
      },
      // Past the 2 px run, to the strand at 79..89: 29…40.
      right: {
        y: 10.5,
        irisOuter: 17,
        irisInner: 11,
        runOuter: 40,
        runFace: 29,
      },
    });
  });

  it("measures no side whose row holds only runs narrower than half the iris", async () => {
    const dir = tmpDir();
    // −x: 2 px runs at 20..21 and 28..29, nothing wider. +x: the 18 px
    // strand at 72..89.
    const paths = await writeStrandLayers(dir, [
      [20, 21],
      [28, 29],
      [72, 89],
    ]);
    const result = await autoRigFromLayers({
      layers: paths.map((p) => ({ path: p })),
      outputPath: path.join(dir, "model.iki"),
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.strandEdges).toEqual({
      right: {
        y: 10.5,
        irisOuter: 17,
        irisInner: 11,
        runOuter: 40,
        runFace: 22,
      },
    });
    expect(result.turn).toBeDefined();
  });

  it("a layer set with no nose still rigs with that strand: its edges are validated, and no turn reads them", async () => {
    const dir = tmpDir();
    const result = await autoRigFromLayers({
      layers: (await writeStrandLayers(dir, onCentreStrands, false)).map(
        (p) => ({ path: p }),
      ),
      outputPath: path.join(dir, "model.iki"),
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.strandEdges?.left?.runOuter).toBe(-40);
    expect(result.turn).toBeUndefined();
  });

  it("measures no strand on a layer set without irises", async () => {
    const dir = tmpDir();
    const result = await autoRigFromLayers({
      layers: (await writeTurnLayers(dir)).map((p) => ({ path: p })),
      outputPath: path.join(dir, "model.iki"),
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.strandEdges).toBeUndefined();
  });

  it("returns { ok:false } for a non-finite turn target, naming the field", async () => {
    const dir = tmpDir();
    const paths = await writeTurnLayers(dir);

    const result = await autoRigFromLayers({
      layers: paths.map((p) => ({ path: p })),
      outputPath: path.join(dir, "model.iki"),
      turnTargets: { farEyeRatio: Number.NaN },
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/turnTargets\.farEyeRatio/);
  });
});
