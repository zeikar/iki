// The crown: the ellipse fitted to the front hair's outline, above the eyes.

import { describe, expect, it } from "vitest";
import { StandardParameter as P, type IkiModel } from "@ikijs/format";
import {
  generateIkiFromLayerSet,
  type RigPlanReport,
  type TurnSolveReport,
} from "@ikijs/editor";
import { buildHeadFrame, fitCrown } from "../src/auto-rig/head";
import { boxOfLayer, smoothstep } from "../src/auto-rig/layout";
import { TURN } from "../src/auto-rig/profile";
import type { GenerateOptions, LayerInput } from "../src/auto-rig/types";
import {
  CANVAS,
  CROWN_DOME,
  character,
  type CharacterOptions,
} from "./helpers/character";
import {
  HH,
  X30,
  parallaxPlan,
  landVertices,
  landedXAt,
  landerFor,
  signedAreas,
} from "./helpers/head-rig";

function crownOf(opts: CharacterOptions, edit = (l: LayerInput) => l) {
  const layers = character(opts).layers.map(edit);
  const front = layers.find((l) => l.role === "hair_front")!;
  return fitCrown(buildHeadFrame(layers, {}), boxOfLayer(front));
}

describe("fitCrown", () => {
  it("fits the front hair's dome, its top cropped, within a pixel", () => {
    const crown = crownOf({ crownDome: true })!;
    expect(crown).toBeDefined();
    expect(
      Math.abs(crown.cy - (CANVAS.height / 2 - CROWN_DOME.row)),
    ).toBeLessThan(1);
    expect(Math.abs(crown.rx - CROWN_DOME.rx)).toBeLessThan(1);
    expect(Math.abs(crown.ry - CROWN_DOME.ry)).toBeLessThan(1);
  });

  it("finds none without the front hair's runs", () => {
    expect(
      crownOf({ crownDome: true }, (l) =>
        l.role === "hair_front" ? { ...l, rowRuns: undefined } : l,
      ),
    ).toBeUndefined();
  });

  it("finds none where the outline is not a dome", () => {
    // Bangs widening in a straight line from a flat top, and a cone: their
    // quadratics open upward.
    expect(crownOf({ fullBack: true })).toBeUndefined();
    expect(crownOf({ narrowCap: true })).toBeUndefined();
  });

  it("finds none where the outline is straight to the pixel", () => {
    // A half-width widening 12 px over 350 rows, rounded: its quadratic's
    // curvature is below what the rounding alone could draw.
    const rows = 350;
    expect(
      crownOf({ wideBack: true }, (l) =>
        l.role === "hair_front"
          ? {
              ...l,
              rowRuns: l.rowRuns!.map((runs, k) => {
                if (k >= rows || runs.length === 0) return runs;
                const w = Math.round(250 + (12 * k) / rows);
                return [500 - w, 500 + w];
              }),
            }
          : l,
      ),
    ).toBeUndefined();
  });

  it("finds none with fewer than three rows", () => {
    // One width on every row: the widest row is the first.
    expect(crownOf({ shortFringeRuns: true })).toBeUndefined();
  });
});

type Plan = NonNullable<GenerateOptions["rigPlan"]>;

function build(
  opts: CharacterOptions,
  rigPlan?: Plan,
  edit = (l: LayerInput) => l,
) {
  const { layers, options } = character(opts);
  let plan: RigPlanReport | undefined;
  let turn: TurnSolveReport | undefined;
  const model = generateIkiFromLayerSet(layers.map(edit), CANVAS, {
    ...options,
    rigPlan: parallaxPlan(rigPlan),
    onRigPlanResolved: (r) => {
      plan = r;
    },
    onTurnSolved: (r) => {
      turn = r;
    },
  });
  return { model, plan: plan!, turn, layers };
}

const surfaced = (opts: CharacterOptions, follow?: number) =>
  build(opts, {
    hair: { surface: 1, ...(follow === undefined ? {} : { follow }) },
  });

const part = (m: IkiModel, id: string) => m.parts.find((p) => p.id === id)!;

/** A part's vertices at rest, model coords: [x, y] per vertex. */
function restOf(m: IkiModel, id: string): [number, number][] {
  const p = part(m, id);
  const v = p.mesh!.vertices;
  const out: [number, number][] = [];
  for (let i = 0; i < v.length; i += 2) {
    out.push([
      p.transform.x + v[i] * p.width,
      p.transform.y + v[i + 1] * p.height,
    ]);
  }
  return out;
}

const rowsOf = (m: IkiModel, id: string) =>
  [...new Set(restOf(m, id).map(([, y]) => y))].sort((a, b) => b - a);

