/**
 * `faceFeatures`: what the written files are made of, the refusals and the
 * pixel budget shared with the decomposition. See
 * illustration-cut.face-features.test.ts.
 */

import {
  afterAll,
  beforeAll,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from "vitest";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { readLayerOnCanvas } from "../src/illustration";
import { cutLayersFromIllustration } from "../src/illustration-cut";
import { warpDrawing } from "../src/merge-generated";
import { ALPHA_BBOX_THRESHOLD } from "@ikijs/editor";
import {
  characterLandmarks,
  writeFaceFeatures,
  type FaceFeaturesOptions,
} from "./helpers/illustration-character";
import {
  check,
  CUT_HOOK_TIMEOUT,
  outDir,
  type Ok,
  picture,
  removeCutDirs,
  tmpDir,
  W,
} from "./helpers/illustration-cut";
import { colours } from "./helpers/illustration-cut-decomposition";
import {
  type Written,
  cutWith,
  cutOk,
  rawOf,
} from "./helpers/illustration-cut-face-features";

afterAll(removeCutDirs);
vi.setConfig({ testTimeout: CUT_HOOK_TIMEOUT });

describe("what the written files are made of", () => {
  const answers: [string, FaceFeaturesOptions, boolean, boolean][] = [
    ["the plain answer", {}, false, false],
    ["the plain answer with the lash corner", {}, true, false],
    ["no crease drawn", { noCreases: true }, false, false],
    ["the creases 6 px low", { creasesDy: 6 }, false, false],
    ["whites lighter than the picture's", {}, false, true],
    ["the stack 4 px off", { offset: [4, 0] }, true, false],
  ];
  let file: string;
  let grey: string;
  beforeAll(async () => {
    file = await picture(colours);
    grey = await picture(colours, {
      eyes: { L: "greyWhite", R: "greyWhite" },
    });
  });

  /** The layer's pixels over the paint floor on the canvas as registered, by
   *  side: the set a written file is to hold. */
  async function painted(
    r: Ok,
    ff: Written,
    part: string,
  ): Promise<Record<"L" | "R", Set<number>>> {
    const { crop } = ff.input;
    const entry = ff.input.layers.find((l) => l.part === part)!;
    const read = await readLayerOnCanvas(entry.path, {
      width: crop.w,
      height: crop.h,
    });
    let rgba = Buffer.alloc(W * W * 4);
    for (let y = 0; y < crop.h; y++) {
      read.copy(
        rgba,
        ((crop.y + y) * W + crop.x) * 4,
        y * crop.w * 4,
        (y + 1) * crop.w * 4,
      );
    }
    const { scale, dx, dy } = r.faceFeatures!.registration!;
    if (!(scale === 1 && dx === 0 && dy === 0)) {
      rgba = warpDrawing(
        { width: W, height: W, rgba },
        { width: W, height: W },
        { scale, dx, dy },
      ).rgba;
    }
    // Midway between the landmarks' eye boxes.
    const column = Math.floor((508 + 592) / 2);
    const out = { L: new Set<number>(), R: new Set<number>() };
    for (let i = 0; i < W * W; i++) {
      if (rgba[i * 4 + 3] < ALPHA_BBOX_THRESHOLD) continue;
      const x = i % W;
      if (x !== column) out[x < column ? "R" : "L"].add(i);
    }
    return out;
  }

  const paintOf = async (r: Ok, role: string) => {
    const data = await rawOf(r, role);
    const out = new Set<number>();
    for (let i = 0; i < W * W; i++) if (data[i * 4 + 3] > 0) out.add(i);
    return out;
  };
  const same = (a: Set<number>, b: Set<number>, what: string) => {
    expect(
      [...a].filter((i) => !b.has(i)).length,
      `${what}: in the file, not the layer`,
    ).toBe(0);
    expect(
      [...b].filter((i) => !a.has(i)).length,
      `${what}: in the layer, not the file`,
    ).toBe(0);
  };

  it.each(answers)(
    "holds, for %s, the layers' paint over the floor and none else",
    async (_name, options, corner, greyPicture) => {
      const ff = await writeFaceFeatures(tmpDir(), colours, options);
      const r = await cutOk(
        greyPicture ? grey : file,
        corner ? { ...ff.input, lashCorner: ff.lashCorner } : ff.input,
      );
      expect(r.faceFeatures!.used).toBe(true);
      const whites = await painted(r, ff, "whites");
      const irises = await painted(r, ff, "irises");
      const upper = await painted(r, ff, "lashes_upper");
      const lower = await painted(r, ff, "lashes_lower");
      const brows = await painted(r, ff, "brows");
      for (const side of ["L", "R"] as const) {
        same(await paintOf(r, `eye_${side}`), whites[side], `eye_${side}`);
        same(await paintOf(r, `iris_${side}`), irises[side], `iris_${side}`);
        same(await paintOf(r, `brow_${side}`), brows[side], `brow_${side}`);
        if (corner) {
          // The box moves paint from the upper file to the lower one.
          const lashes = new Set([...upper[side], ...lower[side]]);
          const written = new Set([
            ...(await paintOf(r, `lash_${side}`)),
            ...(await paintOf(r, `lash_lower_${side}`)),
          ]);
          same(written, lashes, `lash_${side} with lash_lower_${side}`);
        } else {
          same(await paintOf(r, `lash_${side}`), upper[side], `lash_${side}`);
          same(
            await paintOf(r, `lash_lower_${side}`),
            lower[side],
            `lash_lower_${side}`,
          );
        }
      }
    },
  );
});

describe("a malformed faceFeatures", () => {
  let file: string;
  let ff: Written;
  beforeAll(async () => {
    file = await picture(colours);
    ff = await writeFaceFeatures(tmpDir(), colours);
  });

  const refused = async (faceFeatures: unknown, pattern: RegExp) => {
    const dir = outDir();
    const r = await cutLayersFromIllustration({
      imagePath: file,
      landmarks: characterLandmarks(),
      outputDir: dir,
      faceFeatures,
    });
    expect(r.ok).toBe(false);
    expect(r.ok === false && r.error).toMatch(pattern);
    expect(fs.readdirSync(dir)).toEqual([]);
  };

  it("refuses a bad entry, naming its path, and writes nothing", async () => {
    await refused(
      { ...ff.input, layers: [{ path: ff.input.layers[0].path }] },
      /^faceFeatures\.layers\[0\]/,
    );
  });

  it("refuses a bad lashCorner box and an unknown part in accept", async () => {
    await refused(
      { ...ff.input, lashCorner: { L: [700, 418, 690, 432] } },
      /^faceFeatures\.lashCorner\.L/,
    );
    await refused(
      { ...ff.input, accept: ["lids"] },
      /^faceFeatures\.accept\[0\]/,
    );
  });

  it("refuses the request's opaque layer 0 passed as a part", async () => {
    const layers = ff.input.layers.map((l) =>
      l.part === "brows" ? { ...l, path: ff.layer0 } : l,
    );
    await refused(
      { ...ff.input, layers },
      /^faceFeatures\.layers\[5\]\.path: the layer has no clear pixel/,
    );
  });

  it("still ends the cut not passed when seeds fails", async () => {
    const lm = characterLandmarks();
    lm.skinSeeds.push([550, 230]);
    const r = await cutWith(file, ff.input, undefined, lm);
    if (!r.ok) throw new Error(r.error);
    expect(check(r, "seeds").pass).toBe(false);
    expect(r.passed).toBe(false);
    expect(r.faceFeatures).toBeDefined();
  });
});

describe("the pixel budget shared with the decomposition", () => {
  it("refuses layers that cross the total only together, writing nothing", async () => {
    const dir = tmpDir();
    const side = 1024;
    // Eleven layers of the real budget's size no longer pass it: the same crossing,
    // on a budget of 8 of these.
    const total = 8 * side * side;
    vi.resetModules();
    vi.doMock("../src/limits", async (original) => ({
      ...(await original<typeof import("../src/limits")>()),
      MAX_TOTAL_PIXELS: total,
    }));
    onTestFinished(() => {
      vi.doUnmock("../src/limits");
      vi.resetModules();
    });
    const { cutLayersFromIllustration } =
      await import("../src/illustration-cut");
    const big = async (name: string) => {
      const file = path.join(dir, `${name}.png`);
      await sharp({
        create: {
          width: side,
          height: side,
          channels: 4,
          background: { r: 0, g: 0, b: 0, alpha: 0 },
        },
      })
        .composite([
          {
            input: await sharp({
              create: {
                width: 8,
                height: 8,
                channels: 4,
                background: { r: 9, g: 9, b: 9, alpha: 1 },
              },
            })
              .png()
              .toBuffer(),
            left: 100,
            top: 100,
          },
        ])
        .png({ compressionLevel: 1 })
        .toFile(file);
      return file;
    };
    const roles = ["hair_back", "body", "face", "hair_front"] as const;
    const decomposition = {
      layers: [
        ...(await Promise.all(
          roles.map(async (role) => ({ path: await big(role), role })),
        )),
        { path: await big("tails"), parts: ["tail_R", "tail_L"] },
      ],
    };
    const faceFeatures = {
      crop: { x: 400, y: 340, w: 300, h: 300 },
      layers: await Promise.all(
        (
          [
            "creases",
            "whites",
            "irises",
            "lashes_lower",
            "lashes_upper",
            "brows",
          ] as const
        ).map(async (part) => ({ path: await big(`face_${part}`), part })),
      ),
    };
    // 5 + 6 layers: each input is under the total, the two over it.
    const file = await picture(colours);
    const out = outDir();
    const r = await cutLayersFromIllustration({
      imagePath: file,
      landmarks: characterLandmarks(),
      outputDir: out,
      decomposition,
      faceFeatures,
    });
    expect(r).toEqual({
      ok: false,
      error: `faceFeatures: total decoded pixels exceed ${total}`,
    });
    expect(fs.readdirSync(out)).toEqual([]);
  }, 120_000);
});
