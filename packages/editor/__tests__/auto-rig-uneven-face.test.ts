import { describe, expect, it } from "vitest";
import {
  createLayerSetMeasurer,
  generateIkiFromLayerSet,
  type GenerateOptions,
} from "@ikijs/editor";
import { buildHeadFrame } from "../src/auto-rig/head";
import { landVertices, signedAreas, triangles, X30 } from "./helpers/head-rig";

// Faces whose two sides differ, drawn pixel by pixel and measured as a host
// measures them: the face mesh has to cover the paint whichever side it is on.

const W = 600;
const H = 760;
/** The head's middle column. */
const MID = 300;

type Inside = (x: number, y: number) => boolean;

const box =
  (x0: number, y0: number, w: number, h: number): Inside =>
  (x, y) =>
    x >= x0 && x < x0 + w && y >= y0 && y < y0 + h;

function paint(inside: Inside): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++)
      if (inside(x + 0.5, y + 0.5))
        rgba.set([250, 210, 190, 255], (y * W + x) * 4);
  return rgba;
}

interface Head {
  /** The sides an ear is drawn on: −1 the viewer's left. */
  ears: (-1 | 1)[];
  /** A neck below the jaw. */
  neck?: boolean;
  /** Turned about the head's middle, degrees. */
  tilt?: number;
  /** An oval skull instead of a straight-sided one. */
  oval?: boolean;
  /** The jaw's sides meet in a point, this far off the middle column. */
  point?: number;
  /** Half an ear's height. */
  earHalf?: number;
  /** How far the eyes lie off the middle column. */
  eyes?: number;
  /** Paint of its own beside the head, x from the middle column. */
  extra?: Inside;
}

/** A skull 240 wide from row 120, straight to row 280, its jaw an arc in to
 *  the chin at row 424; ears 50 px past its sides on rows 208–280. */
function headOf({
  ears,
  neck = false,
  tilt = 0,
  oval = false,
  point,
  earHalf = 36,
  extra,
}: Head): Inside {
  const a = (-tilt * Math.PI) / 180;
  return (px, py) => {
    const [dx, dy] = [px - MID, py - 260];
    const x = dx * Math.cos(a) - dy * Math.sin(a);
    const y = dx * Math.sin(a) + dy * Math.cos(a) + 260;
    if (neck && Math.abs(x) < 45 && y > 300 && y < 520) return true;
    if (
      ears.some(
        (s) => ((x - s * 126) / 44) ** 2 + ((y - 244) / earHalf) ** 2 < 1,
      )
    )
      return true;
    if (extra?.(x, y)) return true;
    if (y < 120 || y > 424) return false;
    if (oval) return (x / 120) ** 2 + ((y - 262) / 162) ** 2 < 1;
    const t = Math.max(0, (y - 280) / 144);
    if (point !== undefined) return Math.abs(x - point * t) < 120 * (1 - t * t);
    return Math.abs(x) < 120 * Math.sqrt(1 - t * t);
  };
}

function rigOf(head: Head, rigPlan?: GenerateOptions["rigPlan"]) {
  const measure = createLayerSetMeasurer({ width: W, height: H });
  const face = paint(headOf(head));
  const drawn: Record<string, Uint8ClampedArray> = {
    hair_back: paint(box(140, 60, 320, 400)),
    body: paint(box(180, 430, 240, 320)),
    face,
    eye_R: paint(box(210 + (head.eyes ?? 0), 240, 56, 32)),
    eye_L: paint(box(334 + (head.eyes ?? 0), 240, 56, 32)),
    nose: paint(box(296, 290, 8, 12)),
    mouth: paint(box(276, 330, 48, 10)),
  };
  for (const [role, rgba] of Object.entries(drawn))
    measure.add({ role, fileName: `${role}.png`, rgba });
  const { layers, turnOptions } = measure.finish();
  const model = generateIkiFromLayerSet(
    layers,
    { width: W, height: H },
    { ...turnOptions, rigPlan },
  );
  return { model, face, layers };
}

