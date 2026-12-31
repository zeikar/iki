/**
 * The decomposition's input check, the layers' read onto the picture's canvas
 * and their registration to the picture (`illustration-decomposition.ts`), on
 * small synthetic layers: no model, no network.
 */

import { afterAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import {
  assignOwners,
  composeLayer,
  coverageCheck,
  readDecomposition,
  registerDecomposition,
  registrationCheck,
  splitArms,
  splitByPiece,
  splitEars,
  splitOutParts,
  validateDecomposition,
  type CheckedDecomposition,
  type CheckedEntry,
  type DecompositionLayer,
} from "../src/illustration-decomposition";
import type { IllustrationLandmarks } from "../src/illustration-landmarks";
import { MAX_TOTAL_PIXELS } from "../src/limits";

const createdDirs: string[] = [];
function tmpDir(): string {
  const d = fs.mkdtempSync(
    path.join(process.cwd(), "node_modules", ".iki-mcp-decomposition-"),
  );
  createdDirs.push(d);
  return d;
}
afterAll(() => {
  for (const d of createdDirs) fs.rmSync(d, { recursive: true, force: true });
});

type Parts = Pick<IllustrationLandmarks, "customParts" | "arms">;
const landmarks = (...cuts: { id: string; over?: "body" }[]): Parts => ({
  customParts: cuts.map((c) => ({
    id: c.id,
    tie: [0, 0],
    polygon: [],
    ...(c.over ? { over: c.over } : {}),
  })),
});
const ROLES = ["hair_back", "body", "face", "hair_front"] as const;
const SHOULDERS = {
  arms: {
    L: { shoulder: [700, 600] as [number, number] },
    R: { shoulder: [400, 600] as [number, number] },
  },
};
const fourRoles = () => ROLES.map((role) => ({ path: `${role}.png`, role }));

function refusal(input: unknown, parts: Parts = landmarks()): string {
  try {
    validateDecomposition(input, parts);
  } catch (e) {
    return (e as Error).message;
  }
  throw new Error("expected a refusal");
}

describe("validateDecomposition", () => {
  it("accepts the four roles and returns each parts entry's draw position", () => {
    const checked = validateDecomposition(
      {
        layers: [
          ...fourRoles(),
          { path: "tails.png", parts: ["tail_L", "tail_R"] },
          { path: "scarf.png", parts: ["scarf"] },
        ],
      },
      landmarks(
        { id: "tail_L" },
        { id: "tail_R" },
        { id: "scarf", over: "body" },
      ),
    );
    expect(checked.layers.slice(4)).toEqual([
      { path: "tails.png", parts: ["tail_L", "tail_R"], over: false },
      { path: "scarf.png", parts: ["scarf"], over: true },
    ]);
  });

  it("refuses a key it does not know, at the top and in an entry", () => {
    expect(refusal({ layers: fourRoles(), layer: [] })).toBe(
      "decomposition.layer is not one of layers",
    );
    const layers = fourRoles();
    (layers[1] as Record<string, unknown>).over = "body";
    expect(refusal({ layers })).toBe(
      "decomposition.layers[1].over is not one of path, role, parts",
    );
  });

  it("refuses an input that is no layers list", () => {
    expect(refusal(undefined)).toMatch(/^decomposition must be an object/);
    expect(refusal([])).toMatch(/^decomposition must be an object/);
    expect(refusal({})).toMatch(/^decomposition\.layers must be a non-empty/);
    expect(refusal({ layers: [] })).toMatch(/^decomposition\.layers must be/);
    expect(refusal({ layers: "x" })).toMatch(/^decomposition\.layers must be/);
  });

  it("refuses more entries than four roles, the arms, the ears and the custom parts' limit", () => {
    const layers = Array.from({ length: 23 }, (_, i) => ({
      path: `${i}.png`,
      role: "body",
    }));
    expect(refusal({ layers })).toBe(
      "decomposition.layers has 23 entries, over the 22 one picture may hold",
    );
  });

  it("refuses an entry with neither or both of role and parts", () => {
    expect(refusal({ layers: [{ path: "a.png" }] })).toMatch(
      /^decomposition\.layers\[0\] must have exactly one of role and parts/,
    );
    expect(
      refusal(
        { layers: [{ path: "a.png", role: "body", parts: ["t"] }] },
        landmarks({ id: "t" }),
      ),
    ).toMatch(/^decomposition\.layers\[0\] must have exactly one/);
  });

  it("refuses an entry that is not an object or has no path", () => {
    expect(refusal({ layers: [3] })).toMatch(
      /^decomposition\.layers\[0\] must be an object/,
    );
    expect(refusal({ layers: [{ role: "body" }] })).toMatch(
      /^decomposition\.layers\[0\]\.path must be a non-empty string/,
    );
  });

  it("refuses an unknown role", () => {
    expect(refusal({ layers: [{ path: "a.png", role: "hat" }] })).toMatch(
      /^decomposition\.layers\[0\]\.role must be one of hair_back, body, face, hair_front, or the optional arms or ears, got "hat"/,
    );
  });

  it("refuses a role named twice", () => {
    const layers = [...fourRoles(), { path: "again.png", role: "face" }];
    expect(refusal({ layers })).toMatch(
      /^decomposition\.layers\[4\]\.role face is named twice/,
    );
  });

  it("refuses a missing role", () => {
    expect(refusal({ layers: fourRoles().slice(1) })).toMatch(
      /^decomposition\.layers has no entry with role hair_back/,
    );
  });

  it("refuses empty parts, an unknown id and an id named twice", () => {
    const lm = landmarks({ id: "tail_L" }, { id: "tail_R" });
    const withParts = (parts: unknown[]) => ({
      layers: [...fourRoles(), { path: "t.png", parts }],
    });
    expect(refusal(withParts([]), lm)).toMatch(
      /^decomposition\.layers\[4\]\.parts must be a non-empty list/,
    );
    expect(refusal(withParts(["ponytail"]), lm)).toMatch(
      /^decomposition\.layers\[4\]\.parts\[0\] "ponytail" is no landmarks\.customParts id/,
    );
    expect(refusal(withParts(["tail_L", "tail_L"]), lm)).toMatch(
      /^decomposition\.layers\[4\]\.parts\[1\] tail_L is named twice/,
    );
    expect(
      refusal(
        {
          layers: [
            ...fourRoles(),
            { path: "t.png", parts: ["tail_L"] },
            { path: "u.png", parts: ["tail_L"] },
          ],
        },
        lm,
      ),
    ).toMatch(/^decomposition\.layers\[5\]\.parts\[0\] tail_L is named twice/);
  });

  it("refuses parts of one entry that differ in draw position", () => {
    expect(
      refusal(
        { layers: [...fourRoles(), { path: "t.png", parts: ["a", "b"] }] },
        landmarks({ id: "a" }, { id: "b", over: "body" }),
      ),
    ).toMatch(/^decomposition\.layers\[4\]\.parts mix parts cut over the body/);
  });

  it("refuses a part cut over the body that no entry names", () => {
    expect(
      refusal(
        { layers: fourRoles() },
        landmarks({ id: "scarf", over: "body" }),
      ),
    ).toMatch(/^decomposition\.layers: scarf is cut over the body/);
  });

  it("refuses one path given twice", () => {
    const layers = fourRoles();
    layers[2] = { path: "./body.png", role: "face" };
    expect(refusal({ layers })).toMatch(
      /^decomposition\.layers\[2\]\.path names a file an earlier entry names/,
    );
  });
});

describe("validateDecomposition with an arms layer", () => {
  const ARMED: Parts = { ...landmarks(), ...SHOULDERS };
  const parts = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ id: `p${i}` }));

  it("accepts an optional arms entry, the plain role entry it is", () => {
    const layers = [...fourRoles(), { path: "arms.png", role: "arms" }];
    expect(validateDecomposition({ layers }, ARMED).layers).toEqual(layers);
    expect(
      validateDecomposition({ layers: fourRoles() }, ARMED).layers,
    ).toEqual(fourRoles());
  });

  it("takes the cap's one more entry: the four roles, the arms and sixteen parts", () => {
    const lm: Parts = { ...landmarks(...parts(16)), ...SHOULDERS };
    const layers = [
      ...fourRoles(),
      { path: "arms.png", role: "arms" },
      ...lm.customParts.map(({ id }) => ({ path: `${id}.png`, parts: [id] })),
    ];
    expect(validateDecomposition({ layers }, lm).layers).toHaveLength(21);
  });

  it("refuses it named twice", () => {
    const layers = [
      ...fourRoles(),
      { path: "arms.png", role: "arms" },
      { path: "again.png", role: "arms" },
    ];
    expect(refusal({ layers }, ARMED)).toMatch(
      /^decomposition\.layers\[5\]\.role arms is named twice/,
    );
  });

  it("refuses it without landmarks.arms, naming both shoulders", () => {
    const layers = [...fourRoles(), { path: "arms.png", role: "arms" }];
    const message = refusal({ layers });
    expect(message).toMatch(/^decomposition\.layers\[4\]\.role arms needs /);
    expect(message).toMatch(/landmarks\.arms\.L\.shoulder/);
    expect(message).toMatch(/landmarks\.arms\.R\.shoulder/);
  });

  it("refuses it with one shoulder only, naming the missing one", () => {
    const layers = [...fourRoles(), { path: "arms.png", role: "arms" }];
    for (const [given, missing] of [
      ["L", "R"],
      ["R", "L"],
    ] as const) {
      const lm: Parts = {
        ...landmarks(),
        arms: { [given]: ARMED.arms![given] },
      };
      const message = refusal({ layers }, lm);
      expect(message).toMatch(
        new RegExp(
          `^decomposition\\.layers\\[4\\]\\.role arms needs landmarks\\.arms\\.${missing}\\.shoulder:`,
        ),
      );
      expect(message).not.toMatch(
        new RegExp(`landmarks\\.arms\\.${given}\\.shoulder`),
      );
    }
  });

  it("accepts landmarks.arms with one side when no arms entry asks for it", () => {
    const lm: Parts = { ...landmarks(), arms: { L: ARMED.arms!.L } };
    expect(
      validateDecomposition({ layers: fourRoles() }, lm).layers,
    ).toHaveLength(4);
  });

  it("leaves every other refusal as it was, with landmarks.arms given", () => {
    expect(refusal({ layers: fourRoles().slice(1) }, ARMED)).toMatch(
      /^decomposition\.layers has no entry with role hair_back/,
    );
    expect(
      refusal({ layers: [{ path: "a.png", role: "hat" }] }, ARMED),
    ).toMatch(
      /^decomposition\.layers\[0\]\.role must be one of hair_back, body, face, hair_front, or the optional arms or ears, got "hat"/,
    );
  });

  it("is moved by landmarks.arms only when an arms entry is there", () => {
    expect(validateDecomposition({ layers: fourRoles() }, ARMED)).toEqual(
      validateDecomposition({ layers: fourRoles() }, landmarks()),
    );
  });
});

