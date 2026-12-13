/**
 * `cutLayersFromIllustration` with a `decomposition`: who owns each figure
 * pixel, what a layer shows where another hides it, and that every landmark
 * cut's own stage still stands in where a generated layer has nothing. The
 * synthetic character's own shapes, each drawn alone, are the layers.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import sharp from "sharp";
import {
  cutLayersFromIllustration,
  formatCutReport,
} from "../src/illustration-cut";
import {
  ARMS,
  ARMS_HALO_ALPHA,
  BODY_HOLE,
  BODY_SOFT,
  BODY_SOFT_ALPHA,
  characterLandmarks,
  DECOMPOSITION_HOLE,
  DECOMPOSITION_STRIP,
  BLACK_ON_PEACH,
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
const DECOMPOSITION_CHECKS = [
  "decomposition.registration",
  "decomposition.coverage",
  "decomposition.hair_back.hole",
  "decomposition.hair_back.below",
  "decomposition.face.features",
];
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

  it("prints the registration and one line per layer after the MEASURE lines and before the verdict, and none without a decomposition", () => {
    const lines = formatCutReport(r).split("\n");
    const first = lines.findIndex((l) => l.startsWith("DECOMPOSITION "));
    const reg = r.decomposition!.registration;
    const gone = (r.decomposition!.uncovered * 100).toFixed(1);
    expect(lines[first]).toBe(
      `DECOMPOSITION registration scale ${reg.scale} shift (${reg.dx}, ${reg.dy}), correlation ${reg.correlation.toFixed(3)}, uncovered ${gone}%`,
    );
    const entries = lines
      .filter((l) => l.startsWith("DECOMPOSITION "))
      .slice(1);
    expect(entries).toHaveLength(r.decomposition!.layers.length);
    r.decomposition!.layers.forEach((l, k) => {
      expect(entries[k]).toBe(
        `DECOMPOSITION ${l.id}: picture ${l.picture} px, generated ${l.generated} px, cut fill ${l.fill} px, colour offset (${l.offset.join(", ")})`,
      );
    });
    const measure = lines
      .map((l) => l.startsWith("MEASURE: "))
      .lastIndexOf(true);
    expect(first).toBeGreaterThan(measure);
    expect(lines.at(-1)).toBe("CUT pass");
    expect(lines.indexOf(entries.at(-1)!)).toBe(lines.length - 2);
    expect(
      formatCutReport(plain)
        .split("\n")
        .some((l) => l.startsWith("DECOMPOSITION")),
    ).toBe(false);
  });

  it("names the layers the web app's mark was cleared off, after the layers' lines", () => {
    expect(r.decomposition!.markCleared).toBeUndefined();
    const lines = formatCutReport({
      ...r,
      decomposition: { ...r.decomposition!, markCleared: ["face", "tails"] },
    }).split("\n");
    expect(lines.at(-2)).toMatch(/^DECOMPOSITION mark cleared: face, tails \(/);
  });

  it("raises none of the decomposition's checks on a clean decomposition, after the cut's own, and never changes passed", () => {
    const ids = r.checks.map((c) => c.id);
    expect(ids.slice(-5)).toEqual(DECOMPOSITION_CHECKS);
    expect(ids.indexOf("pockets")).toBe(ids.length - 6);
    for (const id of DECOMPOSITION_CHECKS) {
      expect(check(r, id), id).toMatchObject({ level: "warn", pass: true });
    }
    expect(check(r, "decomposition.registration").value).toBeGreaterThan(0.95);
    expect(check(r, "decomposition.registration").limit).toBe(0.8);
    expect(check(r, "decomposition.hair_back.hole").value).toBe(0);
    expect(check(r, "decomposition.face.features").value).toBe(0);
    expect(plain.checks.map((c) => c.id)).not.toContain(
      "decomposition.registration",
    );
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

  it("warns on the hole in the back hair and on the features left on the face, and leaves passed alone", () => {
    expect(check(faulty, "decomposition.hair_back.hole")).toMatchObject({
      level: "warn",
      pass: false,
      limit: 0.1,
    });
    expect(check(faulty, "decomposition.hair_back.hole").value).toBeGreaterThan(
      0.1,
    );
    expect(check(faulty, "decomposition.hair_back.hole").hint).toMatch(
      /cut's own fill stands there/,
    );
    expect(check(faulty, "decomposition.face.features")).toMatchObject({
      level: "warn",
      pass: false,
      limit: 0.1,
    });
    expect(check(faulty, "decomposition.face.features").hint).toMatch(
      /face\.png/,
    );
    expect(check(faulty, "decomposition.hair_back.below").pass).toBe(true);
    expect(faulty.passed).toBe(true);
  });

  it("reads the uncovered strip as the share of the figure no layer covers, under its limit, and names it", () => {
    const c = check(faulty, "decomposition.coverage");
    expect(c).toMatchObject({ level: "warn", pass: true, limit: 0.05 });
    expect(c.value).toBeGreaterThan(0.005);
    expect(c.value).toBeLessThan(0.05);
    const piece = /largest piece is (\d+) px, at \[(\d+), (\d+)\]/.exec(
      c.hint,
    )!;
    const s = DECOMPOSITION_STRIP;
    expect(Number(piece[1])).toBeGreaterThan(2000);
    expect(Number(piece[2])).toBeGreaterThanOrEqual(s.x0);
    expect(Number(piece[2])).toBeLessThanOrEqual(s.x1);
    expect(Number(piece[3])).toBeGreaterThanOrEqual(s.y0);
    expect(Number(piece[3])).toBeLessThanOrEqual(s.y1);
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

describe("cutting from a decomposition with an arms layer", () => {
  const BODY_AT = 2;
  const ARMS_AT = 3;
  let file: string;
  let lm: Record<string, any>;
  let input: Awaited<ReturnType<typeof writeDecomposition>>;
  let r: Ok;
  let again: Ok;
  let without: Ok;
  beforeAll(async () => {
    file = await picture(colours, { arms: true });
    lm = characterLandmarks({ arms: true });
    input = await writeDecomposition(tmpDir(), colours, { arms: true });
    r = await cut(file, lm, input);
    again = await cut(file, lm, input);
    without = await cut(await picture(colours), characterLandmarks());
  }, CUT_HOOK_TIMEOUT);

  /** The picture's RGB as the canvas holds it. */
  const source = async () =>
    sharp(file).resize(W, W).removeAlpha().raw().toBuffer();

  it("passes the checks, writes arm_L and arm_R after the body and reports what each took", () => {
    expect(r.passed).toBe(true);
    expect(check(r, "stack")).toMatchObject({ level: "fail", pass: true });
    expect(check(r, "stack").value).toBeLessThan(0.003);
    expect(r.layers.map((l) => l.role).slice(0, 5)).toEqual([
      "hair_back",
      "body",
      "arm_L",
      "arm_R",
      "face",
    ]);
    expect(fs.existsSync(layer(r, "arm_L").path)).toBe(true);
    expect(r.decomposition!.layers.map((l) => l.id)).toEqual([
      "hair_back",
      "tail_R",
      "tail_L",
      "body",
      "arm_L",
      "arm_R",
      "face",
      "hair_front",
    ]);
    for (const id of ["arm_L", "arm_R"]) {
      expect(r.decomposition!.layers.find((l) => l.id === id)).toMatchObject({
        generated: 0,
        fill: 0,
      });
    }
    expect(r.decomposition!.uncovered).toBeLessThan(0.05);
  });

  it("hands on the landmarks' shoulders as drawnArms", () => {
    expect(r.drawnArms).toEqual({
      L: { shoulder: ARMS.shoulder.L },
      R: { shoulder: ARMS.shoulder.R },
    });
    expect(without.drawnArms).toBeUndefined();
  });

  it("prints the arms' lines after the body's and a DRAWNARMS line after the DECOMPOSITION lines, before the verdict, and none without an arms entry", () => {
    const lines = formatCutReport(r).split("\n");
    const ids = lines
      .filter((l) => l.startsWith("DECOMPOSITION ") && l.includes(": picture"))
      .map((l) => l.slice("DECOMPOSITION ".length).split(":")[0]);
    expect(ids.slice(ids.indexOf("body"), ids.indexOf("body") + 3)).toEqual([
      "body",
      "arm_L",
      "arm_R",
    ]);
    const last = lines
      .map((l) => l.startsWith("DECOMPOSITION "))
      .lastIndexOf(true);
    expect(lines[last + 1]).toBe(`DRAWNARMS ${JSON.stringify(r.drawnArms)}`);
    expect(lines.at(-1)).toBe("CUT pass");
    expect(lines).toHaveLength(last + 3);
    expect(
      formatCutReport(without)
        .split("\n")
        .some((l) => l.startsWith("DRAWNARMS")),
    ).toBe(false);
  });

  it("puts each arm on its own layer: the hanging arm on arm_R, the chest arm and its hand on arm_L", async () => {
    const [L, R] = await Promise.all(
      ["arm_L", "arm_R"].map((role) => pixelsOf(layer(r, role).path)),
    );
    expect(R.at(...ARMS.hanging)[3]).toBe(255);
    expect(L.at(...ARMS.hanging)[3]).toBe(0);
    for (const at of [ARMS.chest, ARMS.hand]) {
      expect(L.at(...at)[3], `${at}`).toBe(255);
      expect(R.at(...at)[3], `${at}`).toBe(0);
    }
    // The hand is skin, as the picture draws it, and the arm's.
    expect(off(L.at(...ARMS.hand), colours.skin)).toBeLessThan(NEAR);
  });

  it("gives each arm the picture's pixels it owns, and no pixel to both arms", async () => {
    const pic = await source();
    const [body, L, R] = await Promise.all(
      ["body", "arm_L", "arm_R"].map(async (role) => raw(layer(r, role).path)),
    );
    let owned = 0;
    for (let i = 0; i < N; i++) {
      expect(
        L[i * 4 + 3] > 0 && R[i * 4 + 3] > 0,
        `${i % W},${Math.floor(i / W)}`,
      ).toBe(false);
      for (const arm of [L, R]) {
        if (arm[i * 4 + 3] !== 255) continue;
        owned++;
        expect(
          off(arm.subarray(i * 4), [...pic.subarray(i * 3, i * 3 + 3)]),
        ).toBeLessThan(3);
      }
    }
    expect(owned).toBeGreaterThan(20000);
    // Beside the torso the arm is alone: no body paint under the hanging arm.
    for (const [x, y] of [ARMS.hanging, [315, 860], [305, 870]]) {
      expect(body[(y * W + x) * 4 + 3], `${x},${y}`).toBe(0);
    }
  });

  it("takes the body's paint under an arm from the body layer's pixel as it is, the arm's colour in none of it", async () => {
    const layerPixel = (await pixelsOf(input.layers[BODY_AT].path)).at(
      ARMS.chest[0] >> 1,
      ARMS.chest[1] >> 1,
    );
    const body = await pixelsOf(layer(r, "body").path);
    expect(body.at(...ARMS.chest)).toEqual(layerPixel);
    expect(layerPixel[3]).toBe(255);
    // Not the sleeve the picture shows there.
    expect(
      off(
        body.at(...ARMS.chest),
        (await pixelsOf(layer(r, "arm_L").path)).at(...ARMS.chest),
      ),
    ).toBeGreaterThan(40);
  });

  it("keeps a half-opaque pixel of the body layer under an arm as the layer drew it, colour and alpha", async () => {
    const soft = await decomposedArms({ bodySoft: true });
    const layerFile = (
      await pixelsOf(soft.layers.find((l) => l.role === "body")!.path)
    ).at(BODY_SOFT.cx, BODY_SOFT.cy);
    expect(layerFile[3]).toBe(BODY_SOFT_ALPHA);
    // Under the chest arm, so the arm's sleeve is what the picture shows.
    const arm = (await pixelsOf(layer(soft, "arm_L").path)).at(
      BODY_SOFT.cx,
      BODY_SOFT.cy,
    );
    expect(arm[3]).toBe(255);
    expect(off(layerFile, arm)).toBeGreaterThan(40);
    expect(off(layerFile, colours.torso)).toBeLessThan(4);
  });

  it("leaves the body clear on an arm's soft edge over the backdrop", async () => {
    const body = await raw(layer(r, "body").path);
    const R = await raw(layer(r, "arm_R").path);
    let soft = 0;
    for (let x = 270; x < 330; x++) {
      const a = R[(880 * W + x) * 4 + 3];
      if (a > 0 && a < 255) {
        soft++;
        expect(body[(880 * W + x) * 4 + 3], `${x}`).toBe(0);
      }
    }
    expect(soft).toBeGreaterThan(0);
  });

  it("takes the arm's rim over the torso with the arm: the body 1 to 2 px outside the chest arm's paint is the body layer's pixel, not the outline's blend", async () => {
    const [body, L] = await Promise.all(
      ["body", "arm_L"].map(async (role) => raw(layer(r, role).path)),
    );
    const owned = (x: number, y: number) => L[(y * W + x) * 4 + 3] >= 128;
    let rim = 0;
    for (let y = 925; y < 1015; y++) {
      for (let x = 610; x < 710; x++) {
        if (owned(x, y)) continue;
        let near = false;
        for (let d = -2; d <= 2; d++) {
          for (let e = -2; e <= 2; e++) near ||= owned(x + d, y + e);
        }
        if (!near) continue;
        rim++;
        const i = (y * W + x) * 4;
        expect(
          off([...body.subarray(i, i + 3)], [...colours.torso]),
          `${x},${y}`,
        ).toBeLessThan(3);
        expect(body[i + 3], `${x},${y}`).toBe(255);
      }
    }
    expect(rim).toBeGreaterThan(200);
  });

  it("takes the arm's rim and the matte's soft edge round it with the arm: the body is clear on a ring of 1 to 6 px over the backdrop", async () => {
    const halo = await decomposedArms(
      { arms: true },
      { arms: true, transparent: true, armsHalo: true },
    );
    const [body, R] = await Promise.all(
      ["body", "arm_R"].map((role) => raw(layer(halo, role).path)),
    );
    const left = (y: number) => {
      for (let x = 0; x < W; x++) if (R[(y * W + x) * 4 + 3] >= 128) return x;
      return -1;
    };
    let edge = 0;
    // Rows where the torso's edge is well to the right of the arm's.
    for (let y = 880; y <= 910; y += 5) {
      const x0 = left(y);
      expect(x0, `${y}`).toBeGreaterThan(20);
      for (let d = 1; d <= 6; d++) {
        const i = (y * W + x0 - d) * 4;
        expect(body[i + 3], `${x0 - d},${y}`).toBe(0);
        // The arm holds the picture's soft pixel: its colour and alpha.
        if (R[i + 3] > 0 && R[i + 3] < 128) edge++;
      }
    }
    expect(edge).toBeGreaterThan(20);
    expect(R[(900 * W + left(900) - 3) * 4 + 3]).toBeGreaterThan(
      ARMS_HALO_ALPHA - 20,
    );
    expect(check(halo, "stack").pass).toBe(true);
    expect(check(halo, "stack").value).toBeLessThan(0.003);
  });

  it("paints every figure pixel in the stack, in the picture's colours", async () => {
    const pic = await source();
    const stack = await stackOf(r);
    let missing = 0;
    let wrong = 0;
    for (let i = 0; i < N; i++) {
      const rgb = [...pic.subarray(i * 3, i * 3 + 3)];
      const q = topmost(stack, i);
      if (off(rgb, [...colours.backdrop]) < 40) continue;
      if (!q) missing++;
      // A soft edge is the picture's colour blended with the backdrop.
      else if (q[3] === 255 && off(q, rgb) > 24) wrong++;
    }
    expect(missing).toBe(0);
    expect(wrong / N).toBeLessThan(0.0005);
  });

  it("tints the arms apart from the body in the labels preview, both alike", async () => {
    const labels = await raw(r.previews.labels);
    const pic = await source();
    const tint = (x: number, y: number) => [
      ...labels.subarray((y * W + x) * 4, (y * W + x) * 4 + 3),
    ];
    const hanging = tint(...ARMS.hanging);
    const chest = tint(...ARMS.chest);
    // The same label colour over the picture: 0.6 of it, 0.4 the picture's.
    const unmixed = (t: number[], [x, y]: number[]) =>
      t.map((v, k) => (v - 0.4 * pic[(y * W + x) * 3 + k]) / 0.6);
    const a = unmixed(hanging, ARMS.hanging);
    const b = unmixed(chest, ARMS.chest);
    expect(off(a, b)).toBeLessThan(4);
    expect(off(a, [40, 100, 240])).toBeGreaterThan(60);
  });

  it("draws the shoulders on the landmarks preview", async () => {
    const [x, y] = ARMS.shoulder.L;
    const a = await raw(r.previews.landmarks);
    const b = await raw(without.previews.landmarks);
    expect(
      Buffer.compare(
        a.subarray((y * W + x) * 4, (y * W + x) * 4 + 4),
        b.subarray((y * W + x) * 4, (y * W + x) * 4 + 4),
      ),
    ).not.toBe(0);
  });

  it("writes identical bytes on a second run", () => {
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
    expect(again.drawnArms).toEqual(r.drawnArms);
  });

  it("leaves a clear pixel of the body layer under an arm clear", async () => {
    const holed = await decomposedArms({ bodyHole: true });
    const body = await pixelsOf(layer(holed, "body").path);
    expect(body.at(BODY_HOLE.cx, BODY_HOLE.cy)[3]).toBe(0);
    expect(body.at(BODY_HOLE.cx + 3, BODY_HOLE.cy - 3)[3]).toBe(0);
    // Round it the body layer's paint stands.
    expect(body.at(BODY_HOLE.cx + 40, BODY_HOLE.cy)[3]).toBe(255);
  });

  /** The arms character's decomposed cut, `options` more. */
  async function decomposedArms(
    options: DecompositionOptions,
    drawn?: Parameters<typeof picture>[1],
  ) {
    const layers = await writeDecomposition(tmpDir(), colours, {
      arms: true,
      ...options,
    });
    return cut(drawn ? await picture(colours, drawn) : file, lm, layers);
  }
});

