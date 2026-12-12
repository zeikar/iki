/**
 * `cutLayersFromIllustration` with a `decomposition`: who owns each figure
 * pixel, what a layer shows where another hides it, and that every landmark
 * cut's own stage still stands in where a generated layer has nothing. The
 * synthetic character's own shapes, each drawn alone, are the layers.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import sharp from "sharp";
import { cutLayersFromIllustration } from "../src/illustration-cut";
import {
  characterLandmarks,
  DECOMPOSITION_HOLE,
  DECOMPOSITION_STRIP,
  PINK_ON_PEACH,
  sideLockLandmarks,
  writeDecomposition,
  type DecompositionOptions,
} from "./helpers/illustration-character";
import {
  check,
  CUT_HOOK_TIMEOUT,
  cut,
  layer,
  NEAR,
  off,
  outDir,
  type Ok,
  part,
  picture,
  pixelsOf,
  removeCutDirs,
  stackOf,
  tmpDir,
  W,
} from "./helpers/illustration-cut";

afterAll(removeCutDirs);
vi.setConfig({ testTimeout: CUT_HOOK_TIMEOUT });

const colours = PINK_ON_PEACH;
const N = W * W;
/** Behind the head, under the face and the bangs: where the back hair's
 *  layer has its hole and the sliver has nothing, less the few px of soft
 *  edge the scaling to the canvas leaves round a hole. */
const { cx, cy, rx, ry } = DECOMPOSITION_HOLE;
const inHole = (x: number, y: number) =>
  ((x - cx) / (rx - 4)) ** 2 + ((y - cy) / (ry - 4)) ** 2 <= 1;

/** The decomposed cut of the picture, and the layers it was given. */
async function decomposed(
  imagePath: string,
  options: DecompositionOptions = {},
  landmarks: Record<string, any> = characterLandmarks(),
) {
  const input = await writeDecomposition(tmpDir(), colours, options);
  return { input, r: await cut(imagePath, landmarks, input) };
}

/** A written layer as raw RGBA. */
const raw = (file: string) => sharp(file).ensureAlpha().raw().toBuffer();

/** The stack's topmost painted pixel at i, or null. */
function topmost(stack: Buffer[], i: number): number[] | null {
  for (let k = stack.length - 1; k >= 0; k--) {
    if (stack[k][i * 4 + 3] > 0)
      return [...stack[k].subarray(i * 4, i * 4 + 4)];
  }
  return null;
}

