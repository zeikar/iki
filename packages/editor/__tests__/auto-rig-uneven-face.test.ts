import { describe, expect, it } from "vitest";
import {
  createLayerSetMeasurer,
  generateIkiFromLayerSet,
  type GenerateOptions,
} from "@ikijs/editor";
import { buildHeadFrame } from "../src/auto-rig/head";
import {
  inTriangle,
  landerFor,
  landVertices,
  signedAreas,
  triangles,
  X30,
} from "./helpers/head-rig";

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
  /** The ears on layers of their own (`ear_L`, `ear_R`), not on the face, or
   *  "kept" there too. */
  layered?: boolean | "kept";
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
  skull = true,
}: Head & { skull?: boolean }): Inside {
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
    if (!skull) return false;
    if (extra?.(x, y)) return true;
    if (y < 120 || y > 424) return false;
    if (oval) return (x / 120) ** 2 + ((y - 262) / 162) ** 2 < 1;
    const t = Math.max(0, (y - 280) / 144);
    if (point !== undefined) return Math.abs(x - point * t) < 120 * (1 - t * t);
    return Math.abs(x) < 120 * Math.sqrt(1 - t * t);
  };
}

function rigOf(
  head: Head,
  rigPlan?: GenerateOptions["rigPlan"],
  extra: Partial<GenerateOptions> = {},
) {
  const measure = createLayerSetMeasurer({ width: W, height: H });
  const { layered = false, ears } = head;
  const face = paint(headOf(layered === true ? { ...head, ears: [] } : head));
  const drawn: Record<string, Uint8ClampedArray> = {
    hair_back: paint(box(140, 60, 320, 400)),
    body: paint(box(180, 430, 240, 320)),
    face,
    ...Object.fromEntries(
      (layered ? ears : []).map((side) => [
        side < 0 ? "ear_R" : "ear_L",
        paint(headOf({ ...head, ears: [side], neck: false, skull: false })),
      ]),
    ),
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
    { ...turnOptions, rigPlan, ...extra },
  );
  return { model, face, layers, turnOptions };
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

describe("ears on layers of their own", () => {
  /** A tip of paint sticking 24 px out of the left cheek, beside the ear's
   *  rows on the other side. */
  const tip: Inside = (x, y) => y > 225 && y < 265 && x < 0 && x > -144;

  it("takes nothing that juts out of the face for an ear", () => {
    for (const [motion, plan, opts] of MOTIONS) {
      const head: Head = { ears: [1], extra: tip };
      // Painted on the face, the tip reads as the left ear of a pair.
      const painted = buildHeadFrame(rigOf(head).layers, opts);
      expect(painted.earOn(-1), motion).toBeDefined();
      const rig = rigOf({ ...head, layered: true }, plan);
      const frame = buildHeadFrame(rig.layers, opts);
      expect(frame.earOn(-1), motion).toBeUndefined();
      expect(frame.earOn(1)?.layered, motion).toBe(true);
      expect(lostShare(rig), motion).toBeLessThan(0.005);
    }
  });

  it("covers the paint of the face and turns unfolded", () => {
    for (const [motion, plan] of MOTIONS)
      for (const ears of [[-1, 1], [1], [-1]] as Head["ears"][])
        for (const neck of [false, true])
          for (const tilt of neck ? [0] : [0, 8, 14]) {
            const rig = rigOf({ ears, neck, tilt, layered: true }, plan);
            const at = `${motion}, ears ${ears}, neck ${neck}, tilt ${tilt}`;
            expect.soft(lostShare(rig), at).toBeLessThan(0.005);
            for (const ax of [-30, 30])
              expect.soft(foldsAt(rig, ax), `${at}, ${ax}`).toEqual([]);
          }
  });

  it("turns the head as far as with the ears painted on the face", () => {
    for (const [motion, plan] of MOTIONS) {
      const [painted, layered] = [false, true].map(
        (on) => rigOf({ ears: [-1, 1], layered: on }, plan).model,
      );
      for (const id of ["eye_L", "eye_R", "nose", "mouth"])
        for (const ax of [-30, 30]) {
          const [a, b] = [painted, layered].map((m) =>
            landVertices(m, id, X30(ax)),
          );
          const off = a.map((v, i) => Math.abs(v - b[i]));
          expect(Math.max(...off), `${motion}, ${id}, ${ax}`).toBeLessThan(1.5);
        }
    }
  });

  it("holds the eyes inside the cheek and its ear as with the ear painted on", () => {
    for (const [motion, plan] of MOTIONS) {
      const [painted, layered] = [false, true].map(
        (on) => rigOf({ ears: [-1, 1], eyes: 24, layered: on }, plan).model,
      );
      for (const ax of [-30, 30]) {
        const [a, b] = [painted, layered].map((m) =>
          landVertices(m, "eye_L", X30(ax)),
        );
        const off = a.map((v, i) => Math.abs(v - b[i]));
        expect(Math.max(...off), `${motion}, ${ax}`).toBeLessThan(1.5);
      }
    }
  });

  it("moves each ear as one painted on the face, on the turn and the nod", () => {
    for (const [motion, plan] of MOTIONS) {
      const [painted, layered] = [false, true].map(
        (on) => rigOf({ ears: [-1, 1], layered: on }, plan).model,
      );
      for (const [ax, ay] of [
        [-30, 0],
        [30, 0],
        [0, -30],
        [0, 30],
        [30, 30],
        [-30, -30],
      ]) {
        const pose = { ParamAngleX: ax, ParamAngleY: ay };
        const onFace = landerFor(painted, "face", pose);
        for (const side of [-1, 1]) {
          const own = landerFor(layered, side < 0 ? "ear_R" : "ear_L", pose);
          for (const out of [130, 145, 162])
            for (const y of [128, 136, 146]) {
              const [a, b] = [onFace, own].map((land) => land(side * out, y));
              expect
                .soft(
                  Math.hypot(a.x - b.x, a.y - b.y),
                  `${motion}, ${ax}/${ay}, ear ${side}: ${out}, ${y}`,
                )
                .toBeLessThan(0.5);
            }
        }
      }
    }
  });

  it("keeps each root on the cheek all through the turn", () => {
    for (const [motion, plan] of MOTIONS) {
      const { model } = rigOf({ ears: [-1, 1], layered: true }, plan);
      for (const ax of [-30, -25, -15, -5, 5, 15, 25, 30]) {
        const face = landerFor(model, "face", X30(ax));
        for (const side of [-1, 1]) {
          const ear = landerFor(model, side < 0 ? "ear_R" : "ear_L", X30(ax));
          for (const y of [128, 136, 146]) {
            const [a, b] = [face, ear].map((land) => land(side * 116, y));
            const out = side * (b.x - a.x);
            const at = `${motion}, ${ax}, ear ${side}: ${y}`;
            // The far one goes in under the cheek; neither comes off it.
            expect.soft(out, at).toBeLessThan(0.5);
            if (side * ax < 0) expect.soft(out, at).toBeGreaterThan(-0.5);
          }
        }
      }
    }
  });

  it("takes the far ear under the cheek by the square of the angle", () => {
    const { model } = rigOf({ ears: [-1, 1], layered: true });
    for (const side of [-1, 1]) {
      const under = (angle: number) => {
        const [a, b] = ["face", side < 0 ? "ear_R" : "ear_L"].map(
          (id) => landerFor(model, id, X30(side * angle))(side * 116, 136).x,
        );
        return side * (a - b);
      };
      expect(under(30)).toBeGreaterThan(20);
      expect(under(15) / under(30)).toBeCloseTo(0.25, 2);
      expect(under(5) / under(30)).toBeCloseTo(1 / 36, 2);
    }
  });

  it("takes an ear layer the face covers along with the face", () => {
    for (const [motion, plan] of MOTIONS) {
      // The face kept its ears, so no row of a layer reaches past it.
      const { model } = rigOf({ ears: [-1, 1], layered: "kept" }, plan);
      for (const pose of [X30(-30), X30(30), { ParamAngleY: -30 }]) {
        const face = landerFor(model, "face", pose);
        for (const side of [-1, 1]) {
          const ear = landerFor(model, side < 0 ? "ear_R" : "ear_L", pose);
          for (const out of [130, 160]) {
            const [a, b] = [face, ear].map((land) => land(side * out, 136));
            expect
              .soft(
                Math.hypot(a.x - b.x, a.y - b.y),
                `${motion}, ${JSON.stringify(pose)}, ear ${side}: ${out}`,
              )
              .toBeLessThan(3);
          }
        }
      }
    }
  });

  it("moves with a bake on a declared parameter", () => {
    const { model } = rigOf({ ears: [-1, 1], layered: true }, undefined, {
      extraParameters: [
        { id: "ParamEars", name: "Ears", min: -1, max: 1, default: 0 },
      ],
      bakes: {
        targets: [
          {
            param: "ParamEars",
            parts: ["ear_L"],
            grid: { cols: 1, rows: 1 },
            stops: { "1": Array.from({ length: 4 }, () => [6, -9]) },
          },
        ],
      } as GenerateOptions["bakes"],
    });
    const moved = (id: string) => {
      const [rest, at] = [0, 1].map((v) =>
        landVertices(model, id, { ParamEars: v }),
      );
      return [at[0] - rest[0], at[1] - rest[1]];
    };
    const [dx, dy] = moved("ear_L");
    expect(dx).toBeCloseTo(6, 1);
    expect(dy).toBeCloseTo(9, 1);
    expect(moved("ear_R")).toEqual([0, 0]);
  });

  it("reads the head's width off the hair, not off an ear past it", () => {
    const { turnOptions } = rigOf({ ears: [-1, 1], layered: true });
    expect(turnOptions.turnTargets?.headHalfWidth).toBe(160);
  });

  it("draws each ear under the face, whose head hides its root in a turn", () => {
    for (const [motion, plan, opts] of MOTIONS) {
      const { model, layers } = rigOf({ ears: [-1, 1], layered: true }, plan);
      const order = (id: string) =>
        model.parts.find((p) => p.id === id)!.order!;
      const frame = buildHeadFrame(layers, opts);
      const faceMesh = model.parts.find((p) => p.id === "face")!.mesh!;
      for (const id of ["ear_L", "ear_R"]) {
        expect(order(id)).toBeLessThan(order("face"));
        const side = id === "ear_L" ? 1 : -1;
        const ear = frame.earOn(side)!;
        const rest = landVertices(model, id);
        for (const ax of [-30, -15, 15, 30]) {
          const [at, plate] = [id, "face"].map((p) =>
            landVertices(model, p, X30(ax)),
          );
          for (let i = 0; i < rest.length; i += 2) {
            const [x, y] = [side * (rest[i] - frame.axisX), rest[i + 1]];
            // Paint well inside the head's outline, off the ear's ends.
            if (y > ear.top - 4 || y < ear.bottom + 4) continue;
            if (x > ear.attachAt(y) - 4) continue;
            expect
              .soft(
                triangles(faceMesh.indices).some((t) =>
                  inTriangle(plate, t, at[i], at[i + 1]),
                ),
                `${motion}, ${id}, ${ax}: (${rest[i]}, ${y})`,
              )
              .toBe(true);
          }
        }
      }
    }
  });
});