/** The share of the face's paint, from canvas row `from` down, no triangle
 *  of its mesh samples. */
function lostShare(
  { model, face, layers }: ReturnType<typeof rigOf>,
  from = 0,
): number {
  const { x, y, w, h } = layers.find((l) => l.role === "face")!.bbox;
  const { uvs, indices } = model.parts.find((p) => p.id === "face")!.mesh!;
  const covered = new Uint8Array(W * H);
  for (const t of triangles(indices)) {
    const [a, b, c] = t.map((k) => [
      x + uvs[2 * k] * w,
      y + uvs[2 * k + 1] * h,
    ]);
    const xs = [a[0], b[0], c[0]];
    const ys = [a[1], b[1], c[1]];
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
    if (area === 0) continue;
    for (let r = Math.floor(Math.min(...ys)); r <= Math.max(...ys); r++) {
      for (let k = Math.floor(Math.min(...xs)); k <= Math.max(...xs); k++) {
        const [px, py] = [k + 0.5, r + 0.5];
        const side = (p: number[], q: number[]) =>
          ((q[0] - p[0]) * (py - p[1]) - (px - p[0]) * (q[1] - p[1])) / area;
        if (side(a, b) >= 0 && side(b, c) >= 0 && side(c, a) >= 0)
          covered[r * W + k] = 1;
      }
    }
  }
  let painted = 0;
  let lost = 0;
  for (let i = from * W; i < W * H; i++) {
    if (face[i * 4 + 3] < 128) continue;
    painted++;
    if (!covered[i]) lost++;
  }
  return lost / painted;
}

/** The face's triangles a turn to `ax` turns over, as their signed areas. */
function foldsAt({ model }: ReturnType<typeof rigOf>, ax: number): number[] {
  const { indices } = model.parts.find((p) => p.id === "face")!.mesh!;
  const rest = signedAreas(landVertices(model, "face"), indices);
  return signedAreas(landVertices(model, "face", X30(ax)), indices).filter(
    (area, i) => area * rest[i] < 0,
  );
}

/** The rig plan and the frame options of each head motion. */
const MOTIONS = [
  ["projected", undefined, { projected: true }],
  ["parallax", { turn: { angle: 0 } }, {}],
] as const;

const HEADS: [string, Head][] = [false, true].flatMap((neck) =>
  (
    [
      ["both ears", [-1, 1]],
      ["no ears", []],
      ["an ear on the left", [-1]],
      ["an ear on the right", [1]],
    ] as [string, Head["ears"]][]
  ).map(([name, ears]): [string, Head] => [
    `${name}${neck ? ", a neck" : ""}`,
    { ears, neck },
  ]),
);

