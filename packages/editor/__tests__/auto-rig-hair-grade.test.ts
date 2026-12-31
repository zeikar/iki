// The front hair's turn grading from its crown to its fringe, against the same
// rig with the grade switched off: `hair.crown` 1, the rig plan's field that
// gives the top row its whole ride over the back hair's turn.

import { describe, expect, it } from "vitest";
import {
  StandardParameter as P,
  type IkiModel,
  type IkiPart,
} from "@ikijs/format";
import {
  generateIkiFromLayerSet,
  type GenerateOptions,
  type TurnSolveReport,
} from "@ikijs/editor";
import { hairGradeWeight } from "../src/auto-rig/fields";
import { CANVAS, character, type CharacterOptions } from "./helpers/character";
import {
  parallaxPlan,
  landVertices,
  landedXAt,
  signedAreas,
  X30,
} from "./helpers/head-rig";

type Generate = typeof generateIkiFromLayerSet;

interface Variant {
  /** The iris layers and the strand edges left out. */
  bare?: boolean;
  rigPlan?: GenerateOptions["rigPlan"];
  /** The front hair cropped to this many px high (its top kept). */
  frontH?: number;
}

/** The fixture `opts` rigged by `generate`, with its turn report. */
function build(
  generate: Generate,
  opts: CharacterOptions = {},
  { bare = false, rigPlan, frontH }: Variant = {},
): { model: IkiModel; report: TurnSolveReport } {
  const { layers, options } = character(opts);
  let report: TurnSolveReport | undefined;
  const model = generate(
    layers
      .filter((l) => !(bare && l.role.startsWith("iris_")))
      .map((l) =>
        frontH !== undefined && l.role === "hair_front"
          ? { ...l, bbox: { ...l.bbox, h: frontH }, cropH: frontH }
          : l,
      ),
    CANVAS,
    {
      ...options,
      rigPlan: parallaxPlan(rigPlan),
      ...(bare ? { strandEdges: undefined } : {}),
      onTurnSolved: (r) => {
        report = r;
      },
    },
  );
  return { model, report: report! };
}

const graded = (opts?: CharacterOptions, v?: Variant) =>
  build(generateIkiFromLayerSet, opts, v);
const flat = (opts?: CharacterOptions, v: Variant = {}) =>
  build(generateIkiFromLayerSet, opts, {
    ...v,
    rigPlan: { ...v.rigPlan, hair: { ...v.rigPlan?.hair, crown: 1 } },
  });

const part = (m: IkiModel, id: string): IkiPart =>
  m.parts.find((p) => p.id === id)!;

/** A part's `ParamAngleX` offsets, one array per keyform. */
const turnOffsets = (m: IkiModel, id: string) =>
  part(m, id)
    .warps!.find((w) => w.parameter === P.AngleX)!
    .keyforms.map((k) => k.offsets);

/** The front hair's vertex rows, model y, top to bottom. */
function rows(m: IkiModel): number[] {
  const v = landVertices(m, "hair_front");
  return [...new Set(v.filter((_, i) => i % 2 === 1))].sort((a, b) => b - a);
}

/** The end row of the grade by its rule, model y: the lowest vertex row at or
 *  above the higher eye's top and the irises' top (the eyes' alone without
 *  iris layers). */
function endRow(m: IkiModel): number {
  const top = (id: string) => {
    const p = part(m, id);
    return p.transform.y + p.height / 2;
  };
  const eyes = Math.max(top("eye_L"), top("eye_R"));
  const irises = ["iris_L", "iris_R"]
    .filter((id) => m.parts.some((p) => p.id === id))
    .map(top);
  const limit = Math.max(eyes, ...irises);
  return rows(m)
    .filter((y) => y >= limit - 1e-3)
    .at(-1)!;
}

const EPS = 1e-3;

/** Each hair_front vertex's rest y, by vertex index. */
const vertexYs = (m: IkiModel) =>
  landVertices(m, "hair_front").filter((_, i) => i % 2 === 1);