describe("cutting from a decomposition", () => {
  let plain: Ok;
  let r: Ok;
  let input: Awaited<ReturnType<typeof writeDecomposition>>;
  let again: Ok;
  beforeAll(async () => {
    const file = await picture(colours);
    plain = await cut(file);
    ({ input, r } = await decomposed(file));
    again = await cut(file, characterLandmarks(), input);
  }, CUT_HOOK_TIMEOUT);

  it("passes the stack check at the identity registration, and reports what each layer took", () => {
    expect(check(r, "stack")).toMatchObject({ level: "fail", pass: true });
    expect(check(r, "stack").value).toBeLessThan(0.003);
    expect(check(r, "seeds").pass).toBe(true);
    expect(r.passed).toBe(true);
    expect(r.decomposition!.registration).toMatchObject({
      scale: 1,
      dx: 0,
      dy: 0,
    });
    expect(r.decomposition!.uncovered).toBeLessThan(0.05);
    expect(r.decomposition!.layers.map((l) => l.id)).toEqual([
      "hair_back",
      "tail_R",
      "tail_L",
      "body",
      "face",
      "hair_front",
    ]);
    for (const l of r.decomposition!.layers) {
      expect(l.picture, l.id).toBeGreaterThan(0);
    }
    // What the head hides of the back hair is the layer's.
    const back = r.decomposition!.layers[0];
    expect(back.generated).toBeGreaterThan(back.fill);
    expect(plain.decomposition).toBeUndefined();
  });

  it("puts every figure pixel in the stack once: the layers paint where the cut without a decomposition paints, in the picture's colours", async () => {
    const a = await stackOf(plain);
    const b = await stackOf(r);
    let missing = 0;
    let extra = 0;
    let off24 = 0;
    for (let i = 0; i < N; i++) {
      const p = topmost(a, i);
      const q = topmost(b, i);
      if (p && !q) missing++;
      else if (!p && q) extra++;
      else if (p && q && off(p, q) > 24) off24++;
    }
    expect(missing).toBe(0);
    expect(extra).toBe(0);
    expect(off24 / N).toBeLessThan(0.0005);
  });

  it("shows a hidden pixel of the body and of the back hair as the layer drew it", async () => {
    const [back, body] = await Promise.all(
      [input.layers[0], input.layers[2]].map(async (l) => pixelsOf(l.path)),
    );
    for (const [role, given, [x, y]] of [
      ["hair_back", back, [550, 400]],
      ["body", body, [550, 600]],
    ] as const) {
      const got = (await pixelsOf(layer(r, role).path)).at(x, y);
      // The layer is drawn at the picture's own size, half the canvas.
      expect(got, role).toEqual(given.at(x >> 1, y >> 1));
      expect(got[3]).toBe(255);
    }
  });

  it("carries the neck up to neckTopY from the cut's own fill where the layer's neck stops short", async () => {
    const body = await pixelsOf(layer(r, "body").path);
    expect(body.at(550, 540)[3]).toBe(255);
    expect(body.at(550, 539)[3]).toBe(0);
    expect(layer(r, "body").box![1]).toBe(540);
  });

  it("gives each tail its own layer, the knots with them, and none to the back hair", async () => {
    for (const [id, knot, shaft] of [
      ["tail_R", [262, 280], [200, 600]],
      ["tail_L", [838, 280], [900, 600]],
    ] as const) {
      const tail = await pixelsOf(part(r, id).path);
      expect(tail.at(...knot)[3], id).toBe(255);
      expect(tail.at(...shaft)[3], id).toBe(255);
    }
    const back = await pixelsOf(layer(r, "hair_back").path);
    expect(back.at(200, 600)[3]).toBe(0);
    expect(back.at(900, 600)[3]).toBe(0);
  });

  it("writes identical bytes on a second run", async () => {
    const files = (x: Ok) => [
      ...x.layers.map((l) => l.path),
      ...x.customParts.map((p) => p.path),
      x.previews.labels,
    ];
    const a = files(r);
    const b = files(again);
    expect(a.length).toBe(b.length);
    a.forEach((f, k) => {
      expect(fs.readFileSync(f).equals(fs.readFileSync(b[k])), f).toBe(true);
    });
    expect(again.decomposition).toEqual(r.decomposition);
  });
});