describe("a face whose sides differ", () => {
  for (const [name, head] of HEADS) {
    for (const angle of [0, 30]) {
      it(`covers the paint and turns unfolded: ${name}, turn.angle ${angle}`, () => {
        const rig = rigOf(head, { turn: { angle } });
        expect(lostShare(rig)).toBeLessThan(0.005);
        for (const ax of [-30, 30])
          expect(foldsAt(rig, ax), `AngleX ${ax}`).toEqual([]);
      });
    }
  }

  it("keeps the axis down the middle of the head, not of its crop", () => {
    for (const [name, head] of HEADS) {
      const { layers } = rigOf(head);
      const frame = buildHeadFrame(layers, {});
      expect(Math.abs(frame.axisX - (MID - W / 2)), name).toBeLessThan(1);
      expect(Math.abs(frame.headMax - 120), name).toBeLessThan(1.5);
    }
  });

  it("gives the bare side no ear island", () => {
    for (const side of [-1, 1] as const) {
      const { layers } = rigOf({ ears: [side] });
      const frame = buildHeadFrame(layers, {});
      expect(Math.abs(frame.earOn(side)!.outer - 170)).toBeLessThan(1);
      expect(frame.earOn(side < 0 ? 1 : -1)).toBeUndefined();
    }
    const pair = buildHeadFrame(rigOf({ ears: [-1, 1] }).layers, {});
    expect(pair.earOn(1)).toBe(pair.earOn(-1));
  });

  it("finds the middle of an oval head, and of one with a tall ear", () => {
    for (const [motion, plan, opts] of MOTIONS) {
      for (const neck of [false, true]) {
        for (const [oval, earHalf] of [
          [true, 36],
          [true, 50],
          [false, 58],
        ] as const) {
          // With a neck the tall ear starts above the rows either motion
          // looks for one in.
          if (neck && earHalf > 36) continue;
          const rig = rigOf({ ears: [1], neck, oval, earHalf }, plan);
          const at = `${motion}, oval ${oval}, ear ${2 * earHalf}, neck ${neck}`;
          const frame = buildHeadFrame(rig.layers, opts);
          expect.soft(frame.earOn(-1), at).toBeUndefined();
          expect.soft(frame.earOn(1), at).toBeDefined();
          expect.soft(Math.abs(frame.axisX), at).toBeLessThan(1);
          expect.soft(lostShare(rig), at).toBeLessThan(0.005);
        }
      }
    }
  });

  it("reads two ears of different shapes as a pair", () => {
    // The left ear about as wide as the right, its lobe sloping back to the
    // cheek too evenly to step in; the eyes a little off the middle.
    for (const neck of [false, true])
      for (const slope of [50, 70, 90])
        for (const reach of [44, 48, 50])
          for (const eyes of [0, -3]) {
            const lobe: Inside = (x, y) =>
              y > 208 &&
              y < 230 + slope &&
              x < 0 &&
              x > -120 - reach * (1 - Math.max(0, (y - 230) / slope));
            const { layers } = rigOf({ ears: [1], neck, extra: lobe, eyes });
            for (const [motion, , opts] of MOTIONS) {
              const frame = buildHeadFrame(layers, opts);
              const at = `${motion}, neck ${neck}, slope ${slope}, reach ${reach}, eyes ${eyes}`;
              expect.soft(!frame.earOn(1) === !frame.earOn(-1), at).toBe(true);
              expect.soft(Math.abs(frame.axisX), at).toBeLessThan(4);
            }
          }
  });

  it("keeps a pair whose one side also juts out over its ear", () => {
    // A strip of temple on the left, ending just over the ear. Only that
    // side's own rows show it as a step: a half-width halves it.
    const temple: Inside = (x, y) =>
      y > 184 && y < 205 && x < 0 && x > -128 - (8 * (y - 184)) / 21;
    const { layers } = rigOf({ ears: [-1, 1], extra: temple });
    for (const [, , opts] of MOTIONS) {
      const frame = buildHeadFrame(layers, opts);
      expect(frame.earOn(-1)).toBeDefined();
      expect(frame.earOn(-1)).toBe(frame.earOn(1));
    }
  });

  it("finds a lone ear whose lobe slopes back to the cheek", () => {
    for (const slope of [20, 30]) {
      const lobe: Inside = (x, y) =>
        y > 208 &&
        y < 244 + slope &&
        x > 0 &&
        x < 120 + 50 * (1 - Math.max(0, (y - 244) / slope));
      for (const [motion, plan] of MOTIONS) {
        const rig = rigOf({ ears: [], neck: true, extra: lobe }, plan);
        expect
          .soft(lostShare(rig), `${motion}, slope ${slope}`)
          .toBeLessThan(0.005);
      }
    }
  });

  it("takes no two small bumps at different heights for ears", () => {
    for (const px of [4, 5, 6]) {
      const bumps: Inside = (x, y) =>
        x > 0
          ? x < 120 + px && y > 225 && y < 249
          : x > -120 - px && y > 256 && y < 279;
      const { layers } = rigOf({ ears: [], extra: bumps });
      const frame = buildHeadFrame(layers, {});
      expect
        .soft(frame.earOn(-1) ?? frame.earOn(1), `${px} px`)
        .toBeUndefined();
    }
  });

  it("takes no small bump on one side for an ear", () => {
    for (const px of [4, 5, 6]) {
      const bump: Inside = (x, y) =>
        x > 0 && x < 120 + px && y > 230 && y < 254;
      const { layers } = rigOf({ ears: [], extra: bump });
      expect
        .soft(buildHeadFrame(layers, {}).earOn(1), `${px} px`)
        .toBeUndefined();
    }
  });

  it("leaves a tilted cheek whole when the crown extends past the ear", () => {
    for (const tilt of [-15, -11, 11, 15]) {
      for (const side of [-1, 1] as const) {
        const rig = rigOf({ ears: [side], tilt });
        const frame = buildHeadFrame(rig.layers, { projected: true });
        const at = `ear ${side}, tilt ${tilt}`;
        expect.soft(frame.earOn(side), at).toBeDefined();
        expect.soft(frame.earOn(side === 1 ? -1 : 1), at).toBeUndefined();
        expect.soft(lostShare(rig), at).toBeLessThan(0.006);
      }
    }
  });

  it("keeps the bare crown and cheeks of a tilted head open on a full turn", () => {
    const heads: Head[] = [
      ...[-12, -8, 8, 12].map((tilt) => ({ ears: [], tilt })),
      { ears: [-1], tilt: -4 },
      { ears: [-1], tilt: -11, oval: true },
      { ears: [1], tilt: 4 },
      { ears: [1], tilt: 11, oval: true },
    ];
    for (const head of heads) {
      const rig = rigOf(head);
      expect.soft(lostShare(rig), JSON.stringify(head)).toBeLessThan(0.006);
      const { model } = rig;
      const { indices } = model.parts.find((p) => p.id === "face")!.mesh!;
      const rest = signedAreas(landVertices(model, "face"), indices);
      for (const ax of [-30, 30]) {
        for (const ay of [-30, 0, 10, 20, 30]) {
          const pose = { ...X30(ax), ParamAngleY: ay };
          const areas = signedAreas(landVertices(model, "face", pose), indices);
          const ratio = Math.min(...areas.map((a, i) => a / rest[i]));
          expect(
            ratio,
            `${JSON.stringify(head)} at ${ax}, ${ay}`,
          ).toBeGreaterThan(0.1);
        }
      }
    }
  });

  it("covers a tilted head and turns it unfolded", () => {
    for (const neck of [false, true])
      for (const ears of [[-1, 1], [1]] as Head["ears"][])
        for (const oval of [false, true])
          for (const tilt of [-8, 8])
            for (const angle of [0, 30]) {
              const rig = rigOf(
                { ears, neck, tilt, oval },
                { turn: { angle } },
              );
              const at = `ears ${ears}, neck ${neck}, oval ${oval}, tilt ${tilt}, angle ${angle}`;
              expect.soft(lostShare(rig), at).toBeLessThan(0.006);
              if (ears.length === 2)
                for (const ax of [-30, 30])
                  expect.soft(foldsAt(rig, ax), `${at}, ${ax}`).toEqual([]);
            }
  });
});

describe("the chin's tip", () => {
  it("keeps the tip of a pointed chin, on the axis or beside it", () => {
    // Off the axis only where the sides are read apart: in parallax a pair's
    // cut is mirrored about it.
    for (const [ears, point] of [
      [[-1, 1], 0],
      [[1], 0],
      [[1], 7],
      [[1], -13],
    ] as [Head["ears"], number][]) {
      for (const [motion, plan] of MOTIONS) {
        const rig = rigOf({ ears, point }, plan);
        expect
          .soft(lostShare(rig, 412), `${motion}, ears ${ears}, point ${point}`)
          .toBeLessThan(0.02);
      }
    }
  });
});
