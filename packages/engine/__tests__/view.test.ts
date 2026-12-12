import { describe, expect, it } from "vitest";
import { scale, type Affine } from "../src/affine";
import {
  checkedView,
  projectPixel,
  projectView,
  type IkiView,
} from "../src/view";

// Model-space point -> clip space through an Affine.
function apply(m: Affine, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

describe("projectView", () => {
  it("the model-box view is exactly the plain fit scale, with +0 offsets", () => {
    const w = 700;
    const h = 700;
    const fit = Math.min(w / 1100, h / 1100);
    const m = projectView(w, h, { x: 0, y: 0, width: 1100, height: 1100 });
    expect(m).toEqual(scale((fit * 2) / w, (fit * 2) / h));
  });

  it("a view 2.5x the width in a tall viewport fits like a bust", () => {
    const m = projectView(2800, 3812, {
      x: 0,
      y: 0,
      width: 2750,
      height: 3742,
    });
    // The fit is the same double as a 1120-wide bust canvas on a 1100 model.
    expect(m[0]).toBe((2 * (1120 / 1100)) / 2800);
    expect(apply(m, 1375, 0)[0]).toBeCloseTo(1, 12);
    expect(apply(m, -1375, 0)[0]).toBeCloseTo(-1, 12);
    expect(Math.abs(apply(m, 0, 1871)[1])).toBeLessThan(1);
    expect(apply(m, 550, 0)[0]).toBeCloseTo(0.4, 12);
  });

  it("a wide viewport with a tall view fits by height", () => {
    const m = projectView(2000, 1000, { x: 0, y: 0, width: 500, height: 1000 });
    expect(apply(m, 0, 500)[1]).toBeCloseTo(1, 12);
    expect(apply(m, 250, 0)[0]).toBeLessThan(1);
  });

  it("an off-centre view maps its centre to the middle; a crop scales up", () => {
    const view = { x: 100, y: 300, width: 200, height: 200 };
    const m = projectView(800, 800, view);
    const [cx, cy] = apply(m, 100, 300);
    expect(Math.abs(cx)).toBe(0);
    expect(Math.abs(cy)).toBe(0);
    expect(apply(m, 200, 300)[0]).toBeCloseTo(1, 12);
    expect(apply(m, 100, 200)[1]).toBeCloseTo(-1, 12);
  });
});

describe("checkedView", () => {
  it("returns a copy", () => {
    const input = { x: 1, y: 2, width: 3, height: 4 };
    const out = checkedView(input);
    input.width = 99;
    expect(out).toEqual({ x: 1, y: 2, width: 3, height: 4 });
  });

  it("throws on bad numbers", () => {
    const ok = { x: 0, y: 0, width: 1, height: 1 };
    expect(() => checkedView({ ...ok, x: NaN })).toThrow(/setView/);
    expect(() => checkedView({ ...ok, x: Infinity })).toThrow(/setView/);
    expect(() => checkedView({ ...ok, y: NaN })).toThrow(/setView/);
    expect(() => checkedView({ ...ok, width: 0 })).toThrow(/setView/);
    expect(() => checkedView({ ...ok, width: -1 })).toThrow(/setView/);
    expect(() => checkedView({ ...ok, height: Infinity })).toThrow(/setView/);
  });
});

describe("projectPixel", () => {
  // The model point projectView puts at the centre of device pixel (px, py)
  // (from the top-left, y down) of a w x h frame.
  function pixelCentre(
    w: number,
    h: number,
    view: IkiView,
    px: number,
    py: number,
  ): [number, number] {
    const fit = Math.min(w / view.width, h / view.height);
    return [
      view.x + (px + 0.5 - w / 2) / fit,
      view.y - (py + 0.5 - h / 2) / fit,
    ];
  }

  const cases: [string, number, number, IkiView][] = [
    ["the model-box view", 400, 800, { x: 0, y: 0, width: 1100, height: 3692 }],
    [
      "an off-centre crop",
      300,
      300,
      { x: 100, y: 1400, width: 900, height: 1000 },
    ],
    [
      "a letterboxed viewport",
      1000,
      200,
      { x: 0, y: 0, width: 100, height: 400 },
    ],
  ];

  for (const [name, w, h, view] of cases) {
    it(`puts the pixel's centre at the origin and its corners at (+-1, +-1): ${name}`, () => {
      const project = projectView(w, h, view);
      const fit = Math.min(w / view.width, h / view.height);
      for (const [px, py] of [
        [0, 0],
        [w - 1, h - 1],
        [Math.floor(w / 3), Math.floor(h / 2)],
      ]) {
        const pixel = projectPixel(w, h, view, px, py);
        const [mx, my] = pixelCentre(w, h, view, px, py);
        const [cx, cy] = apply(pixel, mx, my);
        expect(cx).toBeCloseTo(0, 9);
        expect(cy).toBeCloseTo(0, 9);
        // Corners: half a pixel is 0.5 / fit model units; y up in the model.
        const half = 0.5 / fit;
        for (const [sx, sy] of [
          [-1, -1],
          [1, -1],
          [-1, 1],
          [1, 1],
        ]) {
          const [x, y] = apply(pixel, mx + sx * half, my + sy * half);
          expect(x).toBeCloseTo(sx, 9);
          expect(y).toBeCloseTo(sy, 9);
        }
        // The neighbouring pixel's centre is two clip units away.
        const [nx] = apply(pixel, ...pixelCentre(w, h, view, px + 1, py));
        expect(nx).toBeCloseTo(2, 9);
        const [, ny] = apply(pixel, ...pixelCentre(w, h, view, px, py + 1));
        expect(ny).toBeCloseTo(-2, 9);
      }
    });
  }

  it("keeps +y up in the model while the pixel row grows down", () => {
    const view = { x: 0, y: 0, width: 100, height: 100 };
    // Row 0 is the top: a point high in the model is inside it, a low one is not.
    const top = projectPixel(10, 10, view, 5, 0);
    expect(apply(top, 0, 45)[1]).toBeCloseTo(0, 9);
    expect(apply(top, 0, -45)[1]).toBeLessThan(-1);
    const bottom = projectPixel(10, 10, view, 5, 9);
    expect(apply(bottom, 0, -45)[1]).toBeCloseTo(0, 9);
  });
});