describe("validateDecomposition with an ears layer", () => {
  const ears = { path: "ears.png", role: "ears" };

  it("accepts an optional ears entry, with no landmark of its own, beside an arms entry too", () => {
    const layers = [...fourRoles(), ears];
    expect(validateDecomposition({ layers }, landmarks()).layers).toEqual(
      layers,
    );
    const both = [...layers, { path: "arms.png", role: "arms" }];
    expect(
      validateDecomposition({ layers: both }, { ...landmarks(), ...SHOULDERS })
        .layers,
    ).toEqual(both);
  });

  it("refuses it named twice", () => {
    expect(
      refusal({
        layers: [...fourRoles(), ears, { path: "again.png", role: "ears" }],
      }),
    ).toMatch(/^decomposition\.layers\[5\]\.role ears is named twice/);
  });
});

// A picture on a 1100 wide canvas, as the cut reads one.
const W = 1100;
const H = 1100;
const SIZE = { width: W, height: H };

/** Blocky luma texture, a different one per `seed`: what a registration is
 *  matched on. */
function texture(x: number, y: number, seed: number): number {
  let h =
    (Math.floor(x / 14) * 73856093) ^
    (Math.floor(y / 14) * 19349663) ^
    (seed * 83492791);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return 40 + ((h ^ (h >>> 16)) & 0xff) * 0.7;
}

const FIGURE = { x0: 300, y0: 200, x1: 800, y1: 900 };

/** The figure's rectangle painted `seed`'s texture, shifted by (sx, sy),
 *  restricted to columns [from, to) of the figure: the rest clear. */
function paint(
  seed: number,
  sx = 0,
  sy = 0,
  from = FIGURE.x0,
  to = FIGURE.x1,
): Buffer {
  const rgba = Buffer.alloc(W * H * 4);
  for (let y = FIGURE.y0; y < FIGURE.y1; y++) {
    for (let x = from; x < to; x++) {
      const px = x + sx;
      const py = y + sy;
      if (px < 0 || py < 0 || px >= W || py >= H) continue;
      const v = texture(x, y, seed);
      const i = (py * W + px) * 4;
      rgba[i] = v;
      rgba[i + 1] = v * 0.9;
      rgba[i + 2] = v * 0.8;
      rgba[i + 3] = 255;
    }
  }
  return rgba;
}

const figure = (): Uint8Array => {
  const m = new Uint8Array(W * H);
  for (let y = FIGURE.y0; y < FIGURE.y1; y++) {
    for (let x = FIGURE.x0; x < FIGURE.x1; x++) m[y * W + x] = 1;
  }
  return m;
};

/** The picture, split into the four roles by column. */
function stack(seed: number, sx = 0, sy = 0): DecompositionLayer[] {
  const cuts = [300, 425, 550, 675, 800];
  return ROLES.map((role, k) => ({
    entry: { path: `${role}.png`, role } as CheckedEntry,
    rgba: paint(seed, sx, sy, cuts[k], cuts[k + 1]),
  }));
}

const pictureOf = (seed: number) => ({ ...SIZE, rgba: paint(seed) });

describe("registerDecomposition", () => {
  it("finds a stack laid 4 px right of its picture and lays it back", () => {
    const { layers, registration } = registerDecomposition(
      stack(1, 4, 0),
      pictureOf(1),
      figure(),
    );
    expect(registration).toMatchObject({ scale: 1, dx: -4, dy: 0 });
    expect(registration.correlation).toBeGreaterThan(0.9);
    // Back where the picture has it, away from the layer's edges.
    const at = (x: number, y: number) => (y * W + x) * 4;
    const l = layers[1].rgba;
    expect(l[at(500, 500) + 3]).toBe(255);
    expect(
      Math.abs(l[at(500, 500)] - texture(500, 500, 1)),
    ).toBeLessThanOrEqual(8);
  });

  it("reads an unshifted stack as scale 1, shift (0, 0), bytes untouched", () => {
    const given = stack(1);
    const { layers, registration } = registerDecomposition(
      given,
      pictureOf(1),
      figure(),
    );
    expect(registration).toMatchObject({ scale: 1, dx: 0, dy: 0 });
    expect(layers[2].rgba).toBe(given[2].rgba);
  });

  it("refuses a stack that is not the picture's", () => {
    expect(() =>
      registerDecomposition(stack(2), pictureOf(1), figure()),
    ).toThrow(
      /^decomposition: the layers could not be registered to the picture/,
    );
  });
});

