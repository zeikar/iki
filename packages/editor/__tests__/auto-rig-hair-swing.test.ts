// The hair as hanging strands: the springs tuned to the drawn length, and the
// shapes they draw (`src/auto-rig/hair.ts`). How the springs move them, on the
// real driver, is in `packages/mcp/__tests__/hair-motion.test.ts`.

import { describe, expect, it } from "vitest";
import { StandardParameter as P, type IkiModel } from "@ikijs/format";
import { generateIkiFromLayerSet, type LayerInput } from "@ikijs/editor";
import { strandHz, strandShape } from "../src/auto-rig/hair";
import { CANVAS, character } from "./helpers/character";
import { landerFor, rig as rigReport, EYE_Y, HH } from "./helpers/head-rig";

const rig = (...args: Parameters<typeof rigReport>): IkiModel =>
  rigReport(...args).model;
const partOf = (m: IkiModel, id: string) => m.parts.find((p) => p.id === id)!;
const springOf = (m: IkiModel, id: string) =>
  m.physics!.find((r) => r.id === id)!;
const hzOf = (m: IkiModel, id: string) =>
  Math.sqrt(springOf(m, id).stiffness) / (2 * Math.PI);
/** How far (x, y) of a part moves at `pose`, model px. */
const moved = (
  m: IkiModel,
  id: string,
  x: number,
  y: number,
  pose: Record<string, number>,
) => {
  const at = landerFor(m, id, pose)(x, y);
  return [at.x - x, at.y - y];
};

/** The fixture with its back hair cut to `h` px. */
function backOf(h: number, options: object = {}): IkiModel {
  const { layers, options: own } = character();
  const cut = (l: LayerInput): LayerInput =>
    l.role === "hair_back"
      ? {
          ...l,
          bbox: { ...l.bbox, h },
          cropH: h,
          rowRuns: l.rowRuns?.slice(0, h),
        }
      : l;
  return generateIkiFromLayerSet(layers.map(cut), CANVAS, {
    ...own,
    ...options,
  });
}
const BACK = [
  P.HairBackSway,
  P.HairBackWave,
  P.HairBackLift,
  P.HairBackLiftWave,
];
const short = backOf(700);
const long = backOf(980);

/** The least of its rest area a triangle of the part keeps at `pose`; under 0
 *  it has folded over. */
function squeeze(m: IkiModel, id: string, pose: Record<string, number>) {
  const p = partOf(m, id);
  const { vertices: v, indices } = p.mesh!;
  const areas = (at: ReturnType<typeof landerFor>) =>
    Array.from({ length: indices.length / 3 }, (_, t) => {
      const [a, b, c] = [0, 1, 2].map((k) => {
        const i = indices[3 * t + k];
        return at(
          p.transform.x + v[2 * i] * p.width,
          p.transform.y + v[2 * i + 1] * p.height,
        );
      });
      return (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y);
    });
  const rest = areas(landerFor(m, id, {}));
  return Math.min(...areas(landerFor(m, id, pose)).map((s, t) => s / rest[t]));
}