describe("cutting from layers with faults", () => {
  let plain: Ok;
  let faulty: Ok;
  let sliver: Ok;
  beforeAll(async () => {
    const file = await picture(colours);
    plain = await cut(file);
    ({ r: faulty } = await decomposed(file, {
      hole: true,
      eyesOnFace: true,
      strip: true,
    }));
    ({ r: sliver } = await decomposed(file, { sliver: true }));
  }, CUT_HOOK_TIMEOUT);

  /** Expect `role` of two cuts to agree value for value over `where`; the
   *  number of pixels looked at. */
  async function same(
    a: Ok,
    b: Ok,
    role: string,
    where: (x: number, y: number) => boolean,
  ) {
    const p = await pixelsOf(layer(a, role).path);
    const q = await pixelsOf(layer(b, role).path);
    let looked = 0;
    for (let y = 0; y < W; y++) {
      for (let x = 0; x < W; x++) {
        if (!where(x, y)) continue;
        looked++;
        expect(q.at(x, y), `${x},${y}`).toEqual(p.at(x, y));
      }
    }
    return looked;
  }

  it("falls back to the cut's own hair where the back hair has a hole behind the head", async () => {
    const looked = await same(plain, faulty, "hair_back", inHole);
    expect(looked).toBeGreaterThan(50000);
    const px = (await pixelsOf(layer(faulty, "hair_back").path)).at(cx, cy);
    expect(px[3]).toBe(255);
    expect(off(px, colours.skin)).toBeGreaterThan(30);
    expect(faulty.passed).toBe(true);
  });

  // Wholly clear pixels are a different ownership (a layer the model drew
  // no paint for), not a seam; the fill rule leaves those to the cut's own.
  it("leaves no pixel part-transparent that the cut without a decomposition paints opaque: a layer's soft edge lies over the fill, not in place of it", async () => {
    for (const role of ["hair_back", "body", "face"]) {
      const p = await raw(layer(plain, role).path);
      const q = await raw(layer(faulty, role).path);
      let partial = 0;
      for (let i = 0; i < N; i++) {
        if (p[i * 4 + 3] === 255 && q[i * 4 + 3] > 0 && q[i * 4 + 3] < 255) {
          partial++;
        }
      }
      expect(partial, role).toBe(0);
    }
    // The ring round the hole, the neck from neckTopY down, the forehead
    // where the face layer ends.
    const back = await pixelsOf(layer(faulty, "hair_back").path);
    const body = await pixelsOf(layer(faulty, "body").path);
    const face = await pixelsOf(layer(faulty, "face").path);
    for (const a of [0, 1, 2, 3, 4, 5, 6, 7]) {
      const t = (a * Math.PI) / 4;
      expect(
        back.at(
          Math.round(cx + (rx + 2) * Math.cos(t)),
          Math.round(cy + (ry + 2) * Math.sin(t)),
        )[3],
      ).toBe(255);
    }
    for (let y = 540; y <= 600; y++)
      expect(body.at(550, y)[3], `${y}`).toBe(255);
    for (let y = 190; y <= 200; y++)
      expect(face.at(550, y)[3], `${y}`).toBe(255);
  });

  it("falls back to the cut's own hair behind the head when the back hair is a sliver", async () => {
    const looked = await same(plain, sliver, "hair_back", inHole);
    expect(looked).toBeGreaterThan(50000);
    expect(sliver.passed).toBe(true);
  });

  it("keeps the cut's own skin under the features when the face layer still has them", async () => {
    for (const box of [
      [432, 392, 508, 466],
      [592, 392, 668, 466],
      [540, 480, 560, 500],
      [508, 548, 592, 572],
    ]) {
      const looked = await same(
        plain,
        faulty,
        "face",
        (x, y) => x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3],
      );
      expect(looked).toBeGreaterThan(300);
    }
    const eye = (await pixelsOf(layer(faulty, "face").path)).at(470, 432);
    expect(off(eye, colours.skin)).toBeLessThan(NEAR);
  });

  it("leaves a strip no layer covers to the landmark cut's own layer, the picture's pixels", async () => {
    const s = DECOMPOSITION_STRIP;
    const a = await stackOf(plain);
    const b = await stackOf(faulty);
    for (let y = s.y0; y <= s.y1; y += 4) {
      for (let x = s.x0; x <= s.x1; x += 4) {
        const i = y * W + x;
        const p = topmost(a, i)!;
        const q = topmost(b, i);
        expect(q, `${x},${y}`).not.toBeNull();
        expect(off(p, q!)).toBeLessThan(NEAR);
      }
    }
    expect(faulty.decomposition!.uncovered).toBeGreaterThan(0.005);
    expect(check(faulty, "stack").pass).toBe(true);
  });
});

describe("cutting from a decomposition with no entry for the tails", () => {
  let r: Ok;
  beforeAll(async () => {
    ({ r } = await decomposed(await picture(colours), { tailsInBack: true }));
  }, CUT_HOOK_TIMEOUT);

  it("splits each tail out of the back hair's layer, the knots with them", async () => {
    for (const [id, knot, shaft] of [
      ["tail_R", [262, 280], [200, 600]],
      ["tail_L", [838, 280], [900, 600]],
    ] as const) {
      const tail = await pixelsOf(part(r, id).path);
      expect(tail.at(...knot)[3], id).toBe(255);
      expect(tail.at(...shaft)[3], id).toBe(255);
    }
    const back = await pixelsOf(layer(r, "hair_back").path);
    expect(back.at(200, 600)[3]).toBe(0);
    expect(back.at(900, 600)[3]).toBe(0);
    expect(check(r, "stack").pass).toBe(true);
  });
});