describe("readDecomposition", () => {
  const entryOf = (file: string): CheckedDecomposition => ({
    layers: [{ path: file, role: "body" }],
  });

  async function png(
    dir: string,
    name: string,
    width: number,
    height: number,
    paintBox: [number, number, number, number] | "all" | "none" = [2, 2, 8, 8],
  ): Promise<string> {
    const raw = Buffer.alloc(width * height * 4);
    if (paintBox !== "none") {
      const [x0, y0, x1, y1] =
        paintBox === "all" ? [0, 0, width, height] : paintBox;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++)
          raw.writeUInt32LE(0xff3080c0, (y * width + x) * 4);
      }
    }
    const file = path.join(dir, name);
    await sharp(raw, { raw: { width, height, channels: 4 } })
      .png()
      .toFile(file);
    return file;
  }

  const refused = async (input: CheckedDecomposition, canvas = SIZE) => {
    try {
      await readDecomposition(input, canvas);
    } catch (e) {
      return (e as Error).message;
    }
    throw new Error("expected a refusal");
  };

  it("refuses a missing file, naming the entry", async () => {
    const dir = tmpDir();
    expect(await refused(entryOf(path.join(dir, "gone.png")))).toMatch(
      /^decomposition\.layers\[0\]\.path: layer file not found/,
    );
  });

  it("refuses a format outside PNG, JPEG and WebP", async () => {
    const dir = tmpDir();
    const file = path.join(dir, "l.gif");
    await sharp({
      create: { width: 10, height: 10, channels: 3, background: "#fff" },
    })
      .gif()
      .toFile(file);
    expect(await refused(entryOf(file))).toMatch(
      /^decomposition\.layers\[0\]\.path: layer must be a PNG, JPEG or WebP, not gif/,
    );
  });

  it("refuses a file over MAX_INPUT_PIXELS", async () => {
    const dir = tmpDir();
    const file = await png(dir, "big.png", 4200, 4200, "none");
    expect(await refused(entryOf(file), { width: W, height: W })).toMatch(
      /^decomposition\.layers\[0\]\.path: layer is 4200x4200 = \d+ px, over the \d+ px limit/,
    );
  });

  it("refuses a layer whose aspect is not the picture's", async () => {
    const dir = tmpDir();
    const file = await png(dir, "wide.png", 120, 80);
    expect(await refused(entryOf(file))).toMatch(
      /^decomposition\.layers\[0\]\.path: the layer is 120x80 \(aspect 1\.500\), not the picture's 1100x1100/,
    );
  });

  it("takes a layer of the picture's aspect at another size, on its exact canvas", async () => {
    // The spike's second picture: 338x406, canvas heights 1322 and 1321.
    const dir = tmpDir();
    const file = await png(dir, "l.png", 1855, 2229, [200, 300, 900, 1200]);
    const [layer] = await readDecomposition(entryOf(file), {
      width: W,
      height: 1322,
    });
    expect(layer.rgba.length).toBe(W * 1322 * 4);
    expect(layer.rgba[(700 * W + 500) * 4 + 3]).toBe(255);
    expect(layer.rgba[3]).toBe(0);
  });

  describe("the web app's mark", () => {
    // Its measured place on a 2048 px layer: a 96 px star, 64 px off the edges.
    // On a 1024 px one a 48 px star is 96 px off them.
    async function starred(
      name: string,
      {
        size = 2048,
        centre = 1936,
        half = 48,
        paint = [300, 300, 900, 900],
        haze = 0,
      },
    ) {
      const raw = Buffer.alloc(size * size * 4);
      const [x0, y0, x1, y1] = paint;
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const dx = Math.abs(x + 0.5 - centre) / half;
          const dy = Math.abs(y + 0.5 - centre) / half;
          const star = dx < 1 && dy < 1 && dx ** 0.8 + dy ** 0.8 < 1;
          const on = x >= x0 && x < x1 && y >= y0 && y < y1;
          if (star) raw.writeUInt32LE(0xb0ffffff, (y * size + x) * 4);
          else if (on) raw.writeUInt32LE(0xff3080c0, (y * size + x) * 4);
          else if (x > 0) raw[(y * size + x) * 4 + 3] = haze;
        }
      }
      const file = path.join(tmpDir(), name);
      await sharp(raw, { raw: { width: size, height: size, channels: 4 } })
        .png()
        .toFile(file);
      const canvas = { width: W, height: W };
      const [layer] = await readDecomposition(entryOf(file), canvas);
      const c = Math.round((centre / size) * W);
      return { layer, atStar: layer.rgba[(c * W + c) * 4 + 3] };
    }

    it("clears it off a layer, the paint kept", async () => {
      const { layer, atStar } = await starred("a.png", {});
      expect(layer.markCleared).toBe(true);
      expect(atStar).toBe(0);
      let last = -1;
      for (let i = 0; i < W * W; i++) if (layer.rgba[i * 4 + 3] > 0) last = i;
      // Nothing left below the paint's own last row (900 of 2048).
      expect(Math.floor(last / W)).toBeLessThan(490);
      expect(layer.rgba[(300 * W + 300) * 4 + 3]).toBe(255);
    });

    it("clears it off a 1024 px layer, where it stands farther in", async () => {
      const { layer, atStar } = await starred("s.png", {
        size: 1024,
        centre: 904,
        half: 24,
        paint: [150, 150, 450, 450],
      });
      expect(layer.markCleared).toBe(true);
      expect(atStar).toBe(0);
    });

    it("clears it through a faint haze over the layer", async () => {
      const { layer, atStar } = await starred("h.png", { haze: 3 });
      expect(layer.markCleared).toBe(true);
      expect(atStar).toBe(0);
    });

    it("leaves nothing of a layer that holds nothing else: refused as empty", async () => {
      await expect(starred("m.png", { paint: [0, 0, 0, 0] })).rejects.toThrow(
        /it is empty/,
      );
    });

    it("leaves it where the layer's own paint touches it", async () => {
      const { layer, atStar } = await starred("b.png", {
        paint: [300, 300, 1940, 1940],
      });
      expect(layer.markCleared).toBeUndefined();
      expect(atStar).toBeGreaterThan(0);
    });

    it.each([
      ["elsewhere", { centre: 1700 }],
      ["between the two places", { centre: 1880 }],
      ["larger", { half: 90 }],
    ])("leaves a star that is %s", async (_, at) => {
      const { layer, atStar } = await starred("c.png", at);
      expect(layer.markCleared).toBeUndefined();
      expect(atStar).toBeGreaterThan(0);
    });
  });

  it("refuses a layer with no clear pixel", async () => {
    const dir = tmpDir();
    const file = await png(dir, "flat.png", 100, 100, "all");
    expect(await refused(entryOf(file))).toMatch(
      /^decomposition\.layers\[0\]\.path: the layer has no clear pixel/,
    );
  });

  it("refuses a layer with no pixel at alpha 128 or over", async () => {
    const dir = tmpDir();
    const file = await png(dir, "empty.png", 100, 100, "none");
    expect(await refused(entryOf(file))).toMatch(
      /^decomposition\.layers\[0\]\.path: the layer has no pixel at alpha 128 or over/,
    );
  });

  it("refuses layers whose native pixels exceed the total, before decoding the one that crosses", async () => {
    const dir = tmpDir();
    const side = 4096;
    const file = await png(dir, "huge.png", side, side, [10, 10, 20, 20]);
    const each = side * side;
    const count = Math.floor(MAX_TOTAL_PIXELS / each) + 1;
    // Reads the first layers (slow), then refuses on the count's metadata.
    const layers = Array.from({ length: count }, () => ({
      path: file,
      role: "body" as const,
    }));
    expect(await refused({ layers }, { width: W, height: W })).toBe(
      `decomposition: total decoded pixels exceed ${MAX_TOTAL_PIXELS}`,
    );
  }, 120_000);

  it("adds to a total handed in, and refuses at the first layer once it is spent", async () => {
    const dir = tmpDir();
    const file = await png(dir, "small.png", 100, 100);
    const budget = { total: MAX_TOTAL_PIXELS - 5000 };
    await expect(
      readDecomposition(entryOf(file), { width: W, height: W }, budget),
    ).rejects.toThrow(
      `decomposition: total decoded pixels exceed ${MAX_TOTAL_PIXELS}`,
    );
    const roomy = { total: 1000 };
    await readDecomposition(entryOf(file), { width: W, height: W }, roomy);
    expect(roomy.total).toBe(1000 + 100 * 100);
  });
});

