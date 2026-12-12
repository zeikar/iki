import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import path from "node:path";
import sharp from "sharp";
import {
  characterLandmarks,
  PINK_ON_PEACH,
  SLIVERS,
} from "./helpers/illustration-character";
import {
  check,
  coverAt,
  cut,
  CUT_HOOK_TIMEOUT,
  picture,
  pixelsOf,
  removeCutDirs,
  tmpDir,
  W,
  type Ok,
} from "./helpers/illustration-cut";

afterAll(removeCutDirs);
vi.setConfig({ testTimeout: CUT_HOOK_TIMEOUT });

/** The `[x, y] (n px)` entries of the hint part that starts with `lead`. */
function listed(hint: string, lead: RegExp): [number, number, number][] {
  const part = hint.split("; ").find((p) => lead.test(p)) ?? "";
  return [...part.matchAll(/\[(\d+), (\d+)\] \((\d+) px\)/g)].map((m) => [
    Number(m[1]),
    Number(m[2]),
    Number(m[3]),
  ]);
}

const LIKELY_GAPS = /^\d+ likely gaps? /;
const LEFT = /^\d+ other regions? left /;
const HELD = /^\d+ regions? beside clear backdrop within the key's reach /;
const streakAt = (x: number, y: number) =>
  x >= SLIVERS.streak.x0 &&
  x <= SLIVERS.streak.x1 &&
  y >= SLIVERS.streak.y0 - 1 &&
  y <= SLIVERS.streak.y1;
const stripAt = (x: number, y: number) =>
  x >= SLIVERS.strip.x0 &&
  x <= SLIVERS.strip.x1 &&
  y >= SLIVERS.strip.y0 &&
  y <= SLIVERS.strip.y1;
const discAt = (
  d: { cx: number; cy: number; r: number },
  x: number,
  y: number,
) => Math.hypot(x - d.cx, y - d.cy) <= d.r;

/** The least and the most any layer's alpha is over the strip's interior,
 *  its pixels one px in from the shape's edge. */
async function interiorCover(
  r: Ok,
  shape: { x0: number; x1: number; y0: number; y1: number } = SLIVERS.strip,
): Promise<{ min: number; max: number }> {
  const { x0, x1, y0, y1 } = shape;
  const files = [
    ...r.layers.map((l) => l.path),
    ...r.customParts.map((p) => p.path),
  ];
  const layers = await Promise.all(files.map((f) => pixelsOf(f)));
  let min = 255;
  let max = 0;
  for (let y = y0 + 1; y <= y1 - 1; y++) {
    for (let x = x0 + 1; x <= x1 - 1; x++) {
      // The most any layer covers the pixel; the stack is clear only if
      // every layer is, and the picture's paint is there if one layer has it.
      const cover = Math.max(...layers.map((l) => l.at(x, y)[3]));
      min = Math.min(min, cover);
      max = Math.max(max, cover);
    }
  }
  return { min, max };
}

describe("the pockets check on small gaps beside clear backdrop", () => {
  let file: string;
  let first: Ok;
  beforeAll(async () => {
    file = await picture(PINK_ON_PEACH, { slivers: true });
    first = await cut(file);
  }, CUT_HOOK_TIMEOUT);

  it("leaves every small region painted, lists the strip as a likely gap and the streak and the torso's disc among the other regions, and not the deep disc", async () => {
    const pockets = check(first, "pockets");
    expect(pockets).toMatchObject({ level: "warn", pass: false, keyed: [] });
    // The strip a likely gap, the torso's disc and the pale streak left.
    expect(pockets.value).toBe(3);

    const likely = listed(pockets.hint, LIKELY_GAPS);
    expect(likely).toHaveLength(1);
    expect(stripAt(likely[0][0], likely[0][1])).toBe(true);
    expect(likely[0][2]).toBeGreaterThan(30);
    expect(likely[0][2]).toBeLessThan(200);
    // Nothing under POCKET_PX is keyed on its own: the strip's interior
    // stays opaque in every layer, as the picture has it.
    expect(await interiorCover(first)).toEqual({ min: 255, max: 255 });

    const left = listed(pockets.hint, LEFT);
    expect(left).toHaveLength(2);
    const disc = left.filter(([x, y]) =>
      discAt({ ...SLIVERS.torso, r: SLIVERS.torso.r + 2 }, x, y),
    );
    expect(disc).toHaveLength(1);
    // The streak shows no backdrop of its own (20 off it, KEY_T0 is 14).
    expect(left.filter(([x, y]) => streakAt(x, y))).toHaveLength(1);
    expect(await interiorCover(first, SLIVERS.streak)).toEqual({
      min: 255,
      max: 255,
    });
    expect(
      Math.max(...(await coverAt(first, SLIVERS.torso.cx, SLIVERS.torso.cy))),
    ).toBe(255);

    // The deep disc is no one's business: opaque, and nowhere in the hint.
    expect(
      Math.max(...(await coverAt(first, SLIVERS.deep.cx, SLIVERS.deep.cy))),
    ).toBe(255);
    for (const [x, y] of [...likely, ...left]) {
      expect(discAt({ ...SLIVERS.deep, r: 20 }, x, y)).toBe(false);
    }
  });

  it("clears the strip and the torso's disc when their listed points are given as backgroundSeeds, and lists neither again", async () => {
    const pockets = check(first, "pockets");
    const [sx, sy] = listed(pockets.hint, LIKELY_GAPS)[0];
    const [tx, ty] = listed(pockets.hint, LEFT).find(([x, y]) =>
      discAt({ ...SLIVERS.torso, r: SLIVERS.torso.r + 2 }, x, y),
    )!;
    const lm = characterLandmarks();
    lm.backgroundSeeds = [
      [sx, sy],
      [tx, ty],
    ];
    const r = await cut(file, lm);

    expect((await interiorCover(r)).max).toBe(0);
    for (const a of await coverAt(r, SLIVERS.torso.cx, SLIVERS.torso.cy)) {
      expect(a).toBe(0);
    }
    const again = check(r, "pockets");
    expect(listed(again.hint, LIKELY_GAPS)).toEqual([]);
    const left = listed(again.hint, LEFT);
    expect(left).toHaveLength(1);
    expect(streakAt(left[0][0], left[0][1])).toBe(true);
    expect(again.value).toBe(1);
  });
});

