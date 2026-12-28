import { describe, expect, it } from "vitest";
import { StandardParameter as P } from "@ikijs/format";
import { checkFolds, foldPoses } from "@ikijs/engine";
import { generateIkiFromLayerSet } from "@ikijs/editor";
import { bh, boxOfLayer, meshPoints } from "../src/auto-rig/layout";
import { buildMouthRig } from "../src/auto-rig/mouth";
import {
  CHIN_DROP,
  MOUTH_OPENS,
  drawnMouth,
} from "../src/auto-rig/mouth-shape";
import { LIP_INSIDE_ROLES, LIP_ROLES } from "../src/auto-rig/roles";
import { CANVAS, character } from "./helpers/character";
import * as oracle from "./helpers/render-oracle";

const ROLES = [...LIP_ROLES, ...LIP_INSIDE_ROLES];
const { layers, options } = character({ lips: "inside" });
const model = generateIkiFromLayerSet(layers, CANVAS, options);
const byRole = new Map(layers.map((l) => [l.role, l]));
const rig = buildMouthRig(byRole);
const drawn = drawnMouth(rig);
const part = (id: string) => model.parts.find((p) => p.id === id)!;
const rest = (role: string) =>
  meshPoints(part(role).mesh!, boxOfLayer(byRole.get(role)!));
/** `role`'s vertices in a pose, model space. */
const landed = (role: string, params: oracle.ParamValues) => {
  const v = oracle.landVertices(model, role, params);
  return rest(role).map((_, i): [number, number] => [v[2 * i], v[2 * i + 1]]);
};
/** The interior in a pose, a column per knot: its x, the line's bottom edge
 *  and the opening's (the second row and the last but one). */
const opening = (params: oracle.ParamValues) => {
  const at = landed("mouth_inner", params);
  const n = at.length / 8;
  return Array.from({ length: n }, (_, i) => ({
    x: at[n + i][0],
    top: at[n + i][1],
    bottom: at[6 * n + i][1],
  }));
};
const width = (params: oracle.ParamValues) => {
  const xs = opening(params).map((c) => c.x);
  return Math.max(...xs) - Math.min(...xs);
};
const height = (params: oracle.ParamValues) =>
  Math.max(...opening(params).map((c) => c.top - c.bottom));
const O = P.MouthOpen;

describe("the drawn mouth's curves", () => {
  it("reads the opening's middle, width and height off the drawing", () => {
    expect(drawn.c).toBeCloseTo(0, 9);
    expect(drawn.half).toBeCloseTo(30, 9);
    expect(drawn.k).toBeCloseTo(1, 9);
    expect(drawn.gap(0)).toBeCloseTo(drawn.height, 0);
    expect(drawn.gap(0)).toBeGreaterThan(drawn.gap(1));
    expect(drawn.gap(-1)).toBeCloseTo(drawn.gap(1), 1);
  });
});

