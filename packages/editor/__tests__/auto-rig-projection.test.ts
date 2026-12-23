// The turn as a projected rotation: the plan's `turn.angle`.

import { describe, expect, it } from "vitest";
import { StandardParameter as P, type IkiModel } from "@ikijs/format";
import { buildHeadFrame } from "../src/auto-rig/head";
import { measureHead, projectHead } from "../src/auto-rig/projection";
import type { GenerateOptions } from "../src/auto-rig/types";
import { character, type CharacterOptions } from "./helpers/character";
import {
  CHIN_Y,
  EYE_Y,
  HH,
  X30,
  landVertices,
  landedXAt,
  landerFor,
  rig,
  signedAreas,
  withEars,
} from "./helpers/head-rig";

type Plan = NonNullable<GenerateOptions["rigPlan"]>;

const dome = { crownDome: true } as const;
const built = (opts: CharacterOptions, rigPlan?: Plan) =>
  rig(opts, {}, { rigPlan });
const turned = (opts: CharacterOptions, angle = 28, plan: Plan = {}) =>
  built(opts, { ...plan, turn: { ...plan.turn, angle } });

const axisX = buildHeadFrame(character(dome).layers, {}).axisX;
const part = (m: IkiModel, id: string) => m.parts.find((p) => p.id === id)!;
/** How far a rest point travels at a full turn toward +x. */
const travel = (m: IkiModel, id: string, x: number, y: number) =>
  landedXAt(m, id, x, y, X30(30)) - x;

describe("measureHead", () => {
  it("fits the dome the hair draws over the eyes", () => {
    // Both hair layers redrawn as one ellipse about the axis: centred on the
    // eye row, 280 wide there, its top the bangs' own.
    const layers = character(dome).layers;
    const top = 500 - layers.find((l) => l.role === "hair_front")!.bbox.y;
    const drawn = layers.map((l) => {
      if (!l.role.startsWith("hair_")) return l;
      const rowRuns = l.rowRuns!.map((_, i) => {
        const h = (500 - l.bbox.y - i - 0.5 - EYE_Y) / (top - EYE_Y);
        if (h >= 1) return [];
        const w = 280 * Math.sqrt(1 - Math.max(0, h) ** 2);
        return [Math.round(500 - w), Math.round(500 + w)];
      });
      return { ...l, rowRuns };
    });
    const shape = measureHead(buildHeadFrame(drawn, {}), top, true);
    expect(Math.abs(shape.dome.rx - 280)).toBeLessThan(4);
    expect(Math.abs(shape.dome.ry - (top - EYE_Y))).toBeLessThan(2);
    expect(Math.abs(shape.outline(1, EYE_Y) - 280)).toBeLessThan(4);
  });

  it("takes the held silhouette without the hair's runs", () => {
    const layers = character(dome).layers.map((l) => ({
      ...l,
      rowRuns: undefined,
    }));
    const frame = buildHeadFrame(layers, {});
    const shape = measureHead(frame, 400, true);
    const held = (frame.shellRight - frame.shellLeft) / 2;
    expect(shape.dome.rx).toBe(Math.max(shape.radius, held));
    expect(shape.outline(1, EYE_Y)).toBe(shape.dome.rx);
  });
});