describe("the springs", () => {
  it("swing a strand as slowly as its free length has it", () => {
    // f = (j / 2) √(g / L) / 2π, a head unit being 0.115 m.
    expect(strandHz(1)).toBeCloseTo(1.768, 2);
    expect(strandHz(4)).toBeCloseTo(strandHz(1) / 2, 6);
    // No strand is shorter than half a head unit, however it is drawn.
    expect(strandHz(0.1)).toBe(strandHz(0.5));
    for (const m of [short, long]) {
      const b = partOf(m, "hair_back");
      const tip = b.transform.y - b.height / 2;
      const free = (EYE_Y + 0.35 * HH - tip) / HH;
      expect(hzOf(m, "hairBack")).toBeCloseTo(strandHz(free), 2);
      // The second shape's own pitch, the ratio of J0's first two roots.
      expect(hzOf(m, "hairBackWave") / hzOf(m, "hairBack")).toBeCloseTo(
        2.295,
        2,
      );
      // A nod swings the same strand.
      expect(hzOf(m, "hairBackLift")).toBeCloseTo(hzOf(m, "hairBack"), 2);
      expect(hzOf(m, "hairBackLiftWave")).toBeCloseTo(
        hzOf(m, "hairBackWave"),
        2,
      );
    }
    expect(hzOf(long, "hairBack")).toBeLessThan(hzOf(short, "hairBack"));
  });

  it("count a custom part that swings with the back hair as its length", () => {
    const tail = {
      id: "tail",
      anchor: "hair_back" as const,
      after: "hair_back" as const,
      tie: [300, 200] as [number, number],
      layer: { fileName: "tail.png", bbox: { x: 200, y: 180, w: 120, h: 800 } },
    };
    const swing = (param: string) => ({
      targets: [
        {
          param,
          parts: ["tail"],
          grid: { cols: 1, rows: 1 },
          stops: {
            "20": [
              [0, 0],
              [0, 0],
              [9, 0],
              [9, 0],
            ],
          },
        },
      ],
    });
    const withTail = (param: string) =>
      backOf(500, { customParts: [tail], bakes: swing(param) });
    const alone = hzOf(backOf(500), "hairBack");
    expect(hzOf(withTail(P.AngleX), "hairBack")).toBeCloseTo(alone, 6);
    const free = (EYE_Y + 0.35 * HH - (CANVAS.height / 2 - 980)) / HH;
    expect(hzOf(withTail(P.HairBackSway), "hairBack")).toBeCloseTo(
      strandHz(free),
      2,
    );
  });

  it("lag the head and the body it has, and a bust without one the head alone", () => {
    const inputs = (m: IkiModel, id: string) =>
      springOf(m, id).inputs!.map((i) => [i.parameter, i.mode ?? "follow"]);
    expect(inputs(long, "hairBack")).toEqual([
      [P.AngleX, "lag"],
      [P.AngleZ, "lag"],
      [P.BodyAngleX, "lag"],
      [P.BodyAngleZ, "lag"],
      [P.AmbientSway, "lag"],
    ]);
    for (const id of ["hairBackLift", "hairBackLiftWave"])
      expect(inputs(long, id)).toEqual([
        [P.AngleY, "lag"],
        [P.BodyAngleY, "lag"],
      ]);
    const { layers, options } = character();
    const head = generateIkiFromLayerSet(
      layers.filter((l) => l.role !== "body"),
      CANVAS,
      options,
    );
    expect(inputs(head, "hairBackLift")).toEqual([[P.AngleY, "lag"]]);
  });
});

