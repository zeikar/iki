// The turn and the nod as a projected rotation: the plan's `turn.angle` and
// `nod.angle`.

import { describe, expect, it } from "vitest";
import { generateIkiFromLayerSet } from "@ikijs/editor";
import { StandardParameter as P, type IkiModel } from "@ikijs/format";
import { buildHeadFrame } from "../src/auto-rig/head";
import {
  measureHead,
  projectedNod,
  projectHead,
} from "../src/auto-rig/projection";
import type { TurnModel } from "../src/auto-rig/fields";
import {
  DEG,
  gridMesh,
  meshPoints,
  mirrorSplit,
  roundTo,
  smoothstep,
} from "../src/auto-rig/layout";
import type { GenerateOptions } from "../src/auto-rig/types";
import { CANVAS, character, type CharacterOptions } from "./helpers/character";
import { fullBody } from "./helpers/full-body";
import {
  CHIN_Y,
  EYE_Y,
  HH,
  X30,
  hiddenNeck,
  inTriangle,
  landVertices,
  landedXAt,
  landedYAt,
  landerFor,
  rig,
  signedAreas,
  triangles,
  withEars,
} from "./helpers/head-rig";
import { landerFor as carriedLander } from "./helpers/render-oracle";

type Plan = NonNullable<GenerateOptions["rigPlan"]>;

const dome = { crownDome: true } as const;
const built = (opts: CharacterOptions, rigPlan?: Plan) =>
  rig(opts, {}, { rigPlan });
const turned = (opts: CharacterOptions, angle = 28, plan: Plan = {}) =>
  built(opts, { ...plan, turn: { ...plan.turn, angle } });

const axisX = buildHeadFrame(character(dome).layers, {}).axisX;
const nodded = (opts: CharacterOptions, angle = 25, plan: Plan = {}) =>
  turned(opts, 28, { ...plan, nod: { angle } });
const part = (m: IkiModel, id: string) => m.parts.find((p) => p.id === id)!;
/** How far a rest point travels at a full turn toward +x. */
const travel = (m: IkiModel, id: string, x: number, y: number) =>
  landedXAt(m, id, x, y, X30(30)) - x;

/** How far up a rest point goes at a full nod: 30 up, −30 down. */
const rise = (m: IkiModel, id: string, x: number, y: number, ay: number) =>
  landedYAt(m, id, x, y, { [P.AngleY]: ay }) - y;