describe("the pockets check on a pale streak with a pixel of the backdrop's colour", () => {
  it("leaves the whole streak opaque in every layer, whatever it lists", async () => {
    const file = await picture(PINK_ON_PEACH, { slivers: "bright" });
    const r = await cut(file);
    expect(await interiorCover(r, SLIVERS.streak)).toEqual({
      min: 255,
      max: 255,
    });
    expect(check(r, "pockets").pass).toBe(false);
  });
});

describe("the pockets check on a small gap within the reach of a declared point", () => {
  const mid: [number, number] = [
    (SLIVERS.strip.x0 + SLIVERS.strip.x1) >> 1,
    (SLIVERS.strip.y0 + SLIVERS.strip.y1) >> 1,
  ];
  type Lm = ReturnType<typeof characterLandmarks>;
  /** The picture is 550 px wide on the 1100 px canvas, so the reach is 19. */
  const REACH = 19;
  const below = (dy: number): [number, number] => [
    mid[0],
    SLIVERS.strip.y1 + dy,
  ];
  const declared: [string, (lm: Lm) => void][] = [
    [
      "a hair highlight sample on it",
      (lm) => (lm.samples.hair.highlight = [mid]),
    ],
    ["a skin seed on it", (lm) => lm.skinSeeds.push(mid)],
    ["a body seed on it", (lm) => lm.bodySeeds.push(mid)],
    ["a paint seed on it", (lm) => (lm.paintSeeds = [mid])],
    [
      "a hair highlight sample 5 px beyond its edge",
      (lm) => (lm.samples.hair.highlight = [below(5)]),
    ],
    [
      "a hair highlight sample at the reach beyond its edge",
      (lm) => (lm.samples.hair.highlight = [below(REACH)]),
    ],
  ];

  it.each(declared)(
    "holds the strip, opaque and with no point to seed, in its own clause, not among the likely or other regions, when %s",
    async (_name, declare) => {
      const file = await picture(PINK_ON_PEACH, { slivers: true });
      const lm = characterLandmarks();
      declare(lm);
      const r = await cut(file, lm);
      expect((await interiorCover(r)).min).toBe(255);
      const pockets = check(r, "pockets");
      expect(
        listed(pockets.hint, LIKELY_GAPS).filter(([x, y]) => stripAt(x, y)),
      ).toEqual([]);
      const held = listed(pockets.hint, HELD);
      expect(held.filter(([x, y]) => stripAt(x, y))).toHaveLength(1);
      expect(
        listed(pockets.hint, LEFT).filter(([x, y]) => stripAt(x, y)),
      ).toEqual([]);
      expect(pockets.hint).toMatch(/listed for a look, with no point to seed/);
      expect(pockets.hint).not.toMatch(/move the declared/);
      expect(pockets.value).toBeGreaterThanOrEqual(3);
    },
  );

  it("lists the strip as a likely gap again when the declared point is one px past the reach", async () => {
    const file = await picture(PINK_ON_PEACH, { slivers: true });
    const lm = characterLandmarks();
    lm.samples.hair.highlight = [below(REACH + 1)];
    const pockets = check(await cut(file, lm), "pockets");
    expect(
      listed(pockets.hint, LIKELY_GAPS).filter(([x, y]) => stripAt(x, y)),
    ).toHaveLength(1);
    expect(
      listed(pockets.hint, HELD).filter(([x, y]) => stripAt(x, y)),
    ).toEqual([]);
  });
});