// ---- the owners and the composition, on strips and small canvases ----

/** An RGBA canvas of `w` x `h`, clear. */
const blank = (w: number, h: number) => Buffer.alloc(w * h * 4);
function box(
  img: Buffer,
  w: number,
  [x0, y0, x1, y1]: number[],
  rgba: number[],
): Buffer {
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) img.set(rgba, (y * w + x) * 4);
  }
  return img;
}
const alphaAt = (img: Buffer, x: number, y: number, w: number) =>
  img[(y * w + x) * 4 + 3];

describe("splitByPiece", () => {
  const w = 40;
  const h = 10;
  const parts = [
    { id: "left", tie: [0, 5] as [number, number] },
    { id: "right", tie: [39, 5] as [number, number] },
  ];

  it("gives each connected piece to the part whose tie is nearest it, soft edge with it", () => {
    const img = blank(w, h);
    box(img, w, [2, 3, 10, 6], [200, 0, 0, 255]);
    box(img, w, [28, 3, 36, 6], [0, 200, 0, 255]);
    // A soft edge pixel beside the right piece, under the paint's alpha.
    box(img, w, [37, 3, 37, 6], [0, 200, 0, 60]);
    const out = splitByPiece(img, { width: w, height: h }, parts, "where");
    const left = out.get("left")!;
    const right = out.get("right")!;
    expect(alphaAt(left, 5, 4, w)).toBe(255);
    expect(alphaAt(left, 30, 4, w)).toBe(0);
    expect(alphaAt(right, 30, 4, w)).toBe(255);
    expect(alphaAt(right, 5, 4, w)).toBe(0);
    expect(alphaAt(right, 37, 4, w)).toBe(60);
    expect(alphaAt(left, 37, 4, w)).toBe(0);
  });

  it("refuses a part that gets no piece, naming the entry and the part", () => {
    const img = blank(w, h);
    box(img, w, [2, 3, 10, 6], [200, 0, 0, 255]);
    box(img, w, [14, 3, 20, 6], [200, 0, 0, 255]);
    expect(() =>
      splitByPiece(
        img,
        { width: w, height: h },
        parts,
        "decomposition.layers[2]",
      ),
    ).toThrow(/^decomposition\.layers\[2\]: right gets no piece/);
  });
});