describe("cutting from a decomposition whose back hair runs on below the jaw", () => {
  let r: Ok;
  beforeAll(async () => {
    const lm = characterLandmarks();
    // The head's shell ends 40 px higher at the chin than the face does.
    lm.shellLower = [
      [300, 420],
      [330, 540],
      [420, 600],
      [550, 620],
      [680, 600],
      [770, 540],
      [800, 420],
    ];
    ({ r } = await decomposed(await picture(colours), { longBack: true }, lm));
  }, CUT_HOOK_TIMEOUT);

  it("takes the back hair from its layer above shellLower only, where the face hides it", async () => {
    const back = await pixelsOf(layer(r, "hair_back").path);
    expect(back.at(550, 600)[3]).toBe(255); // above the line, under the face
    expect(back.at(550, 640)[3]).toBe(0); // below it, under the face
    expect(back.at(550, 700)[3]).toBe(255); // below it, under the neck
    expect(r.passed).toBe(true);
  });
});

describe("cutting from a decomposition with side locks", () => {
  let plain: Ok;
  let r: Ok;
  beforeAll(async () => {
    const file = await picture(colours, { sideLocks: true });
    const lm = { ...characterLandmarks(), ...sideLockLandmarks() };
    plain = await cut(file, lm);
    // The front hair stops short of the locks' roots, the face painted there.
    ({ r } = await decomposed(file, { sideLocks: true, shortFront: true }, lm));
  }, CUT_HOOK_TIMEOUT);

  it("keeps the picture's pixels over each lock's root in the front hair, whatever the layers say", async () => {
    const front = await raw(layer(r, "hair_front").path);
    const was = await raw(layer(plain, "hair_front").path);
    let root = 0;
    for (const side of ["L", "R"]) {
      const lock = await raw(layer(plain, `hair_side_${side}`).path);
      for (let i = 0; i < N; i++) {
        // The root lies under the front hair, which hides the lock there.
        if (lock[i * 4 + 3] === 0 || was[i * 4 + 3] === 0) continue;
        root++;
        expect(
          [...front.subarray(i * 4, i * 4 + 4)],
          `${i % W},${Math.floor(i / W)}`,
        ).toEqual([...was.subarray(i * 4, i * 4 + 4)]);
      }
    }
    expect(root).toBeGreaterThan(300);
  });

  it("rests as the picture there, and leaves each side lock and its reading as without a decomposition", async () => {
    const a = await stackOf(plain);
    const b = await stackOf(r);
    let looked = 0;
    for (let i = 0; i < N; i++) {
      const p = topmost(a, i);
      const q = topmost(b, i);
      if (!p) continue;
      looked++;
      expect(q, `${i % W},${Math.floor(i / W)}`).not.toBeNull();
      expect(off(p, q!)).toBeLessThan(NEAR);
    }
    expect(looked).toBeGreaterThan(300000);
    for (const side of ["L", "R"]) {
      expect(
        (await raw(layer(r, `hair_side_${side}`).path)).equals(
          await raw(layer(plain, `hair_side_${side}`).path),
        ),
        side,
      ).toBe(true);
      expect(check(r, `sideHair.${side}`)).toEqual(
        check(plain, `sideHair.${side}`),
      );
    }
  });
});

describe("refusing a decomposition", () => {
  it("refuses tails drawn joined, naming the entry and the part, and writes nothing", async () => {
    const input = await writeDecomposition(tmpDir(), colours, {
      tailsJoined: true,
    });
    const out = outDir();
    const r = await cutLayersFromIllustration({
      imagePath: await picture(colours),
      landmarks: characterLandmarks(),
      outputDir: out,
      decomposition: input,
    });
    expect(r).toMatchObject({ ok: false });
    expect((r as { error: string }).error).toMatch(
      /^decomposition\.layers\[1\]: tail_[LR] gets no piece/,
    );
    expect(fs.readdirSync(out)).toEqual([]);
  });

  it("refuses an input that is no decomposition before it reads the picture's layers", async () => {
    const out = outDir();
    const r = await cutLayersFromIllustration({
      imagePath: await picture(colours),
      landmarks: characterLandmarks(),
      outputDir: out,
      decomposition: { layers: [] },
    });
    expect(r).toEqual({
      ok: false,
      error: "decomposition.layers must be a non-empty list",
    });
    expect(fs.readdirSync(out)).toEqual([]);
  });
});