/** No triangle of a turning part closes to a tenth at any corner. */
function expectUnfolded(name: string, model: IkiModel): void {
  for (const p of model.parts) {
    if (p.mesh === undefined || p.warps === undefined) continue;
    const { indices } = p.mesh;
    const rest = signedAreas(landVertices(model, p.id), indices);
    for (const ax of [-30, 0, 30]) {
      for (const ay of [-30, 0, 30]) {
        const pose = { ...X30(ax), [P.AngleY]: ay };
        const areas = signedAreas(landVertices(model, p.id, pose), indices);
        const worst = areas.reduce(
          (r, a, i) => Math.min(r, a / rest[i]),
          Infinity,
        );
        expect(worst, `${name}: ${p.id} at ${ax}, ${ay}`).toBeGreaterThan(0.1);
      }
    }
  }
}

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
      last = -Infinity;
      for (let u = -w; u <= w; u += 2) {
        const at = u + p.back(u, y, 1);
        expect(at, `back row ${y}, ${u}`).toBeGreaterThan(last + 0.1);
        last = at;
      }
    }
  });

  it("keeps a row in order under hair lying close to the head", () => {
    for (const wide of [1.02, 1.1, 1.2, 1.3]) {
      const rx = wide * 170;
      for (const angle of [28, 45]) {
        for (const follow of [1, 1.2]) {
          const tight = projectHead(
            { ...shape, dome: { rx, ry: 300 }, outline: () => rx },
            angle,
            follow,
          );
          for (const y of [-300, -200, -120, 0, 100, 200]) {
            const w = rx * Math.sqrt(1 - Math.max(0, y / 300) ** 2);
            for (const layer of ["front", "back"] as const) {
              const lands = (u: number) => u + tight[layer](u, y, 1);
              const at = `${layer} ${wide} R, ${angle}, ${follow}, row ${y}`;
              for (let u = -w; u + 2 <= w; u += 2)
                expect(lands(u + 2) - lands(u), `${at}, ${u}`).toBeGreaterThan(
                  0,
                );
            }
          }
        }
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

  it("holds the hair's outline over the crown and takes it back beside the cheeks", () => {
    const full = 170 * p.sin;
    expect(p.front(250, 230, 1)).toBeCloseTo(0, 6);
    expect(p.back(250, 230, 1)).toBeCloseTo(0, 6);
    // The far side goes in, the near one out a little, both layers alike.
    expect(p.front(250, -120, 1)).toBeCloseTo(-0.35 * full, 6);
    expect(p.back(250, -120, 1)).toBeCloseTo(-0.35 * full, 6);
    expect(p.back(-250, -120, 1)).toBeCloseTo(-0.1 * full, 6);
    // It eases in from the crown down, by no step a straight strand shows.
    let last = 0;
    for (let y = 230; y >= -120; y -= 10) {
      const at = p.back(250, y, 1);
      expect(at, `row ${y}`).toBeLessThanOrEqual(last + 1e-9);
      expect(last - at, `row ${y}`).toBeLessThan(2);
      last = at;
    }
    // The lengths lying on the shoulders stay.
    expect(p.back(250, -200 - 1.3 * 200, 1)).toBeCloseTo(0, 6);
  });

  it("draws the bangs' near side out no wider than a mesh can follow", () => {
    expect(p.front(-250, 0, 1)).toBeGreaterThan(0);
    expect(p.front(-250, 0, 1)).toBeLessThan(p.front(0, 0, 1) / 2);
    // The stroke over the near temple should turn away from the ear
    // without widening as much as the sphere's tangent would.
    const x = (u: number) => u + p.front(u, 0, 1);
    expect(x(-130) - x(-170)).toBeLessThan(1.35 * 40);
  });

  it("takes the far temple in with the bangs that cover it", () => {
    const y = 0.45 * 200;
    for (const x of [100, 130, 160])
      expect(p.skin(x, y, 1), `${x}`).toBeCloseTo(p.front(x, y, 1), 6);
  });

  it("turns alike either way", () => {
    for (const x of [-200, -90, 0, 90, 200]) {
      expect(p.front(x, 50, 1)).toBeCloseTo(p.front(-x, 50, -1), 9);
      expect(p.skin(x, 50, 1)).toBeCloseTo(p.skin(-x, 50, -1), 9);
      expect(p.back(x, 50, 1)).toBeCloseTo(p.back(-x, 50, -1), 9);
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
    // A full-width bottom edge turns as a cheek. A pointed jaw projects.
    expect(blunt.skin(170, -200, 1)).toBeCloseTo(0.4 * 170 * p.sin, 6);
    expect(p.skin(170, -200, 1)).toBeCloseTo(0.8 * 170 * p.sin, 6);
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
      expect(still.lock(x, 0, 50, 1)).toBe(0);
      expect(still.skin(x, 50, 1)).toBe(0);
      expect(still.back(x, 50, 1)).toBeCloseTo(0, 9);
    }
  });
});

describe("turn.angle", () => {
  const off = turned(dome, 0).model;
  const on = turned(dome).model;

  it("turns and nods the measured head without a plan, including with unrelated settings", () => {
    for (const plan of [undefined, {}, { hair: { sway: 0 } }]) {
      const { model, plan: report } = built(dome, plan);
      expect(report!.effective["turn.angle"]).toBe(34);
      expect(report!.effective["nod.angle"]).toBe(22);
      expect(report!.clamped).toEqual([]);
      expect(report!.overriddenBy).toEqual({});
      expect(model.parts.find((p) => p.id === "face")!.warp2d).toBeDefined();
    }
    const defaultModel = built(dome).model;
    expect(defaultModel).toEqual(
      turned(dome, 34, { nod: { angle: 22 } }).model,
    );
    expectUnfolded("default", defaultModel);
  });

  it("keeps an explicit zero turn on the parallax and its nod", () => {
    expect(turned(dome, 0, { nod: { angle: 0 } }).model).toEqual(off);
  });

  it("turns further than the parallax, and further with the angle", () => {
    const mouth = character(dome).layers.find((l) => l.role === "mouth")!;
    const y = 500 - (mouth.bbox.y + mouth.bbox.h / 2);
    const at = (m: IkiModel) => travel(m, "mouth", axisX, y);
    const projected = at(built(dome).model);
    expect(projected).toBeGreaterThan(1.1 * at(off));
    expect(projected).toBeGreaterThan(at(on));
    expect(at(turned(dome, 20).model)).toBeLessThan(at(on));
    // `turn.amount` scales the angle.
    expect(at(turned(dome, 28, { turn: { amount: 0.5 } }).model)).toBeCloseTo(
      at(turned(dome, 14).model),
      1,
    );
  });

  it("keeps the narrowing smooth across a straight-ahead turn", () => {
    for (const id of ["face", "hair_front", "hair_back"]) {
      const at = (a: number) => landVertices(on, id, X30(a));
      const front = at(0);
      const bend = (a: number) => {
        const l = at(-a),
          r = at(a);
        return Math.max(...front.map((v, i) => Math.abs(l[i] + r[i] - 2 * v)));
      };
      // The even component grows quadratically. A linear blend from each
      // end to rest would leave a cusp six times as large.
      expect(bend(30)).toBeGreaterThan(1);
      expect(Math.abs(36 * bend(5) - bend(30)), id).toBeLessThan(
        0.004 * part(on, id).width,
      );
    }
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

  it("takes the back hair's far outline in while its middle turns", () => {
    const run = character(dome).layers.find((l) => l.role === "hair_back")!;
    const ends = (y: number) => {
      const row = run.rowRuns![500 - Math.floor(y) - 1 - run.bbox.y];
      return [row[0], row[row.length - 1]].map((x) =>
        travel(on, "hair_back", x - 500, y),
      );
    };
    const [near, far] = ends(EYE_Y);
    expect(far).toBeLessThan(-15);
    expect(near).toBeLessThan(0);
    expect(near).toBeGreaterThan(far / 2);
    expect(travel(on, "hair_back", axisX, EYE_Y)).toBeGreaterThan(20);
    for (const at of ends(EYE_Y + HH)) expect(Math.abs(at)).toBeLessThan(6);
  });

  it("moves the forehead with the bangs over it", () => {
    const y = EYE_Y + 0.8 * HH;
    for (const x of [-140, -70, 0, 70, 140]) {
      const face = travel(on, "face", axisX + x, y);
      const bangs = travel(on, "hair_front", axisX + x, y);
      expect(Math.abs(face - bangs), `${x}`).toBeLessThan(4);
    }
    // Near the top, the far side drops along the crown. Leaving the
    // forehead at its rest height bares skin between the two hair layers.
    const top =
      500 - character(dome).layers.find((l) => l.role === "face")!.bbox.y;
    for (const s of [-1, 1]) {
      const height = (id: string) =>
        landedYAt(on, id, axisX + s * 105, top - 4, X30(s * 30));
      expect(Math.abs(height("face") - height("hair_front"))).toBeLessThan(
        0.25,
      );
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
    for (const [name, model] of rigged) expectUnfolded(name, model);
  });

  it("takes the far ear in under the cheek, or leaves it whole", () => {
    const eared = (farEar: number) =>
      withEars(dome, {}, undefined, { turn: { angle: 28, farEar } });
    const { m, frame } = eared(0);
    const ears = frame.earOn(1);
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
    expect(Math.abs(report!.achieved.eyeShift - 0.25)).toBeLessThan(1e-3);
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

describe("nod.angle", () => {
  const off = nodded(dome, 0).model;
  const on = nodded(dome).model;
  const boxOf = (role: string, opts: CharacterOptions = dome) => {
    const { bbox } = character(opts).layers.find((l) => l.role === role)!;
    return {
      x: bbox.x + bbox.w / 2 - 500,
      y: 500 - (bbox.y + bbox.h / 2),
      top: 500 - bbox.y,
      bottom: 500 - (bbox.y + bbox.h),
    };
  };

  it("allows a projected turn with the original nod", () => {
    expect(part(off, "face").warp2d).toBeUndefined();
    expect(part(turned(dome).model, "face").warp2d).toBeDefined();
  });

  it("does nothing with turn.angle set to zero, and says so", () => {
    const { model, plan } = turned(dome, 0, { nod: { angle: 25 } });
    expect(model).toEqual(turned(dome, 0).model);
    expect(plan!.effective["nod.angle"]).toBe(0);
    expect(plan!.clamped).toEqual([{ field: "nod.angle", bound: 0 }]);
    const { plan: kept } = nodded(dome);
    expect(kept!.effective["nod.angle"]).toBe(25);
    expect(kept!.clamped).toEqual([]);
  });

  it("leaves the level turn as it is", () => {
    for (const id of ["face", "hair_front", "hair_back", "nose", "mouth"]) {
      for (const y of [EYE_Y - HH / 2, EYE_Y, EYE_Y + HH / 2]) {
        const at = (m: IkiModel) => landerFor(m, id, X30(30))(axisX + 60, y);
        // Within what the hair's other split shows of a row's bend.
        expect(at(on).x, `${id} ${y}`).toBeCloseTo(at(off).x, 1);
        expect(at(on).y, `${id} ${y}`).toBeCloseTo(at(off).y, 1);
      }
    }
  });

  it("carries what stands further forward further, both ways", () => {
    const [nose, mouth] = [boxOf("nose"), boxOf("mouth")];
    for (const ay of [-30, 30]) {
      const s = Math.sign(ay);
      const goes = (id: string, x: number, y: number) =>
        s * rise(on, id, x, y, ay);
      const chin = goes("face", axisX, CHIN_Y + 4);
      const eye = goes("iris_L", 106, EYE_Y);
      expect(goes("nose", nose.x, nose.y)).toBeGreaterThan(eye + 2);
      expect(goes("nose", nose.x, nose.y)).toBeGreaterThan(
        goes("mouth", mouth.x, mouth.y) + 5,
      );
      expect(goes("iris_L", 143, EYE_Y)).toBeLessThan(eye);
      expect(chin).toBeGreaterThan(0.12 * HH);
      // Looking down the lower face is foreshortened, the chin going least.
      if (ay < 0) expect(chin).toBeLessThan(eye - 10);
    }
  });

  it("lifts the features above the chin and looks further with the angle", () => {
    const eye = (m: IkiModel, ay: number) =>
      Math.abs(rise(m, "iris_L", 106, EYE_Y, ay));
    const mouth = boxOf("mouth");
    const lift = rise(on, "mouth", mouth.x, mouth.y, 30);
    // Expose a little of the underside without lengthening the lower face.
    const opening = lift - rise(on, "face", axisX, CHIN_Y + 4, 30);
    expect(opening).toBeGreaterThan(0.02 * HH);
    expect(opening).toBeLessThan(0.06 * HH);
    expect(eye(on, 30)).toBeGreaterThan(eye(nodded(dome, 15).model, 30));
    expect(eye(on, -30)).toBeGreaterThan(1.1 * eye(off, -30));
    expect(eye(nodded(dome, 15).model, -30)).toBeLessThan(0.7 * eye(on, -30));
  });

  it("keeps a high parting on the turned side as the head looks up", () => {
    const model = built(dome).model;
    const high = EYE_Y + 0.88 * (boxOf("hair_front").top - EYE_Y);
    for (const ax of [-30, 30]) {
      const at = (y: number, ay: number) =>
        Math.sign(ax) *
        (landedXAt(model, "hair_front", axisX, y, {
          ...X30(ax),
          [P.AngleY]: ay,
        }) -
          axisX);
      const level = at(high, 0);
      for (const ay of [10, 20, 30]) {
        expect(at(high, ay)).toBeGreaterThan(0.6 * level);
        expect(at(high, ay)).toBeLessThan(at(EYE_Y + 0.3 * HH, ay));
      }
    }
  });

  it("spreads a downward nod over the crown instead of doubling its top strip", () => {
    const { top } = boxOf("hair_front");
    const h = 0.08 * (top - EYE_Y);
    const y = (v: number) => v + rise(on, "hair_front", axisX, v, -30);
    expect(y(top - 1) - y(top - 1 - h)).toBeLessThan(2 * h);
  });

  it("starts down at the pace it goes up, skin, features and hair as one", () => {
    const { top } = boxOf("hair_front");
    const spots: [string, number, number][] = [
      ["iris_L", 106, EYE_Y],
      ["face", 106, EYE_Y],
      ["face", axisX, CHIN_Y + 4],
      ["hair_front", axisX, EYE_Y + 0.6 * (top - EYE_Y)],
      ["hair_back", 170, CHIN_Y],
    ];
    for (const [id, x, y] of spots) {
      const [up, down] = [30, -30].map((ay) => rise(on, id, x, y, ay));
      for (const s of [-2 / 3, -1 / 3, 1 / 3, 2 / 3]) {
        const goes = rise(on, id, x, y, 30 * s);
        const due = 0.5 * s * (up - down + (up + down) * s);
        expect(Math.abs(goes - due), `${id} ${s}`).toBeLessThan(0.3);
      }
    }
  });

  it("holds the hair's top and its sides while the bangs go", () => {
    const { top } = boxOf("hair_front");
    for (const ay of [-30, 30]) {
      const s = Math.sign(ay);
      const bangs = (y: number) => s * rise(on, "hair_front", axisX, y, ay);
      expect(Math.abs(bangs(top - 1))).toBeLessThan(0.05 * HH);
      const fringe = bangs(EYE_Y + 0.4 * HH);
      expect(fringe).toBeGreaterThan(0.15 * HH);
      // Looking down they come as one piece, the parting nearly as far as the
      // fringe, and the hair between is not drawn out.
      const parting = bangs(EYE_Y + 0.6 * (top - EYE_Y)) / fringe;
      if (ay < 0) expect(parting).toBeGreaterThan(0.78);
      else expect(parting).toBeLessThan(0.75);
      // The back hair beside the eyes holds; the nape goes the other way.
      expect(Math.abs(rise(on, "hair_back", 200, EYE_Y, ay))).toBeLessThan(1);
      expect(s * rise(on, "hair_back", 200, CHIN_Y - 10, ay)).toBeLessThan(-10);
    }
  });

  /** The nod by itself, over a chin and a dome of its own. */
  const bareNod = (chinY = CHIN_Y, ry?: number) => {
    const { frame } = withEars(dome);
    const shape = measureHead(frame, 400, true);
    return projectedNod(
      {
        frame: { ...frame, backHairCut: true, cheekY: chinY + 60 },
        projection: projectHead(
          {
            ...shape,
            chinY,
            dome: { ...shape.dome, ry: ry ?? shape.dome.ry },
          },
          28,
          1,
        ),
      } as unknown as TurnModel,
      25,
    )!;
  };

  /** A nodding head whose side locks lie `down` px lower than drawn. */
  const withLocks = (down: number) => {
    const { layers, options } = character({ ...dome, sideLocks: true });
    const moved = layers.map((l) =>
      l.role.startsWith("hair_side")
        ? { ...l, bbox: { ...l.bbox, y: l.bbox.y + down } }
        : l,
    );
    return generateIkiFromLayerSet(moved, CANVAS, {
      ...options,
      rigPlan: { turn: { angle: 28 }, nod: { angle: 25 } },
    });
  };

  /** How much of the tip of a real rotation the head takes. */
  const TIP = 0.45;

  it("tips by a part of what a turn and a nod apart leave out", () => {
    const { tip } = bareNod();
    const [turn, nod] = [28 * DEG, -25 * DEG];
    /** Up the screen, a point turned about the upright axis, then nodded
     *  about the viewer's level one. */
    const up = (x: number, y: number, z: number, t: number, n: number) =>
      y * Math.cos(n) + (z * Math.cos(t) - x * Math.sin(t)) * Math.sin(n);
    for (const [x, y, z] of [
      [106, 0, 130],
      [-106, 0, 130],
      [0, -120, 150],
      [90, 200, 0],
    ]) {
      const at = x * Math.cos(turn) + z * Math.sin(turn);
      const besides =
        up(x, y, z, turn, nod) -
        up(x, y, z, 0, nod) -
        (up(x, y, z, turn, 0) - y);
      expect(tip(axisX + x, axisX + at, y, 30, -30)).toBeCloseTo(
        TIP * besides,
        6,
      );
    }
  });

  /** How much further up a rest point goes turned and nodded at once than the
   *  turn and the nod alone add to, and what the tip makes it. */
  const head = measureHead(
    buildHeadFrame(character(dome).layers, {}),
    400,
    true,
  );
  const besides = (
    m: IkiModel,
    id: string,
    [x, y]: [number, number],
    ax: number,
    ay: number,
  ) => {
    const at = (px: number, py: number) =>
      landerFor(m, id, { [P.AngleX]: px, [P.AngleY]: py })(x, y);
    const [turn, nod, both] = [at(ax, 0), at(0, ay), at(ax, ay)];
    const t = ay / 30;
    const u = x + turn.x - 2 * axisX;
    // The downward tip is about the head axis. The raised eye line
    // follows a centre that has already turned, fading toward the jaw.
    const centre = head.radius * Math.sin(28 * DEG) * (ax / 30);
    const eye = 1 - smoothstep(0.2, 0.75, Math.abs(y - head.eyeY) / head.hh);
    const down = Math.sin(25 * DEG) * u;
    const up = -Math.sin(22 * DEG) * (0.3 * u + 0.7 * eye * (u - centre));
    return {
      across: both.x - turn.x - nod.x + x,
      up: both.y - turn.y - nod.y + y,
      due:
        (TIP *
          (ax / 30) *
          Math.tan(14 * DEG) *
          (t * (up - down) + t * t * (down + up))) /
        2,
    };
  };
  const box = (x: number, y: number, w: number, h: number) => ({ x, y, w, h });
  it("tips a turned head in opposite directions looking up and down", () => {
    // The skin, the features on their grids and a drawn eye's cover each have
    // their own keyforms: at any turn they go as one.
    const { layers, options } = character({ ...dome, extras: true });
    const drawn = (x: number, w: number, h: number) => ({
      fileName: "x.png",
      bbox: box(x - w / 2, 500 - EYE_Y - h / 2, w, h),
    });
    const on = generateIkiFromLayerSet(layers, CANVAS, {
      ...options,
      rigPlan: { turn: { angle: 28 }, nod: { angle: 25 } },
      eyeSets: [
        {
          expression: "squeeze",
          eyes: { L: drawn(606, 160, 110), R: drawn(394, 160, 110) },
          covers: { L: drawn(606, 180, 130), R: drawn(394, 180, 130) },
        },
      ],
    });
    const nose = boxOf("nose");
    const spots: [string, [number, number]][] = [
      ["iris_L", [106, EYE_Y]],
      ["iris_R", [-106, EYE_Y]],
      ["nose", [nose.x, nose.y]],
      ["face", [-80, EYE_Y - HH / 3]],
      ["face", [106, EYE_Y]],
      ["eyes_squeeze_L", [106, EYE_Y]],
      ["eyes_squeeze_cover_L", [106, EYE_Y]],
      ["blush_L", [131, -20]],
    ];
    for (const [id, spot] of spots) {
      for (const ax of [-30, -15, 15, 30]) {
        for (const ay of [-30, -20, -10, 10, 20, 30]) {
          const { up, due } = besides(on, id, spot, ax, ay);
          expect(Math.abs(up - due), `${id} ${ax} ${ay}`).toBeLessThan(0.7);
        }
      }
    }
    for (const p of off.parts.filter((q) => q.deformer === "headDeformer"))
      expect(p.warp2d, p.id).toBeUndefined();
  });

  it("carries the blush on the cheek without shearing it up the jaw", () => {
    const opts = { ...dome, extras: true };
    const { model } = built(opts);
    for (const id of ["blush_L", "blush_R"]) {
      const { x, y } = boxOf(id, opts);
      for (const ax of [-30, 0, 30]) {
        for (const ay of [-30, 30]) {
          const pose = { ...X30(ax), [P.AngleY]: ay };
          const at = landerFor(model, id, pose);
          const cheek = landerFor(model, "face", pose)(x, y);
          const centre = at(x, y);
          const a = at(x - 35, y);
          const b = at(x + 35, y);
          const tilt = Math.abs(Math.atan2(b.y - a.y, b.x - a.x)) / DEG;
          const label = `${id} at ${ax}, ${ay}`;
          expect(tilt, label).toBeLessThan(ax === 0 ? 10 : 20);
          expect(b.x - a.x, label).toBeLessThan(71);
          expect(
            Math.hypot(centre.x - cheek.x, centre.y - cheek.y),
            label,
          ).toBeLessThan(2);
        }
      }
    }
  });

  it("swings the raised chin further into the turn and draws the eye row back", () => {
    for (const x of [-30, 30]) {
      const side = Math.sign(x);
      const chin: [number, number] = [axisX, CHIN_Y + 4];
      expect(side * besides(on, "face", chin, x, 30).across).toBeGreaterThan(0);
      expect(side * besides(on, "face", chin, x, -30).across).toBeLessThan(0);
      expect(
        side * besides(on, "iris_L", [106, EYE_Y], x, 30).across,
      ).toBeLessThan(0);
    }
  });

  it("tips the bangs inside the head's outline, which stays round", () => {
    const rest = landVertices(on, "face");
    const neck = [...rest.keys()].filter((i) => i % 2 === 1 && rest[i] < -255);
    expect(neck.length).toBeGreaterThan(3);
    /** How far out the hair reaches over the eyes, every 10° around. */
    const outline = (m: IkiModel, params: Record<string, number>) => {
      const out = Array<number>(17).fill(0);
      for (const id of ["hair_front", "hair_back"]) {
        const v = landVertices(m, id, params);
        for (let i = 0; i < v.length; i += 2) {
          const [x, y] = [v[i] - axisX, v[i + 1] - EYE_Y];
          const k = Math.round((Math.atan2(y, x) / DEG - 10) / 10);
          if (k in out) out[k] = Math.max(out[k], Math.hypot(x, y));
        }
      }
      return out;
    };
    for (const ax of [-30, 30]) {
      const turn = X30(ax);
      const both = { ...turn, [P.AngleY]: -30 };
      const v = landVertices(on, "face", both);
      for (const i of neck) expect(Math.abs(v[i] - rest[i])).toBeLessThan(0.5);
      const [level, down] = [outline(on, turn), outline(on, both)];
      level.forEach((r, k) => {
        expect(r).toBeGreaterThan(HH);
        expect(Math.abs(down[k] - r), `${ax} ${10 * k + 10}°`).toBeLessThan(3);
      });
      // The forehead goes with the hair over it, or slips out past it.
      const brow = boxOf("face").top - 20;
      for (const x of [-110, 110]) {
        const [skin, hair] = ["face", "hair_front"].map((id) =>
          besides(on, id, [x, brow], ax, -30),
        );
        expect(Math.abs(skin.up - hair.up)).toBeLessThan(0.5);
      }
      for (const x of [-60, 60]) {
        const { up, due } = besides(on, "hair_front", [x, EYE_Y], ax, -30);
        expect(up / due).toBeGreaterThan(0.6);
        expect(up / due).toBeLessThan(1);
      }
      // The canvas cuts the back hair off: it does not leave that edge.
      expect(
        Math.abs(besides(on, "hair_back", [100, -499], ax, -30).up),
      ).toBeLessThan(0.2);
    }
  });

  /** A custom part of 80 × 40 px, tied at the model point (x, y), `off` px
   *  left of its middle. */
  const tied = (
    id: string,
    anchor: string,
    [x, y]: [number, number],
    rigid = false,
    off = 0,
  ) => ({
    id,
    layer: {
      fileName: `${id}.png`,
      bbox: box(500 + x + off - 40, 500 - y - 20, 80, 40),
    },
    anchor,
    tie: [500 + x, 500 - y] as [number, number],
    after: anchor,
    rigid,
  });

  it("tips a custom part as what it is tied to, a rigid one whole", () => {
    const LOW_Y = CHIN_Y - 0.3 * HH;
    const brow = boxOf("face").top - 20;
    const { layers: drawn, options } = character(dome);
    // A collar that reaches over the chin's row.
    const layers = drawn.map((l) =>
      l.role === "body"
        ? { ...l, cropH: 360, bbox: { ...l.bbox, y: 640, h: 360 } }
        : l,
    );
    const model = generateIkiFromLayerSet(layers, CANVAS, {
      ...options,
      rigPlan: { turn: { angle: 28 }, nod: { angle: 25 } },
      customParts: [
        tied("lace", "hair_front", [140, 220]),
        tied("pin", "hair_front", [140, 220], true),
        tied("tail", "hair_back", [100, LOW_Y]),
        tied("bead", "hair_back", [100, LOW_Y], true),
        tied("mark", "face", [-110, brow]),
        tied("choker", "face", [0, CHIN_Y - 40]),
        // Beside the jaw the neck shows over the chin's row.
        tied("collar", "face", [70, CHIN_Y + 12]),
        tied("bow", "body", [100, -160]),
      ],
    });
    const at = (id: string, x: number, y: number) =>
      besides(model, id, [x, y], 30, -30);
    for (const x of [-35, 35]) {
      const [front, back] = [140, 100].map((tie) => [tie + x, tie]);
      const bangs = front.map((px) => at("hair_front", px, 220).up);
      const hair = back.map((px) => at("hair_back", px, LOW_Y).up);
      expect(Math.min(...bangs, ...hair)).toBeGreaterThan(1);
      for (const [id, px, y, due] of [
        ["lace", front[0], 220, bangs[0]],
        ["pin", front[0], 220, bangs[1]],
        ["tail", back[0], LOW_Y, hair[0]],
        ["bead", back[0], LOW_Y, hair[1]],
        ["mark", -110, brow, at("face", -110, brow).up],
      ] as const)
        expect(Math.abs(at(id, px, y).up - due), id).toBeLessThan(2);
      expect(at("pin", front[0], 220).up).toBeCloseTo(at("pin", 140, 220).up);
      expect(at("bead", back[0], LOW_Y).up).toBeCloseTo(
        at("bead", 100, LOW_Y).up,
      );
    }
    for (const x of [-35, 35]) {
      expect(at("choker", x, CHIN_Y - 40).up).toBeCloseTo(0, 3);
      expect(at("collar", 70 + x, CHIN_Y + 12).up).toBeCloseTo(0, 3);
      expect(at("bow", 100 + x, -160).up).toBeCloseTo(0, 3);
    }
    const { layers: whole, options: tall, canvas } = fullBody({ arms: true });
    const [w, h] = [canvas.width / 2, canvas.height / 2];
    const cuff = tied("cuff", "arm_L", [751 - w, 0]);
    cuff.layer.bbox.y = 900;
    cuff.tie[1] = 920;
    const armed = generateIkiFromLayerSet(whole, canvas, {
      ...tall,
      rigPlan: { turn: { angle: 28 }, nod: { angle: 25 } },
      customParts: [cuff],
    });
    expect(
      besides(armed, "cuff", [751 - w + 30, h - 920], 30, -30).up,
    ).toBeCloseTo(0, 3);
  });

  const rigged = (extra: Partial<GenerateOptions>) => {
    const { layers, options } = character(dome);
    return generateIkiFromLayerSet(layers, CANVAS, {
      ...options,
      rigPlan: { turn: { angle: 28 }, nod: { angle: 25 } },
      ...extra,
    });
  };

  it("leaves a patch and a bake that writes one way as written", () => {
    const tie: [number, number] = [140, 220];
    const spots: [string, string, number, number][] = [
      ["face", "face", 106, EYE_Y - 40],
      ["mouthWarp", "mouth", boxOf("mouth").x, boxOf("mouth").y],
    ];
    for (const end of [-30, 30]) {
      const patched = rigged({
        patches: spots.map(([target, role]) => ({
          target,
          at:
            target === "face"
              ? { [P.AngleY]: end }
              : { [P.AngleX]: 0, [P.AngleY]: end },
          region: { role, x: [0, 1], y: [0, 1] },
          by: { dx: 0, dy: -0.1 },
        })),
      });
      const baked = rigged({
        customParts: [tied("pin", "hair_front", tie, true)],
        bakes: {
          targets: [
            {
              param: P.AngleY,
              parts: ["pin"],
              grid: { cols: 1, rows: 1 },
              stops: { [end]: Array.from({ length: 4 }, () => [0, -40]) },
            },
          ],
        },
      });
      const more = (id: string, x: number, y: number, ay: number) =>
        id === "pin"
          ? rise(baked, id, x, y, ay)
          : rise(patched, id, x, y, ay) - rise(on, id, x, y, ay);
      for (const [, id, x, y] of [...spots, ["pin", "pin", ...tie] as const]) {
        const whole = more(id, x, y, end);
        expect(whole, id).toBeGreaterThan(20);
        // Half of it halfway, and nothing the other way.
        for (const ay of [-20, -15, -10, 15]) {
          const due = Math.max(0, ay / end) * whole;
          expect(
            Math.abs(more(id, x, y, ay) - due),
            `${id} ${ay}`,
          ).toBeLessThan(0.3);
        }
      }
    }
  });

  it("keeps the shape of a rigid part a bake turns", () => {
    const [w, h] = [160, 120];
    const tie: [number, number] = [106, 230];
    const pin = tied("pin", "hair_front", tie, true);
    pin.layer.bbox = box(560, 220, w, h);
    /** The box's corners in the bake's canvas coordinates, rotated about
     *  a tie 34 px left and 10 px above its centre. */
    const turnedBy = (deg: number) =>
      [
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
      ].map(([i, j]) => {
        const [x, y] = [(i * w) / 2 + 34, (j * h) / 2 + 10];
        const [c, s] = [Math.cos(deg * DEG), Math.sin(deg * DEG)];
        return [x * c - y * s - x, x * s + y * c - y] as [number, number];
      });
    const spinning = (angle: number) =>
      rigged({
        customParts: [pin],
        bakes: {
          targets: [P.AngleX, P.AngleY].map((param) => ({
            param,
            parts: ["pin"],
            box: { x: 560, y: 220, w, h },
            grid: { cols: 1, rows: 1 },
            stops: { "-30": turnedBy(angle), "30": turnedBy(-angle / 2) },
          })),
        },
      });
    const model = spinning(12);
    const corners = [
      [-1, -1],
      [1, -1],
      [1, 1],
    ].map(([i, j]) => [140 + (i * w) / 2, 220 + (j * h) / 2]);
    const sides = (ay: number, ax = 0) => {
      const land = landerFor(model, "pin", { [P.AngleX]: ax, [P.AngleY]: ay });
      const [a, b, c] = corners.map(([x, y]) => land(x, y));
      const long = (p: typeof a, q: typeof a) =>
        Math.hypot(p.x - q.x, p.y - q.y);
      return [long(a, b), long(b, c), long(a, c)];
    };
    const rest = sides(0);
    for (const ay of [-10, -15, -20])
      sides(ay).forEach((side, k) =>
        expect(Math.abs(side - rest[k]), `${ay} ${k}`).toBeLessThan(0.4),
      );
    // The two bakes rotate about the pin's tie. Even on a diagonal it
    // keeps its size, and its tie takes the tip of a pin that did not spin.
    const fixed = spinning(0);
    for (const ax of [-30, -15, 0, 15, 30]) {
      for (const ay of [-30, -20, 0, 10, 30]) {
        const pose = { [P.AngleX]: ax, [P.AngleY]: ay };
        const anchor = (m: IkiModel) => landerFor(m, "pin", pose)(...tie);
        const at = anchor(model);
        const due = anchor(fixed);
        expect(Math.hypot(at.x - due.x, at.y - due.y)).toBeLessThan(0.05);
        sides(ay, ax).forEach((side, k) =>
          expect(Math.abs(side - rest[k]), `${ax} ${ay} ${k}`).toBeLessThan(
            0.05,
          ),
        );
      }
    }
    // The turned head's tip goes on the non-rotating pin whole.
    const { valuesX, valuesY, keyforms2d } = part(fixed, "pin").warp2d!;
    const down = (ax: number) =>
      keyforms2d[
        valuesY.indexOf(-30) * valuesX.length + valuesX.indexOf(ax)
      ].offsets.filter((_, k) => k % 2 === 1);
    const straight = down(0);
    const tips = down(30).map((v, k) => v - straight[k]);
    expect(tips[0]).toBeGreaterThan(0.01);
    for (const tip of tips) expect(tip).toBeCloseTo(tips[0], 3);
  });

  it("holds a rigid part at its tie, off its middle", () => {
    const bare = rigged({});
    const tie: [number, number] = [140, 220];
    /** The bangs' way at the tie as a bake writes it, the head's own carry in
     *  it: canvas px, y down. */
    const goes = (param: string, value: number) => {
      const at = carriedLander(bare, "hair_front", { [param]: value });
      const p = at(...tie);
      return Array.from({ length: 4 }, () => [p.x - tie[0], tie[1] - p.y]);
    };
    const baked = (param: string, values: number[]) => ({
      param,
      parts: ["pin"],
      grid: { cols: 1, rows: 1 },
      stops: Object.fromEntries(values.map((v) => [v, goes(param, v)])),
    });
    for (const ys of [
      [-30, 30],
      // The stops the plugin's recipe reads the hair at.
      [-30, -20, -10, 30],
    ]) {
      const model = rigged({
        customParts: [tied("pin", "hair_front", tie, true, 34)],
        bakes: { targets: [baked(P.AngleX, [-30, 30]), baked(P.AngleY, ys)] },
      });
      for (const ax of [-30, 0, 30]) {
        for (const ay of [-30, -20, -15, -10, 30]) {
          const [pin, bangs] = ["pin", "hair_front"].map((id) =>
            carriedLander(model, id, { [P.AngleX]: ax, [P.AngleY]: ay })(
              ...tie,
            ),
          );
          expect(
            Math.hypot(pin.x - bangs.x, pin.y - bangs.y),
            `${ax} ${ay} ${ys}`,
          ).toBeLessThan(ax === 0 ? 0.3 : 1);
        }
      }
    }
  });

  it("splits the hair's cells alike on both sides of the head", () => {
    const box = { x0: -40, x1: 40, y0: 0, y1: 30 };
    const mesh = gridMesh(4, 3);
    mirrorSplit(mesh, box, 0);
    const pts = meshPoints(mesh, box);
    const triangles = (sign: number) => {
      const out: string[] = [];
      for (let i = 0; i < mesh.indices.length; i += 3) {
        const at = mesh.indices.slice(i, i + 3).map((k) => pts[k]);
        const [a, b, c] = at;
        expect(
          (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]),
        ).toBeGreaterThan(0);
        out.push(
          at
            .map(([x, y]) => `${roundTo(sign * x, 0.1) + 0},${roundTo(y, 0.1)}`)
            .sort()
            .join(" "),
        );
      }
      return out.sort();
    };
    expect(triangles(-1)).toEqual(triangles(1));
    for (const id of ["hair_front", "hair_back"])
      expect(part(on, id).mesh!.indices).not.toEqual(
        part(off, id).mesh!.indices,
      );
  });

  it("holds hair the canvas cuts off still at that edge", () => {
    expect(boxOf("hair_back").bottom).toBe(-500);
    for (const ay of [-30, 30]) {
      expect(Math.abs(rise(on, "hair_back", 200, -499, ay))).toBeLessThan(1);
      expect(
        Math.abs(rise(on, "hair_back", 200, CHIN_Y - 10, ay)),
      ).toBeGreaterThan(5);
    }
  });

  it("takes the ears by their roots, their outer edges less", () => {
    const { m, frame } = withEars(dome, {}, undefined, {
      turn: { angle: 28 },
      nod: { angle: 25 },
    });
    const ears = frame.earOn(1);
    for (const ay of [-30, 30]) {
      for (const share of [0.2, 0.5, 0.8]) {
        const y = ears!.bottom + share * (ears!.top - ears!.bottom);
        const goes = (x: number) => rise(m, "face", frame.axisX + x, y, ay);
        // Just outside the head's outline the ear goes as the head just
        // inside it does: no slit opens between them.
        const root = ears!.attachAt(y);
        expect(
          Math.abs(goes(root + 3) - goes(root - 3)),
          `${ay} ${share}`,
        ).toBeLessThan(4);
        const outer = Math.abs(goes(ears!.outer - 2));
        expect(outer).toBeLessThanOrEqual(Math.abs(goes(root + 3)) + 0.5);
        // The face passes them.
        expect(outer).toBeLessThan(
          0.5 * Math.abs(rise(m, "iris_L", 106, EYE_Y, ay)),
        );
      }
    }
  });

  it("closes an eye's height, more looking down, and takes the brow along", () => {
    const eye = boxOf("eye_L");
    const brow = boxOf("brow_L");
    const height = (m: IkiModel, ay: number) => {
      const at = (y: number) =>
        landedYAt(m, "eye_L", eye.x, y, { [P.AngleY]: ay });
      return (at(eye.top) - at(eye.bottom)) / (eye.top - eye.bottom);
    };
    const cos = (deg: number) => Math.cos((deg * Math.PI) / 180);
    expect(height(on, 30)).toBeCloseTo(cos(22), 2);
    expect(height(on, -30)).toBeCloseTo(cos(25) ** 4, 2);
    for (const ay of [-30, 30]) {
      const s = Math.sign(ay);
      const goes = (m: IkiModel) => s * rise(m, "brow_L", brow.x, brow.y, ay);
      const beside = s * rise(on, "eye_L", eye.x, eye.y, ay);
      expect(Math.abs(goes(on) - beside)).toBeLessThan(0.05 * HH);
      if (ay < 0) expect(goes(on)).toBeGreaterThan(1.2 * goes(off));
    }
  });

  it("holds the face's outline looking up, the jaw rounding under it", () => {
    const half = buildHeadFrame(character(dome).layers, {}).headHalfAt(EYE_Y);
    const goes = (x: number, y: number, ay: number) =>
      rise(on, "face", axisX + x, y, ay);
    expect(Math.abs(goes(half - 1, EYE_Y, 30))).toBeLessThan(0.05 * HH);
    // The jaw's corner goes along with the chin, less: the V under it opens.
    const corner = goes(0.55 * half, CHIN_Y + 0.65 * HH, 30);
    const chin = goes(0, CHIN_Y + 4, 30);
    expect(corner).toBeGreaterThan(0.4 * chin);
    expect(corner).toBeLessThan(0.75 * chin);
    // Looking down the cheeks come part of the middle's way.
    const cheek = goes(half - 1, EYE_Y, -30) / goes(0, EYE_Y, -30);
    expect(cheek).toBeGreaterThan(0.3);
    expect(cheek).toBeLessThan(0.55);
  });

  it("holds the top of a head without hair", () => {
    const opts = { hair: false };
    const { top } = boxOf("face", opts);
    const { model } = nodded(opts);
    for (const ay of [-30, 30])
      expect(Math.abs(rise(model, "face", axisX, top - 1, ay))).toBeLessThan(4);
  });

  it("holds the hair's top under a low dome, and hair cut off at the chin", () => {
    const { frame } = withEars(dome);
    const shape = measureHead(frame, 400, true);
    const low = 0.9 * shape.radius;
    const bottom = -frame.canvasH / 2;
    for (const ay of [-30, 30]) {
      const top = bareNod(shape.chinY, low).front(axisX, shape.eyeY + low, ay);
      expect(Math.abs(top)).toBeLessThan(1);
      const edge = bareNod(bottom).back(axisX + 200, bottom, ay);
      expect(Math.abs(edge)).toBeLessThan(0.1);
    }
  });

  it("hangs a side lock from the bangs it comes out under", () => {
    const opts = { ...dome, sideLocks: true };
    const { model } = nodded(opts);
    const lock = boxOf("hair_side_L", opts);
    for (const ay of [-30, 30]) {
      const s = Math.sign(ay);
      const at = (y: number) => s * rise(model, "hair_side_L", lock.x, y, ay);
      expect(
        Math.abs(
          at(lock.top - 2) -
            s * rise(model, "hair_front", lock.x, lock.top - 2, ay),
        ),
      ).toBeLessThan(2);
      expect(at(CHIN_Y)).toBeGreaterThan(20);
      // Its end goes along less, as it does on the turn.
      expect(at(lock.bottom + 2)).toBeLessThanOrEqual(at(CHIN_Y));
    }
  });

  it("roots both side locks on the bangs as their mesh draws them", () => {
    // Up where the bangs bend, off their mesh's rows.
    const model = withLocks(-60);
    for (const id of ["hair_side_L", "hair_side_R"]) {
      const rest = landVertices(model, id);
      const top = Math.max(...rest.filter((_, i) => i % 2 === 1));
      for (const ay of [-30, 30]) {
        const landed = landVertices(model, id, { [P.AngleY]: ay });
        const off = [...rest.keys()]
          .filter((i) => i % 2 === 1 && rest[i] === top)
          .map((i) =>
            Math.abs(
              landed[i] - top - rise(model, "hair_front", rest[i - 1], top, ay),
            ),
          );
        expect(off.length).toBeGreaterThan(1);
        expect(Math.max(...off), id).toBeLessThan(0.1);
      }
    }
  });

  it("keeps the ear out of the forehead when the picture cuts through the bangs", () => {
    // Only 40 rows above the ear, inside the top fifth of this crop.
    const { frame, m } = withEars(
      dome,
      {},
      (l) => {
        const skip = Math.max(0, 330 - l.bbox.y);
        if (!skip) return l;
        const h = l.bbox.h - skip;
        return {
          ...l,
          cropH: h,
          bbox: { ...l.bbox, y: 330, h },
          rowHalfWidths: l.rowHalfWidths?.slice(skip),
          rowRuns: l.rowRuns?.slice(skip),
        };
      },
      { turn: { angle: 45 }, nod: { angle: 30 } },
    );
    expect(frame.earOn(1)?.top).toBeGreaterThan(130);
    expectUnfolded("short forehead", m);
  });

  it("folds no hair a canvas ending just under the chin cuts off", () => {
    const height = 760;
    const cut = character({ wideBack: true })
      .layers.filter((l) => l.role !== "body")
      .map((l) => {
        const h = Math.min(l.bbox.h, height - l.bbox.y);
        const rows = <T>(r?: T[]) => r?.slice(0, h);
        return {
          ...l,
          canvasH: height,
          cropH: h,
          bbox: { ...l.bbox, h },
          rowHalfWidths: rows(l.rowHalfWidths),
          rowRuns: rows(l.rowRuns),
        };
      });
    const model = generateIkiFromLayerSet(
      cut,
      { ...CANVAS, height },
      { rigPlan: { turn: { angle: 28 }, nod: { angle: 25 } } },
    );
    expectUnfolded("cut under the chin", model);
  });

  it("brings the locks under a high parting along with the fringe", () => {
    const { front } = bareNod();
    const { eyeY, dome: d } = measureHead(withEars(dome).frame, 400, true);
    const goes = (h: number) => front(axisX, eyeY + h * d.ry, -30);
    expect(goes(0.87) / goes(0)).toBeGreaterThan(0.5);
  });

  it("keeps the cheek open over a steep jaw at maximum turn and nod", () => {
    const { layers, options } = character({ fullBack: true });
    const face = layers.find((l) => l.role === "face")!;
    const widths = face.rowHalfWidths!.map((w, r) =>
      Math.min(185, r < 280 ? Math.round(w) : 48 + face.cropH - 1 - r),
    );
    face.rowHalfWidths = widths;
    face.rowRuns = widths.map((w) => [500 - w, 500 + w]);
    const model = generateIkiFromLayerSet(layers, CANVAS, {
      ...options,
      rigPlan: { turn: { angle: 45 }, nod: { angle: 30 } },
    });
    expectUnfolded("steep jaw", model);
  });

  it("folds no triangle at the most it takes, level or turned", () => {
    const cases: [string, CharacterOptions][] = [
      ["dome", dome],
      ["plain", {}],
      ["locks", { ...dome, sideLocks: true }],
      ["wide back", { wideBack: true }],
      ["fringe", { fringe: true }],
      ["no hair", { hair: false }],
    ];
    for (const [name, opts] of cases)
      expectUnfolded(name, nodded(opts, 30).model);
    expectUnfolded(
      "ears",
      withEars(dome, {}, undefined, { turn: { angle: 28 }, nod: { angle: 30 } })
        .m,
    );
  });
});

describe("the neck under a projected chin", () => {
  // A jaw ending just off the middle of the plate. The neck is drawn on
  // the torso all the way up behind it, 120 px wide.
  const { layers, options } = character(dome);
  const bust = layers.map((l) => {
    if (l.role === "body")
      return {
        ...l,
        bbox: { ...l.bbox, y: 560, h: 440 },
        cropH: 440,
        rowRuns: Array.from({ length: 440 }, (_, i) =>
          i > 245 ? [90, 910] : [440, 560],
        ),
      };
    if (l.role !== "face") return l;
    const rowRuns = l.rowRuns!.map((row, i) => {
      const h = l.cropH - 1 - i;
      if (h > 160) return row;
      const w = 2 + Math.round(Math.sqrt(h * 180));
      return [513 - w, 513 + w];
    });
    return { ...l, rowHalfWidths: undefined, rowRuns };
  });
  const model = generateIkiFromLayerSet(bust, CANVAS, options);
  const { chinY, jaw } = buildHeadFrame(bust, {});

  it("lets the chin uncover the drawn neck without changing its width or height", () => {
    expect(jaw!.tip).toBeCloseTo(13);
    expect(jaw!.height(13)).toBeLessThan(1);
    expect(jaw!.height(103)).toBeGreaterThan(35);
    const row = (y: number, ax: number, ay: number) => {
      const land = carriedLander(model, "body", { ...X30(ax), [P.AngleY]: ay });
      const [a, b] = [-60, 60].map((x) => land(x, chinY + y).x);
      return { width: b - a, centre: (a + b) / 2, y: land(0, chinY + y).y };
    };
    for (const ax of [-30, 0, 30]) {
      for (const y of [-38, 0, 35, 70]) {
        const rest = row(y, ax, 0);
        for (const ay of [-30, 10, 20, 30]) {
          const at = row(y, ax, ay);
          expect(at.width).toBeCloseTo(rest.width, 2);
          expect(at.centre).toBeCloseTo(rest.centre, 2);
          expect(at.y).toBeCloseTo(rest.y, 2);
        }
      }
      if (ax) {
        const lean =
          (row(70, ax, 0).centre - row(-38, ax, 0).centre) * Math.sign(ax);
        expect(lean).toBeGreaterThan(0);
        expect(lean).toBeLessThan(30);
      }
    }
    expect(model.parts.some((p) => p.id === "chin_shadow")).toBe(false);
    expectUnfolded("neck", model);
  });

  it("keeps a shared plate's hidden top wide at rest and still throughout a nod", () => {
    const m = built(dome).model;
    const { neck } = buildHeadFrame(layers, {});
    // Locate both sides by the distance they carry their paint out from
    // the original column. Only rows hidden under the jaw can do that.
    const { mesh, width } = part(m, "face");
    const { vertices, uvs, indices } = mesh!;
    const rest = landVertices(m, "face");
    const island = hiddenNeck(m);
    const hidden = [...island].map((i) => 2 * i);
    const spread = (i: number) => (vertices[i] + 0.5 - uvs[i]) * width;
    expect(Math.min(...hidden.map(spread))).toBeLessThan(-5);
    expect(Math.max(...hidden.map(spread))).toBeGreaterThan(5);
    for (const i of hidden)
      if (Math.abs(spread(i)) > 1)
        expect(rest[i + 1]).toBeGreaterThan(neck!.topY);
    for (const ax of [-30, 0, 30]) {
      const level = landVertices(m, "face", X30(ax));
      for (const ay of [-30, 15, 30]) {
        const pose = landVertices(m, "face", { ...X30(ax), [P.AngleY]: ay });
        for (const i of hidden) {
          expect(pose[i]).toBeCloseTo(level[i], 2);
          expect(pose[i + 1]).toBeCloseTo(level[i + 1], 2);
        }
      }
    }
    expectUnfolded("shared neck", m);

    // The head must still cover the painted top when a raised diagonal
    // with roll takes the cheek farthest from the opposite corner.
    const y = Math.max(...hidden.map((i) => rest[i + 1]));
    const top = hidden.filter(
      (i) => rest[i + 1] === y && Math.abs(uvs[i] - 0.5) * width < neck!.waist,
    );
    expect(top.length).toBeGreaterThan(2);
    const head = triangles(indices).filter(
      (t) => !t.some((i) => island.has(i)),
    );
    for (const ax of [-30, 30]) {
      const v = landVertices(m, "face", {
        ...X30(ax),
        [P.AngleY]: 30,
        [P.AngleZ]: ax,
      });
      for (const i of top)
        expect(head.some((t) => inTriangle(v, t, v[i], v[i + 1]))).toBe(true);
    }
  });
});