describe("splitArms", () => {
  const w = 40;
  const h = 10;
  const size = { width: w, height: h };
  const both = {
    L: { shoulder: [30, 4] as [number, number] },
    R: { shoulder: [8, 4] as [number, number] },
  };
  const twoArms = () => {
    const img = blank(w, h);
    box(img, w, [2, 3, 12, 6], [200, 0, 0, 255]);
    box(img, w, [26, 3, 36, 6], [0, 200, 0, 255]);
    // A soft edge beside the viewer's right arm.
    box(img, w, [37, 3, 37, 6], [0, 200, 0, 60]);
    return img;
  };

  it("gives each piece to the arm whose shoulder is nearest, as arm_L and arm_R", () => {
    const out = splitArms(twoArms(), size, both, "where");
    expect([...out.keys()]).toEqual(["arm_L", "arm_R"]);
    const L = out.get("arm_L")!;
    const R = out.get("arm_R")!;
    expect(alphaAt(L, 30, 4, w)).toBe(255);
    expect(alphaAt(L, 37, 4, w)).toBe(60);
    expect(alphaAt(L, 5, 4, w)).toBe(0);
    expect(alphaAt(R, 5, 4, w)).toBe(255);
    expect(alphaAt(R, 30, 4, w)).toBe(0);
  });

  it("refuses arms drawn as one piece, naming the entry and the arm, and the way back", () => {
    const img = blank(w, h);
    box(img, w, [2, 3, 36, 6], [200, 0, 0, 255]);
    let message = "";
    try {
      splitArms(img, size, both, "decomposition.layers[4]");
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toMatch(
      /^decomposition\.layers\[4\]: arm_[LR] gets no piece/,
    );
    expect(message).toMatch(/touch or cross are not cut apart/);
    expect(message).toMatch(/cut again without decomposition/);
    expect(message).not.toMatch(/customParts/);
  });
});

describe("splitEars", () => {
  const w = 60;
  const h = 40;
  const size = { width: w, height: h };
  const eyesAt = (R: [number, number], L: [number, number]) => {
    const eye = ([cx, cy]: [number, number]) => ({
      box: [0, 0, 1, 1] as [number, number, number, number],
      iris: { cx, cy, rx: 1, ry: 1 },
    });
    return { L: eye(L), R: eye(R) };
  };
  const level = eyesAt([22, 20], [38, 20]);
  const LEFT: [number, number, number, number] = [4, 14, 12, 26];
  const RIGHT: [number, number, number, number] = [48, 14, 56, 26];
  const ink: [number, number, number, number] = [200, 0, 0, 255];

  it("gives the ear on the viewer's right to ear_L, its soft edge with it, and the other to ear_R", () => {
    const img = blank(w, h);
    box(img, w, LEFT, ink);
    box(img, w, RIGHT, ink);
    box(img, w, [57, 14, 57, 26], [200, 0, 0, 60]);
    const out = splitEars(img, size, level, "where");
    expect([...out.keys()]).toEqual(["ear_L", "ear_R"]);
    expect(alphaAt(out.get("ear_L")!, 50, 20, w)).toBe(255);
    expect(alphaAt(out.get("ear_L")!, 57, 20, w)).toBe(60);
    expect(alphaAt(out.get("ear_L")!, 8, 20, w)).toBe(0);
    expect(alphaAt(out.get("ear_R")!, 8, 20, w)).toBe(255);
  });

  it("gives the one ear of a picture that shows one, a speck on the other side no ear", () => {
    const img = blank(w, h);
    box(img, w, LEFT, ink);
    box(img, w, [50, 20, 50, 20], ink);
    const out = splitEars(img, size, level, "where");
    expect([...out.keys()]).toEqual(["ear_R"]);
    expect(alphaAt(out.get("ear_R")!, 50, 20, w)).toBe(0);
  });

  it("takes the sides from the eyes' own line on a tilted head", () => {
    // Tilted by 45 degrees: both ears lie right of the eyes' middle column.
    const img = blank(w, h);
    box(img, w, [22, 2, 26, 6], ink);
    box(img, w, [32, 30, 36, 34], ink);
    const out = splitEars(img, size, eyesAt([14, 14], [26, 26]), "where");
    expect(alphaAt(out.get("ear_R")!, 24, 4, w)).toBe(255);
    expect(alphaAt(out.get("ear_L")!, 34, 32, w)).toBe(255);
  });

  it("refuses a piece across the middle of the face, naming the entry", () => {
    const img = blank(w, h);
    box(img, w, [4, 14, 56, 26], ink);
    expect(() =>
      splitEars(img, size, level, "decomposition.layers[3]"),
    ).toThrow(
      /^decomposition\.layers\[3\]: a piece of the ears' layer crosses the middle of the face/,
    );
  });
});

describe("splitByPiece with specks", () => {
  const w = 40;
  const h = 10;
  const parts = [
    { id: "left", tie: [0, 5] as [number, number] },
    { id: "right", tie: [39, 5] as [number, number] },
  ];

  it("refuses a part whose tie lies on the paint both parts share, a speck by it notwithstanding", () => {
    const img = blank(w, h);
    box(img, w, [0, 3, 39, 6], [200, 0, 0, 255]);
    // A speck by the right tie, apart from the joined body.
    box(img, w, [38, 0, 38, 0], [200, 0, 0, 255]);
    expect(() =>
      splitByPiece(img, { width: w, height: h }, parts, "where"),
    ).toThrow(/^where: (left|right) gets no piece/);
  });

  it("accepts parts whose pieces differ widely in size, each tie on its own piece", () => {
    const bw = 600;
    const bh = 400;
    const img = blank(bw, bh);
    box(img, bw, [0, 0, 399, 299], [200, 0, 0, 255]); // 120,000 px
    box(img, bw, [450, 100, 549, 139], [0, 200, 0, 255]); // 4,000 px
    const out = splitByPiece(
      img,
      { width: bw, height: bh },
      [
        { id: "big", tie: [10, 10] },
        { id: "small", tie: [500, 120] },
      ],
      "where",
    );
    expect(alphaAt(out.get("big")!, 10, 10, bw)).toBe(255);
    expect(alphaAt(out.get("small")!, 500, 120, bw)).toBe(255);
    expect(alphaAt(out.get("small")!, 10, 10, bw)).toBe(0);
  });

  it("still gives a speck to the part whose tie is nearest it, beside a piece of each part's own", () => {
    const img = blank(w, h);
    box(img, w, [2, 3, 10, 6], [200, 0, 0, 255]);
    box(img, w, [28, 3, 36, 6], [0, 200, 0, 255]);
    box(img, w, [1, 0, 1, 0], [200, 0, 0, 255]);
    const out = splitByPiece(img, { width: w, height: h }, parts, "where");
    expect(alphaAt(out.get("left")!, 1, 0, w)).toBe(255);
    expect(alphaAt(out.get("right")!, 1, 0, w)).toBe(0);
  });
});

describe("splitOutParts", () => {
  it("moves a part's share of the paint, a pixel under the body included, out of the back hair", () => {
    const w = 30;
    const h = 20;
    const img = blank(w, h);
    box(img, w, [0, 0, 29, 3], [150, 60, 220, 255]); // the head's hair
    box(img, w, [2, 4, 8, 17], [90, 40, 160, 255]); // a tail, down under the body
    const cut = {
      id: "tail",
      tie: [4, 6] as [number, number],
      polygon: [
        [0, 4],
        [10, 4],
        [10, 19],
        [0, 19],
      ] as [number, number][],
    };
    const { rest, parts } = splitOutParts(
      img,
      { width: w, height: h },
      [cut],
      new Uint8Array(w * h),
    );
    const tail = parts.get("tail")!;
    expect(alphaAt(tail, 5, 15, w)).toBe(255);
    expect(tail.subarray((15 * w + 5) * 4, (15 * w + 5) * 4 + 3)).toEqual(
      Buffer.from([90, 40, 160]),
    );
    expect(alphaAt(rest, 5, 15, w)).toBe(0);
    expect(alphaAt(rest, 5, 1, w)).toBe(255);
    expect(alphaAt(tail, 5, 1, w)).toBe(0);
  });
});

describe("assignOwners", () => {
  const w = 12;
  const order = ["back", "tail", "body", "face", "features", "front"];
  const size = w;
  const mask = (...xs: number[]) => {
    const m = new Uint8Array(size);
    for (const x of xs) m[x] = 1;
    return m;
  };
  const gen = (id: string, ...xs: number[]) => {
    const img = blank(size, 1);
    for (const x of xs) img.set([10, 20, 30, 255], x * 4);
    return { id, rgba: img };
  };

  it("gives a pixel to the topmost layer drawn there, at alpha 128 or over only", () => {
    const faint = blank(size, 1);
    faint.set([1, 2, 3, 127], 2 * 4);
    const { owner, uncovered } = assignOwners({
      fg: mask(0, 1, 2, 3),
      order,
      fixed: [],
      generated: [
        gen("back", 0, 1, 2, 3),
        gen("face", 1),
        { id: "front", rgba: faint },
      ],
      landmark: [],
    });
    expect([...owner.subarray(0, 4)]).toEqual([0, 3, 0, 0]);
    expect([...uncovered.subarray(0, 4)]).toEqual([0, 0, 0, 0]);
  });

  it("keeps a fixed owner over any layer, the earlier fixed entry first", () => {
    const { owner } = assignOwners({
      fg: mask(0, 1, 2),
      order,
      fixed: [
        { id: "front", mask: mask(0) },
        { id: "features", mask: mask(0, 1) },
      ],
      generated: [gen("face", 0, 1, 2)],
      landmark: [],
    });
    expect([...owner.subarray(0, 3)]).toEqual([5, 4, 3]);
  });

  it("leaves a pixel no layer covers to the landmark cut's owner, and a piece nothing touches with it", () => {
    const { owner, uncovered } = assignOwners({
      fg: mask(0, 1, 9, 10),
      order,
      fixed: [],
      generated: [gen("face", 0, 1)],
      landmark: [
        { id: "back", mask: mask(9) },
        { id: "body", mask: mask(1, 10) },
      ],
    });
    // 1 is covered, so the landmark's body does not take it; 9 and 10, far
    // from any covered pixel, keep the landmark's owner.
    expect([...owner.subarray(0, 2)]).toEqual([3, 3]);
    expect(owner[9]).toBe(0);
    expect(owner[10]).toBe(2);
    expect([...uncovered]).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 0]);
  });

  describe("with arms", () => {
    // The rig's order: the parts over the body, the arms, then the face.
    const armed = ["back", "body", "arm_L", "arm_R", "face", "front"];
    const soft = (alpha: number, ...xs: number[]) => {
      const img = blank(size, 1);
      for (const x of xs) img.set([10, 20, 30, alpha], x * 4);
      return img;
    };
    /** `soft`'s paint at `alpha` on `xs`, and opaque paint on `opaque`. */
    const edge = (alpha: number, opaque: number[], ...xs: number[]) => {
      const img = soft(alpha, ...xs);
      for (const x of opaque) img.set([10, 20, 30, 255], x * 4);
      return img;
    };
    const run = (
      generated: { id: string; rgba: Buffer }[],
      fg: number[],
      edge: number[] = [],
    ) =>
      assignOwners({
        fg: mask(...fg),
        order: armed,
        fixed: [],
        generated,
        landmark: [{ id: "body", mask: mask(...fg) }],
        soft: { ids: ["arm_L", "arm_R"], width: size, edge: mask(...edge) },
      });

    it("gives a pixel where an arm's layer and the body's both have paint to the arm, and one under the face to the face", () => {
      const { owner } = run(
        [
          gen("body", 0, 1, 4),
          gen("arm_L", 0, 1),
          gen("arm_R", 0),
          gen("face", 1),
        ],
        [0, 1, 4],
      );
      // 0: both arms and the body, the later arm; 1: the face over the arm;
      // 4: the body alone, 3 px from the arms' paint.
      expect([owner[0], owner[1], owner[4]]).toEqual([3, 4, 1]);
    });

    it("gives a pixel no layer covers at alpha 128 to the topmost arm whose layer has any paint there, not counting it uncovered", () => {
      const { owner, uncovered } = run(
        [
          { id: "arm_L", rgba: edge(60, [3], 4, 5) },
          { id: "arm_R", rgba: edge(1, [7], 5) },
          { id: "face", rgba: soft(127, 4) },
        ],
        [4, 5, 6],
      );
      // 4: the arm's soft paint, the face's too faint to own it; 5: both
      // arms', each 2 px from its own opaque paint, the later one; 6: no
      // paint of any arm's, 1 px from arm_R's opaque paint.
      expect([...owner.subarray(4, 7)]).toEqual([2, 3, 3]);
      expect([...uncovered.subarray(4, 7)]).toEqual([0, 0, 0]);
    });

    it("lets a layer at alpha 128 or over beat an arm's soft paint, and a clear arm pixel far from its paint own nothing", () => {
      const { owner, uncovered } = run(
        [
          { id: "arm_L", rgba: edge(60, [3], 4) },
          gen("face", 4),
          { id: "arm_R", rgba: edge(0, [9], 6) },
        ],
        [4, 6],
      );
      expect(owner[4]).toBe(4);
      expect(owner[6]).toBe(1);
      expect(uncovered[6]).toBe(1);
    });

    it("gives an arm's soft rim over the body's opaque pixel to the arm, and over the face's to the face", () => {
      const { owner, uncovered } = run(
        [
          gen("body", 4, 5),
          { id: "arm_L", rgba: edge(60, [3], 4, 5) },
          gen("face", 5),
        ],
        [4, 5],
      );
      expect([...owner.subarray(4, 6)]).toEqual([2, 4]);
      expect([...uncovered.subarray(4, 6)]).toEqual([0, 0]);
    });

    it("gives a rim over a layer drawn before the arms to the arm, a hair layer behind included, and not a pixel past the reach", () => {
      const { owner } = run(
        [gen("back", 4, 8), { id: "arm_L", rgba: edge(60, [3], 4, 8) }],
        [4, 8],
      );
      // 8 is 5 px from the arm's opaque paint: the back's.
      expect([owner[4], owner[8]]).toEqual([2, 0]);
    });

    it("gives an uncovered pixel within 2 px of an arm's opaque paint to the arm, whatever the arm's alpha there, and one beyond to the landmark owner", () => {
      const { owner, uncovered } = run(
        [{ id: "arm_L", rgba: edge(0, [3]) }],
        [4, 5, 6],
      );
      expect([...owner.subarray(4, 7)]).toEqual([2, 2, 1]);
      expect([...uncovered.subarray(4, 7)]).toEqual([0, 0, 1]);
    });

    it("gives a pixel a layer drawn before the arms covers to the arm within 2 px of its paint where its alpha is clear, and to the covering layer beyond and under the face", () => {
      const { owner } = run(
        [
          gen("body", 4, 6),
          { id: "arm_L", rgba: edge(0, [3]) },
          gen("face", 5),
        ],
        [4, 5, 6],
      );
      // 4 is 1 px from the arm's paint: the arm's; 5 is under the face; 6 is
      // 3 px from the paint: the body's.
      expect([...owner.subarray(4, 7)]).toEqual([2, 4, 1]);
    });

    it("keeps an arm's own paint its own, though the other arm's paint lies within 2 px of it", () => {
      const { owner } = run(
        [
          { id: "arm_L", rgba: edge(0, [3]) },
          { id: "arm_R", rgba: edge(0, [5]) },
        ],
        [3, 4, 5],
      );
      // 4 is 1 px from each paint: the later arm's.
      expect([...owner.subarray(3, 6)]).toEqual([2, 3, 3]);
    });

    it("gives a pixel in reach of two arms to the nearer, and a tie to the later", () => {
      const { owner } = run(
        [
          { id: "arm_L", rgba: edge(0, [1]) },
          { id: "arm_R", rgba: edge(0, [6]) },
        ],
        [2, 3, 4, 5],
      );
      // 2: 1 px from arm_L, 4 from arm_R; 3: 2 and 3; 4: 3 and 2; 5: 4 and 1.
      expect([...owner.subarray(2, 6)]).toEqual([2, 2, 3, 3]);
      const tie = run(
        [
          { id: "arm_L", rgba: edge(0, [2]) },
          { id: "arm_R", rgba: edge(0, [6]) },
        ],
        [4],
      );
      expect(tie.owner[4]).toBe(3);
    });

    describe("the matte's soft edge beyond the rim", () => {
      // Opaque arm paint at 0; the body's opaque paint from `bodyFrom` on.
      const w = 24;
      const strip = (edge: number[], bodyFrom = 14) => {
        const arm = blank(w, 1);
        arm.set([10, 20, 30, 255], 0);
        const body = blank(w, 1);
        for (let x = bodyFrom; x < w; x++) body.set([10, 20, 30, 255], x * 4);
        const all = new Uint8Array(w).fill(1);
        const marked = new Uint8Array(w);
        for (const x of edge) marked[x] = 1;
        return assignOwners({
          fg: all,
          order: armed,
          fixed: [],
          generated: [
            { id: "arm_L", rgba: arm },
            { id: "body", rgba: body },
          ],
          landmark: [{ id: "body", mask: all }],
          soft: { ids: ["arm_L"], width: w, edge: marked },
        });
      };

      it("goes to the arm up to 6 px from the pixels it owns, its rim included, with no landmark owner left", () => {
        const { owner, uncovered } = strip([3, 4, 5, 6, 7, 8, 9]);
        // The arm owns 0 to 2 (its paint and its rim): 3 to 8 are 1 to 6 px
        // from it, 9 is past the reach.
        expect([...owner.subarray(3, 10)]).toEqual([2, 2, 2, 2, 2, 2, 1]);
        expect([...uncovered.subarray(3, 10)]).toEqual([0, 0, 0, 0, 0, 0, 1]);
      });

      it("stays the landmark owner's where it is not the matte's edge", () => {
        const { owner, uncovered } = strip([4, 5]);
        expect([...owner.subarray(3, 6)]).toEqual([1, 2, 2]);
        expect(uncovered[3]).toBe(1);
      });

      it("stays the landmark owner's where another layer's pixel is nearer, and goes to the arm on a tie", () => {
        // The body's paint from 12: 5 is 3 px from the arm, 7 is 5 from each,
        // 8 is 6 from the arm and 4 from the body.
        const { owner } = strip([5, 7, 8], 12);
        expect([owner[5], owner[7], owner[8]]).toEqual([2, 2, 1]);
      });
    });

    it("claims a soft pixel only within 2 px of its own opaque paint: far haze keeps its landmark owner, and is uncovered", () => {
      // A wide strip: opaque at 0, haze (alpha 5) everywhere.
      const w = 40;
      const haze = blank(w, 1);
      for (let x = 0; x < w; x++) haze.set([10, 20, 30, 5], x * 4);
      haze.set([10, 20, 30, 255], 0);
      const fg = new Uint8Array(w).fill(1);
      const { owner, uncovered } = assignOwners({
        fg,
        order: armed,
        fixed: [],
        generated: [{ id: "arm_L", rgba: haze }],
        landmark: [{ id: "body", mask: fg }],
        soft: { ids: ["arm_L"], width: w, edge: new Uint8Array(w) },
      });
      // 0 is opaque, 1 and 2 are within 2 px, 3 and over are haze far off.
      expect([...owner.subarray(0, 5)]).toEqual([2, 2, 2, 1, 1]);
      expect([...uncovered.subarray(0, 5)]).toEqual([0, 0, 0, 1, 1]);
      expect(uncovered.reduce((a, b) => a + b, 0)).toBe(w - 3);
    });

    it("does not give a soft pixel near the other arm's opaque paint to an arm whose own is far", () => {
      const { owner } = run(
        [
          { id: "arm_L", rgba: edge(60, [], 5, 6) },
          { id: "arm_R", rgba: edge(1, [7], 6) },
        ],
        [5, 6],
      );
      // 6 is soft in both layers but only arm_R's opaque paint is near it;
      // 5 is soft in arm_L alone, near no opaque paint of its: arm_R's, 2 px.
      expect([owner[5], owner[6]]).toEqual([3, 3]);
      // Far from arm_R's paint, arm_L's soft paint alone owns nothing.
      const far = run(
        [
          { id: "arm_L", rgba: edge(60, [], 5) },
          { id: "arm_R", rgba: edge(1, [10], 6) },
        ],
        [5],
      );
      expect(far.owner[5]).toBe(1);
      expect(far.uncovered[5]).toBe(1);
    });

    it("leaves soft paint of any other layer, and any pixel without a soft list, to the landmark cut's owner", () => {
      const faint = [{ id: "face", rgba: soft(60, 4) }];
      expect(run(faint, [4]).owner[4]).toBe(1);
      const { owner } = assignOwners({
        fg: mask(4),
        order: armed,
        fixed: [],
        generated: [{ id: "arm_L", rgba: edge(60, [3], 4) }],
        landmark: [{ id: "body", mask: mask(4) }],
      });
      expect(owner[4]).toBe(1);
    });
  });

  it("leaves a figure pixel with no owner at all as -1", () => {
    const { owner, uncovered } = assignOwners({
      fg: mask(5),
      order,
      fixed: [],
      generated: [],
      landmark: [],
    });
    expect(owner[5]).toBe(-1);
    expect(uncovered[5]).toBe(1);
    expect(owner[4]).toBe(-1);
    expect(uncovered[4]).toBe(0);
  });
});