describe("projectHead", () => {
  const shape = {
    axisX: 0,
    eyeY: 0,
    chinY: -200,
    hh: 200,
    half: (y: number) => (y > -60 ? 170 : 170 + 0.9 * (y + 60)),
    radius: 170,
    bangs: true,
    dome: { rx: 250, ry: 300 },
    outline: () => 250,
  };
  const p = projectHead(shape, 28, 1);

  it("keeps the points of a row in order, near edge to far edge", () => {
    for (const y of [-200, 0, 100, 200, 260]) {
      const w = 250 * Math.sqrt(1 - Math.max(0, y / 300) ** 2);
      let last = -Infinity;
      for (let u = -w; u <= w; u += 2) {
        const at = u + p.front(u, y, 1);
        expect(at, `row ${y}, ${u}`).toBeGreaterThan(last + 0.1);
        last = at;
      }
    }
  });

  it("turns the middle of the eye row as the head's sphere turns", () => {
    const { sin, cos } = p;
    expect(sin).toBeCloseTo(Math.sin((28 * Math.PI) / 180), 9);
    expect(p.skin(0, 0, 1)).toBeCloseTo(170 * sin, 0);
    for (const u of [-90, 40]) {
      const lands = u * cos + Math.sqrt(170 ** 2 - u ** 2) * sin;
      expect(Math.abs(u + p.skin(u, 0, 1) - lands), `${u}`).toBeLessThan(4);
    }
  });

  it("holds the hair's outline on the far side, and draws the near one in", () => {
    expect(p.front(250, 0, 1)).toBeCloseTo(0, 6);
    expect(p.front(-250, 0, 1)).toBeGreaterThan(0);
    expect(p.front(-250, 0, 1)).toBeLessThan(p.front(0, 0, 1) / 2);
  });

  it("turns alike either way", () => {
    for (const x of [-200, -90, 0, 90, 200]) {
      expect(p.front(x, 50, 1)).toBeCloseTo(p.front(-x, 50, -1), 9);
      expect(p.skin(x, 50, 1)).toBeCloseTo(p.skin(-x, 50, -1), 9);
    }
  });

  it("carries both jaw outlines alike, the chin the furthest", () => {
    const edge = (side: number, y: number) =>
      p.skin(side * shape.half(y), y, 1);
    let last = Infinity;
    for (let y = -200; y <= -100; y += 10) {
      expect(edge(-1, y), `row ${y}`).toBeCloseTo(edge(1, y), 6);
      expect(edge(1, y), `row ${y}`).toBeLessThan(last);
      last = edge(1, y);
    }
    expect(edge(1, -200)).toBeCloseTo(0.8 * 170 * p.sin, 6);
    // Level with the eyes the far outline holds back, the near one does not.
    expect(edge(1, 0)).toBeLessThan(0.7 * edge(-1, 0));
  });

  it("carries no row further than the eyes', however wide the jaw", () => {
    const blunt = projectHead({ ...shape, half: () => 170 }, 28, 1);
    for (let y = -200; y <= 0; y += 10) {
      expect(blunt.skin(0, y, 1), `row ${y}`).toBeLessThan(170 * p.sin + 1e-9);
    }
    expect(blunt.skin(170, -200, 1)).toBeCloseTo(0.8 * 170 * p.sin, 6);
    // On a row wider than the eyes' nothing between goes less than its outline.
    const wide = projectHead(
      { ...shape, half: (y) => (y < -100 ? 230 : 170) },
      28,
      1,
    );
    for (const u of [0, 100, 200]) {
      expect(wide.skin(u, -200, 1), `${u}`).toBeGreaterThan(
        wide.skin(230, -200, 1) - 1e-9,
      );
    }
  });

  it("keeps the points of a face row in order", () => {
    for (let y = -200; y <= 0; y += 20) {
      const w = shape.half(y);
      let last = -Infinity;
      for (let u = -w; u <= w; u += 2) {
        const at = u + p.skin(u, y, 1);
        expect(at, `row ${y}, ${u}`).toBeGreaterThan(last + 0.1);
        last = at;
      }
    }
  });

  it("turns the forehead with the bangs only where there are bangs", () => {
    const bare = projectHead({ ...shape, bangs: false }, 28, 0.5);
    const under = projectHead(shape, 28, 0.5);
    expect(under.skin(0, 150, 1)).toBeCloseTo(under.front(0, 150, 1), 6);
    expect(bare.skin(0, 150, 1)).toBeCloseTo(170 * p.sin, 6);
  });

  it("does nothing at no angle", () => {
    const still = projectHead(shape, 0, 1);
    for (const x of [-250, -100, 0, 100, 250]) {
      expect(still.front(x, 50, 1)).toBe(0);
      expect(still.skin(x, 50, 1)).toBe(0);
      expect(still.back(x, 50)).toBe(0);
    }
  });
});