describe("the mouth's shapes", () => {
  it("opens steadily, round before it is wide", () => {
    let last = -1;
    for (const open of MOUTH_OPENS) {
      const h = height({ [O]: open });
      expect(h).toBeGreaterThan(last);
      last = h;
    }
    expect(height({ [O]: 1 })).toBeCloseTo(drawn.height, 0);
    expect(width({ [O]: 0.45 })).toBeLessThan(0.95 * width({ [O]: 1 }));
    // Half way to the corners the gap is fuller than the drawn one's.
    const share = (params: oracle.ParamValues) => {
      const cols = opening(params);
      const mid = cols.reduce((a, b) =>
        Math.abs(a.x) < Math.abs(b.x) ? a : b,
      );
      const w = width(params) / 2;
      const side = cols.reduce((a, b) =>
        Math.abs(a.x - 0.75 * w) < Math.abs(b.x - 0.75 * w) ? a : b,
      );
      return (side.top - side.bottom) / (mid.top - mid.bottom);
    };
    expect(share({ [O]: 0.45 })).toBeGreaterThan(share({ [O]: 1 }));
  });

  it("opens a laugh wider and deeper than the drawing, corners up", () => {
    const [open, laugh] = [{ [O]: 1 }, { [O]: 1, [P.MouthForm]: 1 }];
    expect(width(laugh)).toBeGreaterThan(1.05 * width(open));
    expect(height(laugh)).toBeGreaterThan(1.15 * height(open));
    const bow = (params: oracle.ParamValues) => {
      const cols = opening(params);
      return cols[0].top - cols[cols.length >> 1].top;
    };
    expect(bow(laugh)).toBeGreaterThan(bow(open) + 3);
    expect(bow({ [O]: 0.5, [P.MouthForm]: -1 })).toBeLessThan(
      bow({ [O]: 0.5 }),
    );
  });

  it("purses to a small round o and pulls apart for an ee", () => {
    const [o, ee, plain] = [-1, 1, 0].map((w) => ({
      [O]: 0.7,
      [P.MouthWidth]: w,
    }));
    expect(width(o)).toBeLessThan(0.65 * width(plain));
    expect(height(o) / width(o)).toBeGreaterThan(
      1.5 * (height(plain) / width(plain)),
    );
    expect(width(ee)).toBeGreaterThan(1.1 * width(plain));
    expect(height(ee)).toBeLessThan(0.75 * height(plain));
  });

  it("moves the mouth to the side MouthX names and lifts the corner MouthCorner names", () => {
    const line = (params: oracle.ParamValues) => landed("lip_upper", params);
    const shut = line({});
    const ends = [0, rig.knots.length].map((_, k) => {
      const xs = shut.map(([x]) => x);
      return xs.indexOf(k === 0 ? Math.min(...xs) : Math.max(...xs));
    });
    for (const [v, up, still] of [
      [1, ends[1], ends[0]],
      [-1, ends[0], ends[1]],
    ]) {
      const side = line({ [P.MouthX]: v });
      for (const i of ends)
        expect(v * (side[i][0] - shut[i][0])).toBeGreaterThan(3);
      const smirk = line({ [P.MouthCorner]: v });
      expect(smirk[up][1] - shut[up][1]).toBeGreaterThan(6);
      expect(Math.abs(smirk[still][1] - shut[still][1])).toBeLessThan(2);
    }
  });

  it("shows the teeth only once there is room for them, and never on an o", () => {
    /** How far the teeth's lowest vertex hangs under the line at the middle. */
    const shown = (params: oracle.ParamValues) => {
      const cols = opening(params);
      const line = cols.reduce((a, b) =>
        Math.abs(a.x) < Math.abs(b.x) ? a : b,
      ).top;
      const box = boxOfLayer(byRole.get("mouth_teeth")!);
      const at = landed("mouth_teeth", params);
      return (
        line -
        Math.min(
          ...rest("mouth_teeth").flatMap(([x, y], i) =>
            Math.abs(x) < 3 && y > box.y0 + bh(box) / 2 ? [at[i][1]] : [],
          ),
        )
      );
    };
    for (const params of [
      { [O]: 0.1 },
      { [O]: 0.25 },
      { [O]: 0.7, [P.MouthWidth]: -1 },
      { [O]: 1, [P.MouthWidth]: -1 },
    ])
      expect(shown(params)).toBeLessThan(0);
    expect(shown({ [O]: 1 })).toBeGreaterThan(shown({ [O]: 0.45 }));
  });

  it("keeps the lower outline's thickness, but for a nearly shut mouth", () => {
    const band = (params: oracle.ParamValues) => {
      const at = landed("mouth_inner", params);
      const n = at.length / 8;
      const i = rest("mouth_inner").findIndex(([x]) => Math.abs(x) < 1e-3);
      return at[5 * n + i][1] - at[6 * n + i][1];
    };
    const own = band({ [O]: 1 });
    expect(own).toBeGreaterThan(0.9);
    for (const open of [0.45, 0.7])
      expect(band({ [O]: open })).toBeCloseTo(own, 1);
    expect(band({ [O]: 0.1 })).toBeLessThan(own);
  });

  it("turns no cell over at any stop of its lattices", () => {
    const report = checkFolds(model, { poses: foldPoses(model) });
    for (const t of report.targets)
      if ((ROLES as string[]).includes(t.target.id))
        expect(t.worst!.ratio, t.target.id).toBeGreaterThan(-0.01);
  });

  // `foldPoses` never sets two of the shapes together, which a caller's own
  // expression does.
  it("turns no cell over with its shapes put together", () => {
    const ends = [-1, 0, 1];
    const poses = [0, 0.05, ...MOUTH_OPENS.slice(1)].flatMap((open) =>
      ends.flatMap((form) =>
        ends.flatMap((width) =>
          ends.flatMap((x) =>
            ends.map((corner) => ({
              name: [open, form, width, x, corner].join(" "),
              values: {
                [O]: open,
                [P.MouthForm]: form,
                [P.MouthWidth]: width,
                [P.MouthX]: x,
                [P.MouthCorner]: corner,
              },
            })),
          ),
        ),
      ),
    );
    for (const t of checkFolds(model, { poses }).targets)
      if ((ROLES as string[]).includes(t.target.id))
        expect(
          t.worst!.ratio,
          `${t.target.id} ${JSON.stringify(t.worst)}`,
        ).toBeGreaterThan(-0.01);
  });
});