describe("composeLayer", () => {
  // Eight pixels in a row; the layer is drawn third (index 2) of four.
  const n = 8;
  const pic = {
    rgb: Float32Array.from({ length: n * 3 }, (_, k) => 100 + (k % 3)),
    alpha: Float32Array.from({ length: n }, (_, i) => (i === 7 ? 0.5 : 1)),
  };
  const opaque = Uint8Array.from(pic.alpha, (a) => (a === 1 ? 1 : 0));
  const generated = (): Buffer => {
    const g = blank(n, 1);
    for (let i = 0; i < n; i++) g.set([10, 20, 30, 255], i * 4);
    return g;
  };
  const today = () => ({
    rgb: Float32Array.from({ length: n * 3 }, () => 77),
    alpha: new Float32Array(n).fill(1),
  });
  const run = (
    owner: number[],
    extra: Partial<Parameters<typeof composeLayer>[3]> = {},
  ) =>
    composeLayer(pic, opaque, Int16Array.from(owner), {
      index: 2,
      generated: generated(),
      today: today(),
      filled: new Uint8Array(n),
      ...extra,
    });

  it("takes the picture's pixel where the layer owns it", () => {
    const c = run([2, 2, 3, 3, 3, 3, 3, 3]);
    expect([...c.paint.rgb.subarray(0, 3)]).toEqual([100, 101, 102]);
    expect(c.paint.alpha[0]).toBe(1);
    expect(c.picture).toBe(2);
  });

  it("takes the generated pixel, colour and alpha, where a later layer owns an opaque pixel", () => {
    const g = generated();
    g[2 * 4 + 3] = 200;
    const c = run([3, 3, 3, 3, 3, 3, 3, 3], {
      generated: g,
      today: { rgb: today().rgb, alpha: new Float32Array(n) },
    });
    expect([...c.paint.rgb.subarray(0, 3)]).toEqual([10, 20, 30]);
    expect(c.paint.alpha[0]).toBe(1);
    expect(c.paint.alpha[2]).toBeCloseTo(200 / 255);
    expect(c.generated).toBe(7);
  });

  it("takes today's fill where the layer's paint is only a soft residue under alpha 128", () => {
    const g = generated();
    g[1 * 4 + 3] = 127;
    g[1 * 4] = 255;
    const filled = new Uint8Array(n);
    filled[1] = 1;
    const c = run([3, 3, 3, 3, 3, 3, 3, 3], { generated: g, filled });
    expect([...c.paint.rgb.subarray(3, 6)]).toEqual([77, 77, 77]);
    expect(c.paint.alpha[1]).toBe(1);
  });

  it("takes today's fill where the layer drew nothing, and nothing where there is no fill either", () => {
    const g = blank(n, 1);
    const filled = new Uint8Array(n);
    filled[1] = 1;
    const c = run([3, 3, 3, 3, 3, 3, 3, 3], { generated: g, filled });
    expect([...c.paint.alpha]).toEqual([0, 1, 0, 0, 0, 0, 0, 0]);
    expect([...c.paint.rgb.subarray(3, 6)]).toEqual([77, 77, 77]);
    expect(c.fill).toBe(1);
    expect(c.kept[1]).toBe(1);
    expect(c.kept[0]).toBe(0);
  });

  it("lays a soft-edged generated pixel over today's fill, so the pixel stays opaque", () => {
    const g = generated();
    g[1 * 4 + 3] = 128;
    const filled = new Uint8Array(n);
    filled[1] = 1;
    const c = run([3, 3, 3, 3, 3, 3, 3, 3], { generated: g, filled });
    expect(c.paint.alpha[1]).toBe(1);
    // 10 at 128/255 over 77.
    expect(c.paint.rgb[3]).toBeCloseTo(10 * (128 / 255) + 77 * (1 - 128 / 255));
    expect(c.paint.alpha[0]).toBe(1);
    expect(c.paint.rgb[0]).toBe(10);
    expect(c.fill).toBe(0);
  });

  it("paints nothing where the picture is not opaque or the owner is drawn before the layer", () => {
    const c = run([3, 3, 3, 3, 3, 3, 0, 3]);
    expect(c.paint.alpha[7]).toBe(0);
    expect(c.paint.alpha[6]).toBe(0);
    expect(c.paint.alpha[5]).toBe(1);
  });

  it("falls back to today's fill where keepOff bars the generated pixel", () => {
    const keepOff = new Uint8Array(n);
    keepOff[0] = 1;
    keepOff[1] = 1;
    const filled = new Uint8Array(n);
    filled[0] = 1;
    const c = run([3, 3, 3, 3, 3, 3, 3, 3], { keepOff, filled });
    expect([...c.paint.rgb.subarray(0, 3)]).toEqual([77, 77, 77]);
    expect(c.paint.alpha[1]).toBe(0);
    expect([...c.paint.rgb.subarray(6, 9)]).toEqual([10, 20, 30]);
  });

  it("takes today's pixel on an owned strand, counting it as a fill where one painted it", () => {
    const strand = new Uint8Array(n);
    strand[0] = 1;
    strand[1] = 1;
    const filled = new Uint8Array(n);
    filled[0] = 1;
    const c = run([2, 2, 2, 3, 3, 3, 3, 3], { strand, filled });
    expect([...c.paint.rgb.subarray(0, 3)]).toEqual([77, 77, 77]);
    expect(c.fill).toBe(1);
    expect(c.picture).toBe(2);
    expect(c.kept[0]).toBe(1);
  });

  describe("on the pixels today's layer does not stand in (todayOff)", () => {
    const todayOff = Uint8Array.from([1, 1, 1, 1, 0, 0, 0, 0]);
    // Every pixel owned by a later layer (an arm), the body's layer given.
    const under = (g: Buffer, filled = new Uint8Array(n)) =>
      run([3, 3, 3, 3, 3, 3, 3, 3], {
        generated: g,
        filled,
        todayOff,
      });

    it("takes the layer's pixel as given, colour and alpha, with no blend over today's", () => {
      const g = generated();
      g.set([200, 150, 100, 128], 0);
      const c = under(g);
      expect([...c.paint.rgb.subarray(0, 3)]).toEqual([200, 150, 100]);
      expect(c.paint.alpha[0]).toBeCloseTo(128 / 255);
      // The last pixel's picture is not opaque.
      expect(c.generated).toBe(7);
      // Off the mask, the same pixel still lies over today's.
      g.set([200, 150, 100, 128], 4 * 4);
      expect(under(g).paint.alpha[4]).toBe(1);
    });

    it("takes the layer's pixel under an arm where the picture is nearly opaque, and nothing where it is soft", () => {
      // Pixel 6's picture alpha is 250/255 (a matte pinhole), pixel 7's 0.5
      // (the figure's soft edge, even with the layer 255 there): on the mask
      // the pinhole takes the layer's pixel and the soft edge nothing, so no
      // body shows through the arm's rim; off the mask neither is taken.
      const nearly = {
        rgb: pic.rgb,
        alpha: Float32Array.from(pic.alpha, (a, i) =>
          i === 6 ? 250 / 255 : a,
        ),
      };
      const notOpaque = Uint8Array.from(nearly.alpha, (a) => (a === 1 ? 1 : 0));
      const g = generated();
      g.set([200, 150, 100, 255], 6 * 4);
      g.set([200, 150, 100, 255], 7 * 4);
      const owner = Int16Array.from([3, 3, 3, 3, 3, 3, 3, 3]);
      const on = composeLayer(nearly, notOpaque, owner, {
        index: 2,
        generated: g,
        today: today(),
        filled: new Uint8Array(n),
        todayOff: Uint8Array.from([1, 1, 1, 1, 0, 0, 1, 1]),
      });
      expect([...on.paint.rgb.subarray(18, 21)]).toEqual([200, 150, 100]);
      expect(on.paint.alpha[6]).toBe(1);
      expect(on.paint.alpha[7]).toBe(0);
      const off = composeLayer(nearly, notOpaque, owner, {
        index: 2,
        generated: g,
        today: today(),
        filled: new Uint8Array(n),
        todayOff,
      });
      expect(off.paint.alpha[6]).toBe(0);
      expect(off.paint.alpha[7]).toBe(0);
    });

    it("takes nothing under alpha 128, today's fill and pixel left out", () => {
      const g = generated();
      g.set([200, 150, 100, 127], 4);
      g.set([0, 0, 0, 0], 8);
      const filled = Uint8Array.from([1, 1, 1, 1, 1, 0, 0, 0]);
      const c = under(g, filled);
      expect(c.paint.alpha[1]).toBe(0);
      expect(c.paint.alpha[2]).toBe(0);
      // Off the mask, the fill stands in as before.
      expect(c.paint.alpha[4]).toBe(1);
      expect([...c.paint.rgb.subarray(12, 15)]).toEqual([10, 20, 30]);
      expect(c.fill).toBe(0);
      expect(c.kept[2]).toBe(0);
      expect(c.kept[4]).toBe(0);
    });

    it("keeps today's fill off the mask where the layer drew nothing", () => {
      const g = blank(n, 1);
      const filled = Uint8Array.from([1, 1, 0, 0, 1, 1, 0, 0]);
      const c = under(g, filled);
      expect([...c.paint.alpha]).toEqual([0, 0, 0, 0, 1, 1, 0, 0]);
      expect(c.fill).toBe(2);
    });
  });

  it("reports the mean colour offset, picture minus layer, over owned opaque pixels", () => {
    const c = run([2, 2, 3, 3, 3, 3, 3, 3]);
    expect(c.offset).toEqual([90, 81, 72]);
  });
});