describe("turn.angle", () => {
  const off = built(dome).model;
  const on = turned(dome).model;

  it("rigs the same model at 0 as with no plan", () => {
    expect(turned(dome, 0).model).toEqual(off);
  });

  it("turns further than the parallax, and further with the angle", () => {
    const mouth = character(dome).layers.find((l) => l.role === "mouth")!;
    const y = 500 - (mouth.bbox.y + mouth.bbox.h / 2);
    const at = (m: IkiModel) => travel(m, "mouth", axisX, y);
    expect(at(on)).toBeGreaterThan(1.1 * at(off));
    expect(at(turned(dome, 20).model)).toBeLessThan(at(on));
    // `turn.amount` scales the angle.
    expect(at(turned(dome, 28, { turn: { amount: 0.5 } }).model)).toBeCloseTo(
      at(turned(dome, 14).model),
      1,
    );
  });

  it("carries the skin beside the nose with it", () => {
    const nose = character(dome).layers.find((l) => l.role === "nose");
    expect(nose).toBeDefined();
    const x = nose!.bbox.x + nose!.bbox.w / 2 - 500;
    const y = 500 - (nose!.bbox.y + nose!.bbox.h / 2);
    const lead = travel(on, "nose", x, y);
    const skin = travel(on, "face", x, y);
    // The face's own travel there, without the nose.
    const layers = character(dome).layers;
    const top = 500 - layers.find((l) => l.role === "hair_front")!.bbox.y;
    const head = measureHead(buildHeadFrame(layers, {}), top, true);
    const own = projectHead(head, 28, 1).skin(x, y, 1);
    expect(lead).toBeGreaterThan(1.1 * own);
    // It takes a part of the nose's lead, not all of it.
    expect((skin - own) / (lead - own)).toBeGreaterThan(0.2);
    expect((skin - own) / (lead - own)).toBeLessThan(0.65);
  });

  it("narrows the far eye and not the near one", () => {
    const width = (id: string, a: number, b: number) =>
      (landedXAt(on, id, b, EYE_Y, X30(30)) -
        landedXAt(on, id, a, EYE_Y, X30(30))) /
      (b - a);
    expect(width("iris_L", 69, 143)).toBeLessThan(0.85);
    expect(width("iris_L", 69, 143)).toBeGreaterThan(0.5);
    expect(width("iris_R", -142, -68)).toBeCloseTo(1, 2);
  });

  it("holds the back hair's outline while its middle turns", () => {
    const run = character(dome).layers.find((l) => l.role === "hair_back")!;
    for (const y of [EYE_Y, EYE_Y + HH / 2]) {
      const row = run.rowRuns![500 - Math.floor(y) - 1 - run.bbox.y];
      const left = row[0] - 500;
      const right = row[row.length - 1] - 500;
      expect(Math.abs(travel(on, "hair_back", left, y))).toBeLessThan(6);
      expect(Math.abs(travel(on, "hair_back", right, y))).toBeLessThan(6);
      expect(travel(on, "hair_back", axisX, y)).toBeGreaterThan(20);
    }
  });

  it("moves the forehead with the bangs over it", () => {
    const y = EYE_Y + 0.8 * HH;
    for (const x of [-140, -70, 0, 70, 140]) {
      const face = travel(on, "face", axisX + x, y);
      const bangs = travel(on, "hair_front", axisX + x, y);
      expect(Math.abs(face - bangs), `${x}`).toBeLessThan(4);
    }
  });

  it("folds no triangle on the turn, level or nodding", () => {
    const cases: [string, CharacterOptions, number?][] = [
      ["dome", dome],
      ["plain", {}],
      ["locks", { ...dome, sideLocks: true }],
      ["wide back", { wideBack: true }],
      ["fringe", { fringe: true }],
      // Hair narrower than the head: further round, cells of the plate past
      // its paint are squeezed to under a tenth.
      ["short fringe", { shortFringeRuns: true }, 20],
      ["no hair", { hair: false }],
    ];
    const rigged = cases.map(([name, opts, angle = 28]) => {
      const { model, plan } = turned(opts, angle);
      expect(plan!.clamped, name).toEqual([]);
      return [name, model] as const;
    });
    // Under an ear the plate's columns end at far apart heights.
    rigged.push([
      "ears",
      withEars(dome, {}, undefined, { turn: { angle: 28 } }).m,
    ]);
    for (const [name, model] of rigged) {
      for (const p of model.parts) {
        if (p.mesh === undefined || p.warps === undefined) continue;
        const { indices } = p.mesh;
        const rest = signedAreas(landVertices(model, p.id), indices);
        for (const ax of [-30, 30]) {
          for (const ay of [-30, 0, 30]) {
            const pose = { ...X30(ax), [P.AngleY]: ay };
            signedAreas(landVertices(model, p.id, pose), indices).forEach(
              (a, t) =>
                expect(
                  a / rest[t],
                  `${name}: ${p.id} ${t} at ${ax}, ${ay}`,
                ).toBeGreaterThan(0.1),
            );
          }
        }
      }
    }
  });

  it("takes the far ear in under the cheek, or leaves it whole", () => {
    const eared = (farEar: number) =>
      withEars(dome, {}, undefined, { turn: { angle: 28, farEar } });
    const { m, frame } = eared(0);
    const { ears } = frame;
    const y = (ears!.top + ears!.bottom) / 2;
    const [root, rim] = [ears!.attachAt(y) + 2, ears!.outer - 1];
    const travels = (model: IkiModel, d: number) =>
      travel(model, "face", frame.axisX + d, y);
    // As far in as the side of a rotated head goes: past the cheek's edge.
    expect(travels(m, rim)).toBeCloseTo(
      (Math.cos((28 * Math.PI) / 180) - 1) * ears!.outer,
      0,
    );
    const whole = eared(1).m;
    // It rides whole, to the mesh's own reading between vertices.
    expect(Math.abs(travels(whole, rim) - travels(whole, root))).toBeLessThan(
      1,
    );
    expect(travels(whole, rim)).toBeGreaterThan(travels(m, rim) + 5);
  });

  it("hangs a side lock beside the face without closing it", () => {
    const { model } = turned({ ...dome, sideLocks: true });
    const lock = character({ ...dome, sideLocks: true }).layers.find(
      (l) => l.role === "hair_side_L",
    )!;
    const [x0, x1] = [lock.bbox.x - 500, lock.bbox.x + lock.bbox.w - 500];
    const y = Math.max(CHIN_Y, 500 - (lock.bbox.y + 0.9 * lock.bbox.h));
    for (const ax of [-30, 30]) {
      const land = landerFor(model, "hair_side_L", X30(ax));
      const width = land(x1 - 1, y).x - land(x0 + 1, y).x;
      expect(width / (x1 - x0 - 2), `${ax}`).toBeGreaterThan(0.8);
      expect(width / (x1 - x0 - 2), `${ax}`).toBeLessThan(1.05);
    }
  });

  it("scales the bangs by hair.follow and leaves the other hair fields nothing to do", () => {
    const y = EYE_Y + 0.3 * HH;
    const near = turned(dome, 28, { hair: { follow: 0.7 } }).model;
    expect(travel(near, "hair_front", axisX, y)).toBeLessThan(
      travel(on, "hair_front", axisX, y) - 5,
    );
    const rest = turned(dome, 28, {
      hair: { outlineFollow: 1, crown: 1, surface: 1 },
    });
    expect(rest.model).toEqual(on);
    expect(rest.plan!.overriddenBy).toEqual({
      "hair.outlineFollow": "rigPlan.turn.angle",
      "hair.crown": "rigPlan.turn.angle",
      "hair.surface": "rigPlan.turn.angle",
    });
    expect(rest.plan!.clamped.map((c) => c.field)).not.toContain(
      "hair.surface",
    );
    expect(rest.plan!.effective["turn.angle"]).toBe(28);
    expect(built(dome).plan!.overriddenBy).toEqual({});
  });

  it("cuts a hair.follow the forehead cannot take, and says so", () => {
    const at = (follow: number) => turned(dome, 28, { hair: { follow } });
    const { model, plan } = at(1.65);
    expect(model).toEqual(at(1.2).model);
    expect(plan!.clamped).toEqual([{ field: "hair.follow", bound: 1.2 }]);
    expect(plan!.effective["hair.follow"]).toBe(1.2);
    expect(at(1.2).plan!.clamped).toEqual([]);
  });

  it("fits a measured cue by the angle turned to, and says so", () => {
    const fitted = (angle: number) =>
      rig(dome, { eyeShift: 0.25 }, { rigPlan: { turn: { angle } } });
    const { report, plan, model } = fitted(28);
    expect(report!.clamped).toEqual([]);
    expect(report!.achieved.eyeShift).toBeCloseTo(0.25, 3);
    expect(plan!.overriddenBy["turn.amount"]).toBe("turnTargets.eyeShift");
    expect(plan!.overriddenBy["turn.angle"]).toBe("turnTargets.eyeShift");
    // The angle asked for has no say, the far eye's width and the nose's tilt
    // included.
    const other = fitted(20);
    const nose = character(dome).layers.find((l) => l.role === "nose")!;
    const tip = 500 - (nose.bbox.y + nose.bbox.h) + 1;
    expect(travel(other.model, "nose", axisX, tip)).toBeCloseTo(
      travel(model, "nose", axisX, tip),
      1,
    );
    expect(other.report!.achieved.farEyeRatio).toBeCloseTo(
      report!.achieved.farEyeRatio!,
      2,
    );
    expect(travel(other.model, "mouth", axisX, CHIN_Y + 40)).toBeCloseTo(
      travel(model, "mouth", axisX, CHIN_Y + 40),
      0,
    );
  });

  it("reports the turn clamped where amount × angle passes the most", () => {
    const { plan } = turned(dome, 40, { turn: { amount: 1.5 } });
    const cut = plan!.clamped.find((c) => c.field === "turn.amount");
    expect(cut!.bound * 40).toBeLessThanOrEqual(45);
    // The bangs, turning with the head, are cut by nothing of their own: 45
    // over the angle rounds to just under 1 here.
    const even = turned(dome, 20.9, { turn: { amount: 3 } }).plan!;
    expect(even.clamped.map((c) => c.field)).toEqual(["turn.amount"]);
  });

  it("reports the measured head's radius", () => {
    const { report } = turned(dome);
    const frame = buildHeadFrame(character(dome).layers, {});
    expect(report!.radius).toBeCloseTo(frame.headHalfAt(EYE_Y + 0.35 * HH), 0);
  });

  it("reads the nose's lead back as asked", () => {
    const { plan } = turned(dome, 28, { turn: { noseLead: 1.5 } });
    expect(plan!.effective["turn.noseLead"]).toBeCloseTo(1.5, 6);
  });
});