describe("the front hair's crown-to-fringe grade", () => {
  it("turns the front hair's top row less than the ungraded rig does", () => {
    const g = graded().model;
    const u = flat().model;
    const top = rows(g)[0];
    const at = (m: IkiModel) => {
      const rest = landVertices(m, "hair_front");
      const pose = landVertices(m, "hair_front", X30(30));
      // The top row's vertex on the axis, where the bangs ride the face
      // (its outer ends may be held to the back hair's motion already).
      const i = Array.from(vertexYs(m))
        .map((y, k) => ({ y, k }))
        .filter(({ y }) => Math.abs(y - top) < EPS)
        .sort((p, q) => Math.abs(rest[2 * p.k]) - Math.abs(rest[2 * q.k]))[0].k;
      return pose[2 * i] - rest[2 * i];
    };
    expect(at(g)).toBeLessThan(at(u) - 1);
  });

  describe("the weight", () => {
    it("is 1 on the top row and 0 on the end row and every row under it", () => {
      expect(hairGradeWeight(300, 100, 300)).toBe(1);
      expect(hairGradeWeight(300, 100, 100)).toBe(0);
      for (const y of [99, 50, 0, -400])
        expect(hairGradeWeight(300, 100, y)).toBe(0);
    });

    it("falls evenly between them and never rises going down", () => {
      expect(hairGradeWeight(300, 100, 200)).toBeCloseTo(0.5, 12);
      expect(hairGradeWeight(300, 100, 150)).toBeCloseTo(0.25, 12);
      let last = Infinity;
      for (let y = 300; y >= 0; y -= 7) {
        const w = hairGradeWeight(300, 100, y);
        expect(w).toBeLessThanOrEqual(last);
        last = w;
      }
    });

    it("is 0 at every y, and finite, on an empty span", () => {
      for (const [top, end] of [
        [200, 200],
        [200, 250],
      ])
        for (const y of [300, 250, 200, 150, 0]) {
          const w = hairGradeWeight(top, end, y);
          expect(Number.isFinite(w)).toBe(true);
          expect(w).toBe(0);
        }
    });
  });

  describe("the end row", () => {
    const cases: [string, CharacterOptions, Variant][] = [
      ["the default character", {}, {}],
      ["shallowEyes", { shallowEyes: true }, {}],
      [
        "shallowEyes without iris layers",
        { shallowEyes: true },
        { bare: true },
      ],
      ["uneven eyes without iris layers", { unevenEyes: true }, { bare: true }],
      ["a front hair 424 px high, its rows fractional", {}, { frontH: 424 }],
    ];
    for (const [name, opts, v] of cases) {
      it(`leaves the end row and every row under it as the ungraded rig has them: ${name}`, () => {
        const g = graded(opts, v).model;
        const u = flat(opts, v).model;
        const end = endRow(g);
        const ys = vertexYs(g);
        const gx = turnOffsets(g, "hair_front");
        const ux = turnOffsets(u, "hair_front");
        let under = 0;
        let above = 0;
        ys.forEach((y, i) => {
          for (let k = 0; k < gx.length; k++) {
            const same =
              gx[k][2 * i] === ux[k][2 * i] &&
              gx[k][2 * i + 1] === ux[k][2 * i + 1];
            if (y <= end + EPS) {
              expect(same, `row ${Math.round(500 - y)}`).toBe(true);
            } else if (!same) above++;
          }
          if (y <= end + EPS) under++;
        });
        expect(under).toBeGreaterThan(0);
        expect(above).toBeGreaterThan(0);
      });
    }

    it("is the hair's last row where the fringe ends above the eyes", () => {
      const m = graded({ shortFringe: true }).model;
      const end = endRow(m);
      expect(end).toBe(Math.min(...rows(m)));
      expect(Math.round(500 - end)).toBe(330);
      const u = flat({ shortFringe: true }).model;
      const ys = vertexYs(m);
      const gx = turnOffsets(m, "hair_front");
      const ux = turnOffsets(u, "hair_front");
      ys.forEach((y, i) => {
        if (y <= end + EPS)
          for (let k = 0; k < gx.length; k++)
            expect([gx[k][2 * i], gx[k][2 * i + 1]]).toEqual([
              ux[k][2 * i],
              ux[k][2 * i + 1],
            ]);
      });
    });
  });

  describe("the relation to the ungraded rig", () => {
    const cases: [string, CharacterOptions, Variant][] = [
      ["the default character", {}, {}],
      ["fullBack", { fullBack: true }, {}],
      ["tightLock", { tightLock: true }, {}],
      ["sideLocks", { sideLocks: true }, {}],
      ["shortFringe", { shortFringe: true }, {}],
      ["shortFringeRuns", { shortFringeRuns: true }, {}],
      [
        "narrowCap with hair.follow 2 and turn.amount 1.25",
        { narrowCap: true },
        { rigPlan: { hair: { follow: 2 }, turn: { amount: 1.25 } } },
      ],
    ];
    for (const [name, opts, v] of cases) {
      it(`scales each row's motion over the back hair's by one factor: ${name}`, () => {
        const g = graded(opts, v).model;
        const u = flat(opts, v).model;
        const end = endRow(g);
        const top = rows(g)[0];
        const tol = 2e-4 * part(g, "hair_front").width;
        const rest = landVertices(g, "hair_front");
        const ys = vertexYs(g);
        let checked = 0;
        for (const ax of [-30, -15, 15, 30]) {
          const pose = X30(ax);
          const gl = landVertices(g, "hair_front", pose);
          const ul = landVertices(u, "hair_front", pose);
          ys.forEach((y, i) => {
            if (y <= end + EPS) return;
            const x = rest[2 * i];
            // The back hair's own turn at this column, which both rigs share.
            const back = landedXAt(g, "hair_back", x, y, pose) - x;
            // 0.25 at the top row, 1 at the end row, linear between: written
            // out here, not read from the generator's own profile.
            const factor = 0.25 + 0.75 * ((top - y) / (top - end));
            expect(
              Math.abs(gl[2 * i] - x - back - (ul[2 * i] - x - back) * factor),
              `AngleX ${ax}, row ${Math.round(500 - y)}`,
            ).toBeLessThanOrEqual(tol);
            checked++;
          });
        }
        expect(checked).toBeGreaterThan(0);
      });
    }
  });

  describe("the field hair.crown", () => {
    for (const crown of [0.5, 0]) {
      it(`scales each row's motion over the back hair's by its factor at hair.crown ${crown}`, () => {
        const rigPlan = { hair: { crown } };
        const g = graded({}, { rigPlan }).model;
        const u = flat().model;
        const end = endRow(g);
        const top = rows(g)[0];
        const tol = 2e-4 * part(g, "hair_front").width;
        const rest = landVertices(g, "hair_front");
        let checked = 0;
        for (const ax of [-30, -15, 15, 30]) {
          const pose = X30(ax);
          const gl = landVertices(g, "hair_front", pose);
          const ul = landVertices(u, "hair_front", pose);
          vertexYs(g).forEach((y, i) => {
            if (y <= end + EPS) return;
            const x = rest[2 * i];
            const back = landedXAt(g, "hair_back", x, y, pose) - x;
            const factor = crown + (1 - crown) * ((top - y) / (top - end));
            expect(
              Math.abs(gl[2 * i] - x - back - (ul[2 * i] - x - back) * factor),
              `AngleX ${ax}, row ${Math.round(500 - y)}`,
            ).toBeLessThanOrEqual(tol);
            checked++;
          });
        }
        expect(checked).toBeGreaterThan(0);
      });
    }

    it("turns the top row's centre vertex as the back hair does at its column at hair.crown 0", () => {
      const m = graded({}, { rigPlan: { hair: { crown: 0 } } }).model;
      const top = rows(m)[0];
      const rest = landVertices(m, "hair_front");
      const i = Array.from(vertexYs(m))
        .map((y, k) => ({ y, k }))
        .filter(({ y }) => Math.abs(y - top) < EPS)
        .sort((p, q) => Math.abs(rest[2 * p.k]) - Math.abs(rest[2 * q.k]))[0].k;
      for (const ax of [-30, 30]) {
        const pose = X30(ax);
        const x = rest[2 * i];
        const landed = landVertices(m, "hair_front", pose)[2 * i];
        const back = landedXAt(m, "hair_back", x, top, pose);
        expect(Math.abs(landed - back)).toBeLessThanOrEqual(
          2e-4 * part(m, "hair_front").width,
        );
      }
    });

    it("rigs hair.crown 0.25 as the rig with no plan", () => {
      expect(graded({}, { rigPlan: { hair: { crown: 0.25 } } }).model).toEqual(
        graded().model,
      );
    });
  });

  describe("the rest of the model", () => {
    /** The parts the grade may move, by their `ParamAngleX` warps alone: the
     *  front hair, the side locks and the plate's field's takers. */
    const MOVES = (id: string) =>
      id === "hair_front" || id === "face" || id.startsWith("hair_side");
    const withoutTurn = (p: IkiPart) => ({
      ...p,
      warps: p.warps?.filter((w) => w.parameter !== P.AngleX),
    });

    for (const [name, opts] of [
      ["the default character", {}],
      ["sideLocks", { sideLocks: true }],
      ["shortFringe", { shortFringe: true }],
    ] as [string, CharacterOptions][]) {
      it(`moves only the turn's warps of the hair and the plate: ${name}`, () => {
        const g = graded(opts).model;
        const u = flat(opts).model;
        expect({ ...g, parts: [] }).toEqual({ ...u, parts: [] });
        expect(g.parts.map((p) => p.id)).toEqual(u.parts.map((p) => p.id));
        g.parts.forEach((p, i) => {
          const q = u.parts[i];
          if (MOVES(p.id)) expect(withoutTurn(p), p.id).toEqual(withoutTurn(q));
          else expect(p, p.id).toEqual(q);
          for (const w of p.warps ?? [])
            for (const k of w.keyforms)
              for (const o of k.offsets) expect(Number.isFinite(o)).toBe(true);
        });
      });
    }

    it("keeps the hair's and the plate's triangles facing as the ungraded rig's at the turn and nod corners", () => {
      const g = graded().model;
      const u = flat().model;
      for (const id of ["hair_front", "face"]) {
        const indices = part(g, id).mesh!.indices;
        for (const ax of [-30, 30])
          for (const ay of [-30, 30]) {
            const pose = { [P.AngleX]: ax, [P.AngleY]: ay };
            const a = signedAreas(landVertices(g, id, pose), indices);
            const b = signedAreas(landVertices(u, id, pose), indices);
            a.forEach((s, i) =>
              expect(s * b[i], `${id} triangle ${i}`).toBeGreaterThanOrEqual(
                -1e-6,
              ),
            );
          }
      }
    });
  });

  describe("the turn's fit", () => {
    const cases: [string, CharacterOptions, Variant][] = [
      ["the default character", {}, {}],
      ["tightLock", { tightLock: true }, {}],
      ["shallowEyes", { shallowEyes: true }, {}],
      [
        "shallowEyes without iris layers",
        { shallowEyes: true },
        { bare: true },
      ],
    ];
    for (const [name, opts, v] of cases)
      for (const outline of [undefined, 1]) {
        const variant: Variant = {
          ...v,
          ...(outline === undefined
            ? {}
            : { rigPlan: { hair: { outlineFollow: outline } } }),
        };
        it(`reads the report the ungraded rig does: ${name}${outline === undefined ? "" : ", outlineFollow 1"}`, () => {
          const g = graded(opts, variant).report;
          const u = flat(opts, variant).report;
          expect(g.achieved).toEqual(u.achieved);
          expect(g.clamped).toEqual(u.clamped);
          expect(g.strandOverlap).toEqual(u.strandOverlap);
        });
      }
  });
});