describe("registrationCheck", () => {
  const at = (over: object) =>
    registrationCheck({ scale: 1, dx: 0, dy: 0, correlation: 0.93, ...over });

  it("passes a correlation of 0.8 or over inside the search", () => {
    expect(at({})).toMatchObject({
      id: "decomposition.registration",
      level: "warn",
      pass: true,
      value: 0.93,
      limit: 0.8,
    });
    expect(at({ correlation: 0.8 }).pass).toBe(true);
    expect(at({ correlation: 0.79 }).pass).toBe(false);
  });

  it("fails a registration on the edge of the search, whatever its correlation", () => {
    for (const over of [
      { scale: 0.95 },
      { scale: 1.05 },
      { dx: 28 },
      { dy: -28 },
    ]) {
      const c = at(over);
      expect(c.pass, JSON.stringify(over)).toBe(false);
      expect(c.hint).toMatch(/edge of the search/);
    }
    expect(at({ dx: 27, scale: 1.04 }).pass).toBe(true);
  });
});

describe("coverageCheck", () => {
  const size = { width: 100, height: 100 };
  const inside = new Uint8Array(10000).fill(1);
  const uncovered = (...boxes: [number, number, number, number][]) => {
    const m = new Uint8Array(10000);
    for (const [x0, y0, x1, y1] of boxes) {
      for (let y = y0; y < y1; y++)
        for (let x = x0; x < x1; x++) m[y * 100 + x] = 1;
    }
    return m;
  };

  it("reads the share of the pixels inside that no layer covers, and passes up to 0.05", () => {
    const c = coverageCheck(size, uncovered([0, 0, 50, 10]), inside);
    expect(c).toMatchObject({
      id: "decomposition.coverage",
      level: "warn",
      pass: true,
      value: 0.05,
      limit: 0.05,
    });
    expect(coverageCheck(size, uncovered([0, 0, 51, 10]), inside).pass).toBe(
      false,
    );
  });

  it("names the largest uncovered piece, its px and a point inside it", () => {
    const c = coverageCheck(
      size,
      uncovered([0, 0, 10, 10], [40, 40, 70, 60]),
      inside,
    );
    expect(c.hint).toMatch(/largest piece is 600 px, at \[(\d+), (\d+)\]/);
    const [, x, y] = /at \[(\d+), (\d+)\]/.exec(c.hint)!;
    expect(Number(x)).toBeGreaterThanOrEqual(40);
    expect(Number(x)).toBeLessThan(70);
    expect(Number(y)).toBeGreaterThanOrEqual(40);
    expect(Number(y)).toBeLessThan(60);
  });

  it("counts only the pixels inside, so the features and the side locks leave the share", () => {
    const within = uncovered([0, 0, 100, 50]).map((v) => 1 - v) as Uint8Array;
    const c = coverageCheck(
      size,
      uncovered([0, 0, 100, 5], [0, 50, 100, 55]),
      within,
    );
    expect(c.value).toBe(0.1);
  });
});