describe("the arms' checks", () => {
  const ARMS_CHECKS = [
    "decomposition.arm_L.shoulder",
    "decomposition.arm_R.shoulder",
    "decomposition.body.underArms",
  ];
  let file: string;
  beforeAll(async () => {
    file = await picture(colours, { arms: true });
  }, CUT_HOOK_TIMEOUT);

  /** The arms character's decomposed cut, with the landmarks and layers
   *  `change` and `options` give. */
  async function armsCut(
    change: (lm: Record<string, any>) => void = () => {},
    options: DecompositionOptions = {},
  ) {
    const lm = characterLandmarks({ arms: true });
    change(lm);
    const layers = await writeDecomposition(tmpDir(), colours, {
      arms: true,
      ...options,
    });
    return cut(file, lm, layers);
  }

  it("lists them after the decomposition's five, only with an arms entry, and leaves passed alone", async () => {
    const r = await armsCut((lm) => {
      lm.arms.L.shoulder = [545, 830];
    });
    expect(r.checks.map((c) => c.id).slice(-8)).toEqual([
      ...DECOMPOSITION_CHECKS,
      ...ARMS_CHECKS,
    ]);
    expect(check(r, "decomposition.arm_L.shoulder").pass).toBe(false);
    expect(check(r, "decomposition.arm_L.shoulder").level).toBe("warn");
    expect(r.passed).toBe(true);
    const plain = await decomposed(await picture(colours));
    for (const id of ARMS_CHECKS) {
      expect(plain.r.checks.some((c) => c.id === id)).toBe(false);
    }
  });

  it("reads 0 for a shoulder on its arm's paint and on the body", async () => {
    const r = await armsCut((lm) => {
      lm.arms.R.shoulder = [345.9, 900.9];
    });
    for (const side of ["L", "R"]) {
      expect(check(r, `decomposition.arm_${side}.shoulder`)).toMatchObject({
        level: "warn",
        pass: true,
        value: 0,
        limit: 0,
      });
    }
  });

  it("misses the arm's paint for a shoulder inside its box and off the arm, and says to move the point", async () => {
    const r = await armsCut((lm) => {
      lm.arms.L.shoulder = [545, 830];
    });
    const c = check(r, "decomposition.arm_L.shoulder");
    expect(c).toMatchObject({ pass: false, value: 1, limit: 0 });
    expect(c.hint).toMatch(
      /move landmarks\.arms\.L\.shoulder onto the shoulder's round/,
    );
    expect(check(r, "decomposition.arm_R.shoulder").value).toBeLessThanOrEqual(
      1,
    );
  });

  it("misses the body for a shoulder on the arm beside the torso, and says to look at the arm poses", async () => {
    const r = await armsCut((lm) => {
      lm.arms.R.shoulder = [310, 870];
    });
    const c = check(r, "decomposition.arm_R.shoulder");
    expect(c).toMatchObject({ pass: false, value: 1, limit: 0 });
    expect(c.hint).toMatch(/stops short of the pivot/);
    expect(c.hint).toMatch(/arm poses in the renders/);
    expect(c.hint).not.toMatch(/move landmarks/);
    expect(r.passed).toBe(true);
  });

  it("tells a fractional shoulder's pixel as the rig does, the pixel its pivot (point plus a half) lies in", async () => {
    // On row 870 the body's paint starts at pixel 329 and the arm's reaches
    // past it. The pivot of 328.9 is 329.4, in 329; that of 328.4, 328.9, in
    // 328.
    const at = async (x: number) => {
      const r = await armsCut((lm) => {
        lm.arms.R.shoulder = [x, 870];
      });
      return check(r, "decomposition.arm_R.shoulder");
    };
    expect((await at(328.9)).value).toBe(0);
    const off = await at(328.4);
    expect(off.value).toBe(1);
    expect(off.hint).toMatch(/not on the body's paint/);
  });

  it("reads 2 for a shoulder inside the arm's box and off both its paint and the body's, naming both", async () => {
    const r = await armsCut((lm) => {
      lm.arms.L.shoulder = [778, 830];
    });
    const c = check(r, "decomposition.arm_L.shoulder");
    expect(c).toMatchObject({ pass: false, value: 2, limit: 0 });
    expect(c.hint).toMatch(
      /^landmarks\.arms\.L\.shoulder is not on arm_L's paint: move .*; landmarks\.arms\.L\.shoulder is not on the body's paint: .*arm poses in the renders$/,
    );
  });

  it("refuses an arms entry with one shoulder declared, naming the missing one, and writes nothing", async () => {
    for (const [given, missing] of [
      ["L", "R"],
      ["R", "L"],
    ]) {
      const lm = characterLandmarks({ arms: true });
      delete lm.arms[missing];
      const out = outDir();
      const layers = await writeDecomposition(tmpDir(), colours, {
        arms: true,
      });
      const r = await cutLayersFromIllustration({
        imagePath: file,
        landmarks: lm,
        outputDir: out,
        decomposition: layers,
      });
      expect(r).toMatchObject({ ok: false });
      expect((r as { error: string }).error).toMatch(
        new RegExp(
          `^decomposition\\.layers\\[\\d+\\]\\.role arms needs landmarks\\.arms\\.${missing}\\.shoulder: `,
        ),
      );
      expect(Object.keys(lm.arms)).toEqual([given]);
      expect(fs.readdirSync(out)).toEqual([]);
    }
  });

  it("reads the share of the arms' pixels over a hole the body's layer left, and warns when it is over the limit", async () => {
    const clean = await armsCut();
    // The hanging arm lies over the backdrop only at its top (from about
    // y 940 it lies over the torso), open to the canvas's edge there; the body
    // layer is whole under both arms, so nothing reads as enclosed.
    expect(check(clean, "decomposition.body.underArms")).toMatchObject({
      level: "warn",
      pass: true,
      limit: 0.1,
    });
    expect(check(clean, "decomposition.body.underArms").value).toBe(0);
    // The helper's small hole reads, under the limit.
    const small = await armsCut(undefined, { bodyHole: true });
    expect(check(small, "decomposition.body.underArms").pass).toBe(true);
    expect(check(small, "decomposition.body.underArms").value).toBeGreaterThan(
      0.005,
    );
    const holed = await armsCut(undefined, { bodyHole: "forearm" });
    const c = check(holed, "decomposition.body.underArms");
    expect(c).toMatchObject({ level: "warn", pass: false, limit: 0.1 });
    expect(c.value).toBeGreaterThan(0.1);
    expect(c.hint).toMatch(/hole/);
    expect(c.hint).toMatch(/nothing stands in for it/);
    expect(c.hint).toMatch(/without decomposition/);
    expect(holed.passed).toBe(true);
  });
});

describe("cutting a picture with arms without the arms layer", () => {
  it("moves nothing with landmarks.arms alone: no arm file, no drawnArms, the same bytes as without it", async () => {
    const file = await picture(colours, { arms: true });
    const input = await writeDecomposition(tmpDir(), colours);
    const [a, b] = [
      await cut(file, characterLandmarks({ arms: true }), input),
      await cut(file, characterLandmarks(), input),
    ];
    expect(a.layers.map((l) => l.role)).toEqual(b.layers.map((l) => l.role));
    expect(a.layers.some((l) => l.role.startsWith("arm_"))).toBe(false);
    expect(a.drawnArms).toBeUndefined();
    for (const l of a.layers) {
      const twin = b.layers.find((m) => m.role === l.role)!;
      expect(fs.readFileSync(l.path).equals(fs.readFileSync(twin.path))).toBe(
        true,
      );
    }
  });

  it("falls back to the landmark cut, the arms on body.png and an earlier cut's arm files removed", async () => {
    const file = await picture(colours, { arms: true });
    const lm = characterLandmarks({ arms: true });
    const out = outDir();
    const input = await writeDecomposition(tmpDir(), colours, { arms: true });
    const first = await cutLayersFromIllustration({
      imagePath: file,
      landmarks: lm,
      outputDir: out,
      decomposition: input,
    });
    expect(first.ok).toBe(true);
    expect(fs.existsSync(`${out}/arm_L.png`)).toBe(true);
    const second = await cutLayersFromIllustration({
      imagePath: file,
      landmarks: lm,
      outputDir: out,
    });
    if (!second.ok) throw new Error(second.error);
    expect(second.drawnArms).toBeUndefined();
    expect(second.layers.some((l) => l.role.startsWith("arm_"))).toBe(false);
    expect(fs.existsSync(`${out}/arm_L.png`)).toBe(false);
    expect(fs.existsSync(`${out}/arm_R.png`)).toBe(false);
    const body = await pixelsOf(layer(second, "body").path);
    expect(body.at(...ARMS.hanging)[3]).toBe(255);
  });
});

describe("refusing an arms layer", () => {
  const nothingNew = (out: string, before: string[]) =>
    expect(fs.readdirSync(out).sort()).toEqual(before);

  it("refuses arms drawn joined, naming the entry and the way back, and writes nothing", async () => {
    const file = await picture(colours, { arms: true });
    const input = await writeDecomposition(tmpDir(), colours, {
      arms: true,
      armsJoined: true,
    });
    const out = outDir();
    const r = await cutLayersFromIllustration({
      imagePath: file,
      landmarks: characterLandmarks({ arms: true }),
      outputDir: out,
      decomposition: input,
    });
    expect(r).toMatchObject({ ok: false });
    const { error } = r as { error: string };
    expect(error).toMatch(
      /^decomposition\.layers\[3\]: arm_[LR] gets no piece/,
    );
    expect(error).toMatch(/cut again without decomposition/);
    expect(fs.readdirSync(out)).toEqual([]);
  });

  /** A cut into a directory an earlier decomposed cut wrote, whose files
   *  must be as they were. */
  async function refusedOver(
    landmarks: Record<string, any>,
    decomposition?: unknown,
  ) {
    const file = await picture(colours, { arms: true });
    const out = outDir();
    const good = await writeDecomposition(tmpDir(), colours, { arms: true });
    const args = { imagePath: file, outputDir: out };
    const first = await cutLayersFromIllustration({
      ...args,
      landmarks: characterLandmarks({ arms: true }),
      decomposition: good,
    });
    expect(first.ok).toBe(true);
    const names = fs.readdirSync(out).sort();
    const bytes = names
      .filter((f) => f.endsWith(".png"))
      .map((f) => fs.readFileSync(`${out}/${f}`));
    const r = await cutLayersFromIllustration({
      ...args,
      landmarks,
      decomposition: decomposition ?? good,
    });
    expect(r.ok).toBe(false);
    nothingNew(out, names);
    names
      .filter((f) => f.endsWith(".png"))
      .forEach((f, k) => {
        expect(fs.readFileSync(`${out}/${f}`).equals(bytes[k]), f).toBe(true);
      });
    return (r as { error: string }).error;
  }

  it("refuses a shoulder on the canvas and outside its composed arm's box, naming the box, and leaves an earlier cut's files", async () => {
    const lm = characterLandmarks({ arms: true });
    lm.arms.R.shoulder = [100, 870];
    const error = await refusedOver(lm);
    expect(error).toMatch(
      /^landmarks\.arms\.R\.shoulder \[100, 870\] is outside the box of the composed arm_R layer \(x 29\d\.\.3\d\d, y 84\d\.\.10\d\d\)/,
    );
    expect(error).toMatch(/move the point onto the shoulder's round/);
  });

  it("refuses an arm whose layer lies wholly off the figure, naming the entry", async () => {
    const input = await writeDecomposition(tmpDir(), colours, { arms: true });
    // A speck in the backdrop beside the right arm's shoulder, nearer it than
    // the left arm's patch is: the speck is all the right arm's paint, and none
    // of it is on the figure.
    const speck = Buffer.alloc(550 * 550 * 4);
    for (let y = 450; y < 470; y++) {
      for (let x = 75; x < 95; x++) {
        speck.set([10, 20, 30, 255], (y * 550 + x) * 4);
      }
    }
    for (let y = 432; y < 440; y++) {
      for (let x = 366; x < 374; x++) {
        speck.set([10, 20, 30, 255], (y * 550 + x) * 4);
      }
    }
    const file = `${tmpDir()}/arms.png`;
    await sharp(speck, { raw: { width: 550, height: 550, channels: 4 } })
      .png()
      .toFile(file);
    const layers = input.layers.map((l) =>
      "role" in l && l.role === "arms" ? { ...l, path: file } : l,
    );
    const lm = characterLandmarks({ arms: true });
    const error = await refusedOver(lm, { layers });
    expect(error).toMatch(/^decomposition\.layers\[3\]: arm_R has no paint/);
  });

  it("does not refuse a shoulder inside the box and off the arm's paint", async () => {
    const lm = characterLandmarks({ arms: true });
    // Above the forearm, in the chest arm's box.
    lm.arms.L.shoulder = [545, 830];
    const file = await picture(colours, { arms: true });
    const input = await writeDecomposition(tmpDir(), colours, { arms: true });
    const r = await cut(file, lm, input);
    expect(r.drawnArms!.L).toEqual({ shoulder: [545, 830] });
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

  it("keeps the features' pixels off a custom part named features", async () => {
    const file = await picture(colours);
    const base = await decomposed(file);
    const input = await writeDecomposition(tmpDir(), colours);
    const rename = (id: string) => (id === "tail_R" ? "features" : id);
    const landmarks = characterLandmarks();
    for (const c of landmarks.customParts) c.id = rename(c.id);
    const renamed = {
      layers: input.layers.map((l) =>
        "parts" in l ? { ...l, parts: l.parts.map(rename) } : l,
      ),
    };
    const r = await cut(file, landmarks, renamed);
    const was = await raw(part(base.r, "tail_R").path);
    const now = await raw(part(r, "features").path);
    expect(now.equals(was)).toBe(true);
    const face = await raw(layer(r, "face").path);
    const faceWas = await raw(layer(base.r, "face").path);
    expect(face.equals(faceWas)).toBe(true);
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

describe("the registration check", () => {
  it("passes a stack laid a few px off, which the registration found and undid", async () => {
    const { r } = await decomposed(await picture(colours), { shift: [3, 2] });
    expect(r.decomposition!.registration).toMatchObject({ dx: -6, dy: -4 });
    expect(check(r, "decomposition.registration").pass).toBe(true);
  });

  it("warns when the layers are not the picture's colours, and passed stays true", async () => {
    const input = await writeDecomposition(tmpDir(), BLACK_ON_PEACH, {});
    const r = await cut(await picture(colours), characterLandmarks(), input);
    const c = check(r, "decomposition.registration");
    expect(c).toMatchObject({ level: "warn", pass: false, limit: 0.8 });
    expect(c.value).toBeLessThan(0.8);
    expect(c.hint).toMatch(/reframed or restyled/);
    expect(r.passed).toBe(true);
  });

  it("warns when the registration ended on the edge of the search, whatever the correlation", async () => {
    const { r } = await decomposed(await picture(colours), { shift: [14, 0] });
    const c = check(r, "decomposition.registration");
    expect(Math.abs(r.decomposition!.registration.dx)).toBeGreaterThanOrEqual(
      28,
    );
    expect(c.pass).toBe(false);
    expect(c.hint).toMatch(/edge of the search/);
  });
});

describe("the back hair's check below the head", () => {
  it("warns when the back hair's layer runs on below shellLower and was left out", async () => {
    const lm = characterLandmarks();
    // Higher than the face's chin, so the hair beside and below it is left out.
    lm.shellLower = [
      [300, 420],
      [330, 500],
      [420, 540],
      [550, 560],
      [680, 540],
      [770, 500],
      [800, 420],
    ];
    const { r } = await decomposed(
      await picture(colours),
      { longBack: true },
      lm,
    );
    const c = check(r, "decomposition.hair_back.below");
    expect(c).toMatchObject({ level: "warn", pass: false, limit: 0.1 });
    expect(c.value).toBeGreaterThan(0.1);
    expect(c.hint).toMatch(/lower landmarks\.shellLower/);
    expect(check(r, "decomposition.hair_back.hole").pass).toBe(true);
    expect(r.passed).toBe(true);
  });
});

describe("a decomposed cut whose seeds fail", () => {
  it("still ends CUT FAIL: the decomposition's checks never mask a fail-level one", async () => {
    const lm = characterLandmarks();
    lm.skinSeeds.push([550, 230]);
    const { r } = await decomposed(await picture(colours), {}, lm);
    expect(check(r, "seeds").pass).toBe(false);
    expect(r.passed).toBe(false);
    expect(r.checks.map((c) => c.id).slice(-5)).toEqual(DECOMPOSITION_CHECKS);
  });
});