describe("the back hair", () => {
  const b = partOf(short, "hair_back");
  const tip = b.transform.y - b.height / 2;
  const root = EYE_Y + 0.35 * HH;
  const across = (param: string, y: number, v = 20) =>
    moved(short, "hair_back", 0, y, { [param]: v })[0];

  it("is a hanging strand's first two shapes, still at and above its root", () => {
    expect(strandShape(0, 0)).toBe(0);
    expect(strandShape(0, 1)).toBeCloseTo(1, 6);
    expect(strandShape(1, 1)).toBeCloseTo(1, 6);
    // The first leans one way all along; the second crosses over once.
    const down = [0.2, 0.4, 0.6, 0.8];
    for (const s of down) expect(strandShape(0, s)).toBeGreaterThan(0);
    expect(strandShape(1, 0.4)).toBeLessThan(-0.3);
    for (const param of BACK) {
      const cell = b.height / 12;
      for (const y of [root + cell, b.transform.y + b.height / 2]) {
        const [dx, dy] = moved(short, "hair_back", 150, y, { [param]: 20 });
        expect(Math.hypot(dx, dy), `${param} at ${y}`).toBeLessThan(0.2);
      }
    }
    const mid = root + 0.4 * (tip - root);
    expect(
      across(P.HairBackSway, mid) * across(P.HairBackSway, tip),
    ).toBeGreaterThan(0);
    expect(
      across(P.HairBackWave, mid) * across(P.HairBackWave, tip),
    ).toBeLessThan(0);
  });

  it("never swings more than 31° off plumb, however short, and eases toward it", () => {
    for (const h of [420, 500, 700, 980]) {
      const m = backOf(h, { rigPlan: { hair: { sway: 5 } } });
      const p = partOf(m, "hair_back");
      const end = p.transform.y - p.height / 2;
      const free = Math.max(0.5 * HH, root - end);
      const at = (v: number) =>
        moved(m, "hair_back", 0, end, { [P.HairBackSway]: v })[0];
      expect(at(20) / free, `${h} px`).toBeLessThanOrEqual(0.605);
      expect(at(20)).toBeLessThan((20 / 6) * at(6));
      expect(at(20)).toBeGreaterThanOrEqual(at(6));
    }
  });

  it("goes apart and up at its tips on a nod, and holds at an edge the canvas cuts", () => {
    const pose = { [P.HairBackLift]: 20 };
    const [left, up] = moved(short, "hair_back", -250, tip, pose);
    const [right] = moved(short, "hair_back", 250, tip, pose);
    expect(left).toBeLessThan(-5);
    expect(right).toBeGreaterThan(5);
    expect(up).toBeGreaterThan(5);
    const cut = partOf(long, "hair_back");
    const edge = cut.transform.y - cut.height / 2;
    expect(edge).toBe(-CANVAS.height / 2);
    const [apart, held] = moved(long, "hair_back", 250, edge, pose);
    expect(apart).toBeGreaterThan(5);
    expect(held).toBeCloseTo(0, 1);
  });

  it("on a nod's second shape opens at the middle as its tips close, and closes less than it opens", () => {
    const at = (s: number, v: number) =>
      moved(short, "hair_back", 250, root + s * (tip - root), {
        [P.HairBackLiftWave]: v,
      })[0];
    expect(at(0.4, 20)).toBeGreaterThan(5);
    expect(at(1, 20)).toBeLessThan(-5);
    expect(at(1, -20)).toBeGreaterThan(-at(1, 20));
    const sway = (v: number) =>
      moved(short, "hair_back", 250, tip, { [P.HairBackLift]: v })[0];
    expect(sway(20)).toBeGreaterThan(-sway(-20));
  });

  it("narrow hair opens by its width on a nod, not by a head's", () => {
    const { layers, options } = character();
    const opens = (w: number) => {
      const m = generateIkiFromLayerSet(
        layers.map((l) =>
          l.role === "hair_back"
            ? {
                ...l,
                bbox: { ...l.bbox, x: 500 - w / 2, w, h: 700 },
                cropW: w,
                cropH: 700,
              }
            : l,
        ),
        CANVAS,
        options,
      );
      const [dx] = moved(m, "hair_back", 500 - CANVAS.width / 2 + w / 2, tip, {
        [P.HairBackLift]: 6,
      });
      return dx / (w / 2);
    };
    expect(opens(120)).toBeGreaterThan(0.1);
    expect(opens(120)).toBeLessThan(0.6);
  });

  it("scales with `hair.sway`, and is still at 0", () => {
    const [still, half, most] = [0, 0.5, 1.5].map((sway) =>
      backOf(700, { rigPlan: { hair: { sway } } }),
    );
    for (const param of BACK) {
      const nod = param === P.HairBackLift || param === P.HairBackLiftWave;
      for (const v of nod ? [-20, -6, 6, 20] : [6]) {
        const at = (m: IkiModel) =>
          Math.hypot(
            ...(moved(m, "hair_back", 250, tip, { [param]: v }) as [
              number,
              number,
            ]),
          );
        const what = `${param} ${v}`;
        expect(at(still), what).toBeLessThan(0.05);
        expect(at(half) / at(short), what).toBeGreaterThan(0.49);
        expect(at(half) / at(short), what).toBeLessThan(0.9);
        expect(at(most) / at(short), what).toBeGreaterThan(1.02);
      }
    }
  });
});

it("no value of `hair.sway` folds the hair on its strand springs", () => {
  const most = rig({ sideLocks: true }, {}, { rigPlan: { hair: { sway: 5 } } });
  for (const v of [-20, -6, 6, 20]) {
    const nod = {
      [P.HairBackLift]: v,
      [P.HairBackLiftWave]: v,
      [P.HairFrontLift]: v,
      [P.HairFrontLiftB]: v,
      [P.HairSideLift]: v,
    };
    const turn = { [P.HairBackSway]: v, [P.HairSideWave]: v };
    for (const id of ["hair_back", "hair_front", "hair_side_L"]) {
      for (const pose of [
        nod,
        { ...nod, [P.HairBackLiftWave]: -v },
        turn,
        { ...nod, ...turn },
      ]) {
        expect(
          squeeze(most, id, pose),
          `${id} ${JSON.stringify(pose)}`,
        ).toBeGreaterThan(0.3);
      }
    }
  }
});