describe("a line drawn over the whole interior", () => {
  it("rigs a mouth without a gap: every number is finite", () => {
    const inner = byRole.get("mouth_inner")!.bbox;
    const covered = layers.map((l) => {
      if (l.role !== "lip_upper") return l;
      const h = inner.y + inner.h + 1 - l.bbox.y;
      const rowRuns = Array.from(
        { length: h },
        (_, r) => l.rowRuns![r] ?? [l.bbox.x, l.bbox.x + l.bbox.w],
      );
      // From the line's middle row down, across the whole width.
      for (let r = 2; r < h; r++) rowRuns[r] = [l.bbox.x, l.bbox.x + l.bbox.w];
      return { ...l, bbox: { ...l.bbox, h }, cropH: h, rowRuns };
    });
    const lips = buildMouthRig(new Map(covered.map((l) => [l.role, l])));
    expect(drawnMouth(lips).gap(0)).toBe(0);
    // The generator's own validation refuses a number that is not finite.
    generateIkiFromLayerSet(covered, CANVAS, options);
  });
});

describe("the chin", () => {
  const face = byRole.get("face")!;
  const drop = (y: number) => {
    const at = landed("face", { [O]: 1 });
    const shut = landed("face", {});
    const pts = rest("face");
    const i = pts.reduce(
      (b, p, k) =>
        Math.abs(p[0]) + Math.abs(p[1] - y) <
        Math.abs(pts[b][0]) + Math.abs(pts[b][1] - y)
          ? k
          : b,
      0,
    );
    return shut[i][1] - at[i][1];
  };

  it("goes down with the jaw by a share of the opening, and leaves the eyes' row still", () => {
    const box = boxOfLayer(face);
    const chin = Math.max(
      ...rest("face").map((_, i) => {
        const [a, b] = [landed("face", { [O]: 1 }), landed("face", {})];
        return b[i][1] - a[i][1];
      }),
    );
    expect(chin).toBeCloseTo(CHIN_DROP * drawn.height, 1);
    expect(drop((box.y0 + box.y1) / 2)).toBeCloseTo(0, 2);
  });

  it("stays with a mouth of two drawings", () => {
    const legacy = character();
    const m = generateIkiFromLayerSet(legacy.layers, CANVAS, legacy.options);
    expect(
      m.parts
        .find((p) => p.id === "face")!
        .warps!.some((w) => w.parameter === O),
    ).toBe(false);
  });
});
