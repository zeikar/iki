/**
 * `auto_rig_from_layers`'s `eyeSets` on small script-drawn layers: the parts
 * and the expression they bring, the atlas page their crops go on, the report,
 * the refusals, and that the rigged model is one the render and probe tools
 * take.
 */

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { parseIkiModel, type IkiModel } from "@ikijs/format";
import {
  autoRigFromLayers,
  type AutoRigEyeSetInput,
  type AutoRigResult,
} from "../src/tools";
import { planRenders } from "../src/render-poses";
import { probeRig } from "../src/probe";

const CANVAS = 100;

type Rect = { x: number; y: number; w: number; h: number };
type Ok = Extract<AutoRigResult, { ok: true }>;

const createdDirs: string[] = [];
/** Output must resolve UNDER cwd; node_modules is gitignored. */
function tmpDir(): string {
  const d = fs.mkdtempSync(
    path.join(process.cwd(), "node_modules", ".iki-mcp-eye-sets-"),
  );
  createdDirs.push(d);
  return d;
}
afterAll(() => {
  for (const d of createdDirs) fs.rmSync(d, { recursive: true, force: true });
});

async function writeLayer(
  dir: string,
  name: string,
  rect: Rect | undefined,
  size = CANVAS,
  color = { r: 200, g: 120, b: 60 },
): Promise<string> {
  const filePath = path.join(dir, name);
  const base = sharp({
    create: {
      width: size,
      height: size,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  });
  if (rect === undefined) {
    await base.png().toFile(filePath);
    return filePath;
  }
  const overlay = await sharp({
    create: {
      width: rect.w,
      height: rect.h,
      channels: 4,
      background: { ...color, alpha: 1 },
    },
  })
    .png()
    .toBuffer();
  await base
    .composite([{ input: overlay, left: rect.x, top: rect.y }])
    .png()
    .toFile(filePath);
  return filePath;
}

/** The role set with the nose and bangs, so the head is measured and a turn
 *  is solved. */
async function writeRoles(dir: string): Promise<{ path: string }[]> {
  const files = [
    ["face.png", { x: 20, y: 20, w: 60, h: 60 }],
    ["eye_L.png", { x: 30, y: 35, w: 12, h: 8 }],
    ["eye_R.png", { x: 58, y: 35, w: 12, h: 8 }],
    ["mouth.png", { x: 42, y: 60, w: 16, h: 8 }],
    ["nose.png", { x: 46, y: 44, w: 8, h: 8 }],
    ["hair_front.png", { x: 10, y: 25, w: 80, h: 31 }],
  ] as const;
  return Promise.all(
    files.map(async ([name, rect]) => ({
      path: await writeLayer(dir, name, rect),
    })),
  );
}

// Each set's eyes are larger than the picture's, as a drawn eye is.
const EYE_L: Rect = { x: 28, y: 33, w: 16, h: 12 };
const EYE_R: Rect = { x: 56, y: 33, w: 16, h: 12 };
const COVER_L: Rect = { x: 26, y: 31, w: 20, h: 16 };
const COVER_R: Rect = { x: 54, y: 31, w: 20, h: 16 };

async function setEntry(
  dir: string,
  expression: string,
  withCovers = true,
): Promise<AutoRigEyeSetInput> {
  const draw = (name: string, rect: Rect) =>
    writeLayer(dir, `${expression}_${name}.png`, rect, CANVAS, {
      r: 30,
      g: 30,
      b: 60,
    });
  return {
    expression,
    eyes: {
      L: await draw("eyes_L", EYE_L),
      R: await draw("eyes_R", EYE_R),
    },
    ...(withCovers
      ? {
          covers: {
            L: await draw("cover_L", COVER_L),
            R: await draw("cover_R", COVER_R),
          },
        }
      : {}),
  };
}

function readModel(file: string): IkiModel {
  return parseIkiModel(JSON.parse(fs.readFileSync(file, "utf8")));
}

async function rig(
  dir: string,
  name: string,
  input: Partial<Parameters<typeof autoRigFromLayers>[0]>,
  layers: { path: string }[],
): Promise<Ok> {
  const r = await autoRigFromLayers({
    layers,
    outputPath: path.join(dir, name),
    ...input,
  });
  if (!r.ok) throw new Error(`expected ok, got: ${r.error}`);
  return r;
}

describe("auto_rig_from_layers eyeSets", () => {
  let dir: string;
  let layers: { path: string }[];
  let squeeze: AutoRigEyeSetInput;
  let surprised: AutoRigEyeSetInput;
  let roles: Ok;
  let withSets: Ok;

  beforeAll(async () => {
    dir = tmpDir();
    layers = await writeRoles(dir);
    squeeze = await setEntry(dir, "squeeze");
    surprised = await setEntry(dir, "surprised", false);
    roles = await rig(dir, "none.iki", {}, layers);
    withSets = await rig(
      dir,
      "sets.iki",
      { eyeSets: [squeeze, surprised] },
      layers,
    );
  });

  it("writes the same file for no eyeSets and for []", async () => {
    const empty = await rig(dir, "empty.iki", { eyeSets: [] }, layers);
    expect(fs.readFileSync(path.join(dir, "empty.iki"), "utf8")).toBe(
      fs.readFileSync(path.join(dir, "none.iki"), "utf8"),
    );
    expect(roles.eyeSets).toBeUndefined();
    expect(empty.eyeSets).toEqual([]);
    expect(empty.folds).toEqual(roles.folds);
  });

  it("puts the parts, the parameter and the squeeze expression in the model", () => {
    const model = readModel(path.join(dir, "sets.iki"));
    const ids = model.parts.map((p) => p.id);
    for (const id of [
      "eyes_squeeze_L",
      "eyes_squeeze_R",
      "eyes_squeeze_cover_L",
      "eyes_squeeze_cover_R",
      "eyes_surprised_L",
      "eyes_surprised_R",
    ]) {
      expect(ids).toContain(id);
    }
    // A set with no covers brings none.
    expect(ids).not.toContain("eyes_surprised_cover_L");
    const param = model.parameters.find((p) => p.id === "ParamEyeSetSqueeze")!;
    expect(param).toMatchObject({ min: 0, max: 1, default: 0 });
    expect(model.expressions?.map((e) => e.id)).toContain("squeeze");
    expect(model.parts.map((p) => p.order)).toEqual(
      model.parts.map((_, i) => i),
    );
    // None without a set.
    const bare = readModel(path.join(dir, "none.iki"));
    expect(bare.expressions?.map((e) => e.id)).not.toContain("squeeze");
  });

  it("puts the set's crops on the lossless page under quantizeColors", async () => {
    const q = await rig(
      dir,
      "q-sets.iki",
      { quantizeColors: 256, eyeSets: [squeeze] },
      layers,
    );
    expect(q.ok).toBe(true);
    const model = readModel(path.join(dir, "q-sets.iki"));
    const bare = await rig(dir, "q-none.iki", { quantizeColors: 256 }, layers);
    expect(bare.ok).toBe(true);
    const before = readModel(path.join(dir, "q-none.iki"));
    // The nose's page is the lossless one, and the set shares it.
    expect(model.textures).toHaveLength(2);
    const page = (id: string) =>
      model.parts.find((p) => p.id === id)!.texture!.index;
    expect(page("nose")).toBe(1);
    for (const id of [
      "eyes_squeeze_L",
      "eyes_squeeze_R",
      "eyes_squeeze_cover_L",
      "eyes_squeeze_cover_R",
    ]) {
      expect(page(id)).toBe(1);
    }
    // Page 0 holds what it did without the set.
    expect(model.textures![0].source).toBe(before.textures![0].source);
    expect(page("face")).toBe(0);
  });

  it("puts them on page 0 without quantizeColors", () => {
    const model = readModel(path.join(dir, "sets.iki"));
    expect(model.textures).toHaveLength(1);
    for (const id of ["eyes_squeeze_L", "eyes_surprised_R", "face"]) {
      expect(model.parts.find((p) => p.id === id)!.texture!.index).toBe(0);
    }
    // Each part samples a rect of its own crop's size.
    const part = model.parts.find((p) => p.id === "eyes_squeeze_L")!;
    expect(part.texture!.uv).toBeDefined();
  });

  it("reports each set's parts, boxes and lattice growth", () => {
    // The layers' alpha boxes, which the tool grows by 1 px on each side.
    const padded = (r: Rect) => ({
      x: r.x - 1,
      y: r.y - 1,
      w: r.w + 2,
      h: r.h + 2,
    });
    expect(withSets.eyeSets).toHaveLength(2);
    const [sq, su] = withSets.eyeSets!;
    expect(sq).toMatchObject({
      expression: "squeeze",
      parameter: "ParamEyeSetSqueeze",
      parts: [
        "eyes_squeeze_L",
        "eyes_squeeze_R",
        "eyes_squeeze_cover_L",
        "eyes_squeeze_cover_R",
      ],
      eyes: { L: padded(EYE_L), R: padded(EYE_R) },
      covers: { L: padded(COVER_L), R: padded(COVER_R) },
    });
    expect(su).toMatchObject({
      expression: "surprised",
      parts: ["eyes_surprised_L", "eyes_surprised_R"],
    });
    expect(su.covers).toBeUndefined();
    for (const side of ["L", "R"] as const) {
      expect(Object.keys(sq.grown[side]).sort()).toEqual([
        "down",
        "left",
        "right",
        "up",
      ]);
    }
  });

  it("leaves the head's measures as the roles alone give them", () => {
    expect(withSets.headHalfWidth).toBe(roles.headHalfWidth);
    expect(withSets.headEdges).toEqual(roles.headEdges);
    expect(withSets.turn).toEqual(roles.turn);
  });

  describe("the rigged model in the render and probe tools", () => {
    it("is accepted by renderPoses' plan with the set parameter at 1", () => {
      const model = readModel(path.join(dir, "sets.iki"));
      const plan = planRenders(model, [
        { name: "squeeze", values: { ParamEyeSetSqueeze: 1 } },
      ]);
      expect(plan.poses.map((p) => [p.name, p.values])).toEqual([
        ["squeeze", { ParamEyeSetSqueeze: 1 }],
      ]);
    });

    it("lands a set part's points in a probe", async () => {
      const r = await probeRig({
        modelPath: path.join(dir, "sets.iki"),
        queries: [
          {
            op: "land",
            part: "eyes_squeeze_L",
            points: [[36, 39]],
            pose: { ParamEyeSetSqueeze: 1, ParamAngleX: 20 },
          },
        ],
      });
      expect(r.ok).toBe(true);
      if (r.ok && "results" in r) {
        const res = r.results[0];
        expect(res.op).toBe("land");
        if (res.op === "land") expect(res.points[0]).not.toBeNull();
      }
    });
  });

  describe("refusals write nothing", () => {
    async function refused(eyeSets: unknown, expected: RegExp): Promise<void> {
      const out = path.join(dir, "refused.iki");
      const r = await autoRigFromLayers({
        layers,
        outputPath: out,
        eyeSets: eyeSets as AutoRigEyeSetInput[],
      });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toMatch(expected);
      expect(fs.existsSync(out)).toBe(false);
    }

    it("a layer of another size", async () => {
      const small = await writeLayer(
        dir,
        "small.png",
        { x: 5, y: 5, w: 10, h: 10 },
        50,
      );
      await refused(
        [{ ...squeeze, eyes: { ...squeeze.eyes, R: small } }],
        /^eyeSets\[0\]\.eyes\.R size 50x50 differs from canvas 100x100/,
      );
    });

    it("an empty layer", async () => {
      const empty = await writeLayer(dir, "empty.png", undefined);
      await refused(
        [{ ...squeeze, covers: { ...squeeze.covers!, L: empty } }],
        /^eyeSets\[0\]\.covers\.L .*empty/,
      );
    });

    it("a path that does not exist", async () => {
      await refused(
        [
          surprised,
          {
            ...squeeze,
            eyes: { ...squeeze.eyes, L: path.join(dir, "no.png") },
          },
        ],
        /^eyeSets\[1\]\.eyes\.L file not found: /,
      );
    });

    it("an expression the model does not have", async () => {
      await refused(
        [{ ...squeeze, expression: "shy" }],
        /^eyeSets\[0\]\.expression "shy" is not an expression of this model \(it has /,
      );
    });

    it("an expression given twice", async () => {
      await refused(
        [squeeze, squeeze],
        /^eyeSets\[1\]\.expression "squeeze" repeats/,
      );
    });

    it("a swapped pair of eyes", async () => {
      await refused(
        [{ ...squeeze, eyes: { L: squeeze.eyes.R, R: squeeze.eyes.L } }],
        /^eyeSets\[0\]\.eyes\.L\.bbox .* does not overlap the eye_L layer's box/,
      );
    });

    it("covers on one side only", async () => {
      await refused(
        [{ ...squeeze, covers: { L: squeeze.covers!.L } }],
        /^eyeSets\[0\]\.covers\.R is missing/,
      );
    });

    it("a key the entry does not have", async () => {
      await refused([{ ...squeeze, expresion: "squeeze" }], /^eyeSets\[0\]/);
    });

    it("a field of the wrong shape", async () => {
      await refused("squeeze", /^eyeSets must be an array/);
      await refused(["squeeze"], /^eyeSets\[0\] must be a plain object/);
      await refused(
        [{ ...squeeze, eyes: [squeeze.eyes.L] }],
        /^eyeSets\[0\]\.eyes must be a plain object/,
      );
    });
  });
});
