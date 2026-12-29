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
  /** An oval skull instead of a straight-sided one. */
  oval?: boolean;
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
  oval = false,
  earHalf = 36,
  extra,
}: Head): Inside {
  return (px, y) => {
    const x = px - MID;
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

/** The share of the face's paint no triangle of its mesh samples. */
function lostShare({ model, face, layers }: ReturnType<typeof rigOf>): number {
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
  for (let i = 0; i < W * H; i++) {
    if (face[i * 4 + 3] < 128) continue;
    painted++;
    if (!covered[i]) lost++;
  }
  return lost / painted;
}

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

describe("a face with an ear on one side only", () => {
  for (const [name, head] of HEADS) {
    for (const angle of [0, 30]) {
      it(`covers the paint and turns unfolded: ${name}, turn.angle ${angle}`, () => {
        const rig = rigOf(head, { turn: { angle } });
        expect(lostShare(rig)).toBeLessThan(0.005);
        const { indices } = rig.model.parts.find((p) => p.id === "face")!.mesh!;
        const rest = signedAreas(landVertices(rig.model, "face"), indices);
        for (const ax of [-30, 30]) {
          const turned = signedAreas(
            landVertices(rig.model, "face", X30(ax)),
            indices,
          );
          const folded = turned.filter((a, i) => a * rest[i] < 0);
          expect(folded, `AngleX ${ax}`).toEqual([]);
        }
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
      expect(frame.ears!.side).toBe(side);
      expect(Math.abs(frame.ears!.outer - 170)).toBeLessThan(1);
    }
    expect(
      buildHeadFrame(rigOf({ ears: [-1, 1] }).layers, {}).ears!.side,
    ).toBeUndefined();
  });

  it("finds the middle of an oval head, and of one with a tall ear", () => {
    for (const neck of [false, true]) {
      for (const [oval, earHalf] of [
        [true, 36],
        [true, 50],
        [false, 58],
      ] as const) {
        // With a neck the tall ear starts in the plate's top fifth, where
        // none is looked for.
        if (neck && earHalf > 36) continue;
        const rig = rigOf({ ears: [1], neck, oval, earHalf });
        const at = `oval ${oval}, ear ${2 * earHalf}, neck ${neck}`;
        const frame = buildHeadFrame(rig.layers, {});
        expect.soft(frame.ears!.side, at).toBe(1);
        expect.soft(Math.abs(frame.axisX), at).toBeLessThan(1);
        expect.soft(lostShare(rig), at).toBeLessThan(0.005);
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
            const frame = buildHeadFrame(layers, {});
            const at = `neck ${neck}, slope ${slope}, reach ${reach}, eyes ${eyes}`;
            expect.soft(frame.ears?.side, at).toBeUndefined();
            expect.soft(Math.abs(frame.axisX), at).toBeLessThan(4);
          }
  });

  it("finds a lone ear whose lobe slopes back to the cheek", () => {
    for (const slope of [20, 30]) {
      const lobe: Inside = (x, y) =>
        y > 208 &&
        y < 244 + slope &&
        x > 0 &&
        x < 120 + 50 * (1 - Math.max(0, (y - 244) / slope));
      const rig = rigOf({ ears: [], neck: true, extra: lobe });
      expect.soft(lostShare(rig), `slope ${slope}`).toBeLessThan(0.005);
    }
  });

  it("takes no small bump on one side for an ear", () => {
    for (const px of [4, 5, 6]) {
      const bump: Inside = (x, y) =>
        x > 0 && x < 120 + px && y > 230 && y < 254;
      const { layers } = rigOf({ ears: [], extra: bump });
      expect.soft(buildHeadFrame(layers, {}).ears, `${px} px`).toBeUndefined();
    }
  });
});