/** A part's keyform offsets at `parameter`'s stop `value`. */
const keyform = (m: IkiModel, id: string, parameter: string, value: number) =>
  part(m, id)
    .warps!.find((w) => w.parameter === parameter)!
    .keyforms.find((k) => k.value === value)!.offsets;

/** The crown grade's end row and the surface's start row, read off the
 *  fixture's meshes (the definition's, in the test's own words). */
function rows(m: IkiModel) {
  const ys = rowsOf(m, "hair_front");
  const high = Math.max(
    ...["eye_L", "eye_R"].map(
      (id) => part(m, id).transform.y + part(m, id).height / 2,
    ),
  );
  const iris = Math.max(
    ...["iris_L", "iris_R"].map(
      (id) => part(m, id).transform.y + part(m, id).height / 2,
    ),
  );
  const end = ys.filter((y) => y >= Math.max(high, iris)).at(-1)!;
  const back = rowsOf(m, "hair_back").filter((y) => y >= end - 1e-3);
  return { end, start: back.length > 0 ? Math.min(...back) : end, top: ys[0] };
}

describe("hair.surface", () => {
  const dome = { crownDome: true } as const;
  const off = build(dome, { hair: { surface: 0 } });
  const on = surfaced(dome);
  const whole = build(dome, { hair: { crown: 1 } });
  const axisX = buildHeadFrame(character(dome).layers, {}).axisX;
  /** The turn's rides at ±30, px. */
  const hairBack = HH * TURN.hairBack;
  const hairFront = Math.max(HH * TURN.hairFollow * TURN.face, hairBack);
  const { start, top, end } = rows(on.model);
  // The fixture's stated ellipse: canvas row 210 is model y 290.
  const cy = CANVAS.height / 2 - CROWN_DOME.row;
  const { rx, ry } = CROWN_DOME;

  /** The roll map of the definition at ±30 toward `s`, on a point already
   *  turned by today's turn (displacement from `rest`). */
  const roll = (
    rest: [number, number],
    d: [number, number],
    s: number,
    follow = hairFront,
  ) => {
    const w = smoothstep(start, top, rest[1]);
    const angle = (s * w * (follow - hairBack)) / rx;
    const ox = axisX + s * hairBack;
    const px = rest[0] + d[0] - ox;
    const py = rest[1] + d[1] - cy;
    const up = Math.max(0, py);
    return [
      ox + px * Math.cos(angle) + (rx / ry) * up * Math.sin(angle) - rest[0],
      cy -
        (ry / rx) * px * Math.sin(angle) +
        up * Math.cos(angle) +
        (py - up) -
        rest[1],
    ];
  };

  it("rigs the same model at 0 as with no plan", () => {
    expect(off.model).toEqual(build(dome).model);
  });

  it("keeps every keyform at and below the end and start rows, and the nod", () => {
    for (const [id, row] of [
      ["hair_front", end],
      ["hair_back", start],
    ] as const) {
      const rest = restOf(on.model, id);
      for (const v of [-30, 30]) {
        const a = keyform(on.model, id, P.AngleX, v);
        const b = keyform(off.model, id, P.AngleX, v);
        rest.forEach(([, y], i) => {
          if (y > row + 1e-3) return;
          expect([a[2 * i], a[2 * i + 1]], `${id} ${i} at ${v}`).toEqual([
            b[2 * i],
            b[2 * i + 1],
          ]);
        });
      }
    }
    for (const p of on.model.parts) {
      const y = (m: IkiModel) =>
        part(m, p.id).warps?.find((w) => w.parameter === P.AngleY);
      expect(y(on.model), p.id).toEqual(y(off.model));
    }
  });

  it("lands the back hair above the start row where the definition puts it", () => {
    const rest = restOf(on.model, "hair_back");
    for (const s of [-1, 1]) {
      const was = landVertices(off.model, "hair_back", X30(30 * s));
      const now = landVertices(on.model, "hair_back", X30(30 * s));
      let above = 0;
      rest.forEach(([x, y], i) => {
        if (y <= start + 1e-3) return;
        above++;
        const [dx, dy] = roll([x, y], [was[2 * i] - x, was[2 * i + 1] - y], s);
        expect(Math.abs(now[2 * i] - x - dx), `x ${i}`).toBeLessThan(0.5);
        expect(Math.abs(now[2 * i + 1] - y - dy), `y ${i}`).toBeLessThan(0.5);
      });
      expect(above).toBeGreaterThan(0);
    }
  });

  it("turns the front hair's top on the axis by the depth's share of its ride, rolled", () => {
    const z = (top - cy) / ry;
    const y = top - 0.01;
    for (const s of [-1, 1]) {
      const pose = X30(30 * s);
      const at = (m: IkiModel) => {
        const p = landerFor(m, "hair_front", pose)(axisX, y);
        return [p.x - axisX, p.y - y];
      };
      const was = at(off.model);
      const now = at(on.model);
      // The whole ride past the back hair's turn (the grade, which the surface
      // replaces at the top, keeps a share of it), scaled by 1 − z².
      const ride = at(whole.model)[0] - s * hairBack;
      const want = roll([axisX, y], [s * hairBack + ride * (1 - z * z), 0], s);
      expect(Math.abs(now[0] - want[0]), `x, side ${s}`).toBeLessThan(1);
      expect(Math.abs(now[1] - want[1]), `y, side ${s}`).toBeLessThan(1);
      expect(
        Math.hypot(now[0] - was[0], now[1] - was[1]),
        `side ${s}`,
      ).toBeGreaterThan(1);
    }
  });

  it("folds no triangle of the hair at either turn", () => {
    for (const [name, opts] of [
      ["crownDome", dome],
      ["with locks", { ...dome, sideLocks: true }],
    ] as const) {
      for (const follow of [undefined, 2]) {
        const { model } = surfaced(opts, follow);
        for (const id of [
          "hair_front",
          "hair_back",
          "hair_side_L",
          "hair_side_R",
        ]) {
          if (!model.parts.some((p) => p.id === id)) continue;
          const indices = part(model, id).mesh!.indices;
          const rest = signedAreas(landVertices(model, id), indices);
          for (const ax of [-30, 30]) {
            const turned = signedAreas(
              landVertices(model, id, X30(ax)),
              indices,
            );
            turned.forEach((a, t) =>
              expect(
                Math.sign(a) === Math.sign(rest[t]) && a !== 0,
                `${name}, follow ${follow}, ${id}, triangle ${t}, AngleX ${ax}`,
              ).toBe(true),
            );
          }
        }
      }
    }
  });

  it("builds a finite model where the hair's two layers turn alike", () => {
    // A follow of 0.3 puts the front hair's ride at the back hair's own.
    const opts = { crownDome: true, tuckedTemple: true };
    for (const follow of [0.3, 0.1]) {
      const { model } = build(opts, { hair: { surface: 1, follow } });
      expect(model).toEqual(build(opts, { hair: { follow } }).model);
      for (const p of model.parts)
        for (const w of p.warps ?? [])
          for (const k of w.keyforms)
            expect(k.offsets.every(Number.isFinite), `${p.id} ${follow}`).toBe(
              true,
            );
    }
  });

  it("leaves the turn report's cues and the back hair's eye row as at 0", () => {
    expect(on.turn!.achieved).toEqual(off.turn!.achieved);
    // The back hair's outer edges on the eye row, off its run there.
    const run = on.layers.find((l) => l.role === "hair_back")!.rowRuns![433];
    const edges = [run[0] - 500, run[run.length - 1] - 500];
    for (const ax of [-15, 15, -30, 30]) {
      for (const x of edges) {
        expect(
          landedXAt(on.model, "hair_back", x, 500 - 433.5, X30(ax)),
          `x ${x}, AngleX ${ax}`,
        ).toBe(landedXAt(off.model, "hair_back", x, 500 - 433.5, X30(ax)));
      }
    }
  });

  it("echoes the field, and clamps it at 0 where the front hair draws no dome", () => {
    expect(on.plan.effective["hair.surface"]).toBe(1);
    expect(on.plan.clamped).toEqual([]);
    const flat = [
      ["fullBack", build({ fullBack: true }, { hair: { surface: 1 } })],
      [
        "no rows",
        build(dome, { hair: { surface: 1 } }, (l) =>
          l.role === "hair_front" ? { ...l, rowRuns: undefined } : l,
        ),
      ],
    ] as const;
    for (const [name, r] of flat) {
      expect(r.plan.effective["hair.surface"], name).toBe(0);
      expect(r.plan.clamped, name).toContainEqual({
        field: "hair.surface",
        bound: 0,
      });
    }
    expect(flat[0][1].model).toEqual(build({ fullBack: true }).model);
    expect(flat[1][1].model).toEqual(
      build(dome, undefined, (l) =>
        l.role === "hair_front" ? { ...l, rowRuns: undefined } : l,
      ).model,
    );
    for (const surface of [1.1, -0.1])
      expect(() => build(dome, { hair: { surface } })).toThrow(
        /^rigPlan\.hair\.surface /,
      );
  });
});