describe("the pockets check on a pocket the picture parts and on many pockets", () => {
  /** The character's picture at twice the canvas (nearest), `draw` given the
   *  RGB data and its width, to draw into. */
  async function enlarged(
    draw: (data: Buffer, side: number) => void,
    side: number,
  ): Promise<string> {
    const { data, info } = await sharp(await picture(PINK_ON_PEACH))
      .resize(side, side, { kernel: "nearest" })
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    draw(data, info.width);
    const out = path.join(tmpDir(), "enlarged.png");
    await sharp(data, { raw: { ...info, channels: 3 } })
      .png()
      .toFile(out);
    return out;
  }

  const INK = [70, 40, 50];
  const BACK = PINK_ON_PEACH.backdrop;
  /** A disc of the backdrop's colour in a ring of ink, centre and radius in
   *  canvas px, drawn at `k` picture px per canvas px. */
  const disc = (
    data: Buffer,
    side: number,
    k: number,
    cx: number,
    cy: number,
    r: number,
  ) => {
    for (let y = 0; y < side; y++) {
      for (let x = 0; x < side; x++) {
        const d = Math.hypot((x + 0.5) / k - cx, (y + 0.5) / k - cy);
        if (d <= r + 4) data.set(d <= r ? BACK : INK, (y * side + x) * 3);
      }
    }
  };

  it("names the pocket at one point and lists the half it does not flood, past a divider the canvas does not show", async () => {
    // A pocket on the torso's left rim, parted by a divider one picture px
    // wide on an even picture row (the canvas samples odd ones), just past
    // KEY_FLOOD from the backdrop: a seed floods one half only.
    const cx = 312;
    const cy = 1040;
    const file = await enlarged((data, side) => {
      disc(data, side, 2, cx, cy, 22);
      const divider = [BACK[0] - 34, BACK[1], BACK[2]];
      for (let x = 0; x < side; x++) {
        const y = 2 * cy;
        const i = (y * side + x) * 3;
        if (Math.hypot((x + 0.5) / 2 - cx, (y + 0.5) / 2 - cy) <= 22) {
          data.set(divider, i);
        }
      }
    }, 2 * W);
    const pockets = check(await cut(file), "pockets");
    const named = listed(
      pockets.hint,
      /^1 region of backdrop-coloured paint the border flood cannot reach/,
    );
    const left = listed(pockets.hint, LEFT);
    expect(named).toHaveLength(1);
    expect(left).toHaveLength(1);
    expect(pockets.value).toBe(2);
    // On the two sides of the divider.
    expect(Math.sign(named[0][1] - cy)).toBe(-Math.sign(left[0][1] - cy));
  });

  it("holds two pockets a bridge the canvas does not show joins when a paint seed lies in one, and names neither for backgroundSeeds", async () => {
    // Two discs on the torso's left rim, 90 px apart, joined by a column one
    // picture px wide on an even picture column (the canvas samples odd
    // ones): two pockets on the canvas, one region of the picture, which a
    // seed in either floods whole.
    const discs: [number, number][] = [
      [311, 920],
      [304, 1010],
    ];
    const file = await enlarged((data, side) => {
      for (const [x, y] of discs) disc(data, side, 2, x, y, 14);
      for (let y = 2 * (920 + 10); y < 2 * (1010 - 10); y++) {
        data.set(BACK, (y * side + 2 * 308) * 3);
      }
    }, 2 * W);
    const lm = characterLandmarks();
    lm.paintSeeds = [discs[0]];
    const pockets = check(await cut(file, lm), "pockets");
    expect(pockets.keyed).toEqual([]);
    const seedPart = pockets.hint
      .split("; ")
      .filter((p) => /landmarks\.backgroundSeeds/.test(p))
      .join("; ");
    const seeded = [...seedPart.matchAll(/\[(\d+), (\d+)\]/g)].map((m) =>
      Number(m[2]),
    );
    for (const [, y] of discs) {
      expect(seeded.filter((sy) => Math.abs(sy - y) < 15)).toEqual([]);
    }
    const held = listed(pockets.hint, HELD);
    for (const [, y] of discs) {
      expect(held.filter(([, hy]) => Math.abs(hy - y) < 15)).toHaveLength(1);
    }
  });

  // Tried at the canvas's own size: the discs' rims then read as two more
  // regions (value 8), so it stays on the picture twice the canvas.
  it("counts six pockets, prints five, and has no regions-left part", async () => {
    const file = await enlarged((data, side) => {
      // Three on each rim of the torso, as far apart as the rim lets them be.
      for (const [x, y] of [
        [331, 840],
        [311, 920],
        [304, 1010],
        [769, 840],
        [789, 920],
        [796, 1010],
      ]) {
        disc(data, side, 2, x, y, 14);
      }
    }, 2 * W);
    const pockets = check(await cut(file), "pockets");
    expect(pockets.value).toBe(6);
    const named = listed(pockets.hint, /^6 regions of backdrop-coloured paint/);
    expect(named).toHaveLength(5);
    expect(pockets.hint).toMatch(/the largest 5 at/);
    expect(pockets.hint.split("; ").some((p) => LEFT.test(p))).toBe(false);
  });
});