describe("the bangs on a nod", () => {
  const lift = (m: IkiModel, x: number, y: number, a = 20, b = 20) =>
    moved(m, "hair_front", x, y, {
      [P.HairFrontLift]: a,
      [P.HairFrontLiftB]: b,
    });
  const front = partOf(long, "hair_front");
  const xs = Array.from(
    { length: 9 },
    (_, i) => front.transform.x + ((i - 4) / 4) * 0.25 * HH,
  );
  const y = EYE_Y + 0.4 * HH;

  it("lifts over the forehead, neighbouring strands on one spring or the other", () => {
    for (const x of xs) expect(lift(long, x, y)[1]).toBeGreaterThan(3);
    const a = xs.map((x) => lift(long, x, y, 20, 0)[1]);
    const b = xs.map((x) => lift(long, x, y, 0, 20)[1]);
    expect(Math.max(...a) / Math.min(...a)).toBeGreaterThan(3);
    expect(Math.max(...b) / Math.min(...b)).toBeGreaterThan(3);
  });

  it("holds the strands beside the forehead, and all a side lock carries on from", () => {
    const side = 0.62 * HH;
    for (const x of [-side, side]) {
      expect(
        Math.hypot(...(lift(long, x, y) as [number, number])),
      ).toBeLessThan(0.2);
    }
    // Locks drawn further in narrow what lifts.
    const locks = rig({ sideLocks: true });
    for (const id of ["hair_side_L", "hair_side_R"]) {
      const lock = partOf(locks, id);
      const top = lock.transform.y + lock.height / 2;
      for (const x of [-0.5, 0, 0.5].map(
        (k) => lock.transform.x + k * lock.width,
      )) {
        expect(
          Math.hypot(...(lift(locks, x, top) as [number, number])),
          `${id} ${x}`,
        ).toBeLessThan(0.2);
      }
    }
  });
});

describe("the side locks", () => {
  const m = rig({ sideLocks: true });
  const tips = (param: string, v = 20) =>
    ["hair_side_L", "hair_side_R"].map((id) => {
      const p = partOf(m, id);
      return moved(m, id, p.transform.x, p.transform.y - p.height / 2, {
        [param]: v,
      });
    });

  it("curl the same way behind a turn, and mirror each other on a nod", () => {
    const [turnL, turnR] = tips(P.HairSideWave);
    expect(turnL[0]).toBeGreaterThan(10);
    expect(turnR[0]).toBeGreaterThan(10);
    const [nodL, nodR] = tips(P.HairSideLift);
    expect(nodL[0]).toBeGreaterThan(5);
    expect(nodR[0]).toBeCloseTo(-nodL[0], 0);
    expect(nodL[1]).toBeGreaterThan(5);
    expect(nodR[1]).toBeCloseTo(nodL[1], 0);
  });

  /** The locks redrawn `h` px long. */
  const locksOf = (h: number) => {
    const { layers, options } = character({ sideLocks: true });
    return generateIkiFromLayerSet(
      layers.map((l) =>
        l.role.startsWith("hair_side_")
          ? {
              ...l,
              bbox: { ...l.bbox, h },
              cropH: h,
              rowRuns: Array.from({ length: h }, () => l.rowRuns![0]),
            }
          : l,
      ),
      CANVAS,
      options,
    );
  };

  it("go no further aside on a nod for being long", () => {
    const longer = locksOf(650);
    const aside = (model: IkiModel) => {
      const p = partOf(model, "hair_side_L");
      return moved(
        model,
        "hair_side_L",
        p.transform.x,
        p.transform.y - p.height / 2,
        { [P.HairSideLift]: 20 },
      )[0];
    };
    expect(aside(longer) / aside(m)).toBeCloseTo(1, 1);
    expect(hzOf(longer, "hairSideLift")).toBeLessThan(hzOf(m, "hairSideLift"));
  });

  it("fold at no length, a stub under the bangs included", () => {
    for (const h of [60, 90, 120, 150, 180, 220, 300]) {
      const stub = locksOf(h);
      for (const param of [P.HairSideLift, P.HairSideWave]) {
        for (const value of [-20, 20]) {
          expect(
            squeeze(stub, "hair_side_L", { [param]: value }),
            `${h} px, ${param} ${value}`,
          ).toBeGreaterThan(0.3);
        }
      }
    }
  });
});
